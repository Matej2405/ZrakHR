import { Link, useParams } from 'react-router'

import type { LiveStation } from '../api/live'
import type { Station, StationSource } from '../api/stations'
import { TimeSeriesChart } from '../components/charts/TimeSeriesChart'
import { SOURCE_LABELS } from '../components/map/constants'
import { formatCoordinates, formatDateTime, formatValue } from '../components/map/format'
import { METRIC_LABELS } from '../components/map/metricLabels'
import { Page } from '../components/Page'
import { useLive } from '../hooks/useLive'
import { useStations } from '../hooks/useStations'
import styles from './StationDetailPage.module.css'

const HOUR_MS = 60 * 60 * 1000
const METRIC_NAMES = new Map(METRIC_LABELS)
const METRIC_ORDER = new Map(METRIC_LABELS.map(([metric], index) => [metric, index]))

function StationMeasurements({ measured }: { measured: LiveStation }) {
  const values = Object.entries(measured.values).sort(
    ([first], [second]) =>
      (METRIC_ORDER.get(first) ?? Number.MAX_SAFE_INTEGER) -
        (METRIC_ORDER.get(second) ?? Number.MAX_SAFE_INTEGER) || first.localeCompare(second, 'hr'),
  )

  if (values.length === 0) {
    return <p>Za ovu postaju trenutačno nema dostupnih vrijednosti.</p>
  }

  return (
    <section className={styles.card} aria-labelledby="zadnja-mjerenja">
      <h2 id="zadnja-mjerenja">Zadnja mjerenja</h2>
      <dl className={styles.values}>
        {values.map(([metric, item]) => (
          <div className={styles.value} key={metric}>
            <dt>{METRIC_NAMES.get(metric) ?? metric}</dt>
            <dd>
              <strong>{formatValue(item.value, item.unit)}</strong>
              <time dateTime={item.observed_at}>{formatDateTime(item.observed_at)}</time>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function StationMetadata({ station }: { station: Station }) {
  return (
    <section className={styles.card} aria-labelledby="podaci-o-postaji">
      <h2 id="podaci-o-postaji">O postaji</h2>
      <dl className={styles.metadata}>
        <div>
          <dt>Izvor</dt>
          <dd>{SOURCE_LABELS[station.source].name}</dd>
        </div>
        <div>
          <dt>Koordinate</dt>
          <dd>{formatCoordinates(station.lat, station.lon)}</dd>
        </div>
        <div>
          <dt>{station.source === 'azo' ? 'Mjerna mreža' : 'Vrsta'}</dt>
          <dd>
            {station.source === 'azo'
              ? station.network
              : station.automatic
                ? 'automatska postaja'
                : 'postaja s motriteljem'}
          </dd>
        </div>
      </dl>
    </section>
  )
}

function StationData({ source, externalId }: { source: StationSource; externalId: string }) {
  const stations = useStations()
  const live = useLive()

  if (stations.status === 'loading') {
    return <Page title="Detalji postaje" lede="Učitavam popis postaja…" />
  }
  if (stations.status === 'error') {
    return (
      <Page title="Detalji postaje" lede="Popis postaja nije dostupan.">
        <p role="alert">{stations.message}</p>
        <Link to="/karta">Povratak na kartu</Link>
      </Page>
    )
  }

  const station = stations.data.stations.find(
    (item) => item.source === source && item.external_id === externalId,
  )
  if (!station) {
    return (
      <Page title="Postaja nije pronađena" lede="Tražena postaja nije u dostupnom popisu.">
        <Link to="/karta">Povratak na kartu</Link>
      </Page>
    )
  }

  const measured =
    live.status === 'ready'
      ? live.data.stations.find(
          (item) => item.source === station.source && item.external_id === station.external_id,
        )
      : undefined
  const pm10Trend = measured?.trends.pm10 ?? []
  const hasTrend = live.status === 'ready' && measured !== undefined && pm10Trend.length > 0

  return (
    <Page title={station.name} lede={`Postaja ${SOURCE_LABELS[station.source].name}`}>
      <Link className={styles.back} to="/karta">
        ← Povratak na kartu
      </Link>
      <div className={hasTrend ? styles.layout : styles.singleColumn}>
        <div className={styles.content}>
          <StationMetadata station={station} />
          {live.status === 'loading' && <p aria-live="polite">Učitavam zadnja mjerenja…</p>}
          {live.status === 'error' && <p role="alert">{live.message}</p>}
          {live.status === 'ready' && !measured && (
            <p>Za ovu postaju nema mjerenja u trenutačnoj snimci.</p>
          )}
          {measured && <StationMeasurements measured={measured} />}
          {live.status === 'ready' && (
            <p className={styles.timestamp}>
              Snimka osvježena{' '}
              <time dateTime={live.data.generated_at}>
                {formatDateTime(live.data.generated_at)}
              </time>
            </p>
          )}
        </div>
        {hasTrend && (
          <div className={styles.chart}>
            <TimeSeriesChart
              title={`PM10 – ${station.name}`}
              unit={measured.values.pm10?.unit ?? 'μg/m³'}
              description="Satne vrijednosti iz posljednjih 48 sati. Praznine znače da mjerenje nije dostupno."
              expectedIntervalMs={HOUR_MS}
              series={[
                {
                  id: 'pm10',
                  label: 'PM10',
                  points: pm10Trend.map(([time, value]) => ({ time, value })),
                },
              ]}
            />
          </div>
        )}
      </div>
    </Page>
  )
}

/** Detalji postaje rade i prije REST API-ja, iz istih podataka koje karta već koristi. */
export function StationDetailPage() {
  const { source, externalId } = useParams()

  if ((source !== 'azo' && source !== 'dhmz') || !externalId) {
    return (
      <Page title="Postaja nije pronađena" lede="Adresa postaje nije valjana.">
        <Link to="/karta">Povratak na kartu</Link>
      </Page>
    )
  }

  return <StationData source={source} externalId={externalId} />
}
