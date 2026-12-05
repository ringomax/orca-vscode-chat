import { codeSegments } from '../markdown'
import { createContext, type ReactNode } from 'react'

export const NativeChatMarkdownImageLinkContext = createContext<string | undefined>(undefined)
export function NativeChatDeferredMarkdownImage({ alt }: { alt?: string }) {
  return <span aria-label="Image preview unavailable">{alt ?? 'Image preview unavailable'}</span>
}
export function useNativeChatVisualMarkdownExtension() { return undefined }
export function useNativeChatFileLinkExists() { return undefined }
export function NativeChatLinkPeek({ children }: { children: ReactNode }) { return children }
export function NativeChatHtmlPreview() { return <p>HTML preview unavailable in VS Code.</p> }
export function NativeChatHtmlViewToggle() { return null }
export default function MermaidSource({ content }: { content: string }) {
  return <pre aria-label="Mermaid source"><code>{content}</code></pre>
}
export function NativeChatHighlightedCode({ code, language }: { code: string; language: string }) {
  return codeSegments(code, language).map((part, index) =>
    <span key={index} className={part.className}>{part.text}</span>)
}
export function getCodeFenceLanguageLabel(tag: string): string { return tag }
