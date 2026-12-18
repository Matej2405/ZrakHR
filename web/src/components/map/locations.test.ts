import { describe, expect, it } from 'vitest'

import { OSIJEK_2, OSIJEK_2_PM25 } from '../../test/fixtures'
import { groupByLocation } from './locations'

const OSIJEK_DHMZ = {
  ...OSIJEK_2,
  id: 9,
  source: 'dhmz' as const,
  external_id: 'Osijek',
  name: 'Osijek',
}

describe('groupByLocation', () => {
  it('postaje istog izvora na istim koordinatama spaja u jednu lokaciju', () => {
    const [location, ...rest] = groupByLocation([OSIJEK_2, OSIJEK_2_PM25])

    expect(rest).toEqual([])
    expect(location?.stations.map((station) => station.name)).toEqual([
      'OSIJEK-2',
      'OSIJEK-2 PPI PM2,5',
    ])
  })

  it('postaje različitih izvora ostaju odvojene i na istim koordinatama', () => {
    const locations = groupByLocation([OSIJEK_2, OSIJEK_DHMZ])

    expect(locations.map((location) => location.source)).toEqual(['azo', 'dhmz'])
  })
})
