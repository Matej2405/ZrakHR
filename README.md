# ZrakHR

[![Web](https://github.com/Matej2405/ZrakHR/actions/workflows/web.yml/badge.svg)](https://github.com/Matej2405/ZrakHR/actions/workflows/web.yml)
[![Python](https://github.com/Matej2405/ZrakHR/actions/workflows/python.yml/badge.svg)](https://github.com/Matej2405/ZrakHR/actions/workflows/python.yml)
[![Scripts](https://github.com/Matej2405/ZrakHR/actions/workflows/scripts.yml/badge.svg)](https://github.com/Matej2405/ZrakHR/actions/workflows/scripts.yml)
[![Collect](https://github.com/Matej2405/ZrakHR/actions/workflows/collect.yml/badge.svg)](https://github.com/Matej2405/ZrakHR/actions/workflows/collect.yml)

Sustav koji svaki sat prikuplja izmjerene podatke o vremenu (DHMZ) i kvaliteti zraka (AZO) za
hrvatske gradove, uz prognoze s Open-Meteo, čisti ih, sprema i prikazuje na web dashboardu.

Semestralni projekt iz kolegija **Programiranje skriptnih jezika** (RITEH).

## Pogledaj uživo

**[matej2405.github.io/ZrakHR](https://matej2405.github.io/ZrakHR/)**: dashboard je javno
objavljen, pa se projekt može provjeriti odmah, u pregledniku i bez instalacije.

[![Karta postaja na javnoj stranici: Zagreb s mjerenjima postaje ZAGREB-1](docs/img/karta.jpg)](https://matej2405.github.io/ZrakHR/karta)

- **[Karta postaja](https://matej2405.github.io/ZrakHR/karta)** prikazuje 74 DHMZ-ove i 106
  AZO-ovih postaja. AZO postaje u gradovima projekta obojene su prema zadnjoj satnoj vrijednosti
  PM10, a klik na postaju otvara zadnja mjerenja i graf PM10 za 48 sati.
- Mjerenja se osvježavaju svaki sat, bez poslužitelja i bez novog deploya (vidi
  [Podaci uživo](#podaci-uživo)).
- Plan i tiketi su na [GitHub Projectu](https://github.com/users/Matej2405/projects/4), a izvješća
  za kontrolne točke u tablici [Plan po kontrolnim točkama](#plan-po-kontrolnim-točkama).

## Istraživačko pitanje

Kako vremenski uvjeti (temperatura, relativna vlažnost, tlak zraka i vjetar) utječu na
koncentracije lebdećih čestica PM10 i PM2.5 u hrvatskim gradovima i koliko je točna prognoza
zagađenja u usporedbi s izmjerenim vrijednostima?

Gradovi obuhvaćeni projektom: Zagreb, Rijeka, Split, Osijek i Slavonski Brod.

## Tim

| Član           | GitHub                                    | Zaduženja                                               |
| -------------- | ----------------------------------------- | ------------------------------------------------------- |
| Matej Brodarac | [Matej2405](https://github.com/Matej2405) | web dashboard, izvještaji, dokumentacija i prezentacija |
| Bruno Bezjak   | [Bruno0211](https://github.com/Bruno0211) | skriptni dio: kolektori, pohrana, REST API i analitika  |

## Izvori podataka

| Izvor                                                   | Što daje                                                                                        | Uloga u projektu                                                                                                      |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [DHMZ](https://vrijeme.hr/hrvatska_n.xml)               | trenutno vrijeme sa 60 do 75 postaja, ovisno o satu: temperatura, vlažnost, tlak i vjetar (XML) | **mjerenja**; feed sadrži samo tekući sat, pa povijest nastaje isključivo satnim prikupljanjem                        |
| [AZO, Kvaliteta zraka u RH](https://iszz.azo.hr/iskzl/) | koncentracije PM10, PM2.5, NO₂ i O₃ sa službenih mjernih postaja (REST, JSON/XML)               | **mjerenja**; portal čuva povijest, pa se podaci mogu dohvatiti i unatrag                                             |
| [Open-Meteo](https://open-meteo.com/)                   | prognoza vremena i CAMS prognoza PM10 i PM2.5 za koordinate grada                               | **samo prognoza**: CAMS je model na mreži od oko 11 km, a ne mjerenje; prognoze se čuvaju radi usporedbe s mjerenjima |

Nakon povratne informacije nastavnika Open-Meteo više nije izvor mjerenja nego samo prognoze, a
HNB-ova tečajna lista izbačena je iz projekta.

## Tehnologije

Skriptni dio je središnji dio projekta: prikupljanje, čišćenje, pohrana i analiza podataka
napisani su u Pythonu i Bashu.

- **Python 3.11+**: kolektori (`requests`), čišćenje i normalizacija, pohrana u SQLite, REST API
  (FastAPI) i SSE, analitika
- **Bash i PowerShell**: skripte za pokretanje i periodičko izvršavanje (`scripts/collect.sh` za
  cron i GitHub Actions)
- **GitHub Actions**: satno prikupljanje podataka, provjere na svakom pull requestu i objava
  dashboarda na GitHub Pages
- **TypeScript (React i Vite)**: web dashboard. Nastavnik je TypeScript za sučelje dopustio uz
  uvjet da skriptni jezik ostane bitan dio projekta. Detalji su u [`web/README.md`](web/README.md).

## Arhitektura

```mermaid
flowchart TD
    schedule["GitHub Actions ili cron<br/>svaki sat"] --> script["scripts/collect.sh"]
    script --> dhmz["DHMZ kolektor<br/>mjerenja vremena"]
    script --> azo["AZO kolektor<br/>mjerenja kvalitete zraka"]
    script --> openmeteo["Open-Meteo kolektor<br/>prognoze"]
    dhmz & azo & openmeteo --> raw[("sirovi odgovori<br/>grana data")]
    raw --> clean["čišćenje, normalizacija i validacija"]
    clean --> db[("SQLite<br/>postaje, mjerenja, prognoze")]
    db --> live["snimka zadnjih mjerenja<br/>live/latest.json u grani data"]
    live --> web
    db --> analytics["analitika<br/>evaluacija prognoze, vlastiti model, EAQI"]
    db --> api["REST API i SSE"]
    analytics --> api
    api --> web["web dashboard"]
```

Svi izvori normaliziraju se u isti oblik zapisa: `{source, location, metric, timestamp, value,
unit}`. Metrike nose iste nazive kao kod Open-Meteo (npr. `temperature_2m`, `wind_speed_10m`), a
jedinica je zapisana uz svaku vrijednost, pa se mjerenja i prognoze lako uspoređuju. Vrijednosti
koje ne prođu provjeru (npr. vlažnost 0 %) odbacuju se i bilježe s razlogom.

| Mapa                 | Sadržaj                                                           |
| -------------------- | ----------------------------------------------------------------- |
| `src/zrakhr/`        | Python paket: kolektori (`collectors/`), gradovi, naredbeni redak |
| `scripts/`           | Bash skripte za prikupljanje i pokretanje                         |
| `tests/`             | pytest testovi i primjeri stvarnih podataka (`tests/fixtures/`)   |
| `src/zrakhr/api.py`  | REST API (FastAPI), pokreće ga `zrakhr serve`                     |
| `web/`               | web dashboard                                                     |
| `docs/`              | izvješća za kontrolne točke i dokumentacija                       |
| `.github/workflows/` | provjere, satno prikupljanje i objava dashboarda                  |

## Plan po kontrolnim točkama

| KT      | Datum       | Cilj                                                                                                                                                                            | Izvješće                            |
| ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| KT I    | 1.11.2026.  | Struktura repozitorija, README, prototip kolektora s naredbenim retkom                                                                                                          | [PDF](docs/ZrakHR_KT1_izvjesce.pdf) |
| KT II   | 27.11.2026. | DHMZ i AZO kolektori, satno prikupljanje, SQLite shema, Open-Meteo samo za prognozu; dashboard, karta postaja i mjerenja uživo                                                  | [PDF](docs/ZrakHR_KT2_izvjesce.pdf) |
| KT III  | 18.12.2026. | Pridruživanje postaja gradovima, provjere kvalitete podataka, REST API i SSE, dohvat povijesti; grafovi, osvježavanje preko SSE-a, usporedba gradova, pretraživanje i CSV izvoz |                                     |
| KT IV   | 22.1.2027.  | Evaluacija CAMS prognoze, vlastiti model za PM10, analiza utjecaja vremena, indeks kvalitete zraka (EAQI), pravila upozorenja, Bash i PowerShell skripte                        |                                     |
| Završno | 4.2.2027.   | Završno izvješće i dokumentacija; obrana 11.2.2027.                                                                                                                             |                                     |

Tiketi po iteracijama i njihovo stanje su na [GitHub Projectu](https://github.com/users/Matej2405/projects/4).

## Pokretanje

Potreban je Python 3.11 ili noviji (provjera: `python3 --version`).

macOS / Linux (Bash):

```bash
git clone https://github.com/Matej2405/ZrakHR.git
cd ZrakHR
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e .
```

Windows (PowerShell):

```powershell
git clone https://github.com/Matej2405/ZrakHR.git
cd ZrakHR
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e .
```

`pip install -e .` instalira paket `zrakhr` iz `src/` u načinu za razvoj, pa
izmjene koda vrijede odmah, bez ponovne instalacije.

Dohvat podataka iz korijena repozitorija, s aktiviranim venvom (`zrakhr` je isto što i
`python -m zrakhr`):

```bash
zrakhr db init                   # stvara SQLite bazu data/zrakhr.db
zrakhr collect --source dhmz     # tekući sat DHMZ-ovih mjerenja
zrakhr collect --source azo      # AZO-ova mjerenja od jučer do danas
zrakhr collect --source azo --since 2026-10-01   # AZO-ova povijest od 1.10.
zrakhr backfill --city Zagreb --from 2026-11-01 --to 2026-11-30   # samo dani koji nedostaju
zrakhr fetch --city Zagreb       # Open-Meteo prognoza za jedan grad
zrakhr fetch --city "Slavonski Brod"
zrakhr stations                  # postaje u bazi; --source dhmz|azo|... za jedan izvor
zrakhr import --raw-dir data/raw # učitava arhivu sirovih odgovora u bazu
zrakhr check                     # jesu li jučer u bazi svi sati mjerenja i sve prognoze
zrakhr quality --from 2026-12-01 --to 2026-12-07   # praznine i sumnjive vrijednosti po postaji
zrakhr serve                     # REST API na http://127.0.0.1:8000, dokumentacija na /docs
zrakhr live                      # snimka zadnjih mjerenja za dashboard, data/live/latest.json
```

Svaka naredba prima `--db <putanja>` (zadano `data/zrakhr.db`) i `-v`/`--verbose`, koji uz
upozorenja i greške ispisuje i pojedinosti rada, npr. svaki HTTP upit. Izlazni kod je 0 ako je
sve uspjelo, 1 ako izvor nije uspio i 2 za pogrešnu upotrebu, pa ga cron i skripte mogu
provjeravati.

`collect` sprema sirove odgovore u `data/raw/` (DHMZ kao `dhmz_<vrijeme opažanja>.xml`, AZO kao
`azo_<vrijeme dohvata>.json`), a mjerenja i postaje u bazu `data/zrakhr.db` (koju stvara i sam,
ako ne postoji), i ispisuje broj zapisa, odbačenih vrijednosti i novih zapisa u bazi. Ponovljeno
prikupljanje istog razdoblja ne stvara duplikate, a svako pokretanje bilježi se u tablici
`collection_runs`.

AZO kolektor dohvaća PM10, PM2.5, NO₂ i O₃ s 11 postaja državne mreže u gradovima projekta
(popis je u `src/zrakhr/collectors/azo.py`). Portal daje izvorne, još nevalidirane satne podatke,
pa se odbacuju vrijednosti izvan mogućeg raspona (npr. negativne koncentracije). Između upita
kolektor čeka 2 s, jer portal odbija prečeste upite, pa jedno prikupljanje traje oko minutu i pol.

Kvaliteta zraka i vrijeme mjere se na različitim postajama, pa se svakoj AZO-ovoj postaji
pridružuje DHMZ-ova postaja (`stations.weather_station_id`): najbliža unutar 15 km koja je u
zadnjih 14 dana javila barem 90 % sati. Dio DHMZ-ovih postaja javlja se samo u klimatološkim
terminima (npr. Zagreb-Grič u oko pola sati, Bilje u 11 %), a mjerenja zraka su satna, pa bi
najbliža postaja često bila bez vremena. Bez dana povijesti u bazi bira se jednostavno najbliža.
DHMZ-ove postaje unutar 10 km od središta grada dobivaju grad (`stations.city`), kao krugovi na
karti. Parovi se računaju nakon svakog prikupljanja i učitavanja arhive, a ispisuje ih
`zrakhr stations --source azo`. Parovi iz arhive za prosinac 2026.:

| Grad           | AZO-ova postaja  | DHMZ-ova postaja | Udaljenost |
| -------------- | ---------------- | ---------------- | ---------: |
| Zagreb         | ZAGREB-1         | Zagreb-Maksimir  |     5,2 km |
| Zagreb         | ZAGREB-2         | Zagreb-Maksimir  |     0,2 km |
| Zagreb         | ZAGREB-3         | Zagreb-aerodrom  |     5,4 km |
| Zagreb         | ZAGREB-4         | Zagreb-Maksimir  |     9,6 km |
| Rijeka         | RIJEKA-2         | Rijeka           |     3,6 km |
| Split          | SPLIT-2          | Split-Marjan     |     1,7 km |
| Split          | SPLIT-3          | Split-Marjan     |     2,2 km |
| Osijek         | OSIJEK-1         | RC Osijek-Čepin  |    12,4 km |
| Osijek         | OSIJEK-2         | RC Osijek-Čepin  |    14,6 km |
| Slavonski Brod | SLAVONSKI BROD-1 | Slavonski Brod   |     0,1 km |
| Slavonski Brod | SLAVONSKI BROD-2 | Slavonski Brod   |     2,5 km |

Osijek nema DHMZ-ovu postaju koja javlja svaki sat bliže od Čepina. DHMZ istu postaju Split-Marjan
u nekim satima naziva Split-Marjan-Marjan; kolektor oba naziva sprema kao Split-Marjan.

`fetch` sprema sirove odgovore u `data/raw/<izvor>_<grad>_<vrijeme dohvata>.json`, a prognozu
vremena (iste veličine koje mjeri DHMZ, vjetar u m/s) i CAMS prognozu PM10 i PM2.5 u tablicu
`forecasts` kao novo pokretanje prognoze. Vrijeme izdavanja je puni sat dohvata, a uz svaku
vrijednost se čuva koliko sati unaprijed je prognozirana; sati prije izdavanja se ne spremaju, a
ništa s Open-Meteo ne sprema se kao mjerenje. Podržani gradovi: Zagreb, Rijeka, Split, Osijek,
Slavonski Brod. Sve opcije: `zrakhr --help` i `zrakhr <naredba> --help`.

Testovi:

```bash
pytest
```

Virtualno okruženje se isključuje naredbom `deactivate`.

### Dohvat povijesti

`zrakhr backfill --city <grad> --from <dan> [--to <dan>]` dohvaća AZO-ova mjerenja postaja grada
za dane (lokalno vrijeme, `--to` zadano danas) koji u bazi nisu potpuni, tj. nemaju svih 24 sata
za postaju i tvar; potpuni dani se ne traže ponovno, a već spremljeni sati se ne spremaju dvaput.
Sirovi odgovor sprema se kao kod `collect` (`--raw-dir`), a dohvat se bilježi kao pokretanje
izvora `azo`. DHMZ objavljuje samo tekući sat, pa povijest postoji samo za AZO. Dan kojem na
portalu nedostaje sat ili ima odbačenu vrijednost ostaje nepotpun i dohvaća se pri svakom pokretanju.

Isto radi `POST /backfill` s tijelom `{"city": "Zagreb", "from": "2026-11-01", "to": "2026-11-30"}`:
odgovor `202` nosi `id` posla, a `GET /backfill/{id}` stanje (`queued`, `running`, `done` ili
`failed`) i ishod. Odjednom radi najviše jedan posao (dok traje, novi zahtjev dobiva `409` s
`id`-om tog posla), razdoblje je najviše 92 dana, a popis poslova se čuva samo dok poslužitelj radi.
Iz preglednika API prima zahtjeve samo sa stranica dashboarda (GitHub Pages te `localhost:5173` i
`localhost:4173` za lokalni razvoj). Kad je postavljena varijabla okoline `ZRAKHR_BACKFILL_TOKEN`
(na javnom poslužitelju), `POST /backfill` traži zaglavlje `Authorization: Bearer <token>`;
lokalno, bez nje, token nije potreban.

### Kvaliteta mjerenja

`zrakhr quality` za dane od `--from` do `--to` (UTC, zadano jučer) ispisuje po postaji koliko sati
ima mjerenja, praznine (sate bez ijednog mjerenja) i sumnjive vrijednosti. Sumnjiva je vrijednost
izvan fizičkog raspona metrike ili ona koja od prethodna 24 sata iste postaje i metrike odstupa
za više od 4 standardne devijacije (z-vrijednost). Z-vrijednost se računa tek uz barem 18
vrijednosti u prethodna 24 sata, raspršenje je najmanje 1 % raspona metrike (da mala promjena
mirne vrijednosti ne bude sumnjiva), a smjer vjetra se ne ocjenjuje jer je kružan. Isto vraća
`GET /quality` za stranicu stanja.

Praznine DHMZ-ovih postaja većinom nisu greške prikupljanja: feed u svakom satu ima istih oko 61
postaje, a dodatne postaje samo u klimatološkim terminima (oko 86 u 06 UTC, 78 u 12 UTC i 72 u
20 UTC), pa npr. Zagreb-Grič ima mjerenja za oko pola sati u danu.

### REST API

`zrakhr serve` pokreće REST API nad bazom (zadano `data/zrakhr.db`, `--port` i `--host` za
drugu adresu). Interaktivna dokumentacija (OpenAPI) je na `/docs`, a shema na `/openapi.json`.
Sva vremena su u UTC-u (`2026-12-01T06:00:00Z`), a `from` i `to` moraju imati vremensku zonu.

| Endpoint                                                  | Što vraća                                                                     |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /stations?source=&city=`                             | postaje s gradom i, za AZO, najbližom DHMZ-ovom postajom (`weather_station_id`) |
| `GET /cities`                                             | gradovi projekta sa središtem                                                 |
| `GET /measurements?station=\|city=&metric=&from=&to=`     | mjerenja postaje ili svih postaja grada, u stranicama (`limit`, `offset`)    |
| `GET /measurements.csv?...`                               | isti upit kao CSV, s izvorom i nazivom postaje                                |
| `GET /forecasts?city=&metric=&issued=`                    | jedno pokretanje prognoze za grad, zadano zadnje                              |
| `GET /search?q=`                                          | gradovi i postaje po dijelu naziva, bez obzira na dijakritike (`gric`)       |
| `GET /health`                                             | po izvoru zadnje i zadnje uspješno prikupljanje te uspješnost u zadnja 24 h   |
| `GET /quality?from=&to=&source=`                          | po postaji sati s mjerenjima, praznine i sumnjive vrijednosti (kao `quality`) |
| `GET /events`                                             | Server-Sent Events: događaj `collection` po završenom prikupljanju            |
| `POST /backfill`, `GET /backfill/{id}`                    | posao dohvata AZO-ove povijesti grada (kao `zrakhr backfill`) i njegovo stanje |

Bez `from` i `to` mjerenja su za zadnja 24 sata. API samo čita bazu; puni je prikupljanje ili
`zrakhr import`.

`/health` čita tablicu `collection_runs`, u koju svako prikupljanje upisuje početak, kraj, status,
broj novih zapisa i grešku. Zato pokazuje stanje samo kad API i prikupljanje koriste istu bazu
(npr. cron na istom računalu); baza izgrađena s `zrakhr import` nema pokretanja. Pokretanje koje
nije završilo ni nakon sat vremena broji se kao neuspjelo.

`/events` je tok za `EventSource` u pregledniku: nekoliko sekundi nakon svakog prikupljanja koje
piše u bazu API-ja stiže događaj `collection` s retkom iz `collection_runs` (izvor, status, broj
novih zapisa), pa dashboard zna kad treba osvježiti podatke. Nakon prekida preglednik se sam
spaja ponovno i dobiva propuštene događaje (`Last-Event-ID`), a svakih 15 s stiže komentar da
veza ostane otvorena.

### Javni API (Fly.io)

API je javno dostupan na **https://zrakhr-api.fly.dev** (dokumentacija na
[`/docs`](https://zrakhr-api.fly.dev/docs)). Radi na jednom stroju na Fly.io (Frankfurt), iz
istog repozitorija: [`Dockerfile`](Dockerfile) pakira paket i skripte, a
[`deploy/start.sh`](deploy/start.sh) pri prvom pokretanju uvozi povijest iz grane `data` te
pokreće API i raspored prikupljanja ([`deploy/crontab`](deploy/crontab): DHMZ svaki sat, AZO
svaka 3 sata i prognoze svakih 6 sati, 10 do 15 minuta nakon GitHub Actionsa). To prikupljanje
piše u bazu API-ja, pa `/health` i `/events` pokazuju njegova pokretanja. Baza i sirovi odgovori
su na trajnom disku (`/data`, 1 GB), a jednom dnevno baza se dopunjuje arhivom iz grane `data`.
Token za `POST /backfill` je Fly secret `ZRAKHR_BACKFILL_TOKEN`.

Deploy (potrebni su [flyctl](https://fly.io/docs/flyctl/) i pristup aplikaciji `zrakhr-api`):

```bash
fly deploy --ha=false   # jedan stroj, jer disk s bazom može biti spojen samo na jedan
```

Ako mreža ne propušta Flyjev builder Depot (npr. korporativni proxy koji pregledava TLS), dodaj
`--depot=false`.

## Prikupljanje podataka

Podatke prikuplja workflow [Collect](.github/workflows/collect.yml) na GitHub Actionsu. Sirovi
odgovori spremaju se u granu [`data`](https://github.com/Matej2405/ZrakHR/tree/data), koja služi
kao arhiva, a log prikupljanja u njezinu mapu `logs/`. Arhiva je u zasebnoj grani jer računalo na
kojem se workflow izvodi nakon svakog pokretanja nestaje, a sirovi podaci se ne commitaju u
`main`. Iz istog razloga baza ne ostaje u Actionsu, nego se gradi iz arhive (`zrakhr import`).

GitHubov raspored pod opterećenjem kasni ili preskače pokretanja (18.11.2026. izvršeno je jedno
od 26 zakazanih DHMZ-ovih), a DHMZ objavljuje samo tekući sat, pa je propušteni sat izgubljen.
Zato workflow pouzdano okida vanjski cron, [cron-job.org](https://cron-job.org), preko
`workflow_dispatch`; raspored u workflowu ostaje kao rezerva. Ponovljeno pokretanje istog sata
ne stvara duplikate.

| Posao na cron-job.org | Kada (hrvatsko vrijeme) | Zašto                                                                                 |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------- |
| `dhmz`                | svaki sat, u :00        | feed sadrži samo zadnji sat                                                           |
| `azo`                 | svaka 3 sata, u :05     | portal čuva povijest i kasni oko 2 sata, pa se uvijek dohvaća od jučer                |
| `forecasts`           | svakih 6 sati, u :35    | Open-Meteo osvježava prognozu nekoliko puta dnevno; u :35 se ne preklapa s mjerenjima |

Svaki posao šalje `POST` na
`https://api.github.com/repos/Matej2405/ZrakHR/actions/workflows/collect.yml/dispatches` s
tijelom `{"ref": "main", "inputs": {"what": "dhmz"}}` (odnosno `azo` ili `forecasts`) i
zaglavljima `Accept: application/vnd.github+json` i `Authorization: Bearer <token>`. Token treba
biti fine-grained, ograničen na ovaj repozitorij i samo s dozvolom _Actions: read and write_.
Poslove i token održava Matej Brodarac na svom računu.

Izvori znaju nekoliko minuta ne odgovarati, pa kolektori neuspjeli upit ponavljaju do četiri
puta, s čekanjem od 15, 30 i 60 s. Open-Meteo zna zastati i dulje, pa se gradovi čija prognoza
nije stigla dohvaćaju još jednom, na kraju pokretanja.

Dnevna provjera (`check`) pokreće se iz rasporeda u samom workflowu (06:45 UTC). Učita cijelu
arhivu u bazu i u log upiše po jedan redak po izvoru za jučerašnji dan (UTC), npr.:

```text
dhmz 2026-11-20: sati 24/24, zapisi 8290
azo 2026-11-20: sati 23/24, zapisi 875, nedostaju sati (UTC) 23
open-meteo-weather 2026-11-20: pokretanja prognoze 4/4, zapisi 18240
```

Ako nekom izvoru nedostaje sat mjerenja ili pokretanje prognoze, job je crven. Isto se lokalno
provjerava za bilo koji dan:

```bash
zrakhr import --raw-dir ../zrakhr-data/raw   # baza data/zrakhr.db iz arhive
zrakhr check --date 2026-11-20
```

Arhiva se lokalno otvara u zasebnoj mapi, bez promjene trenutne grane:

```bash
git fetch origin data
git worktree add ../zrakhr-data data
```

Ista skripta radi i lokalno ili iz crona na stalno upaljenom računalu:

```bash
scripts/collect.sh dhmz data        # u data/raw/dhmz/ i log u data/logs/
scripts/collect.sh azo data         # u data/raw/azo/
scripts/collect.sh forecasts data   # u data/raw/open-meteo/
scripts/collect.sh check data       # dnevna provjera jučerašnjeg dana
```

Na Windowsima skripta radi u Git Bashu ili WSL-u.

## Podaci uživo

Dashboard nema poslužitelja. Nakon svakog DHMZ i AZO prikupljanja workflow gradi bazu iz arhive i
naredbom `zrakhr live` zapisuje `live/latest.json` u granu `data`: zadnju vrijednost svake postaje
i veličine iz zadnja 24 sata te PM10 i PM2.5 za zadnjih 48 sati. Dashboard snimku čita izravno s
`raw.githubusercontent.com` i provjerava je svakih 10 minuta, pa nova mjerenja stižu bez ponovnog
učitavanja stranice i bez novog deploya. Ako snimka nije dostupna, karta i dalje prikazuje postaje.
Za lokalni razvoj adresa snimke mijenja se varijablom `VITE_LIVE_URL`.

## Web dashboard

React, TypeScript i Vite u mapi `web/`. Nakon svakog mergea u `main` dashboard se automatski
objavljuje na https://matej2405.github.io/ZrakHR/. Lokalno (potreban je Node.js 24):

```bash
cd web
npm ci
npm run dev   # http://localhost:5173
```

Naredbe, struktura i odluke o alatima opisani su u [`web/README.md`](web/README.md).

## Provjere i CI

Svaki pull request pokreće provjere za dio repozitorija koji mijenja:

| Workflow | Provjere                                                            |
| -------- | ------------------------------------------------------------------- |
| Python   | pytest na Pythonu 3.11 do 3.15                                      |
| Web      | lint, provjera tipova, testovi s pokrivenošću i build               |
| Scripts  | ShellCheck za Bash skripte i actionlint za same workflowe           |
| PR title | naslov PR-a prati Conventional Commits (`feat:`, `fix:`, `docs:` …) |
| Labels   | oznake frontend, backend, docs i infra prema mapama koje PR mijenja |

Dependabot jednom mjesečno predlaže ažuriranja ovisnosti, a CODEOWNERS svaki pull request
automatski šalje na pregled drugom članu tima.
