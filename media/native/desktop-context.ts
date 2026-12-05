/** Portable settings consumed by native Chat components in the VS Code webview. */
import { createContext, useContext } from 'react'

export type DesktopSelectors = {
  settings: { nativeChatComposerSpellcheck: boolean }
}

const initial: DesktopSelectors = { settings: { nativeChatComposerSpellcheck: true } }
export const DesktopContext = createContext<DesktopSelectors>(initial)

export function useAppStore<T>(select: (state: DesktopSelectors) => T): T {
  return select(useContext(DesktopContext))
}
