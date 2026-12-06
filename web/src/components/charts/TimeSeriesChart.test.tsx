import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { TimeSeriesChart, type ChartSeries } from './TimeSeriesChart'

const HOURS = [
  '2026-11-24T08:00:00Z',
  '2026-11-24T09:00:00Z',
  '2026-11-24T10:00:00Z',
  '2026-11-24T11:00:00Z',
  '2026-11-24T12:00:00Z',
] as const

const ZAGREB: ChartSeries = {
  id: 'zagreb',
  label: 'Zagreb',
  points: HOURS.map((time, index) => ({ time, value: index === 2 ? null : 20 + index })),
}

describe('TimeSeriesChart', () => {
  it('jasno prikazuje prazno stanje kada nema valjanih mjerenja', () => {
    render(
      <TimeSeriesChart
        title="PM10"
        unit="μg/m³"
        series={[{ id: 'zagreb', label: 'Zagreb', points: [{ time: HOURS[0], value: null }] }]}
      />,
    )

    expect(screen.getByText('PM10')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Nema mjerenja u odabranom razdoblju.')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('prekida crtu na satu bez podatka i nudi točne vrijednosti u tablici', () => {
    const { container } = render(
      <TimeSeriesChart title="PM10" unit="μg/m³" description="Prosjek postaja" series={[ZAGREB]} />,
    )

    const paths = container.querySelectorAll('path[data-series="zagreb"]')
    expect(paths).toHaveLength(2)
    expect(paths[0]?.getAttribute('d')).toMatch(/^M .* L /)
    expect(paths[1]?.getAttribute('d')).toMatch(/^M .* L /)
    expect(screen.getByRole('img', { name: 'PM10' })).toHaveAccessibleDescription(
      /Prosjek postaja.*Praznine označavaju sate bez mjerenja/,
    )

    const table = screen.getByRole('table', { name: 'Vrijednosti grafa: PM10' })
    expect(within(table).getByText('24. studenoga 2026. u 09:00 CET')).toBeInTheDocument()
    expect(within(table).getByText('20 μg/m³')).toBeInTheDocument()
    expect(within(table).getByText('Nema podatka')).toBeInTheDocument()
  })

  it('prekida satni niz i kada izvor izostavi timestamp za sat bez mjerenja', () => {
    const withMissingHour: ChartSeries = {
      id: 'rijeka',
      label: 'Rijeka',
      points: [
        { time: HOURS[0], value: 8 },
        { time: HOURS[1], value: 9 },
        { time: HOURS[4], value: 10 },
      ],
    }
    const { container } = render(
      <TimeSeriesChart
        title="PM10"
        unit="μg/m³"
        series={[withMissingHour]}
        expectedIntervalMs={60 * 60 * 1000}
      />,
    )

    expect(container.querySelectorAll('path[data-series="rijeka"]')).toHaveLength(2)
  })

  it('prikazuje najviše tri niza, s odvojenim legendama i stupcima', () => {
    const cities: ChartSeries[] = ['Zagreb', 'Rijeka', 'Split', 'Osijek'].map((city, index) => ({
      id: city.toLowerCase(),
      label: city,
      points: [{ time: HOURS[0], value: index + 10 }],
    }))
    const { container } = render(<TimeSeriesChart title="Usporedba" unit="μg/m³" series={cities} />)

    expect(screen.getByRole('list', { name: 'Nizovi na grafu' })).toHaveTextContent(
      'ZagrebRijekaSplit',
    )
    expect(screen.queryByText('Osijek')).not.toBeInTheDocument()
    expect(container.querySelectorAll('path[data-series]')).toHaveLength(3)
    expect(within(screen.getByRole('table')).getAllByRole('columnheader')).toHaveLength(4)
  })
})
