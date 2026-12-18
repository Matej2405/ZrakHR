/** Zadnja mjerenja svih postaja s API-ja (GET /live), za kartu i oblačiće postaja. */

import { api, unwrap } from './client'
import type { components } from './schema'
import type { StationSource } from './stations'

export type LiveValue = components['schemas']['LiveValue']
export type LiveStation = components['schemas']['LiveStation']
export type LiveSnapshot = components['schemas']['LiveSnapshot']

export async function fetchLive(signal?: AbortSignal): Promise<LiveSnapshot> {
  // openapi-fetch parove [vrijeme, vrijednost] u tipu odgovora širi u (string | number)[], a shema
  // /live jamči parove
  return unwrap(await api.GET('/live', { signal })) as LiveSnapshot
}

/** Ključ postaje, isti za popis postaja i snimku mjerenja */
export function liveKey(source: StationSource, externalId: string): string {
  return `${source}:${externalId}`
}

export function liveIndex(snapshot: LiveSnapshot): Map<string, LiveStation> {
  return new Map(
    snapshot.stations.map((station) => [liveKey(station.source, station.external_id), station]),
  )
}
