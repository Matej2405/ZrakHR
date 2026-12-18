import { afterEach, describe, expect, it, vi } from 'vitest'

import { API_URL } from './client'
import { fetchStations } from './stations'

const MAKSIMIR = {
  id: 1,
  source: 'dhmz',
  external_id: 'Zagreb-Maksimir',
  name: 'Zagreb-Maksimir',
  lat: 45.822,
  lon: 16.034,
  city: 'Zagreb',
}
const ZAGREB_1 = {
  id: 2,
  source: 'azo',
  external_id: '155',
  name: 'ZAGREB-1',
  lat: 45.800492,
  lon: 15.974278,
  city: 'Zagreb',
  weather_station_id: 1,
}
/** Točka prognoze Open-Meteo nije mjerna postaja */
const FORECAST = { ...MAKSIMIR, id: 3, source: 'open-meteo-air-quality', external_id: 'Zagreb' }
const NO_COORDINATES = { ...MAKSIMIR, id: 4, external_id: 'Bez-koordinata', lat: null, lon: null }
const CITIES = [{ name: 'Zagreb', lat: 45.815, lon: 15.9819 }]

const json = (data: unknown) =>
  new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })

describe('fetchStations', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('daje gradove i mjerne postaje s koordinatama', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) =>
        Promise.resolve(
          request.url === `${API_URL}/cities`
            ? json(CITIES)
            : json([MAKSIMIR, ZAGREB_1, FORECAST, NO_COORDINATES]),
        ),
      ),
    )

    expect(await fetchStations()).toEqual({ cities: CITIES, stations: [MAKSIMIR, ZAGREB_1] })
  })

  it('grešku API-ja javlja s HTTP statusom', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 503 }))),
    )

    await expect(fetchStations()).rejects.toThrow('API nije vratio podatke (HTTP 503).')
  })
})
