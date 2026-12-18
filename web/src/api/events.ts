/** Obavijesti API-ja o završenim prikupljanjima (GET /events, Server-Sent Events). */

import { API_URL } from './client'

export const EVENTS_URL = `${API_URL}/events`

/** Podaci događaja collection: redak iz tablice collection_runs */
export interface CollectionRun {
  id: number
  source: string
  status: string
  started_at: string
  finished_at: string
  records: number
  rejected: number
  message: string | null
}

/** Izvori mjerenja na grafovima; prognoze Open-Meteo grafove ne mijenjaju */
const MEASUREMENT_SOURCES = new Set(['dhmz', 'azo'])

/** Prikupljanje je spremilo nova mjerenja, pa grafove treba ponovno dohvatiti */
export function hasNewMeasurements(run: CollectionRun): boolean {
  return MEASUREMENT_SOURCES.has(run.source) && run.records > 0
}
