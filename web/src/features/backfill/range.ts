/** Razdoblje dohvata povijesti (POST /backfill): dani su datumi u Hrvatskoj, u obliku YYYY-MM-DD. */

/** Najdulje razdoblje jednog posla (MAX_BACKFILL_DAYS u zrakhr/api.py) */
export const MAX_BACKFILL_DAYS = 92

const DAY_MS = 24 * 60 * 60 * 1000

const ZAGREB_DAY = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Europe/Zagreb',
})

/** Datum u Hrvatskoj za trenutak u ms; po njemu API određuje koji je dan danas. */
export function zagrebDay(timestamp: number): string {
  const parts = new Map(ZAGREB_DAY.formatToParts(timestamp).map(({ type, value }) => [type, value]))
  return `${parts.get('year') ?? ''}-${parts.get('month') ?? ''}-${parts.get('day') ?? ''}`
}

/** addDays('2026-11-24', -6) je '2026-11-18' */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Zašto bi API odbio razdoblje (ista pravila kao POST /backfill), ili null ako je ispravno. */
export function rangeError(from: string, to: string, today: string): string | null {
  if (!from || !to) return 'Odaberite početni i završni dan.'
  if (from > to) return 'Početni dan ne može biti nakon završnog.'
  if (to > today) return 'Završni dan ne može biti u budućnosti.'
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_BACKFILL_DAYS) {
    return `Razdoblje može imati najviše ${String(MAX_BACKFILL_DAYS)} dana.`
  }
  return null
}
