"""Testovi pridruživanja postaja gradovima i AZO-ovih postaja DHMZ-ovim, bez mreže."""

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from zrakhr import db
from zrakhr.__main__ import main
from zrakhr.collectors import DhmzCollector
from zrakhr.matching import Match, distance_km, match_stations


def test_distance_of_one_degree_of_latitude() -> None:
    """Jedan stupanj geografske širine je oko 111,2 km, a udaljenost ne ovisi o smjeru."""
    assert distance_km(45.0, 16.0, 46.0, 16.0) == pytest.approx(111.195, abs=0.01)
    assert distance_km(45.8, 15.9, 43.5, 16.4) == pytest.approx(distance_km(43.5, 16.4, 45.8, 15.9))


@pytest.fixture
def conn(tmp_path: Path) -> sqlite3.Connection:
    """Baza sa stvarnim koordinatama: dvije zagrebačke DHMZ-ove postaje, jedna daleka i tri AZO-ove."""
    connection = db.connect(tmp_path / "zrakhr.db")
    db.save_station(connection, "dhmz", "Zagreb-Grič", lat=45.8144, lon=15.9719)
    db.save_station(connection, "dhmz", "Zagreb-Maksimir", lat=45.8217, lon=16.0342)
    db.save_station(connection, "dhmz", "Gospić", lat=44.5500, lon=15.3667)
    db.save_station(connection, "azo", "155", "ZAGREB-1", 45.800492, 15.974278, "Zagreb")
    db.save_station(connection, "azo", "156", "ZAGREB-2", 45.823717, 16.035825, "Zagreb")
    db.save_station(connection, "azo", "999", "DALEKA", 42.65, 18.09, "Dubrovnik")
    return connection


def test_each_azo_station_gets_the_nearest_dhmz_station(conn: sqlite3.Connection) -> None:
    """Par je najbliža DHMZ-ova postaja; bez ijedne unutar 10 km postaja ostaje bez para."""
    matches = {m.station: m for m in match_stations(conn)}

    assert matches["ZAGREB-1"].weather_station == "Zagreb-Grič"
    assert matches["ZAGREB-1"].km == pytest.approx(1.6, abs=0.1)
    assert matches["ZAGREB-2"].weather_station == "Zagreb-Maksimir"
    assert matches["DALEKA"] == Match("DALEKA", "Dubrovnik", None, None)
    pairs = dict(conn.execute(
        "SELECT s.name, w.name FROM stations AS s LEFT JOIN stations AS w ON w.id = s.weather_station_id"
        " WHERE s.source = 'azo'"))
    assert pairs == {"ZAGREB-1": "Zagreb-Grič", "ZAGREB-2": "Zagreb-Maksimir", "DALEKA": None}


def test_dhmz_stations_get_a_city_only_within_its_radius(conn: sqlite3.Connection) -> None:
    match_stations(conn)

    cities = dict(conn.execute("SELECT name, city FROM stations WHERE source = 'dhmz'"))

    assert cities == {"Zagreb-Grič": "Zagreb", "Zagreb-Maksimir": "Zagreb", "Gospić": None}


def test_stations_command_shows_the_pair_and_distance(
    conn: sqlite3.Connection, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    match_stations(conn)
    conn.close()

    assert main(["stations", "--source", "azo", "--db", str(tmp_path / "zrakhr.db")]) == 0

    out = capsys.readouterr().out
    assert "Zagreb-Grič (1.6 km)" in out and "Zagreb-Maksimir (0.3 km)" in out


def test_version_1_database_gets_the_new_column(tmp_path: Path) -> None:
    """Baza stvorena prije #11 dobiva stupac weather_station_id, a postojeće postaje ostaju."""
    path = tmp_path / "stara.db"
    with closing(sqlite3.connect(path)) as old:
        old.executescript("""
            CREATE TABLE sources (name TEXT PRIMARY KEY, kind TEXT NOT NULL);
            CREATE TABLE stations (id INTEGER PRIMARY KEY, source TEXT NOT NULL REFERENCES sources (name),
                external_id TEXT NOT NULL, name TEXT NOT NULL, lat REAL, lon REAL, city TEXT,
                UNIQUE (source, external_id));
            INSERT INTO sources VALUES ('azo', 'measurement');
            INSERT INTO stations (source, external_id, name) VALUES ('azo', '155', 'ZAGREB-1');
            PRAGMA user_version = 1;
        """)

    with closing(db.connect(path)) as conn:
        columns = [row[1] for row in conn.execute("PRAGMA table_info(stations)")]
        assert "weather_station_id" in columns
        assert [tuple(row) for row in conn.execute("SELECT name FROM stations")] == [("ZAGREB-1",)]
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 2


def test_without_dhmz_stations_nothing_changes(tmp_path: Path) -> None:
    """Svježa baza s AZO-ovim postajama (npr. u Actionsu) nema s čim spajati, pa nema ni upozorenja."""
    with closing(db.connect(tmp_path / "zrakhr.db")) as conn:
        db.save_station(conn, "azo", "155", "ZAGREB-1", 45.800492, 15.974278, "Zagreb")

        assert match_stations(conn) == []


def hourly(location: str, hours: range) -> list[dict[str, object]]:
    return [{"source": "dhmz", "location": location, "metric": "temperature_2m", "value": 5.0, "unit": "°C",
             "timestamp": f"2026-12-{1 + h // 24:02d}T{h % 24:02d}:00:00+00:00"} for h in hours]


def test_station_reporting_every_hour_wins_over_a_nearer_one(conn: sqlite3.Connection) -> None:
    """Grič je bliži ZAGREB-1, ali javlja samo svaki treći sat, pa par postaje Maksimir (5 km)."""
    db.insert_measurements(conn, hourly("Zagreb-Maksimir", range(48)) + hourly("Zagreb-Grič", range(0, 48, 3)))

    matches = {m.station: m.weather_station for m in match_stations(conn)}

    assert matches["ZAGREB-1"] == "Zagreb-Maksimir"
    assert matches["ZAGREB-2"] == "Zagreb-Maksimir"


def test_without_a_day_of_history_the_nearest_station_is_used(conn: sqlite3.Connection) -> None:
    db.insert_measurements(conn, hourly("Zagreb-Maksimir", range(5)) + hourly("Zagreb-Grič", range(0, 5, 3)))

    assert {m.station: m.weather_station for m in match_stations(conn)}["ZAGREB-1"] == "Zagreb-Grič"


def test_split_marjan_alias_is_the_same_station() -> None:
    """DHMZ u nekim satima Split-Marjan naziva Split-Marjan-Marjan; to je ista postaja."""
    xml = ("<Hrvatska><DatumTermin><Datum>13.12.2026</Datum><Termin>2</Termin></DatumTermin>"
           "<Grad autom=\"0\"><GradIme>Split-Marjan-Marjan</GradIme><Lat>43.508</Lat><Lon>16.426</Lon>"
           "<Podatci><Temp> 9.0</Temp></Podatci></Grad></Hrvatska>").encode()

    snapshot = DhmzCollector().parse(xml)

    assert {r["location"] for r in snapshot.records} == {"Split-Marjan"}
    assert set(snapshot.coordinates) == {"Split-Marjan"}
