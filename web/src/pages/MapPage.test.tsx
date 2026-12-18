import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { API_URL } from '../api/client'
import type { LiveStation } from '../api/live'
import type { StationLocation } from '../components/map/locations'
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
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | Request) => {
      const url = typeof input === 'string' ? input : input.url
      return Promise.resolve((routes.get(url) ?? missing)())
    }),
  )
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

  it('bez snimke mjerenja karta i dalje prikazuje postaje', async () => {
    serve({ live: missing })
    render(<MapPage />, { wrapper: QueryWrapper })

    expect(await screen.findByText(/karta prikazuje samo postaje/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Oznake na karti' })).toHaveTextContent(/^3$/)
    expect(screen.getByRole('status', { name: 'Postaje s mjerenjima' })).toHaveTextContent(/^0$/)
  })
})
