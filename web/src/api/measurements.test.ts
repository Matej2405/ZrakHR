import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchCityMeasurements, type Measurement } from './measurements'

const measurement = (observed_at: string): Measurement => ({
  station_id: 1,
  metric: 'pm10',
  observed_at,
  value: 10,
  unit: 'μg/m³',
})

const page = (total: number, offset: number, items: Measurement[]) =>
  new Response(JSON.stringify({ total, limit: 10_000, offset, items }), {
    headers: { 'Content-Type': 'application/json' },
  })

describe('fetchCityMeasurements', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('dohvaća stranice dok ne stignu sva mjerenja', async () => {
    const fetch = vi
      .fn<(request: Request) => Promise<Response>>()
      .mockResolvedValueOnce(
        page(3, 0, [measurement('2026-11-24T06:00:00Z'), measurement('2026-11-24T07:00:00Z')]),
      )
      .mockResolvedValueOnce(page(3, 2, [measurement('2026-11-24T08:00:00Z')]))
    vi.stubGlobal('fetch', fetch)

    const items = await fetchCityMeasurements({
      city: 'Zagreb',
      metric: 'pm10',
      from: '2026-11-24T06:00:00Z',
      to: '2026-11-24T09:00:00Z',
    })

    expect(items).toHaveLength(3)
    const offsets = fetch.mock.calls.map(([request]) =>
      new URL(request.url).searchParams.get('offset'),
    )
    expect(offsets).toEqual(['0', '2'])
  })
})
