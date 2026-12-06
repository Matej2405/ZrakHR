import type { CitySeries } from './citySeries'

function cell(value: string | number): string {
  const raw = String(value)
  // Imena gradova dolaze iz datoteke: sprječava izvršavanje formule pri otvaranju u tablici.
  const safe = /^\s*[=+\-@]/u.test(raw) ? `'${raw}` : raw
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** Izvozi upravo prikazane satne prosjeke, uključujući prazne sate i broj postaja po gradu. */
export function buildCitySeriesCsv(
  series: readonly CitySeries[],
  metricLabel: string,
  unit: string,
): string {
  const header = [
    'vrijeme_utc',
    ...series.flatMap(({ city }) => [`${city} ${metricLabel} (${unit})`, `${city} broj postaja`]),
  ]
  const byCity = series.map(({ points }) => new Map(points.map((point) => [point.time, point])))
  const times = [...new Set(series.flatMap(({ points }) => points.map(({ time }) => time)))].sort()
  const rows = times.map((time) => [
    time,
    ...byCity.flatMap((points) => {
      const point = points.get(time)
      return [point?.value ?? '', point?.stationCount ?? 0]
    }),
  ])

  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
