import { AttachmentUploadAppendParams, AttachmentUploadIdParams, AttachmentUploadStartParams } from './src/shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import { SendBody } from './src/shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { isCommittedAgentSessionAttachmentPath } from './src/shared/agent-session/agent-session-attachments'
import { resolveRemoteConnection } from './src/cli/runtime/pairing/runtime-remote-pairing'
import { resolveEnvironment } from './src/cli/runtime/pairing/environments'
import { CLI_CLIENT_CAPABILITIES } from './src/cli/runtime/connection/websocket-transport'
import { subscribeRemoteRuntimeTransport } from './src/shared/remote-runtime/requests/remote-runtime-subscription-transport'
import {
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  CLAUDE_STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY, AGENT_SESSION_ITEM_DETAIL_RUNTIME_CAPABILITY
} from './src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import {
  STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY,
  AGENT_SESSION_COMMANDS_ON_REQUEST_CAPABILITY
} from './src/shared/agent-session/capabilities/structured-agent-session-surface-capabilities'

import { AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY } from './src/shared/agent-session/requests/agent-session-current-requests-capability'
import { RUNTIME_RPC_STAGED_REPLY_CLIENT_CAPABILITY } from './src/shared/remote-runtime/rpc/runtime-rpc-staged-reply'

const operations = {
  uploadStart: 'agentSessionAttachment.uploadStart',
  uploadAppend: 'agentSessionAttachment.uploadAppend',
  uploadCommit: 'agentSessionAttachment.uploadCommit',
  uploadAbort: 'agentSessionAttachment.uploadAbort',
  inspect: 'status.get', agents: 'agentSession.agents', fork: 'agentSession.create', image: 'agentSessionAttachment.read', openFile: 'files.open', list: 'session.tabs.listAll', bots: 'bots.list',
  read: 'agentSession.history', commands: 'agentSession.commands', pickerFiles: 'files.listAll', pickerBotChats: 'bots.chats', requests: 'agentSession.currentRequests',
  watch: 'agentSession.subscribe', watchStatus: 'agentSession.subscribeStatus',
  send: 'agentSession.send', stop: 'agentSession.cancel',
  conversationCommand: 'agentSession.conversationCommand',
  approve: 'agentSession.respondToApproval', answer: 'agentSession.respondToQuestion',
  reviewChanges: 'agentSession.reveal',
  options: 'agentSession.options', rewind: 'agentSession.rewind', reveal: 'agentSession.reveal', setOption: 'agentSession.setOption',
  queueSend: 'agentSession.queuedMessageSend', queueRemove: 'agentSession.queuedMessageDelete',
  queueResume: 'agentSession.queuedMessagesResume'
} as const

const catalog = new Set(['inspect', 'agents', 'list', 'bots', 'watchStatus'])
const mutations = new Set(['send', 'stop', 'rewind', 'conversationCommand', 'approve', 'answer', 'setOption', 'queueSend', 'queueRemove', 'queueResume'])
const wireCapabilities = [
  ...CLI_CLIENT_CAPABILITIES.filter(capability => capability !== RUNTIME_RPC_STAGED_REPLY_CLIENT_CAPABILITY),
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  CLAUDE_STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY,
  AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY,
  AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY,
  AGENT_SESSION_COMMANDS_ON_REQUEST_CAPABILITY, AGENT_SESSION_ITEM_DETAIL_RUNTIME_CAPABILITY,
  'agent-session.background-task-row-stop.v1', 'agent-session.background-task-child-views.v1'
] as const

function write(value: unknown): void {
  process.stdout.write(JSON.stringify(value) + '\n')
}

function code(err: unknown): string {
  const value = (err as { code?: unknown })?.code
  return typeof value === 'string' && /^[a-z_]{1,100}$/.test(value) ? value : 'runtime_error'
}

function failure(error: { code: string; data?: unknown }): string {
  const data = error.data as { refusal?: { code?: unknown } } | undefined
  return code({ code: data?.refusal?.code ?? error.code })
}

async function readParameters(): Promise<any> {
  let data = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    data += chunk
    if (Buffer.byteLength(data) > 1024 * 1024) throw Error('input too large')
  }
  return JSON.parse(data || 'null')
}

async function main(): Promise<void> {
  const [operation, profileFlag, profile, envFlag, name, sessionFlag, session, bindingFlag, expects] = process.argv.slice(2)
  if (!Object.hasOwn(operations, operation) || profileFlag !== '--profile' ||
      !profile?.startsWith('/') || envFlag !== '--environment' || !name || name === 'local' ||
      sessionFlag !== '--session' || !session || session.length > 512 ||
      session.startsWith('bot-group-') || bindingFlag !== '--binding' || !expects ||
      catalog.has(operation) !== (session === '-') || (operation === 'inspect') !== (expects === '-')) {
    write({ error: 'invalid_argument' })
    return
  }
  const binding = async () => {
    const { id, pairingRevision, createdAt } = await resolveEnvironment(profile, name)
    return JSON.stringify([id, pairingRevision ?? createdAt])
  }
  const route = await binding()
  const params = await readParameters()
  if (expects !== '-' && expects !== route) {
    write({ error: 'runtime_replaced' })
    return
  }
  if (!catalog.has(operation) &&
      (operation === 'fork' ? params?.forkFrom?.sessionId : mutations.has(operation) ? params?.envelope?.sessionId : params?.sessionId) !== session) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'send' && params.originatingClient !== undefined && params.originatingClient !== 'vscode') {
    return write({ error: 'invalid_argument' })
  }
  if (operation === 'conversationCommand' &&
      (!['clear', 'compact'].includes(params?.command) ||
       Object.keys(params).some(key => key !== 'envelope' && key !== 'command'))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'pickerBotChats' &&
      (typeof params?.botId !== 'string' || !/^[a-zA-Z0-9_.-]{1,160}$/.test(params.botId))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'openFile' &&
      (typeof params.relativePath !== 'string' || params.relativePath.length > 512 ||
       /[\u0000-\u001f\u007f\\]/.test(params.relativePath) ||
       params.relativePath.split('/').some((part: string) => !part || part === '.' || part === '..') ||
       Object.keys(params).some(key => !['sessionId', 'relativePath'].includes(key)))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'stop' && params?.scope !== undefined &&
      (params.scope !== 'background-tasks' || params.turnId !== 'background-tasks' ||
       typeof params.taskId !== 'string' || !params.taskId || params.taskId.length > 512 ||
       Object.keys(params).some(key => !['scope', 'turnId', 'taskId', 'envelope'].includes(key)))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'image' &&
      (typeof params.itemId !== 'string' || params.itemId.length > 4096 ||
       !Number.isSafeInteger(params.revision) || !Number.isSafeInteger(params.blockIndex) || params.blockIndex < 0 ||
       Object.keys(params).some(key => !['sessionId', 'itemId', 'revision', 'blockIndex'].includes(key)))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'fork' &&
      (typeof params.worktree !== 'string' || !params.worktree.startsWith('id:') || params.worktree.length > 4096 || /[\u0000-\u001f]/.test(params.worktree) ||
       typeof params.agent !== 'string' || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(params.agent) ||
       typeof params.forkFrom.throughItemId !== 'string' || !params.forkFrom.throughItemId ||
       params.forkFrom.throughItemId.length > 4096 || Object.keys(params.forkFrom).length !== 2 ||
       typeof params.envelope?.sessionId !== 'string' ||
       !/^session-[a-f0-9-]{36}$/.test(params.envelope.sessionId) || params.envelope.sessionId === session ||
       params.envelope.expectedRuntimeFence !== null ||
       (params.firstMessage !== undefined &&
        (typeof params.firstMessage.clientMessageId !== 'string' ||
         !/^[a-f0-9-]{36}$/.test(params.firstMessage.clientMessageId) ||
         Object.keys(params.firstMessage).length !== 2 ||
         !SendBody.safeParse(params.firstMessage.body).success ||
         params.firstMessage.body.skills !== undefined ||
         params.firstMessage.body.blocks.some((block: { type: string }) => block.type !== 'text'))) ||
       Object.keys(params).some(key => !['worktree', 'agent', 'forkFrom', 'envelope', 'firstMessage'].includes(key)))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'rewind' &&
      (typeof params.itemId !== 'string' || !params.itemId || params.itemId.length > 4096 ||
       typeof params.expectedEpoch !== 'string' || !params.expectedEpoch || params.expectedEpoch.length > 4096 ||
       Object.keys(params).some(key => !['envelope', 'itemId', 'expectedEpoch'].includes(key)))) {
    write({ error: 'invalid_argument' })
    return
  }
  if (operation === 'reviewChanges') {
    const diff = params.recordedDiff
    if (!diff || Object.keys(params).some(key => !['sessionId', 'recordedDiff'].includes(key)) ||
        Object.keys(diff).some(key => !['runtimeId', 'workspaceId', 'itemId', 'revision'].includes(key)) ||
        [diff.runtimeId, diff.workspaceId, diff.itemId].some(value => typeof value !== 'string' || !value || value.length > 4096) ||
        !Number.isSafeInteger(diff.revision) || diff.revision < 0) {
      return write({ error: 'invalid_argument' })
    }
  }
  if (operation === 'reveal' && Object.keys(params).some(key => key !== 'sessionId')) {
    write({ error: 'invalid_argument' })
    return
  }
  const uploadSchema = operation === 'uploadStart' ? AttachmentUploadStartParams :
    operation === 'uploadAppend' ? AttachmentUploadAppendParams :
      operation === 'uploadCommit' || operation === 'uploadAbort' ? AttachmentUploadIdParams : undefined
  let uploadRequest: unknown
  if (uploadSchema) {
    const { sessionId, ...fields } = params
    const parsed = uploadSchema.safeParse(operation === 'uploadStart' ? params : fields)
    if (!parsed.success) return write({ error: 'invalid_argument' })
    uploadRequest = parsed.data
  }
  const connection = await resolveRemoteConnection(profile, null, name)
  if (!connection || await binding() !== route) {
    write({ error: 'runtime_replaced' })
    return
  }
  const method = operations[operation as keyof typeof operations]
  const watch = operation === 'watch' || operation === 'watchStatus'
  const abort = new AbortController()
  const stop = () => abort.abort()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  let complete!: () => void
  const done = new Promise<void>(resolve => { complete = resolve })
  let status!: (runtimeId: string) => void
  const preflight = new Promise<string>(resolve => { status = resolve })
  let runtimeId: string | undefined
  let fileWorkspace: string | undefined
  let finished = false
  function end(error?: string): void {
    if (finished) return
    finished = true
    if (error && !abort.signal.aborted) write({ error })
    status('')
    complete()
  }
  let checking = false
  const check = setInterval(async () => {
    if (checking || finished) return
    checking = true
    try {
      if (await binding() !== route) end('runtime_replaced')
    } catch {
      end('runtime_replaced')
    } finally {
      checking = false
    }
  }, 2000)
  const ready = setTimeout(() => end('response_timeout'), 12000)
  let sub: Awaited<ReturnType<typeof subscribeRemoteRuntimeTransport>> | undefined
  try {
    sub = await subscribeRemoteRuntimeTransport(connection, ['pickerFiles', 'fork', 'openFile', 'uploadStart'].includes(operation) ? 'agentSession.subscribeStatus' : watch ? method : 'status.get',
      watch ? params : null, 8000, {
        onError: err => end(code(err)),
        onClose: () => end('disconnected'),
        onResponse: frame => {
          if (finished) return
          if (!frame.ok) return end(failure(frame.error))
          const epoch = frame._meta.runtimeId
          runtimeId ??= epoch
          if (runtimeId !== epoch) return end('runtime_replaced')
          if (['pickerFiles', 'fork', 'openFile', 'uploadStart'].includes(operation)) {
            if (fileWorkspace) return
            type SessionScope = { sessionId: string; workspaceId: string; agent?: string }
            const event = frame.result as { type?: string; sessions?: SessionScope[]; session?: SessionScope }
            const scope = event.type === 'snapshot' ? event.sessions?.find(row => row.sessionId === session)
              : event.type === 'status' ? event.session : undefined
            if (scope?.sessionId !== session || !scope.workspaceId) return
            if (operation === 'fork' && (params.worktree !== 'id:' + scope.workspaceId || params.agent !== scope.agent)) {
              return end('invalid_argument')
            }
            fileWorkspace = scope.workspaceId
          }
          clearTimeout(ready)
          if (!watch && operation !== 'inspect') return status(epoch)
          const value = operation === 'inspect' && frame.result && typeof frame.result === 'object'
            ? { binding: route, rowActions: ['reveal', 'reviewChanges', 'rewind', 'fork', 'image', 'childStop', 'openFile', 'forkWithQuestion', 'upload', 'originatingClient'], status: {
              runtimeId: epoch,
              appVersion: Reflect.get(frame.result, 'appVersion'),
              capabilities: Reflect.get(frame.result, 'capabilities'),
              runtimeProtocolVersion: Reflect.get(frame.result, 'runtimeProtocolVersion')
            } } : frame.result
          write({ binding: route, value })
          if (!watch) end()
        }
      }, { signal: abort.signal, clientCapabilities: wireCapabilities })
    if (!watch && operation !== 'inspect') {
      const epoch = await preflight
      if (!finished && epoch && sub.sendRequest) {
        if (await binding() !== route || (operation === 'reviewChanges' && params.recordedDiff.runtimeId !== epoch)) return end('runtime_replaced')
        let request = operation === 'pickerFiles'
          ? { worktree: 'id:' + fileWorkspace, followSymlinks: false, includeIgnored: false, maxResults: 5000 }
          : operation === 'pickerBotChats' ? { botId: params.botId, callerSessionId: session } : uploadRequest ?? params
        if (operation === 'openFile') {
          const listed = await Promise.race([sub.sendRequest('files.listAll', {
            worktree: 'id:' + fileWorkspace, followSymlinks: false, includeIgnored: false, maxResults: 5000
          }, 10000), done])
          if (!listed || finished || !listed.ok || listed._meta.runtimeId !== epoch ||
              !Array.isArray(listed.result) || !listed.result.includes(params.relativePath) ||
              await binding() !== route) return end('file_not_available')
          request = { worktree: 'id:' + fileWorkspace, relativePath: params.relativePath, navigation: 'host' }
        }
        if (operation === 'image') {
          const detail = await Promise.race([
            sub.sendRequest('agentSession.item', { sessionId: session, itemId: params.itemId }, 10000), done
          ])
          if (!detail || finished || !detail.ok || detail._meta.runtimeId !== epoch) return end('image_unavailable')
          const item = (detail.result as { item?: any })?.item
          const block = item?.body?.kind === 'message' && item.body.blocks[params.blockIndex]
          if (item?.itemId !== params.itemId || item.revision !== params.revision ||
              block?.type !== 'image-ref' || typeof block.path !== 'string' ||
              !isCommittedAgentSessionAttachmentPath(block.path) || await binding() !== route) {
            return end('image_unavailable')
          }
          request = { path: block.path }
        }
        const result = await Promise.race([sub.sendRequest(method, request, operation === 'fork' ? 75000 : 15000), done])
        if (!finished && result) {
          if (result.ok && result._meta.runtimeId === epoch && await binding() === route) {
            write({ binding: route, value: result.result })
            end()
          } else {
            end(result.ok ? 'runtime_replaced' : failure(result.error))
          }
        }
      }
    }
    await done
  } finally {
    clearInterval(check)
    clearTimeout(ready)
    stop()
    sub?.close()
  }
}

void main().catch(error => write({ error: code(error) }))
