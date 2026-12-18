/** Mjerne postaje i gradovi projekta s API-ja (GET /stations i GET /cities). */

import { api, unwrap } from './client'
import type { components } from './schema'

export type StationSource = 'dhmz' | 'azo'

export type City = components['schemas']['CityOut']

type ApiStation = components['schemas']['StationOut']

/** Postaja mjerenja (DHMZ ili AZO) s koordinatama; prognoze Open-Meteo nisu mjerne postaje */
export type Station = ApiStation & { source: StationSource; lat: number; lon: number }

export interface StationList {
  cities: City[]
  stations: Station[]
}

function isStation(station: ApiStation): station is Station {
  return (
    (station.source === 'dhmz' || station.source === 'azo') &&
    station.lat !== null &&
    station.lon !== null
  )
}

export async function fetchStations(signal?: AbortSignal): Promise<StationList> {
  const [stations, cities] = await Promise.all([
    api.GET('/stations', { signal }),
    api.GET('/cities', { signal }),
  ])
  return { cities: unwrap(cities), stations: unwrap(stations).filter(isStation) }
}
