import { describe, expect, it } from 'vitest'

import type { Measurement } from '../../api/measurements'
import { cityPoints, hourWindow } from './citySeries'

const measurement = (station_id: number, observed_at: string, value: number): Measurement => ({
  station_id,
  metric: 'pm10',
  observed_at,
  value,
  unit: 'μg/m³',
})

describe('cityPoints', () => {
  const last = Date.parse('2026-11-24T08:00:00Z')

  it('računa prosjek postaja po satu i čuva prazninu kad nema mjerenja', () => {
    const points = cityPoints(
      [
        measurement(1, '2026-11-24T06:00:00Z', 20),
        measurement(2, '2026-11-24T06:00:00Z', 30),
        measurement(1, '2026-11-24T07:00:00Z', 40),
      ],
      last,
      3,
    )

    expect(points).toEqual([
      { time: '2026-11-24T06:00:00Z', value: 25, stationCount: 2 },
      { time: '2026-11-24T07:00:00Z', value: 40, stationCount: 1 },
      { time: '2026-11-24T08:00:00Z', value: null, stationCount: 0 },
    ])
  })

  it('zanemaruje ponovljeni sat postaje, vremena izvan raspona i nevaljana vremena', () => {
    const points = cityPoints(
      [
        measurement(1, '2026-11-24T07:00:00Z', 10),
        measurement(1, '2026-11-24T07:00:00Z', 14),
        measurement(2, '2026-11-24T05:00:00Z', 99),
        measurement(2, '2026-11-24T09:00:00Z', 99),
        measurement(2, '2026-11-24T07:30:00Z', 99),
        measurement(2, 'nije datum', 99),
      ],
      last,
      3,
    )

    expect(points.map(({ value }) => value)).toEqual([null, 14, null])
  })
})

describe('hourWindow', () => {
  it('raspon završava satom u kojem je trenutak', () => {
    expect(hourWindow(Date.parse('2026-11-24T08:25:00Z'), 24)).toEqual({
      first: Date.parse('2026-11-23T09:00:00Z'),
      last: Date.parse('2026-11-24T08:00:00Z'),
    })
  })
})
