/** Dohvat AZO-ove povijesti grada preko API-ja (POST /backfill); posao radi u pozadini. */

import { api, unwrap } from './client'
import type { components } from './schema'

export type BackfillJob = components['schemas']['BackfillJob']

export interface BackfillRange {
  city: string
  /** Prvi dan (uključen), YYYY-MM-DD */
  from: string
  /** Zadnji dan (uključen), YYYY-MM-DD */
  to: string
}

/** Posao je završio, uspješno ili ne, pa ga više ne treba pratiti */
export function isFinished(job: BackfillJob): boolean {
  return job.status === 'done' || job.status === 'failed'
}

/** Pokreće posao; javni poslužitelj traži token (ZRAKHR_BACKFILL_TOKEN), lokalni ne. */
export async function startBackfill(range: BackfillRange, token: string): Promise<BackfillJob> {
  const result = await api.POST('/backfill', {
    body: { source: 'azo', ...range },
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (result.response.status === 401) {
    throw new Error('Token za dohvat povijesti nije ispravan.')
  }
  if (result.response.status === 409) {
    throw new Error(
      'Na poslužitelju već traje drugi dohvat povijesti. Pokušajte ponovno za nekoliko minuta.',
    )
  }
  return unwrap(result)
}

export async function fetchBackfillJob(id: string, signal?: AbortSignal): Promise<BackfillJob> {
  return unwrap(await api.GET('/backfill/{job_id}', { params: { path: { job_id: id } }, signal }))
}
