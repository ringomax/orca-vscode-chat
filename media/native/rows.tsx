import { NativeChatForkedFromRow } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/notices/NativeChatForkedFromRow'
import { NativeChatForkedFromContext } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/actions/native-chat-fork-context'
import { nativeChatNoticeLook } from '../../vendor/native-chat/src/shared/native-chat/transcript/notices/native-chat-notice'
import { useRef } from 'react'
import { NativeChatAgentControls } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/actions/NativeChatAgentControls'
import { NativeChatMessageTimestamp } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/rows/NativeChatMessageTimestamp'
import { NativeChatImageGallery } from './images'
import { NativeChatForkAction } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/actions/NativeChatForkAction'
import { NativeChatRewindAction } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/actions/NativeChatRewindAction'
import { NativeChatCopyButton } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/actions/NativeChatCopyButton'
import { NativeChatSubagentRun } from '../../vendor/native-chat/src/renderer/src/components/native-chat/subagents/NativeChatSubagentRun'
import { NativeChatUserBubble } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/rows/NativeChatUserBubble'
import { NativeChatUserMessageBody } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/rows/NativeChatUserMessageBody'
import type { RefObject } from 'react'
import { NativeChatPacedMarkdown } from '../../vendor/native-chat/src/renderer/src/components/native-chat/markdown/NativeChatPacedMarkdown'
import { NativeChatCodeBlock } from '../../vendor/native-chat/src/renderer/src/components/native-chat/markdown/code/NativeChatCodeBlock'
import { NativeChatReasoningRow } from '../../vendor/native-chat/src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow'
import { NativeChatDiffCard } from '../../vendor/native-chat/src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard'
import { NativeChatDiffView } from '../../vendor/native-chat/src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffView'
import { NativeChatToolLine } from '../../vendor/native-chat/src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine'
import { NativeChatStructuredPromptCard } from '../../vendor/native-chat/src/renderer/src/components/native-chat/prompts/NativeChatStructuredPromptCard'
import { NativeChatAwaitingInputRow } from '../../vendor/native-chat/src/renderer/src/components/native-chat/prompts/NativeChatAwaitingInputRow'
import { editFilesFromPatchText } from '../../vendor/native-chat/src/shared/native-chat/tools/native-chat-edit-patch-files'
import { diffFromText } from '../../vendor/native-chat/src/shared/native-chat/tools/native-chat-diff'
import type { NativeChatBlock } from '../../vendor/native-chat/src/shared/native-chat/native-chat-types'
import type { AgentJournalRenderItem } from '../../vendor/native-chat/src/shared/agent-session/journal/agent-session-journal-types'

export function isNativeDisplayRow(row: AgentJournalRenderItem): boolean {
  return ['message', 'tool-call', 'diff', 'question'].includes(row.body.kind) ||
    (row.body.kind === 'status' && row.body.presentation === 'forked-from')
}

function RenderNonText({ block, rowKey, openSubagent }: { block: NativeChatBlock; rowKey: string; openSubagent?: (id: string) => void }) {
  if (block.type === 'subagent-group' || block.type === 'subagent') {
    const group = block.type === 'subagent-group' ? block : { type: 'subagent-group' as const, groupId: block.groupId, agents: [block] }
    return <NativeChatSubagentRun block={group} disclosureId={rowKey} onOpenSubagent={openSubagent} />
  }
  if (block.type === 'tool-call' || block.type === 'tool-result') {
    return <NativeChatToolLine block={block} disclosureKey={rowKey} />
  }
  return <span>[{block.type} preview unavailable]</span>
}

export function NativeJournalRow({ row, rewind, fork, image, openSubagent, openForkSource }: {
  row: AgentJournalRenderItem
  rewind?: (itemId: string) => void
  fork?: React.ComponentProps<typeof NativeChatForkAction>['fork']
  openForkSource?: (id: string) => void
  openSubagent?: (id: string) => void
  image?: (index: number) => Promise<string | undefined>
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const { body, itemId, revision } = row
  if (body.kind === 'status' && body.presentation === 'forked-from' && body.forkedFrom) {
    const look = nativeChatNoticeLook({ type: 'text', text: body.text, presentation: body.presentation, forkedFrom: body.forkedFrom })
    return look.kind === 'forked-from' ? <NativeChatForkedFromContext.Provider value={openForkSource}>
      <NativeChatForkedFromRow look={look} />
    </NativeChatForkedFromContext.Provider> : null
  }
  if (body.kind === 'message') {
    const text = body.blocks.filter(block => block.type === 'text').map(block => block.text).join('\n\n')
    const attachments = body.blocks.flatMap((block, index) => block.type === 'image-ref' ? [{ block, index }] : [])
    const extras = <>
      {body.blocks.map((block, index) => block.type === 'text' || block.type === 'image-ref' ? null :
        <RenderNonText key={index} block={block} openSubagent={openSubagent} rowKey={itemId + '-' + index} />)}
      {attachments.length > 0 && <NativeChatImageGallery key={revision} attachments={attachments} read={image} messageId={body.state === 'running' ? undefined : itemId} />}
    </>
    if (body.role === 'user') {
      const marked = 'originatingClient' in body && body.originatingClient === 'vscode'
      const reveal = 'transition-opacity can-hover:pointer-events-none can-hover:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
      return <NativeChatUserBubble className="native-user-bubble group">
        <NativeChatUserMessageBody messageId={itemId} markdown={text} />
        {extras}
        <div data-native-chat-find-skip className={'flex flex-wrap justify-end items-center gap-1 ' + (marked ? '' : reveal)}>
          {text && <NativeChatCopyButton text={text} className={marked ? reveal : undefined} />}
          <NativeChatMessageTimestamp timestamp={row.observedAt} focusable />
          {marked && <span className="text-xs whitespace-nowrap text-chat-foreground-faint">VS Code</span>}
          {rewind && <span className={marked ? reveal : undefined}><NativeChatRewindAction itemId={itemId} rewind={{ disabledReason: null, request: rewind }} /></span>}
        </div>
      </NativeChatUserBubble>
    }
    if (body.role === 'reasoning') {
      return <NativeChatReasoningRow
        message={{ id: itemId, role: 'reasoning', state: body.state, timestamp: null, journalRevision: revision }}
        markdown={text} turnIsWorking={body.state === 'running'}
      />
    }
    return <div ref={anchor} data-portable-assistant-row>
      <NativeChatPacedMarkdown rowKey={itemId} content={text} savedRevision={revision}
        streaming={body.state === 'running'}
        variant="document" renderCodeBlock={NativeChatCodeBlock} />
      {extras}
      {row.shortened && <p>Preview shortened by Orca.</p>}
      {body.role === 'assistant' && body.state !== 'running' && (text || fork) && <NativeChatAgentControls
        markdown={text} timestamp={row.observedAt}
        onScrollToTop={() => anchor.current?.scrollIntoView({ block: 'start' })}
        action={fork ? <NativeChatForkAction itemId={itemId} fork={fork} /> : null}
      />}
    </div>
  }
  if (body.kind === 'tool-call') {
    return <>
      <NativeChatToolLine block={{ ...body, type: 'tool-call' }} disclosureKey={itemId}
        result={body.output ? {
          type: 'tool-result', output: body.output.head, callId: body.callId,
          isError: body.state === 'failed'
        } : undefined} />
      {body.output?.truncated && <p>Preview shortened by Orca.</p>}
    </>
  }
  if (body.kind === 'diff') {
    const files = editFilesFromPatchText(body.patch.head, body.path, false, body.paths)
    return <>
      {files?.length ? files.map((file, index) =>
        <NativeChatDiffCard key={index} file={file} disclosureKey={itemId + ':' + index} />
      ) : <NativeChatDiffView lines={diffFromText(body.patch.head) ?? [{ kind: 'context', text: body.patch.head }]} />}
      {body.patch.truncated && <p>Preview shortened by Orca.</p>}
    </>
  }
  if (body.kind === 'question') {
    return <NativeChatAwaitingInputRow
      subject={{ kind: 'question', text: body.question }}
      pending={body.resolution.state === 'pending'} disclosureKey={itemId}
    />
  }
  return null
}

type Prompt = NonNullable<Parameters<typeof NativeChatStructuredPromptCard>[0]['prompt']>
type Response = Parameters<Parameters<typeof NativeChatStructuredPromptCard>[0]['promptResponse']['respond']>[1]

export function NativeRequest({
  prompt, disabled, respond, cancel, answerInputRef, shouldFocus
}: {
  prompt: Prompt
  disabled: boolean
  shouldFocus: boolean
  respond: (response: Response) => void
  cancel?: () => void
  answerInputRef: RefObject<HTMLTextAreaElement | null>
}) {
  if (prompt.body.kind === 'approval' && prompt.body.subject?.kind === 'url') {
    return <p role="status">Open this approval in Orca Desktop to continue.</p>
  }
  return <NativeChatStructuredPromptCard prompt={prompt}
    promptResponse={{ holds: () => disabled, respond: async (_prompt, answer) => { respond(answer); return null } }}
    onCancel={cancel} shouldFocus={shouldFocus} answerInputRef={answerInputRef} />
}
