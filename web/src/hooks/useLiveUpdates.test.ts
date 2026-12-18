import { act, renderHook } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type CollectionRun, EVENTS_URL } from '../api/events'
import { FakeEventSource } from '../test/eventSource'
import { QueryWrapper } from '../test/query'
import { RECONNECT_MS, useLiveUpdates } from './useLiveUpdates'

const run = (source: string, records: number): CollectionRun => ({
  id: 7,
  source,
  status: 'ok',
  started_at: '2026-11-24T08:00:02Z',
  finished_at: '2026-11-24T08:00:09Z',
  records,
  rejected: 0,
  message: null,
})

function connection(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1)
  if (!source) throw new Error('veza na /events nije otvorena')
  return source
}

describe('useLiveUpdates', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('osvježava mjerenja samo kad prikupljanje spremi nova', () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const { result } = renderHook(() => useLiveUpdates(), { wrapper: QueryWrapper })

    expect(connection().url).toBe(EVENTS_URL)
    expect(result.current).toBe('connecting')
    act(() => {
      connection().open()
    })
    expect(result.current).toBe('open')

    act(() => {
      connection().emit('collection', run('dhmz', 0))
      connection().emit('collection', run('open-meteo-weather', 48))
    })
    expect(invalidate).not.toHaveBeenCalled()

    act(() => {
      connection().emit('collection', run('azo', 12))
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['measurements'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['live'] })
  })

  it('nakon prekida se spaja ponovno i dohvaća ono što je propustio', () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const { result } = renderHook(() => useLiveUpdates(), { wrapper: QueryWrapper })
    act(() => {
      connection().open()
    })

    act(() => {
      connection().fail()
    })
    expect(result.current).toBe('connecting')
    act(() => {
      connection().open()
    })

    expect(result.current).toBe('open')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['measurements'] })
  })

  it('kad preglednik odustane od veze, nakon pauze otvara novu', () => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(() => useLiveUpdates(), { wrapper: QueryWrapper })
    const first = connection()

    act(() => {
      first.fail(true)
    })
    expect(result.current).toBe('offline')
    act(() => {
      vi.advanceTimersByTime(RECONNECT_MS)
    })

    expect(FakeEventSource.instances).toHaveLength(2)
    expect(result.current).toBe('connecting')
    unmount()
    expect(connection().readyState).toBe(FakeEventSource.CLOSED)
  })
})
