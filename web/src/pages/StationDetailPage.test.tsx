import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useLive } from '../hooks/useLive'
import { useStations } from '../hooks/useStations'
import { LIVE_SNAPSHOT, STATIONS_EXPORT } from '../test/fixtures'
import { StationDetailPage } from './StationDetailPage'

vi.mock('../hooks/useLive', () => ({ useLive: vi.fn() }))
vi.mock('../hooks/useStations', () => ({ useStations: vi.fn() }))
vi.mock('../components/charts/TimeSeriesChart', () => ({
  TimeSeriesChart: ({ title }: { title: string }) => <div role="img" aria-label={title} />,
}))

function renderAt(path: string) {
  render(
    <MemoryRouter basename="/ZrakHR" initialEntries={[`/ZrakHR${path}`]}>
      <Routes>
        <Route path="postaja/:source/:externalId" element={<StationDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(useStations).mockReturnValue({ status: 'ready', data: STATIONS_EXPORT })
  vi.mocked(useLive).mockReturnValue({ status: 'ready', data: LIVE_SNAPSHOT })
})

describe('StationDetailPage', () => {
  it('prikazuje metapodatke, vremena mjerenja i graf postaje', () => {
    renderAt('/postaja/azo/299')

    expect(screen.getByRole('heading', { level: 1, name: 'OSIJEK-2' })).toBeInTheDocument()
    expect(screen.getByText('45,5577° N, 18,7309° E')).toBeInTheDocument()
    expect(screen.getByText('62,4 μg/m³')).toBeInTheDocument()
    expect(screen.getByText('41 μg/m³')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'PM10 – OSIJEK-2' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Povratak na kartu/ })).toHaveAttribute(
      'href',
      '/ZrakHR/karta',
    )
  })

  it('prikazuje postaju i kad za nju nema svježih mjerenja', () => {
    renderAt('/postaja/azo/155')

    expect(screen.getByRole('heading', { level: 1, name: 'ZAGREB-1' })).toBeInTheDocument()
    expect(
      screen.getByText('Za ovu postaju nema mjerenja u trenutačnoj snimci.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('ne prihvaća nepoznat izvor', () => {
    renderAt('/postaja/unknown/299')
    expect(screen.getByRole('heading', { name: 'Postaja nije pronađena' })).toBeInTheDocument()
  })

  it('prikazuje poruku kad postaja nije u popisu', () => {
    renderAt('/postaja/azo/999')
    expect(screen.getByRole('heading', { name: 'Postaja nije pronađena' })).toBeInTheDocument()
    expect(screen.getByText('Tražena postaja nije u dostupnom popisu.')).toBeInTheDocument()
  })

  it('prikazuje grešku učitavanja mjerenja bez gubitka podataka o postaji', () => {
    vi.mocked(useLive).mockReturnValue({ status: 'error', message: 'Dohvat nije uspio.' })
    renderAt('/postaja/dhmz/Zagreb-Maksimir')

    expect(screen.getByRole('heading', { level: 1, name: 'Zagreb-Maksimir' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Dohvat nije uspio.')
  })
})
