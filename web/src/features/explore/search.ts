import type { City, Station, StationsExport } from '../../api/stations'

export type PlaceResult = { kind: 'city'; city: City } | { kind: 'station'; station: Station }

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('hr').replaceAll('đ', 'd')
}

/** Lokalna pretraga mjesta u trenutačnom izvozu, bez dodatnog zahtjeva izvorima. */
export function searchPlaces(data: StationsExport, query: string, limit = 8): PlaceResult[] {
  const term = fold(query.trim())
  if (!term) return []

  const cities: PlaceResult[] = data.cities
    .filter((city) => fold(city.name).includes(term))
    .map((city) => ({ kind: 'city', city }))
  const stations: PlaceResult[] = data.stations
    .filter(
      (station) => fold(station.name).includes(term) || fold(station.external_id).includes(term),
    )
    .map((station) => ({ kind: 'station', station }))

  return [...cities, ...stations].slice(0, Math.max(0, limit))
}
