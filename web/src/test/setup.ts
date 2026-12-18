import '@testing-library/jest-dom/vitest'

import { notifyManager } from '@tanstack/react-query'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

import { FakeEventSource } from './eventSource'
import { mockSystemColorScheme } from './matchMedia'

// React Query komponentama zadano javlja nove podatke kroz setTimeout, koji lažni sat u testovima
// odgađa; u microtasku stižu odmah, kao i obično ažuriranje stanja
notifyManager.setScheduler(queueMicrotask)

window.EventSource = FakeEventSource as unknown as typeof EventSource

beforeEach(() => {
  mockSystemColorScheme('light')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  delete document.documentElement.dataset.theme
  FakeEventSource.instances = []
})
