import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useCurrentHour } from './useCurrentHour'

describe('useCurrentHour', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('vraća početak tekućeg sata i mijenja ga kad počne novi sat', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T08:59:30Z'))
    const { result } = renderHook(() => useCurrentHour())

    expect(result.current).toBe(Date.parse('2026-11-24T08:00:00Z'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })

    expect(result.current).toBe(Date.parse('2026-11-24T09:00:00Z'))
  })
})
