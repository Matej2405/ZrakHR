import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { API_URL } from '../api/client'
import type { LiveStation } from '../api/live'
import type { StationLocation } from '../components/map/locations'
import { FakeEventSource } from '../test/eventSource'
import { LIVE_SNAPSHOT, STATIONS } from '../test/fixtures'
import { QueryWrapper } from '../test/query'
import { MapPage } from './MapPage'

// Leaflet treba stvarne dimenzije elemenata, kojih u jsdomu nema; test provjerava što stranica
// šalje karti, a samu kartu provjerava pregled u pregledniku
vi.mock('../components/map/StationMap', () => ({
  StationMap: ({
    locations,
    live,
  }: {
    locations: StationLocation[]
    live: ReadonlyMap<string, LiveStation>
  }) => (
    <>
      <output aria-label="Oznake na karti">{locations.length}</output>
      <output aria-label="Postaje s mjerenjima">{live.size}</output>
    </>
  ),
}))

const json = (data: unknown) => () => new Response(JSON.stringify(data))
const missing = () => new Response('', { status: 404 })

/** Odgovara na dohvat izvoza postaja i snimke mjerenja; tijelo odgovora čita se samo jednom */
function serve({ stations = json(STATIONS.stations), live = json(LIVE_SNAPSHOT) } = {}) {
  const routes = new Map([
    [`${API_URL}/stations`, stations],
    [`${API_URL}/cities`, json(STATIONS.cities)],
    [`${API_URL}/live`, live],
  ])
  const fetch = vi.fn((input: string | Request) => {
    const url = typeof input === 'string' ? input : input.url
    return Promise.resolve((routes.get(url) ?? missing)())
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('MapPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('nakon učitavanja prikazuje sve izvore i oznaku za svaku lokaciju', async () => {
    serve()
    render(<MapPage />, { wrapper: QueryWrapper })

    expect(await screen.findByRole('checkbox', { name: /DHMZ/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /AZO/ })).toBeChecked()
    expect(screen.getByRole('status', { name: 'Oznake na karti' })).toHaveTextContent(/^3$/)
  })

  it('isključen izvor uklanja svoje oznake s karte', async () => {
    serve()
    const user = userEvent.setup()
    render(<MapPage />, { wrapper: QueryWrapper })

    await user.click(await screen.findByRole('checkbox', { name: /DHMZ/ }))

    expect(screen.getByRole('status', { name: 'Oznake na karti' })).toHaveTextContent(/^2$/)
  })

  it('kad popis postaja nije dostupan, javlja grešku API-ja', async () => {
    serve({ stations: missing })
    render(<MapPage />, { wrapper: QueryWrapper })

    expect(await screen.findByText(/HTTP 404/)).toBeInTheDocument()
    expect(screen.getByText(/pokušajte ponovno učitati stranicu/)).toBeInTheDocument()
  })

  it('mjerenja iz snimke šalje karti i navodi vrijeme snimke', async () => {
    serve()
    render(<MapPage />, { wrapper: QueryWrapper })

    expect(await screen.findByText(/Snimka od 24\. studenoga 2026\. u 09:05/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Postaje s mjerenjima' })).toHaveTextContent(/^2$/)
  })

  it('kad poslužitelj javi nova mjerenja, karta ih ponovno dohvaća', async () => {
    const fetch = serve()
    render(<MapPage />, { wrapper: QueryWrapper })
    await screen.findByText(/Snimka od/)
    const requests = () =>
      fetch.mock.calls.filter(([input]) => typeof input !== 'string' && input.url.endsWith('/live'))
        .length
    const before = requests()
    const events = FakeEventSource.instances.at(-1)

    act(() => {
      events?.open()
      events?.emit('collection', {
        id: 1,
        source: 'azo',
        status: 'ok',
        started_at: '2026-11-24T08:20:02Z',
        finished_at: '2026-11-24T08:20:09Z',
        records: 12,
        rejected: 0,
        message: null,
      })
    })

    await waitFor(() => {
      expect(requests()).toBeGreaterThan(before)
    })
  })

  it('bez snimke mjerenja karta i dalje prikazuje postaje', async () => {
    serve({ live: missing })
    render(<MapPage />, { wrapper: QueryWrapper })

    expect(await screen.findByText(/karta prikazuje samo postaje/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Oznake na karti' })).toHaveTextContent(/^3$/)
    expect(screen.getByRole('status', { name: 'Postaje s mjerenjima' })).toHaveTextContent(/^0$/)
  })
})
