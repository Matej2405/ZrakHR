"""Dohvat AZO-ove povijesti za jedan grad i razdoblje, samo za dane koji u bazi nisu potpuni.

DHMZ objavljuje samo tekući sat, pa povijest postoji samo za AZO. Dan je potpun kad za postaju i
tvar u bazi ima svih 24 satnih vrijednosti; ostali dani se dohvaćaju u što manje upita, a
ponovljeni upis istog sata ionako se preskače (INSERT OR IGNORE). Sirovi odgovor sprema se kao kod
``zrakhr collect --source azo``, pa ga ``zrakhr import`` može ponovno učitati.
"""

import json
import logging
import sqlite3
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

from zrakhr import archive, db, matching
from zrakhr.collectors.azo import POLLUTANTS, STATIONS, TIMEZONE, AzoCollector, AzoStation, series_key

logger = logging.getLogger(__name__)

HOURS_PER_DAY = 24


@dataclass
class BackfillResult:
    """Ishod dohvata unatrag; nizovi su oznake postaja/tvar kao u sirovom odgovoru (npr. 155/5)."""

    city: str
    start: date
    end: date
    series: int = 0
    """Nizovi grada (postaja × tvar)."""
    complete: int = 0
    """Nizovi kojima su svi dani već bili u bazi, pa se nisu dohvaćali."""
    days: int = 0
    """Dohvaćeni dani, zbrojeno po nizovima."""
    records: int = 0
    rejected: int = 0
    stored: int = 0
    """Novi zapisi u bazi."""
    failed: list[str] = field(default_factory=list)
    raw_path: str | None = None


def stored_hours_per_day(conn: sqlite3.Connection, station: AzoStation, pollutant: int, start: date,
                         end: date) -> Counter[date]:
    """Broj spremljenih sati po lokalnom danu.

    Vrijednost nosi kraj satnog intervala, pa sat u 00:00 pripada prethodnom danu (kao na portalu).
    """
    first = datetime(start.year, start.month, start.day, tzinfo=TIMEZONE)
    last = datetime(end.year, end.month, end.day, tzinfo=TIMEZONE) + timedelta(days=1)
    rows = conn.execute(
        "SELECT m.observed_at FROM measurements AS m JOIN stations AS s ON s.id = m.station_id"
        " WHERE s.source = 'azo' AND s.external_id = ? AND m.metric = ? AND m.observed_at > ? AND m.observed_at <= ?",
        (str(station.id), POLLUTANTS[pollutant].name, db.utc(first), db.utc(last)))
    counts: Counter[date] = Counter()
    for (observed_at,) in rows:
        local = datetime.fromisoformat(observed_at.replace("Z", "+00:00")).astimezone(TIMEZONE)
        counts[(local - timedelta(hours=1)).date()] += 1
    return counts


def missing_ranges(conn: sqlite3.Connection, station: AzoStation, pollutant: int, start: date,
                   end: date) -> list[tuple[date, date]]:
    """Uzastopni dani od start do end (oba uključena) bez svih 24 sata u bazi, kao (od, do)."""
    counts = stored_hours_per_day(conn, station, pollutant, start, end)
    ranges: list[tuple[date, date]] = []
    day = start
    while day <= end:
        if counts[day] < HOURS_PER_DAY:
            if ranges and ranges[-1][1] == day - timedelta(days=1):
                ranges[-1] = (ranges[-1][0], day)
            else:
                ranges.append((day, day))
        day += timedelta(days=1)
    return ranges


def run_backfill(conn: sqlite3.Connection, city: str, start: date, end: date, raw_dir: Path,
                 collector: AzoCollector | None = None) -> BackfillResult:
    """Dohvaća nepotpune dane AZO-ovih postaja grada, sprema ih i bilježi kao pokretanje izvora azo.

    Niz koji ni nakon ponavljanja ne uspije bilježi se u failed, a ostali se spremaju.
    """
    collector = collector or AzoCollector()
    result = BackfillResult(city, start, end)
    series: dict[str, list[dict[str, object]]] = {}
    run = db.start_run(conn, collector.source)
    for station in (s for s in STATIONS if s.city == city):
        for pollutant in station.pollutants:
            result.series += 1
            ranges = missing_ranges(conn, station, pollutant, start, end)
            if not ranges:
                result.complete += 1
                continue
            key = series_key(station, pollutant)
            try:
                series[key] = [value for first, last in ranges
                               for value in collector.fetch_series(station, pollutant, first, last)]
            except requests.RequestException:
                result.failed.append(key)  # greška je već zapisana u log
                continue
            result.days += sum((last - first).days + 1 for first, last in ranges)

    if series:
        raw_dir.mkdir(parents=True, exist_ok=True)
        now = datetime.now(timezone.utc)
        path = raw_dir / f"{collector.source}_{now.strftime('%Y%m%dT%H%M%SZ')}.json"
        raw = {"from": start.isoformat(), "to": end.isoformat(), "series": series}
        path.write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")
        result.raw_path = str(path)
    try:
        snapshot = collector.parse(series)
    except (KeyError, TypeError, ValueError) as exc:
        logger.error("azo: odgovor nije moguće obraditi (%r); spremljen je u %s", exc, result.raw_path)
        db.finish_run(conn, run, ok=False, message=f"neobradiv odgovor: {exc!r}")
        raise
    result.records, result.rejected = len(snapshot.records), len(snapshot.rejected)
    result.stored = archive.store_azo(conn, snapshot)
    matching.match_stations(conn)
    db.finish_run(conn, run, ok=not result.failed, records=result.stored, rejected=result.rejected,
                  message=f"nedohvaćeni nizovi: {', '.join(result.failed)}" if result.failed else None)
    return result
