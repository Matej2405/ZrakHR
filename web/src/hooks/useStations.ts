import { useQuery } from '@tanstack/react-query'

import { fetchStations, type StationList } from '../api/stations'
import { type QueryState, useQueryState } from './useQueryState'

export type StationsState = QueryState<StationList>

/**
 * Popis postaja; učitava se jednom i dijele ga sve stranice (karta, pregled, detalj postaje).
 * Dohvat se prekida ako ga nijedna komponenta više ne čeka.
 */
export function useStations(): StationsState {
  return useQueryState(
    useQuery({
      queryKey: ['stations'],
      queryFn: ({ signal }) => fetchStations(signal),
      // Postaje se na API-ju mijenjaju rijetko, pa ih nema smisla ponovno dohvaćati
      staleTime: Infinity,
    }),
  )
}
