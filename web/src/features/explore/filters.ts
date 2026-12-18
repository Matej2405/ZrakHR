import { CHART_METRICS, type ChartMetric } from './citySeries'

export const MAX_CITIES = 3

/** Rasponi grafa u satima: 24 h, 48 h, 7 dana i 30 dana */
export const TIME_RANGES = [24, 48, 168, 720] as const
export type TimeRangeHours = (typeof TIME_RANGES)[number]

export interface DashboardFilters {
  cities: string[]
  hours: TimeRangeHours
  metric: ChartMetric
}

/** Čita samo poznate gradove i podržane raspone; isti URL daje isti prikaz. */
export function parseDashboardFilters(
  params: URLSearchParams,
  availableCities: readonly string[],
): DashboardFilters {
  const allowed = new Set(availableCities)
  const requested = [...new Set(params.getAll('city'))]
    .filter((city) => allowed.has(city))
    .slice(0, MAX_CITIES)

  const fallback = allowed.has('Zagreb') ? 'Zagreb' : availableCities[0]
  const cities = requested.length > 0 ? requested : fallback ? [fallback] : []

  return {
    cities,
    hours: TIME_RANGES.find((range) => String(range) === params.get('hours')) ?? 48,
    metric: CHART_METRICS.find((metric) => metric === params.get('metric')) ?? 'pm10',
  }
}

export function cityParams(params: URLSearchParams, cities: readonly string[]): URLSearchParams {
  const next = new URLSearchParams(params)
  next.delete('city')
  cities.forEach((city) => {
    next.append('city', city)
  })
  return next
}

export function hoursParams(params: URLSearchParams, hours: TimeRangeHours): URLSearchParams {
  const next = new URLSearchParams(params)
  next.set('hours', String(hours))
  return next
}

export function metricParams(params: URLSearchParams, metric: ChartMetric): URLSearchParams {
  const next = new URLSearchParams(params)
  next.set('metric', metric)
  return next
}
