import { createContext } from 'react'

// A file mention retains the native token. This host exposes no attachment preview.
export const NativeChatTextAttachmentOpener = createContext<((path: string, text?: string) => void) | null>(null)

// Native media staging remains unavailable. Render the recorded attachment reference as prose.
export function NativeChatTextAttachments({
  content, renderText
}: { content: string; renderText: (text: string) => React.ReactNode; structured?: boolean; runtimeContext?: unknown }) {
  return <>{renderText(content)}</>
}
