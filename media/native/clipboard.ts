import { createContext } from 'react'

export const ClipboardContext = createContext<(text: string) => Promise<void>>(
  () => Promise.reject(new Error('Clipboard unavailable'))
)
