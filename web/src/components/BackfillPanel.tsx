import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type SubmitEvent, useEffect, useState } from 'react'

import {
  type BackfillJob,
  type BackfillRange,
  fetchBackfillJob,
  isFinished,
  startBackfill,
} from '../api/backfill'
import { addDays, MAX_BACKFILL_DAYS, rangeError, zagrebDay } from '../features/backfill/range'
import { useCurrentHour } from '../hooks/useCurrentHour'
import styles from './BackfillPanel.module.css'
import { formatCount } from './map/format'

/** Ključ u sessionStorageu: token se pamti samo u ovoj kartici preglednika */
const TOKEN_KEY = 'zrakhr-backfill-token'
/** Koliko često se provjerava stanje posla koji još traje */
const POLL_MS = 2000
const RECORD_FORMS = { one: 'novi zapis', few: 'nova zapisa', other: 'novih zapisa' }

function readToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

function saveToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
  } catch {
    // Spremanje nije moguće (npr. blokirani kolačići); token vrijedi dok je stranica otvorena
  }
}

function progressMessage(job: BackfillJob): string {
  if (job.status === 'queued') return `Dohvat za ${job.city} čeka na početak…`
  if (job.status === 'running') return `Dohvaćam povijest za ${job.city}…`
  const done = `Gotovo: ${formatCount(job.result?.stored ?? 0, RECORD_FORMS)} za ${job.city}.`
  return job.result?.failed?.length
    ? `${done} Dio podataka nije dohvaćen; pokušajte ponovno kasnije.`
    : done
}

interface BackfillPanelProps {
  cities: readonly string[]
  defaultCity?: string
}

/** Pokreće dohvat AZO-ove povijesti grada na poslužitelju i prati posao dok ne završi. */
export function BackfillPanel({ cities, defaultCity }: BackfillPanelProps) {
  const queryClient = useQueryClient()
  const today = zagrebDay(useCurrentHour())
  const [city, setCity] = useState(defaultCity ?? cities[0] ?? '')
  const [from, setFrom] = useState(() => addDays(today, -6))
  const [to, setTo] = useState(today)
  const [token, setToken] = useState(readToken)

  const start = useMutation({
    mutationFn: (range: BackfillRange) => startBackfill(range, token),
  })
  const started = start.data
  const poll = useQuery({
    queryKey: ['backfill', started?.id],
    queryFn: started ? ({ signal }) => fetchBackfillJob(started.id, signal) : skipToken,
    // Praćenje staje kad posao završi ili kad ga poslužitelj više ne zna (npr. nakon ponovnog pokretanja)
    refetchInterval: ({ state }) =>
      state.status === 'error' || (state.data && isFinished(state.data)) ? false : POLL_MS,
  })
  const job = poll.data ?? started
  const doneId = job?.status === 'done' ? job.id : null

  useEffect(() => {
    // Novi zapisi su u bazi, pa grafovi ponovno dohvaćaju mjerenja
    if (doneId) void queryClient.invalidateQueries({ queryKey: ['measurements'] })
  }, [doneId, queryClient])

  const invalid = rangeError(from, to, today)
  const busy = start.isPending || (job !== undefined && !isFinished(job) && !poll.isError)

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (invalid || busy) return
    start.mutate({ city, from, to })
  }

  return (
    <section className={styles.panel} aria-labelledby="backfill-title">
      <div>
        <h2 id="backfill-title">Dohvat povijesti</h2>
        <p id="backfill-hint" className={styles.hint}>
          Preuzima AZO-ova satna mjerenja grada za razdoblje do {MAX_BACKFILL_DAYS} dana; dani koji
          su već u bazi se preskaču. Javni poslužitelj traži token, koji se pamti samo u ovoj
          kartici preglednika.
        </p>
      </div>
      <form className={styles.form} onSubmit={submit} noValidate>
        <div className={styles.field}>
          <label htmlFor="backfill-city">Grad</label>
          <select
            id="backfill-city"
            value={city}
            onChange={(event) => {
              setCity(event.target.value)
            }}
          >
            {cities.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="backfill-from">Od</label>
          <input
            id="backfill-from"
            type="date"
            value={from}
            max={today}
            onChange={(event) => {
              setFrom(event.target.value)
            }}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="backfill-to">Do</label>
          <input
            id="backfill-to"
            type="date"
            value={to}
            max={today}
            onChange={(event) => {
              setTo(event.target.value)
            }}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="backfill-token">Token</label>
          <input
            id="backfill-token"
            type="password"
            autoComplete="off"
            aria-describedby="backfill-hint"
            value={token}
            onChange={(event) => {
              setToken(event.target.value)
              saveToken(event.target.value)
            }}
          />
        </div>
        <button className={styles.button} type="submit" disabled={invalid !== null || busy}>
          Dohvati povijest
        </button>
      </form>
      {invalid && (
        <p className={styles.hint} role="status">
          {invalid}
        </p>
      )}
      {start.isPending && <p role="status">Pokrećem dohvat…</p>}
      {start.isError && (
        <p className={styles.error} role="alert">
          {start.error.message}
        </p>
      )}
      {poll.isError && (
        <p className={styles.error} role="alert">
          Stanje posla nije dostupno ({poll.error.message}). Pokušajte ponovno.
        </p>
      )}
      {job?.status === 'failed' && (
        <p className={styles.error} role="alert">
          Dohvat za {job.city} nije uspio ({job.error ?? 'nepoznata greška'}). Pokušajte ponovno
          kasnije.
        </p>
      )}
      {job && job.status !== 'failed' && !poll.isError && (
        <p role="status">{progressMessage(job)}</p>
      )}
    </section>
  )
}
