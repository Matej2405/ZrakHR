import { describe, expect, it } from 'vitest'

import { STATIONS_EXPORT, ZAGREB_1 } from '../../test/fixtures'
import { searchPlaces } from './search'

describe('lokalna pretraga', () => {
  it('nalazi grad prije postaja i ne razlikuje velika slova', () => {
    expect(searchPlaces(STATIONS_EXPORT, 'ZAGREB').map((item) => item.kind)).toEqual([
      'city',
      'station',
      'station',
    ])
  })

  it('nalazi i dijakritičke znakove bez njihovog upisa', () => {
    const data = {
      ...STATIONS_EXPORT,
      stations: [...STATIONS_EXPORT.stations, { ...ZAGREB_1, name: 'Đakovo' }],
    }
    expect(searchPlaces(data, 'dakovo').map((item) => item.kind)).toEqual(['station'])
  })

  it('prazan upit ne izlistava cijeli izvoz, a rezultat je ograničen', () => {
    expect(searchPlaces(STATIONS_EXPORT, ' ')).toEqual([])
    expect(searchPlaces(STATIONS_EXPORT, 'o', 2)).toHaveLength(2)
  })
})
