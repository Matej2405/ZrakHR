import { useQuery } from '@tanstack/react-query'

import { fetchLive, type LiveSnapshot } from '../api/live'
import { type QueryState, useQueryState } from './useQueryState'

/** Snimka se objavljuje svaki sat; provjera svakih 10 minuta donosi je ubrzo nakon objave */
export const LIVE_REFRESH_MS = 10 * 60 * 1000

export type LiveState = QueryState<LiveSnapshot>

/** Učitava snimku mjerenja i osvježava je; ako osvježavanje ne uspije, ostaje zadnja dobra snimka. */
export function useLive(): LiveState {
  return useQueryState(
    useQuery({
      queryKey: ['live'],
      queryFn: ({ signal }) => fetchLive(signal),
      refetchInterval: LIVE_REFRESH_MS,
    }),
  )
}
