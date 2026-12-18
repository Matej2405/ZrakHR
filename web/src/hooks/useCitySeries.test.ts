import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Measurement } from '../api/measurements'
import type { ChartMetric } from '../features/explore/citySeries'
import { QueryWrapper } from '../test/query'
import { useCitySeries } from './useCitySeries'

const page = (items: Measurement[]) =>
  new Response(JSON.stringify({ total: items.length, limit: 10_000, offset: 0, items }), {
    headers: { 'Content-Type': 'application/json' },
  })

const PM10 = [
  { station_id: 1, metric: 'pm10', observed_at: '2026-11-24T08:00:00Z', value: 20, unit: 'μg/m³' },
]

/** Prvi dohvat vraća mjerenja, a sljedeći čeka zauvijek, kao spor odgovor API-ja */
function serveOnceThenWait() {
  const fetch = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockResolvedValueOnce(page(PM10))
    .mockReturnValue(new Promise<Response>(() => undefined))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('useCitySeries', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('kad počne novi sat, prikaz ostaje dok stižu mjerenja novog raspona', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T08:59:30Z'))
    const fetch = serveOnceThenWait()
    const { result } = renderHook(() => useCitySeries(['Zagreb'], 'pm10', 24), {
      wrapper: QueryWrapper,
    })
    await advance(0)
    expect(result.current.status).toBe('ready')

    await advance(30_000)

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('ready')
  })

  it('druga metrika ne prikazuje vrijednosti prethodne dok ne stigne', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T08:25:00Z'))
    serveOnceThenWait()
    const { result, rerender } = renderHook(
      ({ metric }: { metric: ChartMetric }) => useCitySeries(['Zagreb'], metric, 24),
      { wrapper: QueryWrapper, initialProps: { metric: 'pm10' as ChartMetric } },
    )
    await advance(0)
    expect(result.current.status).toBe('ready')

    rerender({ metric: 'temperature_2m' })
    await advance(0)

    expect(result.current.status).toBe('loading')
  })
})
