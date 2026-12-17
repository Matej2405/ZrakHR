import { useQueries } from '@tanstack/react-query'

import { fetchCityMeasurements, type Measurement } from '../api/measurements'
import {
  type ChartMetric,
  cityPoints,
  type CitySeries,
  hourWindow,
} from '../features/explore/citySeries'
import { LIVE_REFRESH_MS } from './useLive'
import type { QueryState } from './useQueryState'

const HOUR_MS = 60 * 60 * 1000

/** Mjerenja grada i zadnji sat raspona za koji su dohvaćena */
interface CityWindow {
  last: number
  measurements: Measurement[]
}

function iso(timestamp: number): string {
  return new Date(timestamp).toISOString().replace('.000Z', 'Z')
}

/**
 * Satni nizovi odabranih gradova s API-ja, po upit za grad. Raspon se računa pri dohvatu, a ne pri
 * prikazu, pa svako osvježavanje (svakih 10 minuta, kao i snimka) donese i raspon do tekućeg sata.
 */
export function useCitySeries(
  cities: readonly string[],
  metric: ChartMetric,
  hours: number,
): QueryState<CitySeries[]> {
  return useQueries({
    queries: cities.map((city) => ({
      queryKey: ['measurements', city, metric, hours],
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CityWindow> => {
        const { first, last } = hourWindow(Date.now(), hours)
        const measurements = await fetchCityMeasurements(
          { city, metric, from: iso(first), to: iso(last + HOUR_MS) },
          signal,
        )
        return { last, measurements }
      },
      refetchInterval: LIVE_REFRESH_MS,
    })),
    combine: (results): QueryState<CitySeries[]> => {
      const failed = results.find((result) => result.data === undefined && result.error !== null)
      if (failed?.error) return { status: 'error', message: failed.error.message }
      const windows: CityWindow[] = []
      for (const result of results) {
        if (result.data === undefined) return { status: 'loading' }
        windows.push(result.data)
      }
      // Dohvati na granici sata mogu završiti u različitim satima; gradovi dijele isti raspon
      const last = Math.max(...windows.map((window) => window.last))
      return {
        status: 'ready',
        data: windows.map((window, index) => ({
          city: cities[index] ?? '',
          points: cityPoints(window.measurements, last, hours),
        })),
      }
    },
  })
}
