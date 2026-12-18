import { afterEach, describe, expect, it, vi } from 'vitest'

import { LIVE_SNAPSHOT } from '../test/fixtures'
import { API_URL } from './client'
import { fetchLive, liveIndex } from './live'

describe('liveIndex', () => {
  it('postaje traži po izvoru i oznaci, kao u popisu postaja', () => {
    const index = liveIndex(LIVE_SNAPSHOT)

    expect(index.get('azo:299')?.values.pm10?.value).toBe(62.4)
    expect(index.get('dhmz:Zagreb-Maksimir')?.values.temperature_2m?.value).toBe(4.2)
    expect(index.get('azo:155')).toBeUndefined()
  })
})

describe('fetchLive', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('čita zadnja mjerenja s API-ja', async () => {
    const fetch = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(LIVE_SNAPSHOT), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )
    vi.stubGlobal('fetch', fetch)

    await expect(fetchLive()).resolves.toEqual(LIVE_SNAPSHOT)
    expect(fetch.mock.calls[0]?.[0].url).toBe(`${API_URL}/live`)
  })
})
