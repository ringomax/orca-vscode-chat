import { useId, useLayoutEffect, useMemo, useRef } from 'react'
import { NativeChatSubagentSheet } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/NativeChatSubagentSheet'
import { NativeChatSubagentSheetLayer } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/NativeChatSubagentSheetLayer'
import { NativeChatSubagentSheetHeader } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/NativeChatSubagentSheetHeader'
import { noteNativeChatSubagentParent, openNativeChatSubagent, takeNativeChatSubagentOpener,
  useNativeChatOpenSubagent } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/native-chat-open-subagent'
import { projectNativeChatTranscript } from '../../vendor/native-chat/src/shared/native-chat/transcript/native-chat-transcript-projection'
import { projectStructuredAgentSessionMessages } from '../../vendor/native-chat/src/shared/agent-session/view/structured-agent-session-message-projection'
import type { NativeChatSubagentEntry } from '../../vendor/native-chat/src/shared/native-chat/native-chat-types'
import type { NativeChatTurnJournal } from '../../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-turn-membership'
import { Button } from '../../vendor/native-chat/src/renderer/src/components/ui/button'
import { NativeJournalRow, NativeRequest } from './rows'

export function subagentRoster(items: NativeChatTurnJournal['items']) {
  const entries = new Map<string, NativeChatSubagentEntry>()
  const parents = new Map<string, string>()
  for (const row of items) {
    if (row.body.kind !== 'message') continue
    for (const block of row.body.blocks) {
      if (block.type === 'subagent-group') for (const agent of block.agents) entries.set(agent.id, agent)
      if (block.type === 'subagent') {
        entries.set(block.id, block)
        if (block.parentId) parents.set(block.id, block.parentId)
      }
    }
  }
  return { entries, parents }
}

type Prompt = Parameters<typeof NativeRequest>[0]['prompt']
type Response = Parameters<Parameters<typeof NativeRequest>[0]['respond']>[0]

export function SubagentReader({ paneKey, journal, prompts, stopIds, writable, stop, respond, cancelPrompt, inertSelector = '#source-content' }: {
  paneKey: string
  inertSelector?: string
  journal: NativeChatTurnJournal
  prompts: readonly Prompt[]
  stopIds: readonly string[]
  writable: boolean
  stop: (taskId: string) => void
  cancelPrompt?: (childId: string, row: Prompt) => void
  respond: (childId: string, row: Prompt, response: Response) => void
}) {
  const open = useNativeChatOpenSubagent(paneKey)
  const titleId = useId()
  const answerInputRef = useRef<HTMLTextAreaElement>(null)
  const { entries, parents } = useMemo(() => subagentRoster(journal.items), [journal.items])
  const { subagentRows } = useMemo(() => projectNativeChatTranscript(
    projectStructuredAgentSessionMessages(journal.items, [], journal.submissions), undefined, journal
  ), [journal])
  const selected = open?.agentId
  const visible = selected !== undefined && entries.has(selected)
  useLayoutEffect(() => {
    if (!visible || selected === undefined) return
    noteNativeChatSubagentParent(paneKey, selected, parents.get(selected) ?? null)
  }, [visible, selected, parents, paneKey])
  useLayoutEffect(() => {
    if (!visible) {
      const opener = takeNativeChatSubagentOpener(paneKey)
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
      return
    }
    const pane = Array.from(document.querySelectorAll<HTMLElement>(inertSelector))
    for (const element of pane) element.inert = true
    return () => { for (const element of pane) element.inert = false }
  }, [visible, paneKey, inertSelector])
  const select = (id: string | null) => {
    if (id === null || entries.has(id)) openNativeChatSubagent(paneKey, id)
  }
  if (!visible) return null
  const chain = [selected]
  while (parents.get(chain[0]) && !chain.includes(parents.get(chain[0])!)) {
    chain.unshift(parents.get(chain[0])!)
  }
  const rows = new Map(journal.items.map(row => [row.itemId, row]))
  return <NativeChatSubagentSheetLayer paneKey={paneKey} sessionKey={paneKey}>
    <NativeChatSubagentSheet paneKey={paneKey} agentId={selected} titleId={titleId} onClose={() => select(null)}>
      <NativeChatSubagentSheetHeader chain={chain} entries={entries} subagentRows={subagentRows}
        onOpen={select} controls={{ titleId, showWaiting: select,
          stop: stopIds.includes(selected) ? <Button type="button" variant="outline" size="xs"
            disabled={!writable} onClick={() => stop(selected)}>Stop</Button> : undefined }} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {(subagentRows.get(selected) ?? []).map(({ message }) => {
          const row = rows.get(message.id)
          return row ? <NativeJournalRow key={row.itemId} row={row} openSubagent={select} /> : null
        })}
        {prompts.filter(prompt => prompt.agentId === selected).map(prompt => <NativeRequest
          key={prompt.itemId + ':' + prompt.revision} prompt={prompt} disabled={!writable}
          respond={response => respond(selected, prompt, response)} cancel={cancelPrompt ? () => {
            if (writable) cancelPrompt(selected, prompt)
          } : undefined} answerInputRef={answerInputRef} shouldFocus />)}
      </div>
    </NativeChatSubagentSheet>
  </NativeChatSubagentSheetLayer>
}
