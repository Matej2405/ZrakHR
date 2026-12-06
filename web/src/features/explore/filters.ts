import type { ChartMetric } from './citySeries'

export const MAX_CITIES = 3

export type TimeRangeHours = 24 | 48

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
    hours: params.get('hours') === '24' ? 24 : 48,
    metric: params.get('metric') === 'pm2_5' ? 'pm2_5' : 'pm10',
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
