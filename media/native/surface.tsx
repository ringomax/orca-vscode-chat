import { EditorSelectionButton } from './composer-attachments'
import { SubagentReader, subagentRoster } from './subagents'
import { openNativeChatSubagent } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/native-chat-open-subagent'
export { subagentRoster, openNativeChatSubagent }
import { NativeChatTurnDiffRollup } from '../../vendor/native-chat/src/renderer/src/components/native-chat/tools/diffs/NativeChatTurnDiffRollup'
import type { NativeChatTurnDiff } from '../../vendor/native-chat/src/shared/native-chat/tools/native-chat-turn-diffs'
import { NativeChatTurnActivityLine } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine'
import { useNativeChatComposerKeyDown } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/editor/use-native-chat-composer-keydown'
import type { NativeChatRecallPosition } from '../../vendor/native-chat/src/renderer/src/components/native-chat/drafts/native-chat-sent-prompt-history'
import type { NativeChatMessage } from '../../vendor/native-chat/src/shared/native-chat/native-chat-types'
import { NativeChatWorkingStatus } from '../../vendor/native-chat/src/renderer/src/components/native-chat/conversation/turns/NativeChatWorkingStatus'
import type { NativeChatSettledTurn } from '../../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-turn-status'
import { NativeJournalRow, NativeRequest, isNativeDisplayRow } from './rows'
import { ClipboardContext } from './clipboard'
import { NativeChatLinkClickContext } from '../../vendor/native-chat/src/renderer/src/components/native-chat/links/actions/native-chat-link-click-context'
import { ArrowUp, ListEnd, Square } from 'lucide-react'
import { NativeChatComposerPrimaryButton } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { TooltipProvider } from '../../vendor/native-chat/src/renderer/src/components/ui/tooltip'
import { useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { NativeChatPromptEditor } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/editor/NativeChatPromptEditor'
import type { NativeChatComposerInput } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/editor/native-chat-composer-input'
import { NativeChatTranscriptViewport } from '../../vendor/native-chat/src/renderer/src/components/native-chat/NativeChatTranscriptViewport'
import { useNativeChatToolRunScroll } from '../../vendor/native-chat/src/renderer/src/components/native-chat/viewport/scroll/native-chat-transcript-scroll-context'

type ComposerEvents = {
  change: () => void
  selection: () => void
  pickerKey: (event: KeyboardEvent) => boolean
  send: (alternate: boolean) => void
  head: () => boolean
  stop: () => void
}
type ComposerState = {
  canStop: boolean
  canSideChat?: boolean
  canSendHead?: boolean
  chordSendsHead?: boolean
  hasAttachments: boolean
  history: readonly NativeChatMessage[]
}

const documents = new Map<string, {
  text: string
  from: number | null
  to: number | null
  json: ReturnType<NonNullable<NativeChatComposerInput['readPortableDraft']>>
}>()

export function mountComposer(container: HTMLElement, events: ComposerEvents) {
  const root = createRoot(container)
  const input: RefObject<NativeChatComposerInput | null> = { current: null }
  const composition = { current: false }
  const isComposing = () => composition.current
  let scope = ''
  let settings: ComposerState = { canStop: false, hasAttachments: false, history: [] }

  const rememberDraft = () => {
    const editor = input.current
    const json = editor?.readPortableDraft?.()
    if (scope && json && editor?.value) documents.set(scope, {
      text: editor.value, from: editor.selectionStart, to: editor.selectionEnd, json
    })
    else documents.delete(scope)
  }

  function Editor({ session, value, disabled, state }: {
    session: string; value: string; disabled: boolean; state: ComposerState
  }) {
    const [draft, setDraft] = useState(value)
    const [position, setPosition] = useState<NativeChatRecallPosition | null>(null)
    const keyDown = useNativeChatComposerKeyDown({
      autocomplete: { mode: 'none' },
      mentionFiles: { files: [], loading: false, failed: false },
      mentionKey: events.pickerKey,
      activeSuggestion: 0,
      draft,
      hasAttachments: state.hasAttachments,
      recall: {
        source: { messages: state.history },
        position,
        setPosition,
        isCaretOnVisualEdge: edge => input.current?.isCaretOnVisualEdge?.(edge) === true,
        show: text => {
          if (!input.current) return
          input.current.value = text
          input.current.setSelectionRange(text.length, text.length)
          events.change()
        }
      },
      completeMention: () => {},
      completePickerItem: () => {},
      dispatchPickerCommand: () => {},
      dismissPicker: () => {},
      setActiveSuggestion: () => {},
      setDraft,
      setCaret: () => {},
      isComposing,
      interrupt: state.canStop ? events.stop : undefined,
      steerHead: state.canSendHead ? events.head : undefined,
      chordSteersHead: state.chordSendsHead,
      send: intent => events.send(intent?.alternate === true)
    })
    return <TooltipProvider><NativeChatPromptEditor
      positionTarget={session}
      inputRef={input}
      initialValue={value}
      isComposing={isComposing}
      disabled={disabled}
      placeholder="Message Orca"
      sideChat={state.canSideChat && /^\s*\/btw(?:\s|$)/i.test(draft)}
      onChange={editor => { setDraft(editor.value); events.change() }}
      onSelect={events.selection}
      onKeyDownCapture={keyDown}
      onCompositionStart={() => { composition.current = true; events.selection() }}
      onCompositionEnd={() => { composition.current = false; events.selection() }}
    /></TooltipProvider>
  }

  return {
    get input() { return input.current },
    unmount() { rememberDraft(); root.unmount() },
    rememberDraft,
    render(session: string, value: string, disabled: boolean, state = settings) {
      const switched = scope !== session
      if (switched) {
        rememberDraft()
        scope = session
      }
      settings = state
      flushSync(() => root.render(<Editor key={session} session={session} value={value} disabled={disabled} state={state} />))
      const saved = switched ? documents.get(session) : undefined
      if (saved?.text === value && input.current) {
        input.current.restorePortableDraft?.(saved.json)
        input.current.setSelectionRange(saved.from, saved.to)
      }
    }
  }
}

export function mountTranscript(container: HTMLElement, rowsId = 'rows') {
  const root = createRoot(container)
  const refs = { scroll: null as HTMLDivElement | null, rows: null as HTMLDivElement | null }
  function Transcript() {
    const own = useRef<HTMLDivElement | null>(null)
    const [showJump, setShowJump] = useState(false)
    const following = () => {
      const scroll = own.current
      return !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 36
    }
    const tools = useNativeChatToolRunScroll(own, true, {}, {
      isFollowingEnd: following,
      readerLeavesEnd: () => setShowJump(true)
    })
    return <TooltipProvider><NativeChatTranscriptViewport
      scrollRef={node => { refs.scroll = node; own.current = node }}
      scrollerProps={{ tabIndex: 0, onScroll: () => setShowJump(!following()) }}
      toolRunScroll={tools}
      forwardedGesture={() => setShowJump(!following())}
      showJump={showJump}
      onJump={() => { if (own.current) own.current.scrollTop = own.current.scrollHeight }}
    >
      <div id={rowsId} data-native-chat-gallery-root ref={node => { refs.rows = node }} />
    </NativeChatTranscriptViewport></TooltipProvider>
  }
  flushSync(() => root.render(<Transcript />))
  return { scroll: refs.scroll!, rows: refs.rows!, unmount: () => root.unmount() }
}

export function mountComposerActions(container: HTMLElement, editorSelection: HTMLElement) {
  const root = createRoot(container)
  const selectionRoot = createRoot(editorSelection)
  flushSync(() => {
    selectionRoot.render(<EditorSelectionButton id="attachSelection" />)
    root.render(<>
      <NativeChatComposerPrimaryButton id="enqueue" aria-label="Queue" title="Queue" hidden><ListEnd /></NativeChatComposerPrimaryButton>
      <NativeChatComposerPrimaryButton variant="secondary" id="stop" aria-label="Stop" title="Stop" hidden><Square className="size-3.5 fill-current" /></NativeChatComposerPrimaryButton>
      <NativeChatComposerPrimaryButton id="send" type="submit" aria-label="Send" title="Send" disabled><ArrowUp /></NativeChatComposerPrimaryButton>
    </>)
  })
}


export { isNativeDisplayRow }


export function mountNativeRows(copy: (text: string) => Promise<void>, navigate: (href: string | undefined) => void) {
  const rejectNavigation = (event: React.MouseEvent, href: string | undefined) => {
    event.preventDefault()
    navigate(href)
  }
  const wrap = (child: React.ReactNode) => <TooltipProvider>
    <ClipboardContext.Provider value={copy}>
      <NativeChatLinkClickContext.Provider value={rejectNavigation}>
        {child}
      </NativeChatLinkClickContext.Provider>
    </ClipboardContext.Provider>
  </TooltipProvider>
  return {
    mountSubagents(container: HTMLElement) {
      const root = createRoot(container)
      return (props: Parameters<typeof SubagentReader>[0]) =>
        flushSync(() => root.render(wrap(<SubagentReader key={props.paneKey} {...props} />)))
    },
    mountTurnDiff(container: HTMLElement) {
      const root = createRoot(container)
      return {
        render(diff: NativeChatTurnDiff | undefined) {
          flushSync(() => root.render(diff ? wrap(<NativeChatTurnDiffRollup diff={diff} canHide={false} />) : null))
        },
        unmount() { root.unmount() }
      }
    },
    mountTurnStatus(container: HTMLElement) {
      const root = createRoot(container)
      return {
        render(timing: NativeChatSettledTurn | null | undefined, active: boolean) {
          flushSync(() => root.render(timing ? wrap(<NativeChatWorkingStatus
            startedAt={timing.startedAt} workedSeconds={timing.workedSeconds} verdict={timing.verdict}
          />) : active ? wrap(<NativeChatTurnActivityLine line={{ thinking: false, stopping: false, activityText: null, reasoning: null }} />) : null))
        },
        unmount() { root.unmount() }
      }
    },
    mountRow(container: HTMLElement) {
      const root = createRoot(container)
      return {
        render(row: Parameters<typeof NativeJournalRow>[0]['row'], rewind?: (itemId: string) => void, fork?: Parameters<typeof NativeJournalRow>[0]['fork'], image?: Parameters<typeof NativeJournalRow>[0]['image'], openSubagent?: (id: string) => void, openForkSource?: (id: string) => void) {
          flushSync(() => root.render(wrap(<NativeJournalRow row={row} rewind={rewind} fork={fork} image={image} openSubagent={openSubagent} openForkSource={openForkSource} />)))
        },
        unmount() { root.unmount() }
      }
    },
    mountRequests(container: HTMLElement) {
      const root = createRoot(container)
      const ref = { current: null }
      return (rows: Parameters<typeof NativeRequest>[0]['prompt'][], disabled: boolean,
        respond: (prompt: Parameters<typeof NativeRequest>[0]['prompt'], response: Parameters<Parameters<typeof NativeRequest>[0]['respond']>[0]) => void,
        cancel: () => void, shouldFocus: boolean) => {
        flushSync(() => root.render(wrap(rows.map(prompt => (
          <NativeRequest key={prompt.itemId + ':' + prompt.revision} prompt={prompt} disabled={disabled}
            respond={response => respond(prompt, response)} cancel={cancel} answerInputRef={ref} shouldFocus={shouldFocus} />
        )))))
      }
    }
  }
}
