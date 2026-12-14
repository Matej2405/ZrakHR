"""Pridruživanje postaja gradovima i AZO-ovih postaja najbližim DHMZ-ovim postajama.

Kvaliteta zraka i vrijeme mjere se na različitim postajama, pa se svakoj AZO-ovoj postaji
pridružuje najbliža DHMZ-ova (stations.weather_station_id), a DHMZ-ove postaje u gradu dobivaju
grad (stations.city). AZO-ove postaje grad već imaju iz popisa u collectors/azo.py.
"""

import logging
import math
import sqlite3
from dataclasses import dataclass

from zrakhr.cities import CITIES

logger = logging.getLogger(__name__)

# Postaja pripada gradu unutar ovog polumjera od središta; isti je i na karti (CITY_RADIUS_M)
CITY_RADIUS_KM = 10.0

# Najveća udaljenost AZO-ove do DHMZ-ove postaje; dalje vrijeme više ne opisuje isto mjesto
MAX_MATCH_KM = 10.0

EARTH_RADIUS_KM = 6371.0088


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Udaljenost dviju točaka po površini Zemlje (haversine), u kilometrima."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlambda = math.radians(lon2 - lon1)
    h = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


@dataclass
class Match:
    """AZO-ova postaja i njezina DHMZ-ova postaja; weather_station je None ako nijedna nije blizu."""

    station: str
    city: str | None
    weather_station: str | None
    km: float | None


def match_stations(conn: sqlite3.Connection) -> list[Match]:
    """Upisuje gradove DHMZ-ovih postaja i AZO-ove parove u bazu; vraća parove po AZO-ovoj postaji.

    Računa se iznova iz svih postaja koje je baza ikad vidjela. DHMZ-ov feed na početku sata ima
    samo dio postaja, pa je par pouzdan tek u bazi s poviješću (prikupljanje ili zrakhr import),
    ne u svježoj bazi nakon jednog dohvata. Bez ijedne DHMZ-ove postaje ništa se ne mijenja.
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

    matches: list[Match] = []
    azo = conn.execute(
        "SELECT id, name, city, lat, lon FROM stations WHERE source = 'azo' AND lat IS NOT NULL AND lon IS NOT NULL"
        " ORDER BY city, name"
    ).fetchall()
    for station_id, name, city, lat, lon in azo:
        nearest = min(((distance_km(lat, lon, w_lat, w_lon), w_id, w_name) for w_id, w_name, w_lat, w_lon in dhmz),
                      default=None)
        if nearest is None or nearest[0] > MAX_MATCH_KM:
            logger.warning("%s: nema DHMZ-ove postaje unutar %g km", name, MAX_MATCH_KM)
            conn.execute("UPDATE stations SET weather_station_id = NULL WHERE id = ?", (station_id,))
            matches.append(Match(name, city, None, None))
            continue
        km, weather_id, weather_name = nearest
        conn.execute("UPDATE stations SET weather_station_id = ? WHERE id = ?", (weather_id, station_id))
        matches.append(Match(name, city, weather_name, km))
    conn.commit()
    return matches
