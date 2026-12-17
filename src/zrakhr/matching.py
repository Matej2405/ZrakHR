"""Pridruživanje postaja gradovima i AZO-ovih postaja najbližim DHMZ-ovim postajama.

Kvaliteta zraka i vrijeme mjere se na različitim postajama, pa se svakoj AZO-ovoj postaji
pridružuje najbliža DHMZ-ova (stations.weather_station_id), a DHMZ-ove postaje u gradu dobivaju
grad (stations.city). AZO-ove postaje grad već imaju iz popisa u collectors/azo.py.
"""

import logging
import math
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta

from zrakhr.cities import CITIES

logger = logging.getLogger(__name__)

# Postaja pripada gradu unutar ovog polumjera od središta; isti je i na karti (CITY_RADIUS_M)
CITY_RADIUS_KM = 10.0

# Najveća udaljenost AZO-ove do DHMZ-ove postaje; dalje vrijeme više ne opisuje isto mjesto
MAX_MATCH_KM = 15.0

# Dio DHMZ-ovih postaja javlja se samo u klimatološkim terminima (npr. Bilje u oko 11 % sati), a
# mjerenja zraka su satna, pa se bira najbliža postaja koja je u zadnjih 14 dana javila barem 90 %
# sati. Bez barem dana povijesti (svježa baza) ili bez takve postaje bira se najbliža.
MIN_COVERAGE = 0.9
COVERAGE_WINDOW = timedelta(days=14)

EARTH_RADIUS_KM = 6371.0088


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Udaljenost dviju točaka po površini Zemlje (haversine), u kilometrima."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlambda = math.radians(lon2 - lon1)
    h = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


def hourly_coverage(conn: sqlite3.Connection) -> dict[int, float]:
    """Udio sati s mjerenjima po DHMZ-ovoj postaji u zadnjih 14 dana povijesti u bazi.

    Prazno ako baza ima manje od dana DHMZ-ove povijesti, jer tada udio ništa ne govori.
    """
    first, last = conn.execute(
        "SELECT min(m.observed_at), max(m.observed_at) FROM measurements AS m"
        " JOIN stations AS s ON s.id = m.station_id WHERE s.source = 'dhmz'").fetchone()
    if last is None:
        return {}
    # Python 3.10 ne čita oznaku Z u fromisoformat
    end = datetime.fromisoformat(last.replace("Z", "+00:00")) + timedelta(hours=1)
    start = max(datetime.fromisoformat(first.replace("Z", "+00:00")), end - COVERAGE_WINDOW)
    hours = (end - start) / timedelta(hours=1)
    if hours < 24:
        return {}
    rows = conn.execute(
        "SELECT m.station_id, count(DISTINCT substr(m.observed_at, 1, 13)) FROM measurements AS m"
        " JOIN stations AS s ON s.id = m.station_id WHERE s.source = 'dhmz' AND m.observed_at >= ?"
        " GROUP BY m.station_id", (start.strftime("%Y-%m-%dT%H:%M:%SZ"),))
    return {station_id: count / hours for station_id, count in rows}


@dataclass
class Match:
    """AZO-ova postaja i njezina DHMZ-ova postaja; weather_station je None ako nijedna nije blizu."""

    station: str
    city: str | None
    weather_station: str | None
    km: float | None


def match_stations(conn: sqlite3.Connection) -> list[Match]:
    """Upisuje gradove DHMZ-ovih postaja i AZO-ove parove u bazu; vraća parove po AZO-ovoj postaji.

    Računa se iznova iz svih postaja koje je baza ikad vidjela i njihove satne pokrivenosti
    (MIN_COVERAGE), pa je par pouzdan tek u bazi s poviješću (prikupljanje ili zrakhr import), ne u
    svježoj bazi nakon jednog dohvata. Bez ijedne DHMZ-ove postaje ništa se ne mijenja.
    """
    dhmz = conn.execute(
        "SELECT id, name, lat, lon FROM stations WHERE source = 'dhmz' AND lat IS NOT NULL AND lon IS NOT NULL"
    ).fetchall()
    if not dhmz:
        return []

    for station_id, _, lat, lon in dhmz:
        near = [(distance_km(lat, lon, c.latitude, c.longitude), c.name) for c in CITIES.values()]
        km, city = min(near)
        conn.execute("UPDATE stations SET city = ? WHERE id = ?", (city if km <= CITY_RADIUS_KM else None, station_id))

    coverage = hourly_coverage(conn)
    matches: list[Match] = []
    azo = conn.execute(
        "SELECT id, name, city, lat, lon FROM stations WHERE source = 'azo' AND lat IS NOT NULL AND lon IS NOT NULL"
        " ORDER BY city, name"
    ).fetchall()
    for station_id, name, city, lat, lon in azo:
        near = sorted((distance_km(lat, lon, w_lat, w_lon), w_id, w_name) for w_id, w_name, w_lat, w_lon in dhmz)
        near = [item for item in near if item[0] <= MAX_MATCH_KM]
        hourly = [item for item in near if coverage.get(item[1], 0) >= MIN_COVERAGE]
        nearest = (hourly or near or [None])[0]
        if nearest is None:
            logger.warning("%s: nema DHMZ-ove postaje unutar %g km", name, MAX_MATCH_KM)
            conn.execute("UPDATE stations SET weather_station_id = NULL WHERE id = ?", (station_id,))
            matches.append(Match(name, city, None, None))
            continue
        km, weather_id, weather_name = nearest
        conn.execute("UPDATE stations SET weather_station_id = ? WHERE id = ?", (weather_id, station_id))
        matches.append(Match(name, city, weather_name, km))
    conn.commit()
    return matches
