import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'
import { OrcaError } from './pairing'
import { isRecord, type Cancel, type RpcClient, type RpcParams } from './rpc'

const operations = new Map(Object.entries({
  'status.get': 'inspect',
  'session.tabs.listAll': 'list',
  'bots.list': 'bots',
  'agentSession.history': 'read',
  'agentSession.agents': 'agents',
  'agentSession.create': 'fork',
  'agentSessionAttachment.read': 'image',
  'agentSessionAttachment.uploadStart': 'uploadStart',
  'agentSessionAttachment.uploadAppend': 'uploadAppend',
  'agentSessionAttachment.uploadCommit': 'uploadCommit',
  'agentSessionAttachment.uploadAbort': 'uploadAbort',
  'files.open': 'openFile',
  'agentSession.commands': 'commands',
  'picker.files': 'pickerFiles',
  'picker.botChats': 'pickerBotChats',
  'agentSession.currentRequests': 'requests',
  'agentSession.subscribe': 'watch',
  'agentSession.subscribeStatus': 'watchStatus',
  'agentSession.send': 'send',
  'agentSession.cancel': 'stop',
  'agentSession.conversationCommand': 'conversationCommand',
  'agentSession.respondToApproval': 'approve',
  'agentSession.respondToQuestion': 'answer',
  'agentSession.options': 'options',
  'agentSession.rewind': 'rewind',
  'agentSession.reveal': 'reveal',
  'agentSession.setOption': 'setOption',
  'agentSession.queuedMessageSend': 'queueSend',
  'agentSession.queuedMessageDelete': 'queueRemove',
  'agentSession.queuedMessagesResume': 'queueResume'
}))

interface CliConfig {
  node: string
  entry: string
  profile: string
  environment: string
}

export class CliChatHost implements RpcClient {
  private readonly active = new Set<Cancel>()

  constructor(private readonly config: CliConfig, private readonly binding = '-') {
    for (const path of [config.node, config.entry, config.profile]) {
      if (typeof path !== 'string' || !isAbsolute(path)) throw new OrcaError('invalid_argument')
    }
    if (typeof config.environment !== 'string' || !config.environment.trim()) throw new OrcaError('invalid_argument')
  }

  private invoke(method: string, params: RpcParams | null, next: (value: unknown) => void,
    fail: (error: OrcaError) => void, streaming: boolean): Cancel {
    const operation = method === 'agentSession.reveal' && params?.recordedDiff !== undefined
      ? 'reviewChanges' : operations.get(method)
    if (!operation) {
      queueMicrotask(() => fail(new OrcaError('method_not_found')))
      return () => {}
    }
    const { node, entry, profile, environment } = this.config
    const session = operation === 'fork' ? params?.forkFrom?.sessionId ?? '-' : params?.envelope?.sessionId ?? params?.sessionId ?? '-'
    const request = JSON.stringify(params ?? null)
    const env = { ...process.env }
    for (const name of ['NODE_OPTIONS', 'NODE_PATH', 'ORCA_PAIRING_CODE', 'ORCA_REMOTE_PAIRING', 'ORCA_ENVIRONMENT', 'ELECTRON_RUN_AS_NODE']) {
      delete env[name]
    }
    const child = spawn(node, [entry, operation, '--profile', profile, '--environment', environment,
      '--session', session, '--binding', this.binding], {
      env, stdio: ['pipe', 'pipe', 'ignore'], shell: false, windowsHide: true
    })
    const lines = createInterface({ input: child.stdout })
    let ended = false
    const stop = () => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      this.active.delete(disconnect)
      lines.close()
      if (child.exitCode === null && child.signalCode === null) {
        child.kill()
        const force = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        }, 1500)
        force.unref()
        child.once('exit', () => clearTimeout(force))
      }
    }
    const abort = (code: string) => {
      if (ended) return
      stop()
      fail(new OrcaError(code))
    }
    const disconnect = () => {
      if (streaming) stop()
      else abort('disconnected')
    }
    const timer = setTimeout(() => abort('response_timeout'), operation === 'fork' ? 90000 : 24000)
    this.active.add(disconnect)
    lines.on('line', line => {
      if (ended) return
      let result: unknown
      try { result = JSON.parse(line) } catch { return abort('invalid_protocol') }
      if (!isRecord(result)) return abort('invalid_protocol')
      if (result.error) return abort(typeof result.error === 'string' && /^[a-z_]{1,100}$/.test(result.error) ? result.error : 'runtime_error')
      if (!Object.hasOwn(result, 'value') ||
          (this.binding !== '-' && result.binding !== this.binding)) return abort('runtime_replaced')
      clearTimeout(timer)
      if (!streaming || (isRecord(result.value) && result.value.type === 'end')) stop()
      next(result.value)
    })
    child.once('error', () => abort('disconnected'))
    child.once('close', () => abort('disconnected'))
    child.stdin.on('error', () => abort('disconnected'))
    child.stdin.end(request)
    return stop
  }

  call(method: string, params: RpcParams | null): Promise<unknown> {
    return new Promise((resolve, reject) => this.invoke(method, params, resolve, reject, false))
  }

  stream(method: string, params: RpcParams | null, next: (value: unknown) => void, fail: (error: OrcaError) => void): Cancel {
    return this.invoke(method, params, next, fail, true)
  }

  close() {
    for (const disconnect of this.active) disconnect()
  }
}
