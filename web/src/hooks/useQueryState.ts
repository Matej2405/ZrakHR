import type { UseQueryResult } from '@tanstack/react-query'
import { useMemo } from 'react'

export type QueryState<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

/**
 * Stanje upita u obliku koji koriste stranice. Kad osvježavanje ne uspije, ostaju zadnji dobri
 * podaci; objekt je isti dok se podaci ne promijene, jer o njemu ovise useMemo na stranicama.
 */
export function useQueryState<T>({ data, error }: UseQueryResult<T>): QueryState<T> {
  return useMemo<QueryState<T>>(() => {
    if (data !== undefined) return { status: 'ready', data }
    if (error !== null) return { status: 'error', message: error.message }
    return { status: 'loading' }
  }, [data, error])
}
