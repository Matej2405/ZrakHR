/** Mjerenja s REST API-ja (GET /measurements), koji ih vraća u stranicama. */

import { api, unwrap } from './client'
import type { components } from './schema'

export type Measurement = components['schemas']['MeasurementOut']

/** Najveća stranica koju API dopušta (MAX_PAGE u zrakhr/api.py) */
const PAGE_SIZE = 10_000

export interface CityMeasurementsQuery {
  city: string
  metric: string
  /** Početak raspona (uključen), ISO 8601 s vremenskom zonom */
  from: string
  /** Kraj raspona (nije uključen) */
  to: string
}

/** Sva mjerenja grada za metriku u rasponu; stranice se dohvaćaju dok ne stignu sve. */
export async function fetchCityMeasurements(
  query: CityMeasurementsQuery,
  signal?: AbortSignal,
): Promise<Measurement[]> {
  const items: Measurement[] = []
  for (;;) {
    const page = unwrap(
      await api.GET('/measurements', {
        params: { query: { ...query, limit: PAGE_SIZE, offset: items.length } },
        signal,
      }),
    )
    items.push(...page.items)
    if (page.items.length === 0 || items.length >= page.total) return items
  }
}
