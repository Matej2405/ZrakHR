import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { type CollectionRun, EVENTS_URL, hasNewMeasurements } from '../api/events'

/** open: obavijesti stižu; connecting: preglednik se (ponovno) spaja; offline: veza je odustala */
export type LiveConnection = 'connecting' | 'open' | 'offline'

/** Pauza prije nove veze kad preglednik odustane, npr. kad poslužitelj ne vrati tok događaja */
export const RECONNECT_MS = 30_000

/**
 * Prati GET /events: kad prikupljanje spremi nova mjerenja, grafovi i karta ih odmah dohvaćaju.
 * Nakon prekida se preglednik sam ponovno spaja, a mjerenja se tada dohvaćaju i za propušteno
 * vrijeme.
 */
export function useLiveUpdates(): LiveConnection {
  const queryClient = useQueryClient()
  const [connection, setConnection] = useState<LiveConnection>('connecting')

  useEffect(() => {
    let source: EventSource | undefined
    let timer = 0
    // Dok veza nije radila, obavijesti su se mogle izgubiti
    let missed = false

    // Ponovno se dohvaćaju samo upiti koje otvorena stranica prikazuje (grafovi ili karta)
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['measurements'] })
      void queryClient.invalidateQueries({ queryKey: ['live'] })
    }

    function connect() {
      const events = new EventSource(EVENTS_URL)
      source = events
      events.addEventListener('open', () => {
        setConnection('open')
        if (missed) refresh()
        missed = false
      })
      events.addEventListener('collection', (event: MessageEvent<string>) => {
        if (hasNewMeasurements(JSON.parse(event.data) as CollectionRun)) refresh()
      })
      events.addEventListener('error', () => {
        missed = true
        if (events.readyState === EventSource.CLOSED) {
          setConnection('offline')
          timer = window.setTimeout(() => {
            setConnection('connecting')
            connect()
          }, RECONNECT_MS)
        } else {
          setConnection('connecting')
        }
      })
    }

    connect()
    return () => {
      window.clearTimeout(timer)
      source?.close()
    }
  }, [queryClient])

  return connection
}
