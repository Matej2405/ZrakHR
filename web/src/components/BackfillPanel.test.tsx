import { QueryClient } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BackfillJob } from '../api/backfill'
import { QueryWrapper } from '../test/query'
import { BackfillPanel } from './BackfillPanel'

const job = (status: BackfillJob['status'], extra: Partial<BackfillJob> = {}): BackfillJob => ({
  id: 'abc',
  status,
  city: 'Split',
  from: '2026-11-18',
  to: '2026-11-24',
  ...extra,
})

const DONE = job('done', {
  result: {
    city: 'Split',
    start: '2026-11-18',
    end: '2026-11-24',
    series: 6,
    complete: 0,
    days: 42,
    records: 720,
    rejected: 0,
    stored: 720,
  },
})

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

/** POST /backfill dobiva post, a svaka provjera stanja posla dobiva get */
function serve(post: Response, get: Response = json(DONE)) {
  const fetch = vi.fn<(request: Request) => Promise<Response>>((request) =>
    Promise.resolve(request.method === 'POST' ? post.clone() : get.clone()),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function renderPanel() {
  render(<BackfillPanel cities={['Zagreb', 'Split']} defaultCity="Split" />, {
    wrapper: QueryWrapper,
  })
}

describe('BackfillPanel', () => {
  beforeEach(() => {
    // "Danas" je po satu u Hrvatskoj; samo sat je lažan, a ostali timeri rade normalno
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-24T08:25:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('pokreće dohvat zadnjeg tjedna s tokenom i prati posao do kraja', async () => {
    const fetch = serve(json(job('queued'), 202))
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    const user = userEvent.setup()
    renderPanel()

    expect(screen.getByLabelText('Grad')).toHaveValue('Split')
    expect(screen.getByLabelText('Od')).toHaveValue('2026-11-18')
    expect(screen.getByLabelText('Do')).toHaveValue('2026-11-24')
    await user.type(screen.getByLabelText('Token'), 'tajna')
    await user.click(screen.getByRole('button', { name: 'Dohvati povijest' }))

    expect(await screen.findByText('Gotovo: 720 novih zapisa za Split.')).toBeInTheDocument()
    const post = fetch.mock.calls.map(([request]) => request).find((r) => r.method === 'POST')
    expect(post?.headers.get('Authorization')).toBe('Bearer tajna')
    expect(await post?.json()).toEqual({
      source: 'azo',
      city: 'Split',
      from: '2026-11-18',
      to: '2026-11-24',
    })
    // Novi zapisi su u bazi, pa grafovi ponovno dohvaćaju mjerenja
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['measurements'] })
    })
  })

  it('posao koji nije uspio javlja grešku', async () => {
    serve(json(job('queued'), 202), json(job('failed', { error: "HTTPError('503')" })))
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Dohvati povijest' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Dohvat za Split nije uspio (HTTPError('503')).",
    )
    expect(screen.getByRole('button', { name: 'Dohvati povijest' })).toBeEnabled()
  })

  it('neuspio novi pokušaj ne ostavlja poruku prethodnog posla', async () => {
    const posts = [json(job('queued'), 202), json({ detail: 'POST /backfill traži token' }, 401)]
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) =>
        Promise.resolve(request.method === 'POST' ? (posts.shift() ?? json({}, 500)) : json(DONE)),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Dohvati povijest' }))
    expect(await screen.findByText('Gotovo: 720 novih zapisa za Split.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dohvati povijest' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Token za dohvat povijesti nije ispravan.',
    )
    expect(screen.queryByText(/Gotovo/)).not.toBeInTheDocument()
  })

  it('odbijen token javlja razumljivom porukom', async () => {
    serve(json({ detail: 'POST /backfill traži token: Authorization: Bearer <token>' }, 401))
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Dohvati povijest' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Token za dohvat povijesti nije ispravan.',
    )
  })

  it('pamti token u kartici preglednika', async () => {
    const user = userEvent.setup()
    renderPanel()

    await user.type(screen.getByLabelText('Token'), 'tajna')
    cleanup()
    renderPanel()

    expect(screen.getByLabelText('Token')).toHaveValue('tajna')
  })

  it('razdoblje dulje od 92 dana ne šalje zahtjev', () => {
    const fetch = serve(json(job('queued'), 202))
    renderPanel()

    fireEvent.change(screen.getByLabelText('Od'), { target: { value: '2026-08-01' } })

    expect(screen.getByText('Razdoblje može imati najviše 92 dana.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dohvati povijest' })).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
