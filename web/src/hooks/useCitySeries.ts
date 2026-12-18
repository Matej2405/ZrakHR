import { useQueries, useQueryClient } from '@tanstack/react-query'

import { fetchCityMeasurements, type Measurement } from '../api/measurements'
import {
  type ChartMetric,
  cityPoints,
  type CitySeries,
  hourWindow,
} from '../features/explore/citySeries'
import { useCurrentHour } from './useCurrentHour'
import { LIVE_REFRESH_MS } from './useLive'
import type { QueryState } from './useQueryState'

const HOUR_MS = 60 * 60 * 1000

export interface CitySeriesView {
  cities: CitySeries[]
  /** Kad su mjerenja zadnji put stigla s API-ja (ms); 0 dok za tekući sat još nisu stigla */
  updatedAt: number
}

function iso(timestamp: number): string {
  return new Date(timestamp).toISOString().replace('.000Z', 'Z')
}

/**
 * Satni nizovi odabranih gradova s API-ja, po upit za grad. Sat je dio upita, pa s novim satom
 * svi gradovi dobiju isti, pomaknuti raspon; podaci se osvježavaju svakih 10 minuta, kao i snimka.
 */
export function useCitySeries(
  cities: readonly string[],
  metric: ChartMetric,
  hours: number,
): QueryState<CitySeriesView> {
  const queryClient = useQueryClient()
  const { first, last } = hourWindow(useCurrentHour(), hours)
  return useQueries({
    queries: cities.map((city) => ({
      queryKey: ['measurements', city, metric, hours, last],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchCityMeasurements({ city, metric, from: iso(first), to: iso(last + HOUR_MS) }, signal),
      // S novim satom prikaz ostaje na mjerenjima prethodnog sata istog prikaza dok stižu nova;
      // za drugi grad, metriku ili raspon takvih podataka nema, pa se prikazuje učitavanje
      placeholderData: () =>
        queryClient.getQueryData<Measurement[]>([
          'measurements',
          city,
          metric,
          hours,
          last - HOUR_MS,
        ]),
      refetchInterval: LIVE_REFRESH_MS,
    })),
    combine: (results): QueryState<CitySeriesView> => {
      const failed = results.find((result) => result.data === undefined && result.error !== null)
      if (failed?.error) return { status: 'error', message: failed.error.message }
      const series: CitySeries[] = []
      for (const [index, result] of results.entries()) {
        if (result.data === undefined) return { status: 'loading' }
        series.push({ city: cities[index] ?? '', points: cityPoints(result.data, last, hours) })
      }
      const updatedAt = Math.max(0, ...results.map((result) => result.dataUpdatedAt))
      return { status: 'ready', data: { cities: series, updatedAt } }
    },
  })
}
