import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { API_URL } from '../api/client'
import type { Measurement } from '../api/measurements'
import { FakeEventSource } from '../test/eventSource'
import { STATIONS } from '../test/fixtures'
import { QueryWrapper } from '../test/query'
import { DashboardPage } from './DashboardPage'

const measurement = (
  station_id: number,
  metric: string,
  observed_at: string,
  value: number,
  unit: string,
): Measurement => ({ station_id, metric, observed_at, value, unit })

/** Mjerenja po gradu i metrici, kao s API-ja; ostali upiti dobivaju praznu stranicu */
const MEASUREMENTS: Record<string, Measurement[]> = {
  'Zagreb:pm10': [
    measurement(1, 'pm10', '2026-11-24T06:00:00Z', 20, 'μg/m³'),
    measurement(1, 'pm10', '2026-11-24T07:00:00Z', 18.5, 'μg/m³'),
  ],
  'Zagreb:temperature_2m': [measurement(5, 'temperature_2m', '2026-11-24T08:00:00Z', 4.2, '°C')],
}

function page(items: Measurement[]): Response {
  return new Response(JSON.stringify({ total: items.length, limit: 10_000, offset: 0, items }), {
    headers: { 'Content-Type': 'application/json' },
  })
}

function byCityAndMetric(url: URL): Response {
  const key = `${url.searchParams.get('city') ?? ''}:${url.searchParams.get('metric') ?? ''}`
  return page(MEASUREMENTS[key] ?? [])
}

function isMeasurements(input: RequestInfo | URL): input is Request {
  return input instanceof Request && input.url.startsWith(`${API_URL}/measurements`)
}

function serve(api: (url: URL) => Response = byCityAndMetric) {
  const fetch = vi.fn((input: RequestInfo | URL) => {
    if (input instanceof Request && input.url === `${API_URL}/stations`) {
      return Promise.resolve(new Response(JSON.stringify(STATIONS.stations)))
    }
    if (input instanceof Request && input.url === `${API_URL}/cities`) {
      return Promise.resolve(new Response(JSON.stringify(STATIONS.cities)))
    }
    if (isMeasurements(input)) {
      return Promise.resolve(api(new URL(input.url)))
    }
    return Promise.resolve(new Response('', { status: 404 }))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function renderAt(path = '/') {
  const router = createMemoryRouter([{ path: '/', element: <DashboardPage /> }], {
    initialEntries: [path],
  })
  render(<RouterProvider router={router} />, { wrapper: QueryWrapper })
  return router
}

describe('DashboardPage', () => {
  beforeEach(() => {
    // Raspon grafa završava tekućim satom; samo sat je lažan, a ostali timeri rade normalno
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-24T08:25:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('prikazuje PM10 s API-ja i navodi izvor mjerenja', async () => {
    serve()
    renderAt()

    expect(
      await screen.findByRole('img', { name: 'PM10 po satima za odabrane gradove' }),
    ).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Zadnje vrijednosti po gradu' })
    expect(within(summary).getByText('18,5 μg/m³')).toBeInTheDocument()
    expect(screen.getByText(/dostupnih AZO postaja/)).toBeInTheDocument()
    expect(screen.getByText(/još nevalidirana mjerenja/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Izvezi prikaz u CSV' })).toBeEnabled()
  })

  it('čuva odabrane gradove i razdoblje u dijeljivom URL-u', async () => {
    serve()
    const user = userEvent.setup()
    const router = renderAt('/?city=Osijek&hours=24')

    expect(await screen.findByRole('checkbox', { name: 'Osijek' })).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Razdoblje' })).toHaveValue('24')
    // Dohvat povijesti nudi prvi odabrani grad
    expect(screen.getByRole('combobox', { name: 'Grad' })).toHaveValue('Osijek')
    await user.click(screen.getByRole('checkbox', { name: 'Zagreb' }))
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).getAll('city')).toEqual([
        'Osijek',
        'Zagreb',
      ])
    })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Razdoblje' }), '168')
    expect(new URLSearchParams(router.state.location.search).get('hours')).toBe('168')
  })

  it('prikazuje temperaturu s DHMZ-ovih postaja u °C', async () => {
    serve()
    const user = userEvent.setup()
    const router = renderAt('/?metric=temperature_2m')

    expect(
      await screen.findByRole('img', { name: 'Temperatura po satima za odabrane gradove' }),
    ).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Zadnje vrijednosti po gradu' })
    expect(within(summary).getByText('4,2 °C')).toBeInTheDocument()
    expect(screen.getByText(/dostupnih DHMZ postaja/)).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Metrika' }), 'wind_speed_10m')
    expect(new URLSearchParams(router.state.location.search).get('metric')).toBe('wind_speed_10m')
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

  it('osvježava graf kad poslužitelj javi nova mjerenja', async () => {
    const fetch = serve()
    renderAt()
    await screen.findByRole('img', { name: 'PM10 po satima za odabrane gradove' })
    const requests = () => fetch.mock.calls.filter(([input]) => isMeasurements(input)).length
    const before = requests()
    const events = FakeEventSource.instances.at(-1)

    act(() => {
      events?.open()
    })
    expect(screen.getByText(/Uživo: graf se osvježi čim stignu nova mjerenja/)).toHaveTextContent(
      'Zadnje osvježeno: 24. 11. 09:25.',
    )
    act(() => {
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

  it('grešku API-ja javlja u grafu, a filtri ostaju dostupni', async () => {
    serve(() => new Response('', { status: 503 }))
    renderAt()

    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 503')
    expect(screen.getByRole('combobox', { name: 'Razdoblje' })).toBeInTheDocument()
  })
})
