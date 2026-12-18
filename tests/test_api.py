"""Testovi REST API-ja (zrakhr.api) nad malom bazom, bez mreže."""

import csv
import io
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from zrakhr import db, matching
from zrakhr.api import create_app


def record(source: str, location: str, metric: str, timestamp: str, value: float, unit: str) -> Any:
    return {"source": source, "location": location, "metric": metric, "timestamp": timestamp,
            "value": value, "unit": unit}


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    """Zagreb: DHMZ Grič, AZO ZAGREB-1 (par Griču) i prognoza; Split: samo AZO SPLIT-2."""
    path = tmp_path / "zrakhr.db"
    with closing(db.connect(path)) as conn:
        db.save_station(conn, "dhmz", "Zagreb-Grič", lat=45.8144, lon=15.9719)
        db.save_station(conn, "azo", "155", "ZAGREB-1", 45.800492, 15.974278, "Zagreb")
        db.save_station(conn, "azo", "304", "SPLIT-2", 43.518333, 16.442222, "Split")
        db.insert_measurements(conn, [
            record("azo", "155", "pm10", f"2026-12-01T{h:02d}:00:00+00:00", 20.0 + h, "μg/m³") for h in range(5)
        ] + [
            record("dhmz", "Zagreb-Grič", "temperature_2m", "2026-12-01T02:00:00+00:00", 3.5, "°C"),
            record("azo", "304", "pm10", "2026-12-01T02:00:00+00:00", 12.0, "μg/m³"),
        ])
        db.save_station(conn, "open-meteo-air-quality", "Zagreb", "Zagreb", 45.815, 15.9819, "Zagreb")
        for issued, value in (("2026-12-01T00:00:00+00:00", 30.0), ("2026-12-01T06:00:00+00:00", 31.0)):
            db.insert_forecasts(conn, [
                record("open-meteo-air-quality", "Zagreb", "pm10", "2026-12-01T07:00:00+00:00", value, "μg/m³"),
                record("open-meteo-air-quality", "Zagreb", "pm2_5", "2026-12-01T07:00:00+00:00", value / 2, "μg/m³"),
            ], datetime.fromisoformat(issued))
        matching.match_stations(conn)
    return TestClient(create_app(path))


def station_id(client: TestClient, name: str) -> int:
    return next(s["id"] for s in client.get("/stations").json() if s["name"] == name)


def test_stations_have_city_and_weather_pair(client: TestClient) -> None:
    azo = client.get("/stations", params={"source": "azo", "city": "Zagreb"}).json()

    assert [s["name"] for s in azo] == ["ZAGREB-1"]
    assert azo[0]["weather_station_id"] == station_id(client, "Zagreb-Grič")


def test_cities_list_project_cities(client: TestClient) -> None:
    names = [c["name"] for c in client.get("/cities").json()]

    assert names == ["Zagreb", "Rijeka", "Split", "Osijek", "Slavonski Brod"]


def test_measurements_of_a_station_are_paged_in_time_order(client: TestClient) -> None:
    params = {"station": station_id(client, "ZAGREB-1"), "metric": "pm10",
              "from": "2026-12-01T00:00:00Z", "to": "2026-12-01T05:00:00Z", "limit": 2, "offset": 2}

    page = client.get("/measurements", params=params).json()

    assert page["total"] == 5
    assert [(m["observed_at"], m["value"]) for m in page["items"]] == [
        ("2026-12-01T02:00:00Z", 22.0), ("2026-12-01T03:00:00Z", 23.0)]


def test_city_measurements_combine_weather_and_air_quality(client: TestClient) -> None:
    """Grad obuhvaća AZO-ove i DHMZ-ove postaje grada, ali ne i drugih gradova; to nije uključen."""
    params = {"city": "Zagreb", "from": "2026-12-01T02:00:00Z", "to": "2026-12-01T03:00:00Z"}

    items = client.get("/measurements", params=params).json()["items"]

    assert sorted(m["metric"] for m in items) == ["pm10", "temperature_2m"]


@pytest.mark.parametrize("params", [
    {},
    {"station": 1, "city": "Zagreb"},
    {"city": "Zagreb", "from": "2026-12-02T00:00:00Z", "to": "2026-12-01T00:00:00Z"},
    {"city": "Zagreb", "from": "2026-12-01T00:00:00"},
])
def test_wrong_measurement_queries_are_rejected(client: TestClient, params: dict[str, Any]) -> None:
    """Treba točno jedno od station i city, from prije to i vremena sa zonom."""
    assert client.get("/measurements", params=params).status_code == 422


def test_quality_range_is_at_most_31_days(client: TestClient) -> None:
    """Izvještaj prolazi svaki sat raspona za svaku postaju, pa dulji raspon odbija prije računanja."""
    month = {"from": "2026-11-01T00:00:00Z", "to": "2026-12-02T00:00:00Z"}
    assert client.get("/quality", params=month).status_code == 200
    assert client.get("/quality", params={**month, "to": "2026-12-02T00:00:01Z"}).status_code == 422


def test_unknown_city_is_404(client: TestClient) -> None:
    assert client.get("/measurements", params={"city": "Pula"}).status_code == 404
    assert client.get("/forecasts", params={"city": "Pula"}).status_code == 404


def test_csv_export_has_header_and_station_names(client: TestClient) -> None:
    params = {"city": "Split", "from": "2026-12-01T00:00:00Z", "to": "2026-12-02T00:00:00Z"}

    response = client.get("/measurements.csv", params=params)

    assert response.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(response.text)))
    assert rows[0] == ["source", "station", "station_id", "metric", "observed_at", "value", "unit"]
    assert rows[1][:2] == ["azo", "SPLIT-2"] and rows[1][4:] == ["2026-12-01T02:00:00Z", "12.0", "μg/m³"]


def test_forecasts_default_to_the_latest_run(client: TestClient) -> None:
    latest = client.get("/forecasts", params={"city": "Zagreb", "metric": "pm10"}).json()
    older = client.get("/forecasts", params={"city": "Zagreb", "issued": "2026-12-01T00:00:00Z"}).json()

    assert latest["issue_time"] == "2026-12-01T06:00:00Z"
    assert [(f["valid_time"], f["lead_hours"], f["value"]) for f in latest["items"]] == [
        ("2026-12-01T07:00:00Z", 1, 31.0)]
    assert {f["metric"] for f in older["items"]} == {"pm10", "pm2_5"}


def test_forecasts_for_city_without_any_are_empty(client: TestClient) -> None:
    assert client.get("/forecasts", params={"city": "Split"}).json() == {
        "city": "Split", "issue_time": None, "items": []}


def test_search_ignores_case_and_diacritics(client: TestClient) -> None:
    found = client.get("/search", params={"q": "GRIC"}).json()
    split = client.get("/search", params={"q": "spl"}).json()

    assert [s["name"] for s in found["stations"]] == ["Zagreb-Grič"]
    assert [c["name"] for c in split["cities"]] == ["Split"]
    assert [s["name"] for s in split["stations"]] == ["SPLIT-2"]


def test_openapi_documents_every_endpoint(client: TestClient) -> None:
    paths = client.get("/openapi.json").json()["paths"]

    assert set(paths) >= {"/stations", "/cities", "/measurements", "/measurements.csv", "/forecasts", "/search",
                          "/health", "/quality", "/events"}
    assert client.get("/docs").status_code == 200


def test_default_range_is_the_last_day(tmp_path: Path) -> None:
    """Bez from i to vraćaju se mjerenja zadnja 24 sata."""
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    path = tmp_path / "zrakhr.db"
    with closing(db.connect(path)) as conn:
        db.save_station(conn, "azo", "155", "ZAGREB-1", city="Zagreb")
        db.insert_measurements(conn, [
            record("azo", "155", "pm10", (now - timedelta(hours=hours)).isoformat(), 10.0, "μg/m³")
            for hours in (1, 23, 25)
        ])

    page = TestClient(create_app(path)).get("/measurements", params={"city": "Zagreb"}).json()

    assert page["total"] == 2


def test_live_has_latest_values_of_every_station(client: TestClient, tmp_path: Path) -> None:
    """Karta: zadnja vrijednost po postaji i metrici i niz PM10 za oblačić, za sve postaje odjednom."""
    hour = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    with closing(db.connect(tmp_path / "zrakhr.db")) as conn:
        db.insert_measurements(conn, [
            record("azo", "155", "pm10", (hour - timedelta(hours=h)).isoformat(), 30.0 - h, "μg/m³") for h in (2, 1)
        ] + [record("dhmz", "Zagreb-Grič", "temperature_2m", hour.isoformat(), 4.0, "°C")])

    snapshot = client.get("/live").json()

    stations = {(s["source"], s["external_id"]): s for s in snapshot["stations"]}
    assert stations[("azo", "155")]["values"]["pm10"]["value"] == 29.0
    assert [value for _, value in stations[("azo", "155")]["trends"]["pm10"]] == [28.0, 29.0]
    assert stations[("dhmz", "Zagreb-Grič")]["values"]["temperature_2m"]["value"] == 4.0
    # SPLIT-2 ima samo mjerenje od 1. 12., starije od 24 sata
    assert ("azo", "304") not in stations
