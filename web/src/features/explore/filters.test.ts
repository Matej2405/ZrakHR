import { describe, expect, it } from 'vitest'

import { cityParams, hoursParams, metricParams, parseDashboardFilters } from './filters'

const CITIES = ['Zagreb', 'Rijeka', 'Split', 'Osijek', 'Slavonski Brod']

describe('filtri pregleda', () => {
  it('uzima Zagreb i 48 sati kao zadani prikaz', () => {
    expect(parseDashboardFilters(new URLSearchParams(), CITIES)).toEqual({
      cities: ['Zagreb'],
      hours: 48,
      metric: 'pm10',
    })
  })

  it('iz URL-a čita najviše tri različita poznata grada i valjan raspon', () => {
    const params = new URLSearchParams(
      'city=Rijeka&city=Rijeka&city=nepoznat&city=Split&city=Osijek&city=Zagreb&hours=24&metric=pm2_5',
    )
    expect(parseDashboardFilters(params, CITIES)).toEqual({
      cities: ['Rijeka', 'Split', 'Osijek'],
      hours: 24,
      metric: 'pm2_5',
    })
  })

  it('prihvaća raspone do 30 dana i metrike vremena', () => {
    expect(
      parseDashboardFilters(new URLSearchParams('hours=720&metric=wind_speed_10m'), CITIES),
    ).toEqual({ cities: ['Zagreb'], hours: 720, metric: 'wind_speed_10m' })
  })

  it('nepoznate vrijednosti zamjenjuje zadanim filtrom', () => {
    expect(parseDashboardFilters(new URLSearchParams('city=x&hours=7&metric=no2'), CITIES)).toEqual(
      {
        cities: ['Zagreb'],
        hours: 48,
        metric: 'pm10',
      },
    )
  })

  it('mijenja samo zadani filtar i čuva druge parametre', () => {
    const original = new URLSearchParams('city=Zagreb&hours=24&foo=bar')
    const next = cityParams(original, ['Rijeka', 'Split'])
    expect(next.getAll('city')).toEqual(['Rijeka', 'Split'])
    expect(next.get('foo')).toBe('bar')
    expect(hoursParams(next, 48).get('hours')).toBe('48')
    expect(metricParams(next, 'pm2_5').get('metric')).toBe('pm2_5')
    expect(original.getAll('city')).toEqual(['Zagreb'])
  })
})
