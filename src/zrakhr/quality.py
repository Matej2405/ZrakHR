"""Kvaliteta spremljenih mjerenja: sati bez mjerenja i sumnjive vrijednosti po postaji.

Kolektori vrijednosti izvan fizičkog raspona odbacuju već pri prikupljanju, pa su sumnjive
vrijednosti u bazi uglavnom nagli skokovi: vrijednost se ocjenjuje z-vrijednošću prema prethodna
24 sata iste postaje i metrike. Raspon se ipak provjerava i ovdje, za podatke spremljene prije
nego što je provjera postojala.
"""

import sqlite3
import statistics
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from zrakhr import db
from zrakhr.collectors.azo import POLLUTANTS
from zrakhr.collectors.dhmz import METRICS, STATION_PRESSURE, Metric

HOUR = timedelta(hours=1)

# Prethodna 24 sata su usporedba; z-vrijednost se računa tek uz barem 18 vrijednosti u njima, jer bi
# kraća povijest (npr. samo noć) dnevni porast ozona ili čestica proglasila sumnjivim
WINDOW = timedelta(hours=24)
MIN_WINDOW_VALUES = 18
Z_LIMIT = 4.0

# Fizički raspon po metrici, isti kao u kolektorima
LIMITS: dict[str, Metric] = {m.name: m for m in (*METRICS.values(), STATION_PRESSURE, *POLLUTANTS.values())}

# Najmanje raspršenje za z-vrijednost je 1 % raspona metrike: inače bi postaja s gotovo stalnom
# vrijednošću (npr. 3,0 °C cijelu noć) imala sumnjiv i skok od pola stupnja
MIN_STD_SHARE = 0.01


@dataclass
class Flag:
    """Sumnjiva vrijednost i razlog."""

    metric: str
    observed_at: str
    value: float
    reason: str


@dataclass
class StationQuality:
    """Kvaliteta mjerenja jedne postaje u razdoblju."""

    station_id: int
    source: str
    name: str
    city: str | None
    hours: int
    """Puni sati u razdoblju."""
    present: int
    """Sati s barem jednim mjerenjem."""
    gaps: list[tuple[str, str]] = field(default_factory=list)
    """Praznine kao (od, do), do nije uključen."""
    flags: list[Flag] = field(default_factory=list)


def _flag(metric: str, observed_at: str, value: float, window: list[float]) -> Flag | None:
    """Razlog sumnje u vrijednost ili None; window su vrijednosti iz prethodna 24 sata."""
    limits = LIMITS.get(metric)
    if limits is None:
        return None  # npr. smjer vjetra: kružna veličina, z-vrijednost za nju nema smisla
    if not limits.low <= value <= limits.high:
        return Flag(metric, observed_at, value, f"izvan raspona od {limits.low:g} do {limits.high:g} {limits.unit}")
    if len(window) < MIN_WINDOW_VALUES:
        return None
    std = max(statistics.pstdev(window), (limits.high - limits.low) * MIN_STD_SHARE)
    z = (value - statistics.fmean(window)) / std
    if abs(z) > Z_LIMIT:
        return Flag(metric, observed_at, value, f"z = {z:.1f} prema prethodna 24 sata")
    return None


def _gaps(present: set[datetime], start: datetime, end: datetime) -> list[tuple[str, str]]:
    """Uzastopni sati bez mjerenja u [start, end) kao (od, do)."""
    gaps: list[tuple[str, str]] = []
    gap_start = None
    hour = start
    while hour < end:
        if hour in present:
            if gap_start is not None:
                gaps.append((db.utc(gap_start), db.utc(hour)))
                gap_start = None
        elif gap_start is None:
            gap_start = hour
        hour += HOUR
    if gap_start is not None:
        gaps.append((db.utc(gap_start), db.utc(end)))
    return gaps


def quality_report(conn: sqlite3.Connection, start: datetime, end: datetime,
                   source: str | None = None) -> list[StationQuality]:
    """Kvaliteta mjerenja svih postaja (ili postaja jednog izvora) u [start, end), po izvoru i nazivu.

    start i end se zaokružuju na puni sat. Postaja bez ijednog mjerenja u razdoblju ima jednu
    prazninu preko cijelog razdoblja.
    """
    start = start.replace(minute=0, second=0, microsecond=0)
    end = end.replace(minute=0, second=0, microsecond=0)
    measurement_sources = [name for name, kind in db.SOURCES.items() if kind == "measurement"]
    sources = [source] if source else measurement_sources
    marks = ", ".join("?" for _ in sources)
    stations = conn.execute(
        f"SELECT id, source, name, city FROM stations WHERE source IN ({marks}) ORDER BY source, name", sources
    ).fetchall()

    rows = conn.execute(
        f"SELECT m.station_id, m.metric, m.observed_at, m.value FROM measurements AS m"
        f" JOIN stations AS s ON s.id = m.station_id"
        f" WHERE s.source IN ({marks}) AND m.observed_at >= ? AND m.observed_at < ?"
        f" ORDER BY m.station_id, m.metric, m.observed_at",
        (*sources, db.utc(start - WINDOW), db.utc(end)),
    )
    present: dict[int, set[datetime]] = defaultdict(set)
    flags: dict[int, list[Flag]] = defaultdict(list)
    window: deque[tuple[datetime, float]] = deque()
    current: tuple[int, str] | None = None
    for station_id, metric, observed_at, value in rows:
        if (station_id, metric) != current:
            current, window = (station_id, metric), deque()
        moment = datetime.fromisoformat(observed_at)
        while window and window[0][0] < moment - WINDOW:
            window.popleft()
        if moment >= start:
            present[station_id].add(moment.replace(minute=0, second=0))
            flag = _flag(metric, observed_at, value, [v for _, v in window])
            if flag is not None:
                flags[station_id].append(flag)
        # I sumnjiva vrijednost ulazi u usporedbu: kad razina stvarno ostane viša (epizoda
        # onečišćenja), sljedeći sati se njoj prilagode umjesto da svi budu sumnjivi
        window.append((moment, value))

    hours = int((end - start) / HOUR)
    report = []
    for station_id, source_name, name, city in stations:
        hours_present = {h for h in present[station_id] if start <= h < end}
        report.append(StationQuality(station_id, source_name, name, city, hours, len(hours_present),
                                     _gaps(hours_present, start, end), flags[station_id]))
    return report
