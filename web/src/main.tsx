import '@fontsource-variable/archivo/wdth.css'
import './styles/tokens.css'
import './styles/base.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'

import { router } from './router'

const container = document.getElementById('root')
if (!container) {
  throw new Error('index.html nema element #root u koji se montira aplikacija')
}

// Keš dohvata dijele sve stranice, pa se npr. popis postaja ne dohvaća ponovno pri svakoj ruti
const queryClient = new QueryClient()

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
