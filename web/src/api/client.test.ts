import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, API_URL, unwrap } from './client'

function serve(response: Response) {
  const fetch = vi.fn<(request: Request) => Promise<Response>>(() => Promise.resolve(response))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

describe('API klijent', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('šalje upit na adresu API-ja s parametrima iz sheme', async () => {
    const fetch = serve(json([]))

    const stations = unwrap(await api.GET('/stations', { params: { query: { city: 'Zagreb' } } }))

    expect(stations).toEqual([])
    expect(fetch.mock.calls[0]?.[0].url).toBe(`${API_URL}/stations?city=Zagreb`)
  })

  it('grešku API-ja javlja njegovom porukom', async () => {
    serve(json({ detail: 'raspon za /quality smije biti najviše 31 dan' }, 422))

    const result = await api.GET('/quality')

    expect(() => unwrap(result)).toThrow('raspon za /quality smije biti najviše 31 dan')
  })

  it('bez poruke API-ja grešku opisuje HTTP statusom', async () => {
    serve(new Response('', { status: 503 }))

    const result = await api.GET('/health')

    expect(() => unwrap(result)).toThrow('API nije vratio podatke (HTTP 503).')
  })
})
