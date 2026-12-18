import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { BackfillPanel } from '../components/BackfillPanel'
import { TimeSeriesChart, type ChartSeries } from '../components/charts/TimeSeriesChart'
import { formatCount, formatShortTime, formatValue } from '../components/map/format'
import { METRIC_LABELS } from '../components/map/metricLabels'
import { Page } from '../components/Page'
import {
  CHART_METRICS,
  type ChartMetric,
  type CityPoint,
  METRIC_UNITS,
} from '../features/explore/citySeries'
import { buildCitySeriesCsv } from '../features/explore/csv'
import {
  cityParams,
  hoursParams,
  MAX_CITIES,
  metricParams,
  parseDashboardFilters,
  TIME_RANGES,
  type TimeRangeHours,
} from '../features/explore/filters'
import { searchPlaces } from '../features/explore/search'
import { useCitySeries } from '../hooks/useCitySeries'
import { type LiveConnection, useLiveUpdates } from '../hooks/useLiveUpdates'
import { useStations } from '../hooks/useStations'
import styles from './DashboardPage.module.css'

const LEDE = 'Kvaliteta zraka i vrijeme u Zagrebu, Rijeci, Splitu, Osijeku i Slavonskom Brodu.'
const STATION_FORMS = { one: 'postaja', few: 'postaje', other: 'postaja' }
const METRIC_NAMES = new Map(METRIC_LABELS)
const RANGE_LABELS: Record<TimeRangeHours, string> = {
  24: 'Zadnja 24 sata',
  48: 'Zadnjih 48 sati',
  168: 'Zadnjih 7 dana',
  720: 'Zadnjih 30 dana',
}
const LIVE_LABELS: Record<LiveConnection, string> = {
  open: 'Uživo: graf se osvježi čim stignu nova mjerenja.',
  // Proxy koji zadržava tok događaja ostavlja vezu u ovom stanju, pa tekst kaže i što vrijedi dotad
  connecting:
    'Spajam se na obavijesti o novim mjerenjima; dotad se graf osvježava svakih 10 minuta.',
  offline: 'Obavijesti o novim mjerenjima nisu dostupne, pa se graf osvježava svakih 10 minuta.',
}

function metricName(metric: ChartMetric): string {
  return METRIC_NAMES.get(metric) ?? metric
}

function latestPoint(points: readonly CityPoint[]): CityPoint | undefined {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index]
    if (point?.value !== null && point?.value !== undefined) return point
  }
  return undefined
}

function downloadCsv(csv: string, metric: ChartMetric, hours: TimeRangeHours): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `zrakhr-${metric}-${String(hours)}h.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 0)
}

export function DashboardPage() {
  const stations = useStations()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')

  const availableCities =
    stations.status === 'ready' ? stations.data.cities.map((city) => city.name) : []
  const filters = parseDashboardFilters(params, availableCities)
  const series = useCitySeries(filters.cities, filters.metric, filters.hours)
  const connection = useLiveUpdates()

  function toggleCity(city: string) {
    const selected = filters.cities.includes(city)
    if (selected && filters.cities.length === 1) return
    if (!selected && filters.cities.length >= MAX_CITIES) return
    const cities = selected
      ? filters.cities.filter((item) => item !== city)
      : [...filters.cities, city]
    setParams(cityParams(params, cities))
  }

  function selectCity(city: string) {
    setParams(cityParams(params, [city]))
    setQuery('')
  }

  if (stations.status === 'loading') {
    return (
      <Page title="Pregled" lede={LEDE}>
        <p role="status">Učitavam popis gradova i postaja…</p>
      </Page>
    )
  }

  if (stations.status === 'error') {
    return (
      <Page title="Pregled" lede={LEDE}>
        <p className={styles.error} role="alert">
          {stations.message} Pokušajte ponovno učitati stranicu.
        </p>
      </Page>
    )
  }

  const label = metricName(filters.metric)
  const unit = METRIC_UNITS[filters.metric]
  const source = filters.metric === 'pm10' || filters.metric === 'pm2_5' ? 'AZO' : 'DHMZ'
  const cityData = series.status === 'ready' ? series.data.cities : []
  const updatedAt = series.status === 'ready' ? series.data.updatedAt : 0
  const chartSeries: ChartSeries[] = cityData.map(({ city, points }) => ({
    id: city,
    label: city,
    points: points.map(({ time, value }) => ({ time, value })),
  }))
  const hasData = cityData.some(({ points }) => points.some(({ value }) => value !== null))
  const searchResults = searchPlaces(stations.data, query)

  return (
    <Page title="Pregled" lede={LEDE}>
      <section className={styles.controls} aria-label="Filtri prikaza">
        <fieldset className={styles.cityFieldset}>
          <legend>Gradovi</legend>
          <p className={styles.hint}>Odaberite do tri grada za usporedbu.</p>
          <div className={styles.cityOptions}>
            {availableCities.map((city) => {
              const selected = filters.cities.includes(city)
              return (
                <label
                  key={city}
                  className={[styles.cityOption, selected && styles.selected]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={
                      selected ? filters.cities.length === 1 : filters.cities.length >= MAX_CITIES
                    }
                    onChange={() => {
                      toggleCity(city)
                    }}
                  />
                  {city}
                </label>
              )
            })}
          </div>
        </fieldset>
        <div className={styles.selectField}>
          <label htmlFor="dashboard-range">Razdoblje</label>
          <select
            id="dashboard-range"
            value={filters.hours}
            onChange={(event) => {
              setParams(hoursParams(params, Number(event.target.value) as TimeRangeHours))
            }}
          >
            {TIME_RANGES.map((hours) => (
              <option key={hours} value={hours}>
                {RANGE_LABELS[hours]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.selectField}>
          <label htmlFor="dashboard-metric">Metrika</label>
          <select
            id="dashboard-metric"
            value={filters.metric}
            onChange={(event) => {
              setParams(metricParams(params, event.target.value as ChartMetric))
            }}
          >
            {CHART_METRICS.map((metric) => (
              <option key={metric} value={metric}>
                {metricName(metric)}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className={styles.chartSection} aria-labelledby="chart-title">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="chart-title">{label} po gradovima</h2>
            <p className={styles.hint}>Satni prosjek dostupnih {source} postaja u svakom gradu.</p>
            <p className={styles.live} data-connection={connection}>
              {LIVE_LABELS[connection]}
              {updatedAt > 0 &&
                ` Zadnje osvježeno: ${formatShortTime(new Date(updatedAt).toISOString())}.`}
            </p>
          </div>
          <button
            className={styles.exportButton}
            type="button"
            disabled={!hasData}
            onClick={() => {
              downloadCsv(buildCitySeriesCsv(cityData, label, unit), filters.metric, filters.hours)
            }}
          >
            Izvezi prikaz u CSV
          </button>
        </div>
        {series.status === 'loading' && <p role="status">Učitavam mjerenja…</p>}
        {series.status === 'error' && (
          <p className={styles.error} role="alert">
            {series.message} Nova provjera je za nekoliko minuta.
          </p>
        )}
        {series.status === 'ready' && (
          <TimeSeriesChart
            title={`${label} po satima za odabrane gradove`}
            description="Praznina u crti znači da za taj sat nema mjerenja. Prosjek uključuje samo postaje koje su javile vrijednost."
            unit={unit}
            series={chartSeries}
          />
        )}
        <p className={styles.sourceNote}>
          Satna mjerenja DHMZ-a i AZO-a s javnog API-ja ZrakHR-a. AZO objavljuje izvorna, još
          nevalidirana mjerenja.
        </p>
      </section>

      {series.status === 'ready' && (
        <section className={styles.summary} aria-label="Zadnje vrijednosti po gradu">
          {cityData.map(({ city, points }) => {
            const point = latestPoint(points)
            return (
              <article key={city} className={styles.summaryCard}>
                <h3>{city}</h3>
                {point?.value === undefined || point.value === null ? (
                  <p className={styles.noValue}>Nema mjerenja u odabranom razdoblju.</p>
                ) : (
                  <>
                    <strong className={styles.value}>{formatValue(point.value, unit)}</strong>
                    <p className={styles.hint}>
                      {formatShortTime(point.time)} ·{' '}
                      {formatCount(point.stationCount, STATION_FORMS)}
                    </p>
                  </>
                )}
              </article>
            )
          })}
        </section>
      )}

      <BackfillPanel cities={availableCities} defaultCity={filters.cities[0]} />

      <section className={styles.searchSection} aria-labelledby="search-title">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="search-title">Pronađi grad ili postaju</h2>
            <p className={styles.hint}>Odaberite grad za graf ili otvorite detalj postaje.</p>
          </div>
        </div>
        <label className={styles.searchLabel} htmlFor="place-search">
          Pretraži naziv ili oznaku postaje
        </label>
        <input
          id="place-search"
          className={styles.searchInput}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          placeholder="npr. Rijeka ili ZAGREB-1"
        />
        {query.trim() && (
          <div className={styles.searchResults}>
            {searchResults.length === 0 ? (
              <p>Nema rezultata za „{query.trim()}”.</p>
            ) : (
              <ul>
                {searchResults.map((result) =>
                  result.kind === 'city' ? (
                    <li key={`city:${result.city.name}`}>
                      <button
                        type="button"
                        onClick={() => {
                          selectCity(result.city.name)
                        }}
                      >
                        <span>Grad</span> {result.city.name}
                      </button>
                    </li>
                  ) : (
                    <li key={`${result.station.source}:${result.station.external_id}`}>
                      <Link
                        to={`/postaja/${result.station.source}/${encodeURIComponent(result.station.external_id)}`}
                      >
                        <span>Postaja</span> {result.station.name}
                      </Link>
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
        )}
      </section>
    </Page>
  )
}
