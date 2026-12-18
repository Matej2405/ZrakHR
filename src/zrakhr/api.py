"""REST API nad bazom: postaje, gradovi, mjerenja, prognoze, pretraga i CSV izvoz.

Pokreće se naredbom ``zrakhr serve``; dokumentacija (OpenAPI) je na /docs. API samo čita bazu,
a puni je prikupljanje (``zrakhr collect``, ``zrakhr fetch``) ili ``zrakhr import``. Sva vremena
su u UTC-u u obliku 2026-11-17T22:00:00Z, kao u bazi.
"""

import asyncio
import csv
import dataclasses
import io
import json
import secrets
import sqlite3
import threading
import time
import unicodedata
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field

from zrakhr import backfill, db, live, quality
from zrakhr.cities import CITIES
from zrakhr.collectors.azo import TIMEZONE as AZO_TIMEZONE

# Zadani raspon mjerenja kad from i to nisu zadani
DEFAULT_RANGE = timedelta(hours=24)
MAX_PAGE = 10_000
# CSV izvoz nema stranice, pa ima gornju granicu; to je oko godinu dana satnih podataka 11 postaja
MAX_CSV_ROWS = 100_000
# /quality prolazi svaki sat raspona za svaku postaju, pa i raspon ima gornju granicu
MAX_QUALITY_RANGE = timedelta(days=31)
SEARCH_LIMIT = 20
# Pokretanje koje toliko dugo nije završilo prekinuto je (npr. srušio se proces), pa se broji kao neuspjelo
STALE_RUN = timedelta(hours=1)
HEALTH_WINDOW = timedelta(hours=24)

# /events: koliko često se gleda je li neko prikupljanje završilo, kad se šalje znak da je veza
# živa i koliko preglednik čeka prije ponovnog spajanja. Pokretanje se šalje tek kad je završilo
# prije barem 2 s, da pokretanje završeno u istoj sekundi kao prethodno ne ostane preskočeno.
EVENTS_POLL_S = 2.0
EVENTS_HEARTBEAT_S = 15.0
EVENTS_SETTLE = timedelta(seconds=2)
EVENTS_RETRY_MS = 5000

# POST /backfill: najdulje razdoblje jednog zahtjeva; odjednom postoji najviše jedan posao, jer
# portal AZO-a odbija prečeste upite
MAX_BACKFILL_DAYS = 92

# Preglednik smije slati zahtjeve samo sa stranica dashboarda (GitHub Pages, Vite dev i preview), da
# druga otvorena stranica ne može pokrenuti backfill; curl i skripte CORS ionako ne gledaju
DASHBOARD_ORIGINS = ["https://matej2405.github.io", "http://localhost:5173", "http://localhost:4173"]

router = APIRouter()


class Model(BaseModel):
    """Opisi polja (docstring ispod polja) idu u OpenAPI shemu."""

    model_config = ConfigDict(use_attribute_docstrings=True)


class StationOut(Model):
    id: int
    source: str
    external_id: str
    name: str
    lat: float | None
    lon: float | None
    city: str | None
    weather_station_id: int | None = None
    """Samo za AZO-ove postaje: id najbliže DHMZ-ove postaje (vrijeme uz kvalitetu zraka)."""


class CityOut(Model):
    name: str
    lat: float
    lon: float


class MeasurementOut(Model):
    station_id: int
    metric: str
    observed_at: str
    value: float
    unit: str


class MeasurementPage(Model):
    total: int
    """Broj mjerenja za upit, bez obzira na stranicu."""
    limit: int
    offset: int
    items: list[MeasurementOut]


class ForecastOut(Model):
    source: str
    metric: str
    valid_time: str
    lead_hours: int
    value: float
    unit: str


class ForecastRun(Model):
    city: str
    issue_time: str | None
    """Vrijeme izdavanja prognoze; None ako za grad još nema prognoze."""
    items: list[ForecastOut]


class SearchResult(Model):
    cities: list[CityOut]
    stations: list[StationOut]


STATION_COLUMNS = "s.id, s.source, s.external_id, s.name, s.lat, s.lon, s.city, s.weather_station_id"


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    """Veza na bazu za jedan zahtjev; FastAPI je može koristiti iz drugog threada, pa nije vezana uz thread."""
    conn = sqlite3.connect(request.app.state.db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


Conn = Annotated[sqlite3.Connection, Depends(get_conn)]


def create_app(db_path: Path = db.DEFAULT_PATH, raw_dir: Path = Path("data/raw"),
               backfill_token: str | None = None) -> FastAPI:
    """Aplikacija nad zadanom bazom; baza i tablice se stvaraju ako ne postoje.

    raw_dir je mapa za sirove odgovore poslova dohvata unatrag (POST /backfill). Uz backfill_token
    (na javnom poslužitelju) POST /backfill traži zaglavlje Authorization: Bearer <token>.
    """
    with closing(db.connect(db_path)):
        pass
    app = FastAPI(
        title="ZrakHR API",
        description="Mjerenja vremena (DHMZ) i kvalitete zraka (AZO) te Open-Meteo prognoze za "
                    "hrvatske gradove. Vremena su u UTC-u.",
        version="0.1.0",
    )
    app.state.db_path = db_path
    app.state.raw_dir = raw_dir
    app.state.backfill_token = backfill_token
    app.state.jobs = {}
    app.state.jobs_lock = threading.Lock()
    app.state.backfill_executor = ThreadPoolExecutor(max_workers=1)
    app.add_middleware(CORSMiddleware, allow_origins=DASHBOARD_ORIGINS, allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type", "Authorization"])
    app.include_router(router)
    return app


def _station(row: sqlite3.Row) -> StationOut:
    return StationOut(**dict(row))


def _city(name: str) -> CityOut:
    city = CITIES[name]
    return CityOut(name=city.name, lat=city.latitude, lon=city.longitude)


def _require_city(name: str) -> str:
    if name not in CITIES:
        raise HTTPException(404, f"nepoznat grad {name!r}; gradovi su na /cities")
    return name


@router.get("/stations", response_model=list[StationOut], tags=["postaje"])
def stations(conn: Conn, source: Annotated[str | None, Query(description="npr. dhmz ili azo")] = None,
             city: str | None = None) -> list[StationOut]:
    """Sve poznate postaje, po izvoru i nazivu; source i city sužavaju popis."""
    query = f"SELECT {STATION_COLUMNS} FROM stations AS s WHERE 1 = 1"
    params: list[str] = []
    if source is not None:
        query += " AND s.source = ?"
        params.append(source)
    if city is not None:
        query += " AND s.city = ?"
        params.append(_require_city(city))
    return [_station(row) for row in conn.execute(query + " ORDER BY s.source, s.name", params)]


@router.get("/cities", response_model=list[CityOut], tags=["postaje"])
def cities() -> list[CityOut]:
    """Gradovi projekta sa središtem; postaje grada daje /stations?city=."""
    return [_city(name) for name in CITIES]


def _time_range(start: datetime | None, end: datetime | None) -> tuple[datetime, datetime]:
    """Raspon [from, to) uz zadane vrijednosti (zadnja 24 h); oba vremena moraju imati zonu."""
    end = end or datetime.now(timezone.utc)
    start = start or end - DEFAULT_RANGE
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(422, "from i to moraju imati vremensku zonu, npr. 2026-12-01T00:00:00Z")
    if start >= end:
        raise HTTPException(422, "from mora biti prije to")
    return start, end


def _measurement_query(station: int | None, city: str | None, metric: str | None,
                       start: datetime | None, end: datetime | None) -> tuple[str, list[object]]:
    """FROM i WHERE za mjerenja jedne postaje ili svih postaja grada u rasponu [from, to)."""
    if (station is None) == (city is None):
        raise HTTPException(422, "zadaj točno jedno od: station, city")
    start, end = _time_range(start, end)
    sql = (" FROM measurements AS m JOIN stations AS s ON s.id = m.station_id"
           " WHERE m.observed_at >= ? AND m.observed_at < ?")
    params: list[object] = [db.utc(start), db.utc(end)]
    if station is not None:
        sql += " AND m.station_id = ?"
        params.append(station)
    else:
        sql += " AND s.city = ?"
        params.append(_require_city(str(city)))
    if metric is not None:
        sql += " AND m.metric = ?"
        params.append(metric)
    return sql, params


From = Annotated[datetime | None, Query(alias="from", description="početak (uključen), zadano: to − 24 h")]
To = Annotated[datetime | None, Query(alias="to", description="kraj (nije uključen), zadano: sada")]
StationParam = Annotated[int | None, Query(description="id postaje iz /stations")]
CityParam = Annotated[str | None, Query(description="naziv grada iz /cities: sve postaje grada")]
MetricParam = Annotated[str | None, Query(description="npr. pm10, temperature_2m")]


@router.get("/measurements", response_model=MeasurementPage, tags=["mjerenja"])
def measurements(conn: Conn, station: StationParam = None, city: CityParam = None,
                 metric: MetricParam = None, start: From = None, end: To = None,
                 limit: Annotated[int, Query(ge=1, le=MAX_PAGE)] = 1000,
                 offset: Annotated[int, Query(ge=0)] = 0) -> MeasurementPage:
    """Mjerenja jedne postaje (station) ili grada (city) u rasponu, po vremenu, u stranicama."""
    sql, params = _measurement_query(station, city, metric, start, end)
    total = conn.execute("SELECT count(*)" + sql, params).fetchone()[0]
    rows = conn.execute(
        "SELECT m.station_id, m.metric, m.observed_at, m.value, m.unit" + sql
        + " ORDER BY m.observed_at, m.station_id, m.metric LIMIT ? OFFSET ?", [*params, limit, offset])
    return MeasurementPage(total=total, limit=limit, offset=offset,
                           items=[MeasurementOut(**dict(row)) for row in rows])


@router.get("/measurements.csv", tags=["mjerenja"], response_class=Response,
            responses={200: {"content": {"text/csv": {}}, "description": "CSV s zaglavljem"}})
def measurements_csv(conn: Conn, station: StationParam = None, city: CityParam = None,
                     metric: MetricParam = None, start: From = None, end: To = None) -> Response:
    """Isti upit kao /measurements, kao CSV za tablične programe, s izvorom i nazivom postaje."""
    sql, params = _measurement_query(station, city, metric, start, end)
    rows = conn.execute(
        "SELECT s.source, s.name, m.station_id, m.metric, m.observed_at, m.value, m.unit" + sql
        + " ORDER BY m.observed_at, m.station_id, m.metric LIMIT ?", [*params, MAX_CSV_ROWS])
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(["source", "station", "station_id", "metric", "observed_at", "value", "unit"])
    writer.writerows(tuple(row) for row in rows)
    return Response(out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="zrakhr-mjerenja.csv"'})


class LiveValue(Model):
    value: float
    unit: str
    observed_at: str
    """Vrijeme mjerenja u UTC-u; kod AZO-a je to kraj satnog intervala."""


class LiveStation(Model):
    source: Literal["dhmz", "azo"]
    external_id: str
    values: dict[str, LiveValue]
    """Zadnja vrijednost po metrici, ne starija od 24 sata."""
    trends: dict[str, list[tuple[str, float]]]
    """Satni parovi [vrijeme, vrijednost] za zadnjih 48 sati, za PM10 i PM2.5."""


class LiveSnapshot(Model):
    generated_at: str
    stations: list[LiveStation]


@router.get("/live", response_model=LiveSnapshot, tags=["mjerenja"])
def live_snapshot(conn: Conn) -> dict[str, Any]:
    """Zadnja mjerenja svih postaja odjednom, za kartu; isti oblik kao live/latest.json u grani data."""
    return live.build_snapshot(conn, datetime.now(timezone.utc))


@router.get("/forecasts", response_model=ForecastRun, tags=["prognoze"])
def forecasts(conn: Conn, city: str, metric: MetricParam = None,
              issued: Annotated[datetime | None, Query(
                  description="vrijeme izdavanja (puni sat); zadano: zadnja prognoza za grad")] = None,
              ) -> ForecastRun:
    """Jedno pokretanje prognoze za grad: sve Open-Meteo prognoze vremena i kvalitete zraka."""
    _require_city(city)
    if issued is None:
        issue_time = conn.execute(
            "SELECT max(f.issue_time) FROM forecasts AS f JOIN stations AS s ON s.id = f.station_id"
            " WHERE s.city = ?", (city,)).fetchone()[0]
    else:
        if issued.tzinfo is None:
            raise HTTPException(422, "issued mora imati vremensku zonu, npr. 2026-12-01T06:00:00Z")
        issue_time = db.utc(issued)
    sql = ("SELECT s.source, f.metric, f.valid_time, f.lead_hours, f.value, f.unit"
           " FROM forecasts AS f JOIN stations AS s ON s.id = f.station_id"
           " WHERE s.city = ? AND f.issue_time = ?")
    params: list[object] = [city, issue_time]
    if metric is not None:
        sql += " AND f.metric = ?"
        params.append(metric)
    rows = conn.execute(sql + " ORDER BY f.valid_time, s.source, f.metric", params)
    return ForecastRun(city=city, issue_time=issue_time, items=[ForecastOut(**dict(row)) for row in rows])


def _fold(text: str) -> str:
    """Za pretragu bez obzira na velika slova i dijakritike: 'Grič' -> 'gric'."""
    decomposed = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


@router.get("/search", response_model=SearchResult, tags=["postaje"])
def search(conn: Conn, q: Annotated[str, Query(min_length=1, description="dio naziva, npr. gric")]
           ) -> SearchResult:
    """Gradovi i postaje čiji naziv (ili oznaka postaje) sadrži q, bez obzira na dijakritike."""
    needle = _fold(q.strip())
    found_cities = [_city(name) for name in CITIES if needle in _fold(name)]
    rows = conn.execute(f"SELECT {STATION_COLUMNS} FROM stations AS s ORDER BY s.name, s.source")
    found_stations = [_station(row) for row in rows
                      if needle in _fold(row["name"]) or needle in _fold(row["external_id"])]
    return SearchResult(cities=found_cities[:SEARCH_LIMIT], stations=found_stations[:SEARCH_LIMIT])


class RunOut(Model):
    started_at: str
    finished_at: str | None
    status: str
    """ok, failed ili running; running starije od sat vremena smatra se prekinutim."""
    duration_s: float | None
    records: int
    """Novi zapisi u bazi; ponovljeni se ne broje."""
    rejected: int
    message: str | None
    """Poruka o grešci ili djelomičnom neuspjehu."""


class SourceHealth(Model):
    source: str
    last_run: RunOut | None
    last_success: RunOut | None
    runs_24h: int
    """Završena ili prekinuta pokretanja u zadnja 24 sata; ona koja upravo traju se ne broje."""
    failed_24h: int
    success_rate_24h: float | None
    """Udio uspješnih pokretanja (0 do 1); None ako u zadnja 24 sata nije bilo pokretanja."""


class Health(Model):
    generated_at: str
    sources: list[SourceHealth]


def _run(row: sqlite3.Row | None) -> RunOut | None:
    if row is None:
        return None
    duration = None
    if row["finished_at"] is not None:
        duration = (datetime.fromisoformat(row["finished_at"]) - datetime.fromisoformat(row["started_at"])).total_seconds()
    return RunOut(started_at=row["started_at"], finished_at=row["finished_at"], status=row["status"],
                  duration_s=duration, records=row["records"], rejected=row["rejected"], message=row["message"])


@router.get("/health", response_model=Health, tags=["stanje"])
def health(conn: Conn) -> Health:
    """Stanje prikupljanja po izvoru: zadnje i zadnje uspješno pokretanje te uspješnost u zadnja 24 sata.

    Čita tablicu collection_runs, pa pokazuje pokretanja koja su pisala u ovu bazu.
    """
    now = datetime.now(timezone.utc)
    stale, since = db.utc(now - STALE_RUN), db.utc(now - HEALTH_WINDOW)
    columns = "started_at, finished_at, status, records, rejected, message"
    sources = []
    for source in db.SOURCES:
        last = conn.execute(f"SELECT {columns} FROM collection_runs WHERE source = ? ORDER BY started_at DESC, id DESC"
                            " LIMIT 1", (source,)).fetchone()
        last_ok = conn.execute(f"SELECT {columns} FROM collection_runs WHERE source = ? AND status = 'ok'"
                               " ORDER BY started_at DESC, id DESC LIMIT 1", (source,)).fetchone()
        runs, failed = conn.execute(
            "SELECT count(*), coalesce(sum(status = 'failed' OR status = 'running'), 0) FROM collection_runs"
            " WHERE source = ? AND started_at >= ? AND (status != 'running' OR started_at < ?)",
            (source, since, stale)).fetchone()
        sources.append(SourceHealth(source=source, last_run=_run(last), last_success=_run(last_ok), runs_24h=runs,
                                    failed_24h=failed, success_rate_24h=(runs - failed) / runs if runs else None))
    return Health(generated_at=db.utc(now), sources=sources)


@router.get("/quality", response_model=list[quality.StationQuality], tags=["stanje"])
def quality_stats(conn: Conn, start: From = None, end: To = None,
                  source: Annotated[str | None, Query(description="dhmz ili azo")] = None,
                  ) -> list[quality.StationQuality]:
    """Po postaji: sati s mjerenjima, praznine i sumnjive vrijednosti u rasponu (zadano zadnja 24 h,
    najviše 31 dan).

    Sumnjiva je vrijednost izvan fizičkog raspona ili s |z| > 4 prema prethodna 24 sata iste metrike.
    """
    start, end = _time_range(start, end)
    if end - start > MAX_QUALITY_RANGE:
        raise HTTPException(422, "raspon za /quality smije biti najviše 31 dan")
    if source is not None and db.SOURCES.get(source) != "measurement":
        raise HTTPException(422, "source mora biti izvor mjerenja: dhmz ili azo")
    return quality.quality_report(conn, start, end, source)


Cursor = tuple[str, int]
"""Zadnji poslani događaj: (finished_at, id) pokretanja; pokretanja završavaju i izvan redoslijeda id-a."""


def _latest_cursor(db_path: Path) -> Cursor:
    with closing(sqlite3.connect(db_path)) as conn:
        row = conn.execute("SELECT finished_at, id FROM collection_runs WHERE finished_at IS NOT NULL"
                           " ORDER BY finished_at DESC, id DESC LIMIT 1").fetchone()
    return (row[0], row[1]) if row else ("", 0)


def _finished_runs(db_path: Path, cursor: Cursor, before: str) -> list[dict[str, Any]]:
    """Pokretanja završena nakon cursor, a prije before, po vremenu završetka."""
    with closing(sqlite3.connect(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT id, source, status, started_at, finished_at, records, rejected, message FROM collection_runs"
            " WHERE finished_at IS NOT NULL AND finished_at < ? AND (finished_at > ? OR (finished_at = ? AND id > ?))"
            " ORDER BY finished_at, id", (before, cursor[0], cursor[0], cursor[1]))
        return [dict(row) for row in rows]


def parse_event_id(value: str | None) -> Cursor | None:
    """Last-Event-ID oblika 2026-12-14T21:00:05Z/123 ili None ako ga nema ili nije takav."""
    if not value or "/" not in value:
        return None
    finished_at, _, run_id = value.rpartition("/")
    return (finished_at, int(run_id)) if run_id.isdigit() else None


async def event_stream(db_path: Path, cursor: Cursor, is_disconnected: Callable[[], Awaitable[bool]],
                       poll: float = EVENTS_POLL_S, heartbeat: float = EVENTS_HEARTBEAT_S) -> AsyncIterator[str]:
    """Događaj collection za svako završeno prikupljanje nakon cursor, uz komentar svakih heartbeat s."""
    yield f"retry: {EVENTS_RETRY_MS}\n\n"
    last_sent = time.monotonic()
    while not await is_disconnected():
        before = db.utc(datetime.now(timezone.utc) - EVENTS_SETTLE)
        for run in await asyncio.to_thread(_finished_runs, db_path, cursor, before):
            cursor = (run["finished_at"], run["id"])
            yield (f"id: {cursor[0]}/{cursor[1]}\nevent: collection\n"
                   f"data: {json.dumps(run, ensure_ascii=False)}\n\n")
            last_sent = time.monotonic()
        if time.monotonic() - last_sent >= heartbeat:
            yield ": veza je živa\n\n"
            last_sent = time.monotonic()
        await asyncio.sleep(poll)


@router.get("/events", tags=["stanje"], response_class=StreamingResponse,
            responses={200: {"content": {"text/event-stream": {}},
                             "description": "Server-Sent Events: događaj collection po završenom prikupljanju"}})
async def events(request: Request, last_event_id: Annotated[str | None, Header()] = None) -> StreamingResponse:
    """Događaj `collection` nekoliko sekundi nakon svakog završenog prikupljanja (EventSource u pregledniku).

    Podaci događaja su redak iz collection_runs (izvor, status, broj novih zapisa, greška). Nova
    veza dobiva samo buduća prikupljanja; preglednik nakon prekida šalje Last-Event-ID i dobiva
    ona propuštena. Svakih 15 s stiže komentar, da proxy ne zatvori tihu vezu.
    """
    db_path = request.app.state.db_path
    cursor = parse_event_id(last_event_id) or await asyncio.to_thread(_latest_cursor, db_path)
    return StreamingResponse(event_stream(db_path, cursor, request.is_disconnected), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


class BackfillRequest(Model):
    model_config = ConfigDict(use_attribute_docstrings=True, populate_by_name=True)

    source: Literal["azo"] = "azo"
    """Izvor s poviješću; DHMZ objavljuje samo tekući sat."""
    city: str
    start: date = Field(alias="from")
    """Prvi dan (lokalno vrijeme)."""
    end: date | None = Field(default=None, alias="to")
    """Zadnji dan, uključen; zadano danas."""


class BackfillJob(Model):
    model_config = ConfigDict(use_attribute_docstrings=True, populate_by_name=True)

    id: str
    status: Literal["queued", "running", "done", "failed"]
    """failed znači da posao nije završio; nedohvaćeni nizovi završenog posla su u result.failed."""
    city: str
    start: date = Field(alias="from")
    end: date = Field(alias="to")
    result: backfill.BackfillResult | None = None
    error: str | None = None


def _run_job(app: FastAPI, job_id: str) -> None:
    """Izvodi posao u zasebnom threadu, s vlastitom vezom na bazu."""
    jobs: dict[str, BackfillJob] = app.state.jobs
    with app.state.jobs_lock:
        job = jobs[job_id].model_copy(update={"status": "running"})
        jobs[job_id] = job
    try:
        with closing(db.connect(app.state.db_path)) as conn:
            result = backfill.run_backfill(conn, job.city, job.start, job.end, app.state.raw_dir)
        # Putanja na disku poslužitelja ne ide van
        update: dict[str, Any] = {"status": "done", "result": dataclasses.replace(result, raw_path=None)}
    except Exception as exc:  # greška posla ide u njegov status i ne smije srušiti thread
        update = {"status": "failed", "error": repr(exc)}
    with app.state.jobs_lock:
        jobs[job_id] = jobs[job_id].model_copy(update=update)


BackfillAuth = Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(
    auto_error=False, description="token iz ZRAKHR_BACKFILL_TOKEN; traži ga samo poslužitelj koji ga ima"))]


@router.post("/backfill", response_model=BackfillJob, status_code=202, tags=["prikupljanje"])
def start_backfill(request: Request, body: BackfillRequest, credentials: BackfillAuth) -> BackfillJob:
    """Pokreće dohvat AZO-ove povijesti grada za dane koji u bazi nisu potpuni; stanje daje GET /backfill/{id}.

    Odjednom radi najviše jedan posao (dok traje, novi zahtjev dobiva 409), a razdoblje je najviše
    92 dana. Već spremljeni dani se ne dohvaćaju ponovno, a ponovljeni zapisi se ne spremaju dvaput.
    Javni poslužitelj (postavljen ZRAKHR_BACKFILL_TOKEN) traži Authorization: Bearer <token>.
    """
    token = request.app.state.backfill_token
    if token is not None and (
            credentials is None or not secrets.compare_digest(credentials.credentials.encode(), token.encode())):
        raise HTTPException(401, "POST /backfill traži token: Authorization: Bearer <token>",
                            headers={"WWW-Authenticate": "Bearer"})
    _require_city(body.city)
    today = datetime.now(timezone.utc).astimezone(AZO_TIMEZONE).date()
    end = body.end or today
    if not body.start <= end <= today:
        raise HTTPException(422, f"treba vrijediti from <= to <= danas ({today})")
    if (end - body.start).days + 1 > MAX_BACKFILL_DAYS:
        raise HTTPException(422, f"razdoblje je dulje od {MAX_BACKFILL_DAYS} dana")
    app = request.app
    job = BackfillJob(id=uuid.uuid4().hex, status="queued", city=body.city, start=body.start, end=end)
    with app.state.jobs_lock:
        active = next((j for j in app.state.jobs.values() if j.status in ("queued", "running")), None)
        if active is not None:
            raise HTTPException(409, f"backfill {active.id} još nije završio; stanje daje GET /backfill/{active.id}")
        app.state.jobs[job.id] = job
    app.state.backfill_executor.submit(_run_job, app, job.id)
    return job


@router.get("/backfill/{job_id}", response_model=BackfillJob, tags=["prikupljanje"])
def backfill_status(request: Request, job_id: str) -> BackfillJob:
    """Stanje posla dohvata unatrag; poslovi se čuvaju dok poslužitelj radi."""
    with request.app.state.jobs_lock:
        job = request.app.state.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "nepoznat posao")
    return job

