const { randomUUID } = require('node:crypto')
const WebSocket = require('ws')
const { OrcaError } = require('./pairing')
const { createPairedE2EEClientHandshake } = require('../vendor/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake')
const { NODE_PAIRED_E2EE_PRIMITIVES } = require('../vendor/src/shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives')

const capabilities = [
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

class Transport {
  constructor(offer, disconnected) {
    this.offer = offer
    this.disconnected = disconnected
    this.pending = new Map()
    this.state = 'idle'
  }

  open() {
    return new Promise((resolve, reject) => {
      this.rejectOpen = reject
      const handshake = createPairedE2EEClientHandshake({
        primitives: NODE_PAIRED_E2EE_PRIMITIVES,
        hostPublicKeyB64: this.offer.publicKeyB64,
        transport: 'direct',
        framing: 'v2',
        v2TokenCapabilities: true
      })
      this.state = 'hello'
      const ws = this.ws = new WebSocket(this.offer.endpoint, {
        handshakeTimeout: 8000,
        maxPayload: 6 * 1024 * 1024,
        perMessageDeflate: false
      })
      let alive = true
      this.timer = setTimeout(() => this.end('connect_timeout'), 12000)
      ws.once('open', () => ws.send(handshake.helloText()))
      ws.on('pong', () => { alive = true })
      ws.on('error', () => this.end('disconnected'))
      ws.on('close', () => this.end('disconnected'))
      ws.on('message', async (data, binary) => {
        try {
          if (this.state === 'hello') {
            if (binary || handshake.acceptReadyText(data.toString()) !== 'accepted') throw new OrcaError('invalid_protocol')
            this.state = 'auth'
            const auth = await handshake.sealAuth({ kind: 'token', deviceToken: this.offer.deviceToken },
              { clientCapabilities: capabilities })
            if (this.state === 'auth') ws.send(auth)
            return
          }
          if (this.state === 'ended') return
          const contents = binary ? handshake.channel.openBinary(data) : handshake.channel.openText(data.toString())
          if (contents === null) throw new OrcaError('invalid_protocol')
          if (this.state === 'auth') {
            const reply = handshake.classifyAuthReply(typeof contents === 'string' ? contents : Buffer.from(contents).toString())
            if (reply.kind !== 'authenticated') throw new OrcaError(reply.errorCode ?? 'invalid_protocol')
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
          if (binary) return
          this.receive(JSON.parse(contents))
        } catch (error) {
          this.end(error instanceof OrcaError ? error.code : 'invalid_protocol')
        }
      })
    })
  }

  receive(frame) {
    const entry = this.pending.get(frame?.id)
    if (!entry) return
    clearTimeout(entry.timer)
    if (!entry.streaming || frame.ok !== true || frame.result?.type === 'end') this.pending.delete(frame.id)
    if (frame.ok === true) entry.next(frame.result)
    else entry.fail(new OrcaError(frame.error?.data?.refusal?.code ?? frame.error?.code))
  }

  request(method, params, next, fail, streaming) {
    if (this.state !== 'ready') throw new OrcaError('disconnected')
    const id = randomUUID()
    const timer = setTimeout(() => {
      this.pending.delete(id)
      fail(new OrcaError('response_timeout'))
    }, 20000)
    this.pending.set(id, { next, fail, timer, streaming })
    this.ws.send(this.seal(JSON.stringify({ id, method, params, deviceToken: this.offer.deviceToken })),
      (error) => { if (error) this.end('disconnected') })
    return () => {
      clearTimeout(timer)
      this.pending.delete(id)
    }
  }

  call(method, params) {
    return new Promise((resolve, reject) => this.request(method, params, resolve, reject, false))
  }

  stream(method, params, next, fail) {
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
    this.rejectOpen?.(error)
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      if (!entry.streaming) entry.fail(error)
    }
    this.pending.clear()
    if (wasReady && !silent) this.disconnected(error)
  }
}

module.exports = { Transport, capabilities }
