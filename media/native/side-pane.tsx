import type { ComposerSubmissions } from '../../src/draft'
import { EditorSelectionButton } from './composer-attachments'
import { mountFileIntake } from './file-intake'
import { mountTimeline } from './timeline'
import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ArrowUp, ListEnd, Square, X } from 'lucide-react'
import { createComposerPicker } from '../picker.jsx'
import { projectPromptHistory } from './turns'
import { SubagentReader, subagentRoster } from './subagents'
import { openNativeChatSubagent } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/native-chat-open-subagent'
import { mountComposer, mountTranscript } from './surface'
import { NativeRequest } from './rows'
import { NativeChatComposerPrimaryButton } from '../../vendor/native-chat/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { TooltipProvider } from '../../vendor/native-chat/src/renderer/src/components/ui/tooltip'
import type { AgentJournalRenderItem, AgentJournalSubmission } from '../../vendor/native-chat/src/shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionLatestTurn } from '../../vendor/native-chat/src/shared/agent-session/agent-session-wire'

type Prompt = Parameters<typeof NativeRequest>[0]['prompt']
type State = {
  id: string
  label: string
  notice?: string
  agent?: string
  submissions: AgentJournalSubmission[]
  latestTurn?: AgentSessionLatestTurn
  childStopIds: string[]
  canCancelChildPrompt: boolean
  canQueue: boolean
  canRewind: boolean
  forkSources: string[]
  canOptions: boolean
  canManageQueue: boolean
  canSideChat: boolean
  hasOlder: boolean
  loading: boolean
  forkIds: string[]
  forkMode: 'tip' | 'checkpoint'
  pendingFork: string | null
  rewindVersion?: number
  queue: { messageId: string; actionable: boolean; text: string; state: string }[]
  queuePaused: boolean
  focusComposer?: boolean
  attachments: { path: string; first: number; contextText: string; text: string }[]
  rows: AgentJournalRenderItem[]
  requests: Prompt[]
  text: string
  editVersion: number
  clearedVersion?: number
  canSend: boolean
  canUpload: boolean
  uploadBusy: boolean
  files: { ticket: string; name: string; byteLength: number }[]
  canStop: boolean
  writable: boolean
  canPreviewImage: boolean
}

export function mountSidePane(
  container: HTMLElement,
  emit: (type: string, fields: Record<string, unknown>) => void,
  restoreFocus: () => void,
  image: (session: string, row: AgentJournalRenderItem, index: number) => Promise<string | undefined>,
  copy: (text: string) => Promise<void>,
  submissions: ComposerSubmissions
) {
  const root = createRoot(container)
  let refreshSubmission: ((sessionId: string) => void) | undefined
  let uploadReceiver: ReturnType<typeof mountFileIntake> | undefined
  let receiver: ReturnType<typeof createComposerPicker> | undefined

  function SidePane({ state }: { state: State }) {
    const fileHost = useRef<HTMLDivElement>(null)
    const attachHost = useRef<HTMLDivElement>(null)
    const composerForm = useRef<HTMLFormElement>(null)
    const [uploading, setUploading] = useState(false)
    const transcriptHost = useRef<HTMLDivElement>(null)
    const editorHost = useRef<HTMLDivElement>(null)
    const pickerHost = useRef<HTMLDivElement>(null)
    const picker = useRef<ReturnType<typeof createComposerPicker> | null>(null)
    const rewound = useRef(state.rewindVersion)
    const { entries: roster } = subagentRoster(state.rows)
    const composer = useRef<ReturnType<typeof mountComposer> | null>(null)
    const transcript = useRef<ReturnType<typeof mountTranscript> | null>(null)
    const timeline = useRef<ReturnType<typeof mountTimeline> | null>(null)
    const opener = useRef(document.activeElement)
    const focusAt = useRef(true)
    const current = useRef(state)
    const version = useRef(state.editVersion)
    const cleared = useRef(state.clearedVersion)
    const [text, setText] = useState(state.text)
    const [submitting, setSubmitting] = useState(() => submissions.has(state.id))
    useLayoutEffect(() => {
      const refresh = (sessionId: string) => {
        if (sessionId === state.id) setSubmitting(submissions.has(sessionId))
      }
      refreshSubmission = refresh
      return () => { if (refreshSubmission === refresh) refreshSubmission = undefined }
    }, [state.id])
    const answerInput = useRef<HTMLTextAreaElement>(null)
    current.current = state
    const send = (type: string, fields: Record<string, unknown> = {}) =>
      emit(type, { sessionId: state.id, ...fields })
    const submit = (queue = false) => {
      const editor = composer.current?.input
      const value = editor?.value ?? ''
      if (!current.current.canSend || uploadReceiver?.busy || current.current.uploadBusy ||
          !(value.trim() || current.current.attachments.length || current.current.files.length) ||
          !submissions.start(state.id, version.current + 1)) return
      version.current++
      setSubmitting(true)
      send('send', { text: value, editVersion: version.current, queue, skillRefs: editor?.pickedSkillRefs?.() ?? [] })
    }
    const changed = () => {
      const value = composer.current?.input?.value ?? ''
      setText(value)
      send('draft', { text: value, editVersion: ++version.current })
    }
    const sendHead = () => {
      const head = current.current.canManageQueue && current.current.queue[0]
      if (!head?.actionable) return false
      send('queueAction', { action: 'send', messageId: head.messageId })
      return true
    }
    useLayoutEffect(() => {
      // Both adapters use independent React roots for the upstream viewport and editor.
      let live = true
      queueMicrotask(() => {
        if (!live || !transcriptHost.current || !editorHost.current || !pickerHost.current) return
        transcript.current = mountTranscript(transcriptHost.current, 'side-rows')
        timeline.current = mountTimeline(transcript.current, copy, emit,
          (row: AgentJournalRenderItem, index: number, scope: string) => image(scope, row, index),
          () => live ? current.current.id : undefined)
        composer.current = mountComposer(editorHost.current, {
          change: () => { changed(); queueMicrotask(() => picker.current?.refresh()) },
          selection: () => queueMicrotask(() => picker.current?.refresh()),
          pickerKey: event => Boolean(picker.current?.key(event)),
          send: alternate => {
            if (alternate && current.current.canQueue) submit(true)
            else if (!alternate || !current.current.canStop) submit()
          },
          head: sendHead,
          stop: () => { if (current.current.canStop) send('stop') }
        })
        picker.current = createComposerPicker(() => composer.current?.input, editorHost.current,
          pickerHost.current, send, changed, 'orca-side-composer-suggestions')
        receiver = picker.current
        if (fileHost.current && attachHost.current && composerForm.current) {
          uploadReceiver = mountFileIntake(fileHost.current, attachHost.current, composerForm.current, emit,
            () => { if (live) setUploading(Boolean(uploadReceiver?.busy)) })
        }
        update(current.current)
      })
      return () => {
        live = false
        uploadReceiver?.dispose()
        uploadReceiver = undefined
        composer.current?.rememberDraft()
        openNativeChatSubagent(state.id, null)
        if (receiver === picker.current) receiver = undefined
        const prior = [timeline.current, composer.current, transcript.current]
        const ownedPicker = picker.current
        queueMicrotask(() => {
          ownedPicker?.dispose()
          for (const component of prior) component?.unmount()
        })
      }
    }, [])

    function update(next: State) {
      if (!composer.current || !timeline.current) return
      timeline.current.render(next)
      uploadReceiver?.update(next)
      composer.current.render(next.id, next.text, false, {
        canStop: next.canStop, canSideChat: next.canSideChat,
        canSendHead: next.canManageQueue && next.queue[0]?.actionable, chordSendsHead: next.queuePaused,
        hasAttachments: next.attachments.length > 0 || next.files.length > 0, history: projectPromptHistory(next.rows)
      })
      picker.current?.update(next.id, next.agent)
      if (composer.current.input &&
          ((next.clearedVersion === version.current && cleared.current !== next.clearedVersion) ||
           (next.rewindVersion === version.current && rewound.current !== next.rewindVersion))) {
        composer.current.input.value = next.text
        setText(next.text)
      }
      rewound.current = next.rewindVersion
      cleared.current = next.clearedVersion
      if (next.focusComposer && composer.current.input) {
        focusAt.current = false
        composer.current.input.focus()
      } else if (focusAt.current && next.canSend && composer.current.input) {
        focusAt.current = false
        if (document.activeElement === opener.current || document.activeElement === document.body) composer.current.input.focus()
      }
    }

    useLayoutEffect(() => { queueMicrotask(() => update(current.current)) }, [state])
    const respond = (prompt: Prompt, response: Parameters<Parameters<typeof NativeRequest>[0]['respond']>[0], childId?: string) => {
      const { kind, ...fields } = response
      send('respond', { itemId: prompt.itemId, revision: prompt.revision, childId, ...fields })
    }
    return <>
      <div id="side-content">
      <header className="side-title" onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
          event.preventDefault()
          send('sideClose')
        }
      }}>
        <span>{state.label}</span>
        <button type="button" className="secondary" onClick={() => send('sideOpen')}>Open in main pane</button>
        <button type="button" className="secondary" aria-label="Close side chat" onClick={() => send('sideClose')}><X size={14} /></button>
      </header>
      {state.hasOlder && <button className="secondary" type="button" disabled={state.loading} onClick={() => { timeline.current?.keepPosition(); send('older') }}>Load earlier messages</button>}
      <div className="side-transcript" ref={transcriptHost} />
      <footer>
        {state.notice && <p role="status">{state.notice}</p>}
        {state.requests.filter(prompt => !prompt.agentId || !roster.has(prompt.agentId)).map(prompt =>
          <TooltipProvider key={prompt.itemId + ':' + prompt.revision}><NativeRequest
            prompt={prompt} disabled={!state.writable} shouldFocus={false} answerInputRef={answerInput}
            respond={response => respond(prompt, response)}
          /></TooltipProvider>)}
        {state.queue.map(card => <details className="attachment" key={card.messageId}>
          <summary>{card.state}</summary><pre>{card.text}</pre>
          {state.canManageQueue && card.actionable && <>
            <button type="button" className="secondary" onClick={() => send('queueAction', { action: 'send', messageId: card.messageId })}>Send now</button>
            <button type="button" className="secondary" onClick={() => send('queueAction', { action: 'remove', messageId: card.messageId })}>Remove</button>
          </>}
        </details>)}
        {state.queuePaused && state.canManageQueue && state.queue.length > 0 &&
          <button type="button" className="secondary" onClick={() => send('queueAction', { action: 'resume' })}>Resume queue</button>}
        {state.attachments.map((item, index) => <details key={index} className="attachment">
          <summary>{item.path}:{item.first}</summary><pre>{item.contextText}</pre><pre>{item.text}</pre>
          <button type="button" className="secondary" onClick={() => send('remove', { index })}>Remove</button>
        </details>)}
        <form ref={composerForm} className="native-chat-composer-card portable-composer-card" onSubmit={event => { event.preventDefault(); submit() }}>
          <div className="side-picker" ref={pickerHost} />
          <div ref={fileHost} />
          <div ref={editorHost} />
          <div className="portable-composer-toolbar">
            <div className="composer-leading">
              <div ref={attachHost} className="composer-attach" hidden />
              <EditorSelectionButton side onClick={() => send('attachSelection')} />
              {state.canOptions && <button type="button" className="secondary" onClick={() => send('options')}>Options</button>}
            </div>
            <div className="composer-trailing">
              {state.canQueue && <NativeChatComposerPrimaryButton type="button" aria-label="Queue in side chat"
                disabled={submitting || !state.canSend || uploading || state.uploadBusy || (!text.trim() && !state.attachments.length && !state.files.length)} onClick={() => submit(true)}><ListEnd /></NativeChatComposerPrimaryButton>}
              {state.canStop && <NativeChatComposerPrimaryButton variant="secondary" type="button" aria-label="Stop side chat" onClick={() => send('stop')}><Square className="size-3.5 fill-current" /></NativeChatComposerPrimaryButton>}
              <NativeChatComposerPrimaryButton type="submit" aria-label="Send to side chat"
                disabled={submitting || !state.canSend || uploading || state.uploadBusy || (!text.trim() && !state.attachments.length && !state.files.length)}><ArrowUp /></NativeChatComposerPrimaryButton>
            </div>
          </div>
        </form>
      </footer>
      </div>
      <TooltipProvider><SubagentReader paneKey={state.id} inertSelector="#side-content"
        journal={{ items: state.rows, submissions: state.submissions, latestTurn: state.latestTurn }}
        prompts={state.requests} stopIds={state.childStopIds} writable={state.writable}
        stop={taskId => send('childStop', { taskId })}
        respond={(childId, prompt, response) => respond(prompt, response, childId)}
        cancelPrompt={state.canCancelChildPrompt ? (childId, prompt) =>
          send('childPromptCancel', { childId, itemId: prompt.itemId, revision: prompt.revision }) : undefined}
      /></TooltipProvider>
    </>
  }

  let shown = false
  const render = (state: State | undefined) => {
    const restore = shown && !state && container.contains(document.activeElement)
    shown = Boolean(state)
    container.hidden = !shown
    container.parentElement?.classList.toggle('has-side-chat', shown)
    flushSync(() => root.render(state ? <SidePane key={state.id} state={state} /> : null))
    if (restore) restoreFocus()
  }
  return Object.assign(render, {
    receive: (frame: unknown) => receiver?.receive(frame),
    receiveUpload: (frame: unknown) => uploadReceiver?.receive(frame),
    refreshSend: (sessionId: string) => refreshSubmission?.(sessionId),
  })
}
