"""Testovi dohvata AZO-ove povijesti (zrakhr backfill i POST /backfill), bez mreže."""

import sqlite3
import time
from contextlib import closing
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from zrakhr import db
from zrakhr.__main__ import main
from zrakhr.api import create_app
from zrakhr.backfill import missing_ranges
from zrakhr.collectors.azo import STATIONS, TIMEZONE, AzoCollector, AzoStation

SPLIT = [s for s in STATIONS if s.city == "Split"]
SPLIT_SERIES = sum(len(s.pollutants) for s in SPLIT)


def day_values(first: date, last: date) -> list[dict[str, Any]]:
    """Satne vrijednosti kao s portala: vrijeme je kraj sata, od 01:00 prvog do 00:00 nakon zadnjeg dana."""
    start = datetime(first.year, first.month, first.day, tzinfo=TIMEZONE)
    hours = ((last - first).days + 1) * 24
    return [{"vrijednost": 10.0, "vrijeme": int((start + timedelta(hours=h + 1)).timestamp() * 1000)}
            for h in range(hours)]


@pytest.fixture
def portal(monkeypatch: pytest.MonkeyPatch) -> list[tuple[int, int, date, date]]:
    """Lažni portal: bilježi upite (postaja, tvar, od, do) i vraća 24 vrijednosti po danu."""
    asked: list[tuple[int, int, date, date]] = []

    def fetch_series(self: AzoCollector, station: AzoStation, pollutant: int, start: date, end: date) -> Any:
        asked.append((station.id, pollutant, start, end))
        return day_values(start, end)

    monkeypatch.setattr(AzoCollector, "fetch_series", fetch_series)
    return asked


def args(tmp_path: Path, *extra: str) -> list[str]:
    return ["backfill", "--city", "Split", "--raw-dir", str(tmp_path / "raw"), "--db", str(tmp_path / "zrakhr.db"),
            *extra]


def test_backfill_of_a_month_stores_every_hour_once(
    tmp_path: Path, portal: list[Any], capsys: pytest.CaptureFixture[str]
) -> None:
    """Mjesec za Split: svaki niz jednim upitom; ponovljeni dohvat ništa ne traži ni ne sprema."""
    assert main(args(tmp_path, "--from", "2026-11-01", "--to", "2026-11-30")) == 0
    assert len(portal) == SPLIT_SERIES
    assert {(start, end) for *_, start, end in portal} == {(date(2026, 11, 1), date(2026, 11, 30))}

    portal.clear()
    assert main(args(tmp_path, "--from", "2026-11-01", "--to", "2026-11-30")) == 0

    first, second = [line for line in capsys.readouterr().out.splitlines() if line.startswith("azo ")]
    assert first.endswith(f"novih u bazi {SPLIT_SERIES * 30 * 24}")
    assert second.endswith("dohvaćeni dani 0, zapisi 0, odbačene vrijednosti 0, novih u bazi 0")
    assert portal == []
    with sqlite3.connect(tmp_path / "zrakhr.db") as conn:
        assert conn.execute("SELECT count(*) FROM measurements").fetchone()[0] == SPLIT_SERIES * 30 * 24


def test_only_incomplete_days_are_fetched(tmp_path: Path, portal: list[Any]) -> None:
    """Spremljeni 10. do 12. studenoga se preskaču, pa se za studeni traže dva raspona."""
    main(args(tmp_path, "--from", "2026-11-10", "--to", "2026-11-12"))
    portal.clear()

    main(args(tmp_path, "--from", "2026-11-08", "--to", "2026-11-14"))

    assert {(start, end) for *_, start, end in portal} == {
        (date(2026, 11, 8), date(2026, 11, 9)), (date(2026, 11, 13), date(2026, 11, 14))}


def test_day_with_a_missing_hour_counts_as_incomplete(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "zrakhr.db")) as conn:
        station = SPLIT[0]
        db.save_station(conn, "azo", str(station.id), station.name, city="Split")
        values = day_values(date(2026, 11, 1), date(2026, 11, 2))[:-1]  # bez 00:00 nakon 2.11.
        db.insert_measurements(conn, [{"source": "azo", "location": str(station.id), "metric": "pm10",
                                       "timestamp": datetime.fromtimestamp(v["vrijeme"] / 1000, TIMEZONE).isoformat(),
                                       "value": 1.0, "unit": "μg/m³"} for v in values])

        assert missing_ranges(conn, station, 5, date(2026, 11, 1), date(2026, 11, 3)) == [
            (date(2026, 11, 2), date(2026, 11, 3))]


def test_wrong_dates_are_rejected(tmp_path: Path) -> None:
    assert main(args(tmp_path, "--from", "2026-11-10", "--to", "2026-11-01")) == 2
    assert main(args(tmp_path, "--from", "2999-01-01")) == 2


def wait_for(client: TestClient, job_id: str) -> dict[str, Any]:
    for _ in range(200):
        job: dict[str, Any] = client.get(f"/backfill/{job_id}").json()
        if job["status"] in ("done", "failed"):
            return job
        time.sleep(0.02)
    raise AssertionError("posao nije završio")


def test_backfill_job_through_the_api(tmp_path: Path, portal: list[Any]) -> None:
    client = TestClient(create_app(tmp_path / "zrakhr.db", tmp_path / "raw"))

    response = client.post("/backfill", json={"city": "Split", "from": "2026-11-01", "to": "2026-11-30"})

    assert response.status_code == 202
    assert response.json()["status"] == "queued" and response.json()["to"] == "2026-11-30"
    job = wait_for(client, response.json()["id"])
    assert job["status"] == "done"
    assert (job["result"]["series"], job["result"]["stored"]) == (SPLIT_SERIES, SPLIT_SERIES * 30 * 24)
    assert len(list((tmp_path / "raw").iterdir())) == 1
    assert job["result"]["raw_path"] is None  # putanja na poslužitelju se ne pokazuje
    with sqlite3.connect(tmp_path / "zrakhr.db") as conn:
        assert conn.execute("SELECT source, status FROM collection_runs").fetchall() == [("azo", "ok")]

    # Završen posao ne priječi sljedeći
    again = client.post("/backfill", json={"city": "Split", "from": "2026-11-01", "to": "2026-11-30"})
    assert again.status_code == 202
    assert wait_for(client, again.json()["id"])["status"] == "done"


def test_only_one_backfill_at_a_time(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Dok jedan posao čeka ili radi, novi se odbija, pa red i upiti prema portalu ne rastu bez granice."""
    app = create_app(tmp_path / "zrakhr.db")
    monkeypatch.setattr(app.state.backfill_executor, "submit", lambda *_: None)  # posao ostaje u redu
    client = TestClient(app)
    body = {"city": "Split", "from": "2026-11-01", "to": "2026-11-30"}

    first = client.post("/backfill", json=body)
    second = client.post("/backfill", json=body)

    assert first.status_code == 202
    assert second.status_code == 409
    assert first.json()["id"] in second.json()["detail"]


@pytest.mark.parametrize(("origin", "allowed"), [
    ("https://matej2405.github.io", True),
    ("http://localhost:5173", True),
    ("https://primjer.com", False),
])
def test_only_the_dashboard_may_start_a_backfill_from_a_browser(tmp_path: Path, origin: str, allowed: bool) -> None:
    """Druga stranica otvorena u pregledniku ne smije pokrenuti dohvat; dashboard smije poslati i token."""
    preflight = TestClient(create_app(tmp_path / "zrakhr.db")).options("/backfill", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type, Authorization"})

    assert preflight.status_code == (200 if allowed else 400)
    assert preflight.headers.get("access-control-allow-origin") == (origin if allowed else None)


def test_backfill_needs_the_token_when_one_is_set(tmp_path: Path) -> None:
    """Na javnom poslužitelju posao pokreće samo tko zna token; nepoznat grad (404) znači da je token prošao."""
    client = TestClient(create_app(tmp_path / "zrakhr.db", backfill_token="tajna"))
    body = {"city": "Pula", "from": "2026-11-01"}

    assert client.post("/backfill", json=body).status_code == 401
    assert client.post("/backfill", json=body, headers={"Authorization": "Bearer kriva"}).status_code == 401
    assert client.post("/backfill", json=body, headers={"Authorization": "Bearer tajna"}).status_code == 404


@pytest.mark.parametrize("body", [
    {"city": "Split", "from": "2026-11-10", "to": "2026-11-01"},
    {"city": "Split", "from": "2026-01-01", "to": "2026-06-30"},
    {"city": "Split", "from": "2026-11-01", "source": "dhmz"},
])
def test_wrong_backfill_requests_are_rejected(tmp_path: Path, body: dict[str, str]) -> None:
    """Obrnut raspon, više od 92 dana i izvor bez povijesti."""
    assert TestClient(create_app(tmp_path / "zrakhr.db")).post("/backfill", json=body).status_code == 422


def test_unknown_city_and_job(tmp_path: Path) -> None:
    client = TestClient(create_app(tmp_path / "zrakhr.db"))

    assert client.post("/backfill", json={"city": "Pula", "from": "2026-11-01"}).status_code == 404
    assert client.get("/backfill/nema").status_code == 404
