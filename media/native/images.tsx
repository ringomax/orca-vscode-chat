import { observeTranscriptVisibility } from '../../vendor/native-chat/src/renderer/src/components/native-chat/media/images/native-chat-image-visibility'
import { captureNativeChatGallery } from '../../vendor/native-chat/src/renderer/src/components/native-chat/media/images/gallery/native-chat-image-gallery-capture'
import {
  NATIVE_CHAT_GALLERY_ITEM_ATTRIBUTE, NATIVE_CHAT_GALLERY_ROOT_ATTRIBUTE, type NativeChatGalleryRecord
} from '../../vendor/native-chat/src/renderer/src/components/native-chat/media/images/gallery/native-chat-image-gallery-context'
// Orca v1.4.284 (MIT) transcript image tile markup and PanZoomImageSurface.
// The VS Code adapter supplies only authenticated, bounded raster data.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { ChevronLeft, ChevronRight, Image as ImageIcon, Maximize, X, ZoomIn, ZoomOut } from 'lucide-react'
import { isCommittedAgentSessionAttachmentPath } from '../../vendor/native-chat/src/shared/agent-session/agent-session-attachments'
import { PanZoomImageSurface } from '../../vendor/native-chat/src/renderer/src/components/editor/document-images/PanZoomImageSurface'
import { usePanZoomViewport } from '../../vendor/native-chat/src/renderer/src/components/editor/viewer-viewport/use-pan-zoom-viewport'
import type { NativeChatImageRefBlock } from '../../vendor/native-chat/src/shared/native-chat/native-chat-types'

const records = new WeakMap<Element, NativeChatGalleryRecord>()
type Entry = { key: string; title: string; src: string }
type Attachment = { block: NativeChatImageRefBlock; index: number }
const title = (block: NativeChatImageRefBlock) => block.alt?.trim().slice(0, 150) || 'Image attachment'

function Canvas({ src, label }: { src: string; label: string }) {
  const [content, setContent] = useState<{ width: number; height: number } | null>(null)
  const view = usePanZoomViewport({ content, contain: true, upscale: true })
  return <>
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Zoom out" disabled={!view.canZoomOut} onClick={() => view.zoomBy(1 / 1.25)}><ZoomOut size={16} /></button>
      <button type="button" aria-label="Zoom in" disabled={!view.canZoomIn} onClick={() => view.zoomBy(1.25)}><ZoomIn size={16} /></button>
      <button type="button" aria-label="Fit image" onClick={view.fit}><Maximize size={16} /></button>
    </div>
    <PanZoomImageSurface panZoom={view} src={src} alt={label} content={content} className="relative min-h-0 flex-1"
      onLoad={event => setContent({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
  </>
}

export function NativeChatImageGallery({ attachments, read, messageId }: {
  messageId?: string
  attachments: readonly Attachment[]
  read?: (index: number) => Promise<string | undefined>
}) {
  const [loaded, setLoaded] = useState<Record<number, string>>({})
  const [capture, setCapture] = useState<{ entries: Entry[]; index: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const valid = attachments.filter(({ block }) => block.path && isCommittedAgentSessionAttachmentPath(block.path))
  useEffect(() => {
    if (!read) {
      setLoaded({})
      setCapture(null)
      return
    }
    if (!ref.current) return
    let current = true
    let requested = false
    const stop = observeTranscriptVisibility(ref.current, near => {
      if (!near || requested) return
      requested = true
      for (const { index } of valid) {
        void read(index).then(async first => {
          if (!current) return
          const src = first ?? await read(index)
          if (src && current) setLoaded(previous => ({ ...previous, [index]: src }))
        })
      }
    })
    return () => { current = false; stop() }
  }, [read]) // The row revision remounts the gallery.
  const readable = valid.filter(({ index }) => loaded[index])
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !messageId || !readable.length) return
    records.set(element, {
      kind: 'group', messageId, blocks: readable.map(({ block }) => block),
      images: readable.map(({ block, index }) => ({ title: title(block), source: { kind: 'url', url: loaded[index] } }))
    })
    return () => { records.delete(element) }
  }, [messageId, loaded, attachments])
  const at = capture?.index ?? -1
  const active = capture?.entries[at]
  const open = (block: NativeChatImageRefBlock, index: number, trigger: HTMLElement) => {
    const group = ref.current
    const root = group?.closest(`[${NATIVE_CHAT_GALLERY_ROOT_ATTRIBUTE}]`)
    const snapshot = root && group && messageId ? captureNativeChatGallery(root, records, group, block) : null
    opener.current = trigger
    if (snapshot) {
      const entries = snapshot.entries.map(({ key, image }) => ({
        key, title: image.title, src: image.source.kind === 'url' ? image.source.url : ''
      }))
      if (entries.every(entry => /^data:image\/(png|jpeg|gif|webp);base64,/.test(entry.src))) {
        setCapture({ entries, index: snapshot.index })
        return
      }
    }
    setCapture({
      entries: readable.map(item => ({
        key: String(item.index), title: title(item.block), src: loaded[item.index]
      })),
      index: readable.findIndex(item => item.index === index)
    })
  }
  const step = (direction: number) => setCapture(previous =>
    previous?.entries[previous.index + direction]
      ? { ...previous, index: previous.index + direction } : previous)
  return <div ref={ref} {...{ [NATIVE_CHAT_GALLERY_ITEM_ATTRIBUTE]: "" }} className="flex flex-wrap gap-1">
    {attachments.map(({ block, index }) => loaded[index] ?
      <button key={index} type="button" aria-label={'View image: ' + title(block)}
        className="flex size-20 cursor-zoom-in items-center justify-center overflow-hidden rounded-md border border-border bg-chat-canvas hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={event => open(block, index, event.currentTarget)}>
        <img src={loaded[index]} alt={title(block)} loading="lazy" className="size-full object-cover"
          onError={() => setLoaded(previous => ({ ...previous, [index]: '' }))} />
      </button> :
      <div key={index} title={title(block)} className="flex size-20 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-border bg-chat-canvas px-1.5 text-xs text-chat-foreground-faint">
        <ImageIcon className="size-4 shrink-0" />
        <span className="max-w-full truncate">{title(block)}</span>
      </div>)}
    <Dialog.Root open={Boolean(active)} onOpenChange={open => { if (!open) setCapture(null) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        {active && <Dialog.Content aria-describedby={undefined}
          onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus() }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              step(event.key === 'ArrowLeft' ? -1 : 1)
            }
          }}
          className="fixed inset-2 z-50 flex flex-col rounded-md border border-border bg-chat-canvas p-2">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-sm">{active.title}</Dialog.Title>
            {capture && capture.entries.length > 1 && <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous image" disabled={at === 0} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
              <span aria-live="polite">{at + 1} / {capture.entries.length}</span>
              <button type="button" aria-label="Next image" disabled={at + 1 >= capture.entries.length} onClick={() => step(1)}><ChevronRight size={16} /></button>
            </div>}
            <Dialog.Close type="button" aria-label="Close image"><X size={16} /></Dialog.Close>
          </div>
          <Canvas key={active.key} src={active.src} label={active.title} />
        </Dialog.Content>}
      </Dialog.Portal>
    </Dialog.Root>
  </div>
}
