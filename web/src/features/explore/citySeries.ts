import type { LiveSnapshot } from '../../api/live'
import { liveIndex } from '../../api/live'
import type { Measurement } from '../../api/measurements'
import type { StationsExport } from '../../api/stations'

const HOUR_MS = 60 * 60 * 1000
const INSTANT_WITH_TIMEZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

/** Metrike za koje snimka nosi 48-satne nizove (TREND_METRICS u zrakhr/live.py) */
export const CHART_METRICS = ['pm10', 'pm2_5'] as const
export type ChartMetric = (typeof CHART_METRICS)[number]

export interface CityPoint {
  time: string
  /** Prosjek raspoloživih AZO postaja u tom gradu i satu; null označava prazninu. */
  value: number | null
  stationCount: number
}

export interface CitySeries {
  city: string
  points: CityPoint[]
}

function parseInstant(value: string): number {
  return INSTANT_WITH_TIMEZONE.test(value) ? Date.parse(value) : Number.NaN
}

function hourLabel(timestamp: number): string {
  return new Date(timestamp).toISOString().replace('.000Z', 'Z')
}

/**
 * Gradski PM10 ili PM2.5 za zadnja 24/48 sata iz postojeće javne snimke.
 *
 * U prosjek ulaze samo AZO postaje koje kolektor prikuplja i kojima je izvoz dodijelio grad.
 * Svaki sat ima zasebno mjesto, pa graf ne smije spojiti mjerenja preko praznine. Broj postaja
 * može se mijenjati od sata do sata; ovo nije vremenski prosjek niti ponder po stanovnicima.
 */
export function buildCitySeries(
  stations: StationsExport,
  snapshot: LiveSnapshot,
  cities: string[],
  hours: 24 | 48,
  metric: ChartMetric,
): CitySeries[] {
  const selectedCities = [...new Set(cities)]
  const generatedAt = parseInstant(snapshot.generated_at)
  if (!Number.isFinite(generatedAt)) {
    // Pokvareno vrijeme izvora ne smije proizvesti nevaljane oznake na osi ili srušiti prikaz.
    return selectedCities.map((city) => ({ city, points: [] }))
  }

  const lastHour = Math.floor(generatedAt / HOUR_MS) * HOUR_MS
  const firstHour = lastHour - (hours - 1) * HOUR_MS
  const live = liveIndex(snapshot)
  const stationIdsByCity = new Map<string, Set<string>>()

  for (const station of stations.stations) {
    if (station.source !== 'azo' || station.city === undefined) continue
    const ids = stationIdsByCity.get(station.city) ?? new Set<string>()
    ids.add(station.external_id)
    stationIdsByCity.set(station.city, ids)
  }

  return selectedCities.map((city) => {
    const totals = new Map<number, { sum: number; count: number }>()

    for (const id of stationIdsByCity.get(city) ?? []) {
      const station = live.get(`azo:${id}`)
      if (!station) continue

      // Jedna postaja doprinosi najviše jednom vrijednošću po satu.
      const readings = new Map<number, number>()
      for (const [time, value] of station.trends[metric] ?? []) {
        const timestamp = parseInstant(time)
        if (
          !Number.isFinite(timestamp) ||
          timestamp % HOUR_MS !== 0 ||
          timestamp < firstHour ||
          timestamp > lastHour ||
          timestamp > generatedAt ||
          !Number.isFinite(value)
        ) {
          continue
        }
        readings.set(timestamp, value)
      }

      for (const [timestamp, value] of readings) {
        const total = totals.get(timestamp) ?? { sum: 0, count: 0 }
        total.sum += value
        total.count += 1
        totals.set(timestamp, total)
      }
    }

    const points = Array.from({ length: hours }, (_, index): CityPoint => {
      const timestamp = firstHour + index * HOUR_MS
      const total = totals.get(timestamp)
      return {
        time: hourLabel(timestamp),
        value: total ? total.sum / total.count : null,
        stationCount: total?.count ?? 0,
      }
    })

    return { city, points }
  })
}

/** Prvi i zadnji sat prikaza (početci sati u ms); zadnji je sat u kojem je trenutak now. */
export function hourWindow(now: number, hours: number): { first: number; last: number } {
  const last = Math.floor(now / HOUR_MS) * HOUR_MS
  return { first: last - (hours - 1) * HOUR_MS, last }
}

/**
 * Satni prosjek grada iz mjerenja njegovih postaja (AZO za PM, DHMZ za vrijeme), za hours sati
 * do sata last. Svaki sat ima zasebno mjesto, pa graf ne spaja mjerenja preko praznine; postaja
 * doprinosi najviše jednom vrijednošću po satu, a broj postaja može se mijenjati od sata do sata.
 */
export function cityPoints(
  measurements: readonly Measurement[],
  last: number,
  hours: number,
): CityPoint[] {
  const first = last - (hours - 1) * HOUR_MS
  const byHour = new Map<number, Map<number, number>>()

  for (const { station_id, observed_at, value } of measurements) {
    const timestamp = parseInstant(observed_at)
    if (
      !Number.isFinite(timestamp) ||
      timestamp % HOUR_MS !== 0 ||
      timestamp < first ||
      timestamp > last ||
      !Number.isFinite(value)
    ) {
      continue
    }
    const stations = byHour.get(timestamp) ?? new Map<number, number>()
    stations.set(station_id, value)
    byHour.set(timestamp, stations)
  }

  return Array.from({ length: hours }, (_, index): CityPoint => {
    const timestamp = first + index * HOUR_MS
    const values = [...(byHour.get(timestamp)?.values() ?? [])]
    return {
      time: hourLabel(timestamp),
      value:
        values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      stationCount: values.length,
    }
  })
}
