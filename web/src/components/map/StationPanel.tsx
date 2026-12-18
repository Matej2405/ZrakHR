import './map.css'

import { useId } from 'react'

import type { City, StationList, StationSource } from '../../api/stations'
import type { LiveState } from '../../hooks/useLive'
import type { LiveConnection } from '../../hooks/useLiveUpdates'
import { CITY_RADIUS_M, SOURCE_LABELS, SOURCES } from './constants'
import { formatCount, formatDateTime } from './format'
import { EU_DAILY_LIMIT, PM10_BANDS } from './pm10'
import styles from './StationPanel.module.css'

const STATION_FORMS = { one: 'postaja', few: 'postaje', other: 'postaja' }

/** Ista oznaka AZO postaje kao na karti, s ispunom razreda PM10 ili šuplja */
function AzoSymbol({ band }: { band?: number }) {
  const classes = [styles.symbol, 'zr-marker', 'zr-marker-azo']
  if (band !== undefined) classes.push(`zr-pm10-${String(band)}`)
  return <span className={classes.join(' ')} aria-hidden="true" />
}

function LiveSection({ live, connection }: { live: LiveState; connection: LiveConnection }) {
  const headingId = useId()

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        Mjerenja uživo
      </h2>
      {live.status === 'loading' && <p className={styles.secondary}>Učitavam zadnja mjerenja…</p>}
      {live.status === 'error' && (
        <p className={styles.secondary}>
          Zadnja mjerenja trenutačno nisu dostupna, pa karta prikazuje samo postaje.
        </p>
      )}
      {live.status === 'ready' && (
        <>
          <p className={styles.secondary}>
            Snimka od {formatDateTime(live.data.generated_at)}.{' '}
            {connection === 'open'
              ? 'Karta se osvježi čim poslužitelj spremi nova mjerenja.'
              : 'Karta se osvježava svakih 10 minuta.'}
          </p>
          <p>PM10 na AZO postajama, μg/m³</p>
          <ul className={styles.legend}>
            {PM10_BANDS.map(({ band, label }) => (
              <li key={band}>
                <AzoSymbol band={band} />
                {label}
              </li>
            ))}
            <li>
              <AzoSymbol />
              bez mjerenja
            </li>
          </ul>
          <p className={styles.secondary}>
            Projekt prikuplja mjerenja s AZO-ovih postaja državne mreže u gradovima projekta.
            Prikazana je satna vrijednost; dnevna granična vrijednost EU je {EU_DAILY_LIMIT} μg/m³.
          </p>
        </>
      )}
    </section>
  )
}

interface StationPanelProps {
  data: StationList
  live: LiveState
  /** Stanje veze s obavijestima o novim mjerenjima (useLiveUpdates) */
  connection: LiveConnection
  visibleSources: ReadonlySet<StationSource>
  onToggleSource: (source: StationSource) => void
  onSelectCity: (city: City) => void
  onShowCroatia: () => void
}

/** Kontrole karte: izvori, mjerenja uživo, skok na grad projekta i porijeklo podataka. */
export function StationPanel({
  data,
  live,
  connection,
  visibleSources,
  onToggleSource,
  onSelectCity,
  onShowCroatia,
}: StationPanelProps) {
  const citiesHeadingId = useId()

  return (
    <div className={styles.panel}>
      <header className={styles.intro}>
        <h1 className={styles.title}>Karta postaja</h1>
        <p className={styles.lede}>
          Mjerne postaje DHMZ-a i AZO-a te gradovi u kojima projekt prati kvalitetu zraka.
        </p>
      </header>

      <fieldset className={styles.section}>
        <legend className={styles.heading}>Postaje na karti</legend>
        {SOURCES.map((source) => (
          <label key={source} className={styles.source}>
            <input
              type="checkbox"
              checked={visibleSources.has(source)}
              onChange={() => {
                onToggleSource(source)
              }}
            />
            {/* Ista oznaka kao na karti, pa ploča služi i kao legenda */}
            <span
              className={[styles.symbol, 'zr-marker', `zr-marker-${source}`].join(' ')}
              aria-hidden="true"
            />
            {/* Razmaci odvajaju riječi u nazivu checkboxa; u gridu ne utječu na raspored */}
            <span className={styles.sourceText}>
              <span className={styles.sourceName}>{SOURCE_LABELS[source].name}</span>{' '}
              <span className={styles.secondary}>{SOURCE_LABELS[source].measures}</span>
            </span>{' '}
            <span className={styles.count}>
              {formatCount(
                data.stations.filter((station) => station.source === source).length,
                STATION_FORMS,
              )}
            </span>
          </label>
        ))}
      </fieldset>

      <LiveSection live={live} connection={connection} />

      <section className={styles.section} aria-labelledby={citiesHeadingId}>
        <h2 id={citiesHeadingId} className={styles.heading}>
          Gradovi projekta
        </h2>
        <div className={styles.cities}>
          {data.cities.map((city) => (
            <button
              key={city.name}
              type="button"
              className={styles.city}
              onClick={() => {
                onSelectCity(city)
              }}
            >
              {city.name}
            </button>
          ))}
          <button type="button" className={styles.city} onClick={onShowCroatia}>
            Cijela Hrvatska
          </button>
        </div>
        <p className={styles.secondary}>
          Isprekidani krug oko grada ima polumjer {CITY_RADIUS_M / 1000} km.
        </p>
      </section>

      <p className={styles.secondary}>
        Postaje i mjerenja dolaze s javnog API-ja ZrakHR-a, iz podataka DHMZ-a i AZO-a.
      </p>
    </div>
  )
}
