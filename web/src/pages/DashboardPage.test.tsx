import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LIVE_URL } from '../api/live'
import { STATIONS_URL } from '../api/stations'
import { LIVE_SNAPSHOT, STATIONS_EXPORT } from '../test/fixtures'
import { QueryWrapper } from '../test/query'
import { DashboardPage } from './DashboardPage'

const stations = {
  ...STATIONS_EXPORT,
  stations: STATIONS_EXPORT.stations.map((station) => {
    if (station.source === 'azo' && station.external_id === '155')
      return { ...station, city: 'Zagreb' }
    if (station.source === 'azo' && station.external_id === '299')
      return { ...station, city: 'Osijek' }
    return station
  }),
}

const live = {
  ...LIVE_SNAPSHOT,
  stations: [
    ...LIVE_SNAPSHOT.stations,
    {
      source: 'azo',
      external_id: '155',
      values: {
        pm10: { value: 18.5, unit: 'μg/m³', observed_at: '2026-11-24T07:00:00Z' },
      },
      trends: {
        pm10: [
          ['2026-11-24T06:00:00Z', 20],
          ['2026-11-24T07:00:00Z', 18.5],
        ],
        pm2_5: [['2026-11-24T07:00:00Z', 12.3]],
      },
    },
  ],
}

function serve(liveResponse: Response = new Response(JSON.stringify(live))) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        url === STATIONS_URL
          ? new Response(JSON.stringify(stations))
          : url === LIVE_URL
            ? liveResponse.clone()
            : new Response('', { status: 404 }),
      ),
    ),
  )
}

function renderAt(path = '/') {
  const router = createMemoryRouter([{ path: '/', element: <DashboardPage /> }], {
    initialEntries: [path],
  })
  render(<RouterProvider router={router} />, { wrapper: QueryWrapper })
  return router
}

describe('DashboardPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prikazuje stvarni PM10 iz snimke i jasno navodi ograničenje izvora', async () => {
    serve()
    renderAt()

    expect(
      await screen.findByRole('img', { name: 'Satni PM10 po odabranim gradovima' }),
    ).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Zadnje vrijednosti po gradu' })
    expect(within(summary).getByText('18,5 μg/m³')).toBeInTheDocument()
    expect(screen.getByText(/još nevalidirana mjerenja/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Izvezi prikaz u CSV' })).toBeEnabled()
  })

  it('čuva odabrane gradove i razdoblje u dijeljivom URL-u', async () => {
    serve()
    const user = userEvent.setup()
    const router = renderAt('/?city=Osijek&hours=24')

    expect(await screen.findByRole('checkbox', { name: 'Osijek' })).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Razdoblje' })).toHaveValue('24')
    await user.click(screen.getByRole('checkbox', { name: 'Zagreb' }))
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).getAll('city')).toEqual([
        'Osijek',
        'Zagreb',
      ])
    })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Razdoblje' }), '48')
    expect(new URLSearchParams(router.state.location.search).get('hours')).toBe('48')
  })

  it('prebacuje graf na PM2,5 i pamti metriku u URL-u', async () => {
    serve()
    const user = userEvent.setup()
    const router = renderAt('/?metric=pm2_5')

    expect(
      await screen.findByRole('img', { name: 'Satni PM2,5 po odabranim gradovima' }),
    ).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Zadnje vrijednosti po gradu' })
    expect(within(summary).getByText('12,3 μg/m³')).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Metrika' }), 'pm10')
    expect(new URLSearchParams(router.state.location.search).get('metric')).toBe('pm10')
  })

  it('pretražuje postaje i daje poveznicu na detalj', async () => {
    serve()
    const user = userEvent.setup()
    renderAt()

    const input = await screen.findByRole('searchbox', {
      name: 'Pretraži naziv ili oznaku postaje',
    })
    await user.type(input, 'ZAGREB-1')
    expect(screen.getByRole('link', { name: /ZAGREB-1/ })).toHaveAttribute(
      'href',
      '/postaja/azo/155',
    )
  })

  it('objašnjava grešku izvora umjesto praznog grafa', async () => {
    serve(new Response('', { status: 503 }))
    renderAt()

    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 503')
  })
})
