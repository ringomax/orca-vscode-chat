import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'
import { OrcaError, type PairingOffer } from './pairing'
import { isRecord, type Cancel, type RpcClient, type RpcParams } from './rpc'
import { createPairedE2EEClientHandshake } from '../vendor/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake'
import { NODE_PAIRED_E2EE_PRIMITIVES } from '../vendor/src/shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives'

export const capabilities = [
  'agent-session.structured.v1',
  'agent-session.structured.claude.v1',
  'agent-session.structured.registered-agents.v1',
  'agent-session.current-requests.v1',
  'agent-session.turn-item.v1',
  'agent-session.commands-on-request.v1',
  'agent-session.queued-messages.v2',
  'agent-session.background-task-row-stop.v1',
  'agent-session.background-task-child-views.v1'
]

interface PendingRequest {
  next: (value: unknown) => void
  fail: (error: OrcaError) => void
  timer: ReturnType<typeof setTimeout>
  streaming: boolean
}

export class Transport implements RpcClient {
  private readonly pending = new Map<string, PendingRequest>()
  private state: 'idle' | 'hello' | 'auth' | 'ready' | 'ended' = 'idle'
  private ws?: WebSocket
  private rejectOpen?: (error: OrcaError) => void
  private seal?: (plaintext: string) => string
  private timer?: ReturnType<typeof setTimeout>
  private heartbeat?: ReturnType<typeof setInterval>

  constructor(readonly offer: PairingOffer, private readonly disconnected: (error: OrcaError) => void) {}

  open(): Promise<void> {
    if (this.state !== 'idle') return Promise.reject(new OrcaError('invalid_protocol'))
    return new Promise((resolve, reject) => {
      const handshake = createPairedE2EEClientHandshake({
        primitives: NODE_PAIRED_E2EE_PRIMITIVES,
        hostPublicKeyB64: this.offer.publicKeyB64,
        transport: 'direct',
        framing: 'v2',
        v2TokenCapabilities: true
      })
      const ws = this.ws = new WebSocket(this.offer.endpoint, {
        handshakeTimeout: 8000,
        maxPayload: 6 * 1024 * 1024,
        perMessageDeflate: false
      })
      this.rejectOpen = reject
      this.state = 'hello'
      let alive = true
      this.timer = setTimeout(() => this.end('connect_timeout'), 12000)
      ws.once('open', () => {
        if (this.state !== 'hello') return
        try {
          ws.send(handshake.helloText())
        } catch {
          this.end('invalid_protocol')
        }
      })
      ws.on('pong', () => { alive = true })
      ws.on('error', () => this.end('disconnected'))
      ws.on('close', () => this.end('disconnected'))
      ws.on('message', async (data, binary) => {
        try {
          const bytes = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data)
          if (this.state === 'hello') {
            if (binary || handshake.acceptReadyText(bytes.toString()) !== 'accepted') throw new OrcaError('invalid_protocol')
            this.state = 'auth'
            const auth = await handshake.sealAuth({ kind: 'token', deviceToken: this.offer.deviceToken },
              { clientCapabilities: capabilities })
            if (this.state === 'auth') ws.send(auth)
            return
          }
          if (this.state === 'ended') return
          const contents = binary ? handshake.channel.openBinary(bytes) : handshake.channel.openText(bytes.toString())
          if (contents === null) throw new OrcaError('invalid_protocol')
          if (this.state === 'auth') {
            const reply = handshake.classifyAuthReply(typeof contents === 'string' ? contents : Buffer.from(contents).toString())
            if (reply.kind !== 'authenticated') throw new OrcaError(reply.kind === 'rejected' ? reply.errorCode : undefined)
            this.state = 'ready'
            this.rejectOpen = undefined
            this.seal = (plaintext) => handshake.channel.sealText(plaintext)
            clearTimeout(this.timer)
            this.heartbeat = setInterval(() => {
              if (!alive) return this.end('disconnected')
              alive = false
              ws.ping()
            }, 15000)
            resolve()
            return
          }
          if (typeof contents === 'string') this.receive(JSON.parse(contents))
        } catch (error) {
          this.end(error instanceof OrcaError ? error.code : 'invalid_protocol')
        }
      })
    })
  }

  private receive(frame: unknown) {
    if (!isRecord(frame) || typeof frame.id !== 'string') return
    const entry = this.pending.get(frame.id)
    if (!entry) return
    clearTimeout(entry.timer)
    if (!entry.streaming || frame.ok !== true || (isRecord(frame.result) && frame.result.type === 'end')) {
      this.pending.delete(frame.id)
    }
    if (frame.ok === true && Object.hasOwn(frame, 'result') && (!entry.streaming || isRecord(frame.result))) {
      entry.next(frame.result)
      return
    }
    const error = isRecord(frame.error) ? frame.error : undefined
    const refusal = isRecord(error?.data) && isRecord(error.data.refusal) ? error.data.refusal : undefined
    this.pending.delete(frame.id)
    entry.fail(new OrcaError(refusal?.code ?? error?.code))
  }

  private request(method: string, params: RpcParams | null, next: PendingRequest['next'],
    fail: PendingRequest['fail'], streaming: boolean): Cancel {
    if (this.state !== 'ready' || !this.ws || !this.seal) throw new OrcaError('disconnected')
    const id = randomUUID()
    const wire = this.seal(JSON.stringify({ id, method, params, deviceToken: this.offer.deviceToken }))
    const timer = setTimeout(() => {
      this.pending.delete(id)
      fail(new OrcaError('response_timeout'))
    }, 20000)
    const cancel = () => {
      clearTimeout(timer)
      this.pending.delete(id)
    }
    this.pending.set(id, { next, fail, timer, streaming })
    try {
      this.ws.send(wire, error => { if (error) this.end('disconnected') })
    } catch (error) {
      cancel()
      throw error
    }
    return cancel
  }

  call(method: string, params: RpcParams | null): Promise<unknown> {
    return new Promise((resolve, reject) => this.request(method, params, resolve, reject, false))
  }

  stream(method: string, params: RpcParams | null, next: PendingRequest['next'], fail: PendingRequest['fail']): Cancel {
    return this.request(method, params, next, fail, true)
  }

  end(code = 'disconnected', silent = false) {
    if (this.state === 'ended') return
    const wasReady = this.state === 'ready'
    this.state = 'ended'
    clearTimeout(this.timer)
    clearInterval(this.heartbeat)
    this.ws?.terminate()
    const error = new OrcaError(code)
    const rejectOpen = this.rejectOpen
    this.rejectOpen = undefined
    const pending = [...this.pending.values()]
    this.pending.clear()
    rejectOpen?.(error)
    for (const entry of pending) {
      clearTimeout(entry.timer)
      if (!entry.streaming) entry.fail(error)
    }
    if (wasReady && !silent) this.disconnected(error)
  }
}
