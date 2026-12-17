"""Testovi /health: stanje prikupljanja po izvoru iz tablice collection_runs."""

from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from zrakhr import db
from zrakhr.api import create_app


NOW = datetime.now(timezone.utc)


def at(hours_ago: float) -> str:
    """Vrijeme prije toliko sati; uvijek od istog trenutka, da trajanja u testu budu točna."""
    return db.utc(NOW - timedelta(hours=hours_ago))


def test_health_shows_last_runs_and_success_rate(tmp_path: Path) -> None:
    """DHMZ: 3 uspješna, 1 neuspjelo i 1 prekinuto u 24 h te jedno starije; AZO upravo radi."""
    path = tmp_path / "zrakhr.db"
    runs = [
        ("dhmz", at(30), at(30), "failed", 0, "staro, izvan 24 h"),
        ("dhmz", at(5), at(4.99), "ok", 340, None),
        ("dhmz", at(4), at(3.99), "ok", 345, None),
        ("dhmz", at(3), at(2.99), "failed", 0, "HTTPError 503"),
        ("dhmz", at(2), None, "running", 0, None),  # srušilo se, nikad nije završilo
        ("dhmz", at(1), at(1), "ok", 12, None),
        ("azo", at(0.01), None, "running", 0, None),
    ]
    with closing(db.connect(path)) as conn:
        conn.executemany("INSERT INTO collection_runs (source, started_at, finished_at, status, records, message)"
                         " VALUES (?, ?, ?, ?, ?, ?)", runs)
        conn.commit()

    body = TestClient(create_app(path)).get("/health").json()
    sources: dict[str, Any] = {s["source"]: s for s in body["sources"]}

    dhmz = sources["dhmz"]
    assert (dhmz["runs_24h"], dhmz["failed_24h"], dhmz["success_rate_24h"]) == (5, 2, 0.6)
    assert dhmz["last_run"]["records"] == 12 and dhmz["last_run"]["duration_s"] == 0
    assert dhmz["last_success"] == dhmz["last_run"]
    azo = sources["azo"]
    assert azo["last_run"]["status"] == "running" and azo["last_run"]["duration_s"] is None
    assert (azo["runs_24h"], azo["success_rate_24h"], azo["last_success"]) == (0, None, None)
    assert set(sources) == set(db.SOURCES)


def test_health_on_empty_database_has_every_source_without_runs(tmp_path: Path) -> None:
    body = TestClient(create_app(tmp_path / "zrakhr.db")).get("/health").json()

    assert [s["last_run"] for s in body["sources"]] == [None] * len(db.SOURCES)
