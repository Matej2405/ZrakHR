import { describe, expect, it } from 'vitest'

import { addDays, rangeError, zagrebDay } from './range'

describe('zagrebDay', () => {
  it('daje datum u Hrvatskoj, ne u UTC-u', () => {
    expect(zagrebDay(Date.parse('2026-11-24T22:30:00Z'))).toBe('2026-11-24')
    expect(zagrebDay(Date.parse('2026-11-24T23:30:00Z'))).toBe('2026-11-25')
    expect(zagrebDay(Date.parse('2026-07-01T22:00:00Z'))).toBe('2026-07-02')
  })
})

describe('addDays', () => {
  it('pomiče dan i preko granice mjeseca i godine', () => {
    expect(addDays('2026-11-24', -6)).toBe('2026-11-18')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
  })
})

describe('rangeError', () => {
  const today = '2026-11-24'

  it('prihvaća razdoblje do 92 dana koje završava danas', () => {
    expect(rangeError('2026-08-25', today, today)).toBeNull()
    expect(rangeError(today, today, today)).toBeNull()
  })

  it('odbija ono što bi odbio i API', () => {
    expect(rangeError('2026-08-24', today, today)).toBe('Razdoblje može imati najviše 92 dana.')
    expect(rangeError('2026-11-20', '2026-11-19', today)).toBe(
      'Početni dan ne može biti nakon završnog.',
    )
    expect(rangeError('2026-11-20', '2026-11-25', today)).toBe(
      'Završni dan ne može biti u budućnosti.',
    )
    expect(rangeError('', today, today)).toBe('Odaberite početni i završni dan.')
  })
})
