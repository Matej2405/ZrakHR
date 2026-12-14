import { describe, expect, it } from 'vitest'

import type { CitySeries } from './citySeries'
import { buildCitySeriesCsv } from './csv'

describe('CSV izvoz', () => {
  it('poravnava gradove po UTC satu i ostavlja prazninu kad nema mjerenja', () => {
    const series: CitySeries[] = [
      {
        city: 'Zagreb',
        points: [
          { time: '2026-12-06T10:00:00Z', value: 22.5, stationCount: 2 },
          { time: '2026-12-06T11:00:00Z', value: null, stationCount: 0 },
        ],
      },
      {
        city: 'Rijeka',
        points: [{ time: '2026-12-06T11:00:00Z', value: 8, stationCount: 1 }],
      },
    ]
    expect(buildCitySeriesCsv(series, 'PM10', 'μg/m³')).toBe(
      'vrijeme_utc,Zagreb PM10 (μg/m³),Zagreb broj postaja,Rijeka PM10 (μg/m³),Rijeka broj postaja\r\n' +
        '2026-12-06T10:00:00Z,22.5,2,,0\r\n' +
        '2026-12-06T11:00:00Z,,0,8,1\r\n',
    )
  })

  it('štiti naziv grada od CSV formule', () => {
    expect(buildCitySeriesCsv([{ city: '=1+1', points: [] }], 'PM10', 'μg/m³')).toContain(
      "'=1+1 PM10",
    )
  })

  it('naziv metrike sa zarezom (PM2,5) stavlja u navodnike', () => {
    expect(buildCitySeriesCsv([{ city: 'Split', points: [] }], 'PM2,5', 'μg/m³')).toBe(
      'vrijeme_utc,"Split PM2,5 (μg/m³)",Split broj postaja\r\n',
    )
  })
})
