/**
 * Tipizirani klijent za REST API (zrakhr serve, javno na Fly.io). Putanje, parametri i odgovori
 * dolaze iz OpenAPI sheme (schema.d.ts, npm run api:types), pa provjera tipova javlja promjenu
 * API-ja koja ne odgovara dashboardu.
 */

import createClient from 'openapi-fetch'

import type { paths } from './schema'

export const API_URL = import.meta.env.VITE_API_URL ?? 'https://zrakhr-api.fly.dev'

export const api = createClient<paths>({
  baseUrl: API_URL,
  // fetch se traži tek pri pozivu, ne pri stvaranju klijenta, da ga testovi mogu zamijeniti
  fetch: (request) => fetch(request),
})

interface Result<T> {
  data?: T
  error?: unknown
  response: Response
}

/** FastAPI grešku opisuje poljem detail; popis grešaka validacije nema jednu poruku */
function detail(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'detail' in error) {
    return typeof error.detail === 'string' ? error.detail : undefined
  }
  return undefined
}

/** Podaci odgovora ili greška s porukom API-ja, odnosno HTTP statusom kad poruke nema. */
export function unwrap<T>({ data, error, response }: Result<T>): T {
  if (!response.ok || data === undefined) {
    throw new Error(detail(error) ?? `API nije vratio podatke (HTTP ${String(response.status)}).`)
  }
  return data
}
