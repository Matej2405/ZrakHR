import { useQuery } from '@tanstack/react-query'

import { fetchStations, type StationsExport } from '../api/stations'
import { type QueryState, useQueryState } from './useQueryState'

export type StationsState = QueryState<StationsExport>

/**
 * Popis postaja; učitava se jednom i dijele ga sve stranice (karta, pregled, detalj postaje).
 * Dohvat se prekida ako ga nijedna komponenta više ne čeka.
 */
export function useStations(): StationsState {
  return useQueryState(
    useQuery({
      queryKey: ['stations'],
      queryFn: ({ signal }) => fetchStations(signal),
      // Izvoz se mijenja tek novim deployem, pa ga nema smisla ponovno dohvaćati
      staleTime: Infinity,
    }),
  )
}
