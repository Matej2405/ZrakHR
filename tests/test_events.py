"""Testovi /events (Server-Sent Events): događaj po završenom prikupljanju, nastavak i znak života."""

import asyncio
import json
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from zrakhr import db
from zrakhr.api import Cursor, event_stream, parse_event_id


def add_run(path: Path, source: str, seconds_ago: float, records: int, status: str = "ok") -> None:
    finished = datetime.now(timezone.utc) - timedelta(seconds=seconds_ago)
    with closing(db.connect(path)) as conn:
        conn.execute("INSERT INTO collection_runs (source, started_at, finished_at, status, records)"
                     " VALUES (?, ?, ?, ?, ?)", (source, db.utc(finished - timedelta(seconds=5)),
                                                 db.utc(finished), status, records))
        conn.commit()


def first_messages(path: Path, cursor: Cursor, count: int, heartbeat: float = 60.0) -> list[str]:
    """Prvih count poruka toka, uz kratko čekanje između provjera baze."""
    async def collect() -> list[str]:
        async def connected() -> bool:
            return False

        stream = event_stream(path, cursor, connected, poll=0.01, heartbeat=heartbeat)
        messages = [await anext(stream) for _ in range(count)]
        await stream.aclose()
        return messages

    return asyncio.run(asyncio.wait_for(collect(), timeout=5))


def test_finished_run_becomes_a_collection_event(tmp_path: Path) -> None:
    path = tmp_path / "zrakhr.db"
    add_run(path, "dhmz", seconds_ago=60, records=345)

    retry, event = first_messages(path, ("", 0), 2)

    assert retry == "retry: 5000\n\n"
    lines = event.strip().split("\n")
    assert lines[0].startswith("id: ") and lines[0].endswith("/1")
    assert lines[1] == "event: collection"
    data = json.loads(lines[2].removeprefix("data: "))
    assert (data["source"], data["status"], data["records"]) == ("dhmz", "ok", 345)


def test_reconnect_resumes_after_the_last_event_id(tmp_path: Path) -> None:
    """Preglednik šalje Last-Event-ID zadnjeg primljenog događaja i dobiva samo kasnija pokretanja."""
    path = tmp_path / "zrakhr.db"
    add_run(path, "dhmz", seconds_ago=120, records=1)
    add_run(path, "azo", seconds_ago=60, records=2)
    first = first_messages(path, ("", 0), 2)[1].split("\n")[0].removeprefix("id: ")

    _, event = first_messages(path, parse_event_id(first) or ("", 0), 2)

    assert json.loads(event.strip().split("\n")[2].removeprefix("data: "))["source"] == "azo"


def test_quiet_stream_sends_a_heartbeat(tmp_path: Path) -> None:
    path = tmp_path / "zrakhr.db"
    db.connect(path).close()

    assert first_messages(path, ("", 0), 2, heartbeat=0)[1] == ": veza je živa\n\n"


def test_run_finished_a_moment_ago_waits_for_the_next_check(tmp_path: Path) -> None:
    """Pokretanje završeno prije manje od 2 s još se ne šalje, pa se zatim šalje samo jednom."""
    path = tmp_path / "zrakhr.db"
    add_run(path, "dhmz", seconds_ago=0, records=1)

    assert first_messages(path, ("", 0), 2, heartbeat=0)[1] == ": veza je živa\n\n"


def test_event_id_parsing() -> None:
    assert parse_event_id("2026-12-14T21:00:05Z/123") == ("2026-12-14T21:00:05Z", 123)
    assert parse_event_id(None) is None
    assert parse_event_id("nesto") is None
    assert parse_event_id("2026-12-14T21:00:05Z/x") is None
