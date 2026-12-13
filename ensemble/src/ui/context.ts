import { createContext, useContext } from 'react'
import type { Ensemble } from '../core/app'

export const AppContext = createContext<Ensemble | null>(null)

export function useApp(): Ensemble {
  const app = useContext(AppContext)
  if (!app) throw new Error('AppContext fehlt')
  return app
}
