import type { LiveSnapshot } from '../api/live'
import type { Station, StationList } from '../api/stations'

const UG = 'μg/m³'

// Oznake postaja su stvarne AZO-ove oznake, iste kao u bazi i na API-ju
export const OSIJEK_2: Station = {
  id: 3,
  source: 'azo',
  external_id: '299',
  name: 'OSIJEK-2',
  lat: 45.557722,
  lon: 18.730861,
  city: 'Osijek',
}

/** Postaja na istim koordinatama kao OSIJEK-2, kao u stvarnom AZO-ovu popisu */
export const OSIJEK_2_PM25: Station = {
  ...OSIJEK_2,
  id: 4,
  external_id: '300',
  name: 'OSIJEK-2 PPI PM2,5',
}

export const ZAGREB_1: Station = {
  id: 2,
  source: 'azo',
  external_id: '155',
  name: 'ZAGREB-1',
  lat: 45.800492,
  lon: 15.974278,
  city: 'Zagreb',
}

export const MAKSIMIR: Station = {
  id: 1,
  source: 'dhmz',
  external_id: 'Zagreb-Maksimir',
  name: 'Zagreb-Maksimir',
  lat: 45.822,
  lon: 16.034,
  city: 'Zagreb',
}

/** Mali popis: 3 postaje AZO-a na 2 lokacije i 1 postaja DHMZ-a */
export const STATIONS: StationList = {
  cities: [
    { name: 'Zagreb', lat: 45.815, lon: 15.9819 },
    { name: 'Osijek', lat: 45.555, lon: 18.6955 },
  ],
  stations: [OSIJEK_2, OSIJEK_2_PM25, ZAGREB_1, MAKSIMIR],
}

/**
 * Snimka mjerenja: OSIJEK-2 iznad granice EU; Maksimir s vremenom, a promjenom tlaka iz ranijeg
 * sata, kao kod stvarnih postaja koje je ne mjere svaki sat; ZAGREB-1 bez svježeg mjerenja
 */
export const LIVE_SNAPSHOT: LiveSnapshot = {
  generated_at: '2026-11-24T08:05:00Z',
  stations: [
    {
      source: 'azo',
      external_id: '299',
      values: {
        pm10: { value: 62.4, unit: UG, observed_at: '2026-11-24T07:00:00Z' },
        pm2_5: { value: 41, unit: UG, observed_at: '2026-11-24T07:00:00Z' },
      },
      trends: {
        pm10: [
          ['2026-11-24T05:00:00Z', 48.1],
          ['2026-11-24T06:00:00Z', 55],
          ['2026-11-24T07:00:00Z', 62.4],
        ],
        pm2_5: [['2026-11-24T07:00:00Z', 41]],
      },
    },
    {
      source: 'dhmz',
      external_id: 'Zagreb-Maksimir',
      values: {
        temperature_2m: { value: 4.2, unit: '°C', observed_at: '2026-11-24T08:00:00Z' },
        relative_humidity_2m: { value: 87, unit: '%', observed_at: '2026-11-24T08:00:00Z' },
        wind_speed_10m: { value: 2.1, unit: 'm/s', observed_at: '2026-11-24T08:00:00Z' },
        wind_direction_10m: { value: 225, unit: '°', observed_at: '2026-11-24T08:00:00Z' },
        pressure_tendency: { value: 0.8, unit: 'hPa', observed_at: '2026-11-24T06:00:00Z' },
      },
      trends: {},
    },
  ],
}
