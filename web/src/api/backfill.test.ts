import { afterEach, describe, expect, it, vi } from 'vitest'

import { type BackfillJob, fetchBackfillJob, startBackfill } from './backfill'
import { API_URL } from './client'

const JOB: BackfillJob = {
  id: 'abc',
  status: 'queued',
  city: 'Split',
  from: '2026-11-01',
  to: '2026-11-30',
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

function serve(response: Response) {
  const fetch = vi.fn<(request: Request) => Promise<Response>>(() => Promise.resolve(response))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('backfill', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('šalje grad i razdoblje AZO-a s tokenom u zaglavlju', async () => {
    const fetch = serve(json(JOB, 202))

    const job = await startBackfill(
      { city: 'Split', from: '2026-11-01', to: '2026-11-30' },
      'tajna',
    )

    expect(job).toEqual(JOB)
    const [request] = fetch.mock.calls[0] ?? []
    expect(request?.url).toBe(`${API_URL}/backfill`)
    expect(request?.headers.get('Authorization')).toBe('Bearer tajna')
    expect(await request?.json()).toEqual({
      source: 'azo',
      city: 'Split',
      from: '2026-11-01',
      to: '2026-11-30',
    })
  })

  it('bez tokena ne šalje zaglavlje, jer ga lokalni poslužitelj ne traži', async () => {
    const fetch = serve(json(JOB, 202))

    await startBackfill({ city: 'Split', from: '2026-11-01', to: '2026-11-30' }, '')

    expect(fetch.mock.calls[0]?.[0].headers.has('Authorization')).toBe(false)
  })

  it('odbijen token javlja razumljivom porukom', async () => {
    serve(json({ detail: 'POST /backfill traži token: Authorization: Bearer <token>' }, 401))

    await expect(
      startBackfill({ city: 'Split', from: '2026-11-01', to: '2026-11-30' }, 'kriva'),
    ).rejects.toThrow('Token za dohvat povijesti nije ispravan.')
  })

  it('dok traje drugi posao, javlja da treba pričekati', async () => {
    serve(json({ detail: 'backfill abc još nije završio; stanje daje GET /backfill/abc' }, 409))

    await expect(
      startBackfill({ city: 'Split', from: '2026-11-01', to: '2026-11-30' }, 'tajna'),
    ).rejects.toThrow('Na poslužitelju već traje drugi dohvat povijesti.')
  })

  it('stanje posla traži po njegovoj oznaci', async () => {
    const fetch = serve(json({ ...JOB, status: 'running' }))

    expect((await fetchBackfillJob('abc')).status).toBe('running')
    expect(fetch.mock.calls[0]?.[0].url).toBe(`${API_URL}/backfill/abc`)
  })
})
