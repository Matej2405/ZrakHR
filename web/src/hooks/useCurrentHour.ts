import { useSyncExternalStore } from 'react'

const HOUR_MS = 60 * 60 * 1000

function currentHour(): number {
  return Math.floor(Date.now() / HOUR_MS) * HOUR_MS
}

/** Javlja promjenu na početku svakog sljedećeg sata */
function subscribe(onChange: () => void): () => void {
  let timer = 0
  const schedule = () => {
    timer = window.setTimeout(
      () => {
        onChange()
        schedule()
      },
      HOUR_MS - (Date.now() % HOUR_MS),
    )
  }
  schedule()
  return () => {
    window.clearTimeout(timer)
  }
}

/** Početak tekućeg sata (ms); komponenta se ponovno iscrta kad počne novi sat. */
export function useCurrentHour(): number {
  return useSyncExternalStore(subscribe, currentHour)
}
