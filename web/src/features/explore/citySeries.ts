import type { Measurement } from '../../api/measurements'

const HOUR_MS = 60 * 60 * 1000
const INSTANT_WITH_TIMEZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

/** Metrike grafa na pregledu: PM s AZO-ovih postaja, vrijeme s DHMZ-ovih */
export const CHART_METRICS = ['pm10', 'pm2_5', 'temperature_2m', 'wind_speed_10m'] as const
export type ChartMetric = (typeof CHART_METRICS)[number]

/** Jedinica metrike i kad u rasponu nema mjerenja (os grafa, kartice i CSV) */
export const METRIC_UNITS: Record<ChartMetric, string> = {
  pm10: 'μg/m³',
  pm2_5: 'μg/m³',
  temperature_2m: '°C',
  wind_speed_10m: 'm/s',
}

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
