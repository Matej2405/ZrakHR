import { describe, expect, it } from 'vitest'

import type { LiveSnapshot } from '../../api/live'
import type { Measurement } from '../../api/measurements'
import type { StationsExport } from '../../api/stations'
import { MAKSIMIR, OSIJEK_2, OSIJEK_2_PM25, STATIONS_EXPORT, ZAGREB_1 } from '../../test/fixtures'
import { buildCitySeries, cityPoints, hourWindow } from './citySeries'

const stations: StationsExport = {
  ...STATIONS_EXPORT,
  stations: [
    { ...ZAGREB_1, city: 'Zagreb' },
    { ...ZAGREB_1, external_id: '156', name: 'ZAGREB-2', city: 'Zagreb' },
    { ...OSIJEK_2, city: 'Osijek' },
    OSIJEK_2_PM25,
    MAKSIMIR,
  ],
}

const snapshot: LiveSnapshot = {
  generated_at: '2026-11-24T08:05:00Z',
  stations: [
    {
      source: 'azo',
      external_id: '155',
      values: {},
      trends: {
        pm10: [
          ['2026-11-24T05:00:00Z', 10],
          ['2026-11-24T06:00:00Z', 20],
          ['2026-11-24T06:00:00Z', 22],
          ['2026-11-24T07:00:00Z', 40],
          ['2026-11-24T09:00:00Z', 99],
          ['nije datum', 99],
        ],
        pm2_5: [['2026-11-24T06:00:00Z', 12]],
      },
    },
    {
      source: 'azo',
      external_id: '156',
      values: {},
      trends: {
        pm10: [
          ['2026-11-24T05:00:00Z', 30],
          ['2026-11-24T06:00:00Z', 30],
        ],
      },
    },
    {
      source: 'azo',
      external_id: '299',
      values: {},
      trends: { pm10: [['2026-11-24T06:00:00Z', 50]] },
    },
    {
      source: 'azo',
      external_id: '300',
      values: {},
      trends: { pm10: [['2026-11-24T06:00:00Z', 1000]] },
    },
    {
      source: 'dhmz',
      external_id: 'Zagreb-Maksimir',
      values: {},
      trends: { pm10: [['2026-11-24T06:00:00Z', 1000]] },
    },
  ],
}

describe('buildCitySeries', () => {
  it('računa prosjek raspoloživih AZO postaja i čuva prazne sate', () => {
    const [zagreb, osijek] = buildCitySeries(stations, snapshot, ['Zagreb', 'Osijek'], 24, 'pm10')

    expect(zagreb?.points).toHaveLength(24)
    expect(zagreb?.points[0]?.time).toBe('2026-11-23T09:00:00Z')
    expect(zagreb?.points.at(-1)).toEqual({
      time: '2026-11-24T08:00:00Z',
      value: null,
      stationCount: 0,
    })
    expect(zagreb?.points.find((point) => point.time === '2026-11-24T05:00:00Z')).toEqual({
      time: '2026-11-24T05:00:00Z',
      value: 20,
      stationCount: 2,
    })
    expect(zagreb?.points.find((point) => point.time === '2026-11-24T06:00:00Z')).toEqual({
      time: '2026-11-24T06:00:00Z',
      value: 26,
      stationCount: 2,
    })
    expect(
      zagreb?.points.find((point) => point.time === '2026-11-24T07:00:00Z')?.stationCount,
    ).toBe(1)
    expect(osijek?.points.find((point) => point.time === '2026-11-24T06:00:00Z')?.value).toBe(50)
  })

  it('vraća 48 satnih mjesta odabrane metrike i zanemaruje ponovljeni odabir grada', () => {
    const series = buildCitySeries(stations, snapshot, ['Zagreb', 'Zagreb'], 48, 'pm2_5')

    expect(series).toHaveLength(1)
    expect(series[0]?.points).toHaveLength(48)
    expect(series[0]?.points[0]?.time).toBe('2026-11-22T09:00:00Z')
    expect(series[0]?.points.filter((point) => point.value !== null)).toEqual([
      { time: '2026-11-24T06:00:00Z', value: 12, stationCount: 1 },
    ])
  })

  it('nevaljano vrijeme nastanka daje prazan niz bez nevaljanih datuma na osi', () => {
    expect(
      buildCitySeries(
        stations,
        { ...snapshot, generated_at: '2026-11-24T08:05:00' },
        ['Zagreb'],
        24,
        'pm10',
      ),
    ).toEqual([{ city: 'Zagreb', points: [] }])
  })
})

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
