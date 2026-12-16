"""Testovi izvješća o kvaliteti mjerenja (zrakhr quality i /quality), bez mreže."""

from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from zrakhr import db
from zrakhr.__main__ import main
from zrakhr.api import create_app
from zrakhr.quality import quality_report

DAY = datetime(2026, 12, 1, tzinfo=timezone.utc)


def series(location: str, metric: str, unit: str, values: dict[int, float], source: str = "azo") -> list[Any]:
    """Zapisi po satu od DAY (negativni sati su dan prije)."""
    return [{"source": source, "location": location, "metric": metric, "unit": unit, "value": value,
             "timestamp": (DAY + timedelta(hours=hour)).isoformat()} for hour, value in values.items()]


@pytest.fixture
def path(tmp_path: Path) -> Path:
    """ZAGREB-1: mirna povijest pa skok PM10 u 2 h i praznine; Grič: skok smjera vjetra i vlaga 0 %."""
    path = tmp_path / "zrakhr.db"
    calm = {hour: 20.0 + (hour % 3) for hour in range(-24, 0)}
    with closing(db.connect(path)) as conn:
        db.save_station(conn, "azo", "155", "ZAGREB-1", city="Zagreb")
        db.save_station(conn, "dhmz", "Zagreb-Grič", city="Zagreb")
        db.save_station(conn, "dhmz", "Nikad")
        db.insert_measurements(conn, series("155", "pm10", "μg/m³", {**calm, 0: 21.0, 1: 22.0, 2: 250.0, 5: 20.0}))
        db.insert_measurements(conn, series("Zagreb-Grič", "wind_direction_10m", "°",
                                            {**{h: 350.0 for h in range(-24, 0)}, 0: 10.0}, "dhmz"))
        db.insert_measurements(conn, series("Zagreb-Grič", "relative_humidity_2m", "%", {1: 0.0}, "dhmz"))
    return path


def by_name(path: Path) -> dict[str, Any]:
    with closing(db.connect(path)) as conn:
        return {q.name: q for q in quality_report(conn, DAY, DAY + timedelta(hours=6))}


def test_gaps_are_hours_without_any_measurement(path: Path) -> None:
    report = by_name(path)

    assert (report["ZAGREB-1"].present, report["ZAGREB-1"].hours) == (4, 6)
    assert report["ZAGREB-1"].gaps == [("2026-12-01T03:00:00Z", "2026-12-01T05:00:00Z")]
    assert report["Zagreb-Grič"].gaps == [("2026-12-01T02:00:00Z", "2026-12-01T06:00:00Z")]
    assert report["Nikad"].gaps == [("2026-12-01T00:00:00Z", "2026-12-01T06:00:00Z")]


def test_jump_and_impossible_value_are_flagged_but_not_wind_direction(path: Path) -> None:
    """Skok PM10 je daleko izvan prethodna 24 sata; 350° -> 10° nije skok, jer je smjer kružan."""
    report = by_name(path)

    assert [(f.metric, f.observed_at) for f in report["ZAGREB-1"].flags] == [("pm10", "2026-12-01T02:00:00Z")]
    assert report["ZAGREB-1"].flags[0].reason.startswith("z = ")
    assert [(f.metric, f.reason) for f in report["Zagreb-Grič"].flags] == [
        ("relative_humidity_2m", "izvan raspona od 1 do 100 %")]


def test_short_history_is_not_judged(tmp_path: Path) -> None:
    """Uz manje od 18 vrijednosti u prethodna 24 sata (npr. samo noć) skok se ne ocjenjuje."""
    path = tmp_path / "zrakhr.db"
    with closing(db.connect(path)) as conn:
        db.save_station(conn, "azo", "157", "ZAGREB-3", city="Zagreb")
        db.insert_measurements(conn, series("157", "ozone", "μg/m³", {**{h: 5.0 for h in range(-10, 0)}, 0: 60.0}))
        report = quality_report(conn, DAY, DAY + timedelta(hours=1))

    assert report[0].flags == []


def test_quality_command_prints_each_station_and_a_total(path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["quality", "--from", "2026-12-01", "--source", "azo", "--db", str(path)]) == 0

    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "kvaliteta 2026-12-01 do 2026-12-01 (UTC): postaje 1"
    assert lines[1].startswith("azo ZAGREB-1 (Zagreb): sati 4/24, sumnjive vrijednosti 1, praznine 2026-12-01T03")
    assert lines[2].startswith("  pm10 2026-12-01T02:00:00Z = 250 (z = ")
    assert lines[-1] == "ukupno: sati s mjerenjima 4/24 (16.7%), sumnjive vrijednosti 1"


def test_quality_endpoint_for_the_status_page(path: Path) -> None:
    client = TestClient(create_app(path))
    params = {"from": "2026-12-01T00:00:00Z", "to": "2026-12-01T06:00:00Z", "source": "azo"}

    body = client.get("/quality", params=params).json()

    assert [(q["name"], q["present"], q["hours"], len(q["flags"])) for q in body] == [("ZAGREB-1", 4, 6, 1)]
    assert client.get("/quality", params={**params, "source": "open-meteo-weather"}).status_code == 422
