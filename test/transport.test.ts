import { EventEmitter } from 'node:events'
import { afterEach, expect, test, vi } from 'vitest'
import { Transport } from '../src/transport'

const socket = vi.hoisted(() => ({ current: undefined as undefined | {
  emit: (event: string, ...args: unknown[]) => void
  send: ReturnType<typeof vi.fn>
  terminate: ReturnType<typeof vi.fn>
} }))

vi.mock('ws', () => ({
  default: class extends EventEmitter {
    send = vi.fn<(wire: string) => void>()
    ping = vi.fn()
    terminate = vi.fn()

    constructor() {
      super()
      socket.current = this
    }
  }
}))

vi.mock('../vendor/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake', () => ({
  createPairedE2EEClientHandshake: () => ({
    helloText: () => 'hello',
    acceptReadyText: (wire: string) => wire === 'ready' ? 'accepted' : 'rejected',
    sealAuth: async () => 'credential frame',
    classifyAuthReply: (wire: string) => ({ kind: wire === 'authenticated' ? 'authenticated' : 'invalid' }),
    channel: { openText: (wire: string) => wire, sealText: (wire: string) => wire },
  })
}))

const offer = {
  endpoint: 'ws://127.0.0.1:6768/',
  publicKeyB64: 'A'.repeat(43) + '=',
  deviceToken: 'test-credential',
  scope: 'runtime' as const,
}

afterEach(() => vi.useRealTimers())

async function connect() {
  const lost = vi.fn()
  const transport = new Transport(offer, lost)
  const opened = transport.open()
  const ws = socket.current!
  ws.emit('open')
  ws.emit('message', Buffer.from('ready'), false)
  await Promise.resolve()
  expect(ws.send.mock.calls.slice(0, 2)).toEqual([['hello'], ['credential frame']])
  ws.emit('message', Buffer.from('authenticated'), false)
  await opened
  return {
    transport, lost, ws,
    deliver: (frame: object) => ws.emit('message', Buffer.from(JSON.stringify(frame)), false),
    lastRequest: () => JSON.parse(ws.send.mock.lastCall![0]) as { id: string },
  }
}

test('a connection timeout cleans up the socket and reports one predictable error', async () => {
  vi.useFakeTimers()
  const lost = vi.fn()
  const transport = new Transport(offer, lost)
  const failure = expect(transport.open()).rejects.toMatchObject({ code: 'connect_timeout' })
  const ws = socket.current!
  await vi.advanceTimersByTimeAsync(12_000)
  await failure
  expect(ws.terminate).toHaveBeenCalledOnce()
  expect(lost).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

test('late replies cannot reach a cancelled or terminal stream', async () => {
  vi.useFakeTimers()
  const { transport, deliver, lastRequest } = await connect()
  const next = vi.fn()
  const fail = vi.fn()
  try {
    const cancel = transport.stream('agentSession.subscribe', { sessionId: 'old' }, next, fail)
    const old = lastRequest().id
    cancel()
    transport.stream('agentSession.subscribe', { sessionId: 'new' }, next, fail)
    const current = lastRequest().id
    deliver({ id: old, ok: true, result: { type: 'snapshot', sessionId: 'old' } })
    deliver({ id: current, ok: true, result: { type: 'end' } })
    deliver({ id: current, ok: true, result: { type: 'batch' } })
    expect(next.mock.calls).toEqual([[{ type: 'end' }]])
    expect(fail).not.toHaveBeenCalled()
  } finally {
    transport.end()
  }
  expect(vi.getTimerCount()).toBe(0)
})

test('a malformed success frame fails the matching stream and never sends an undefined event', async () => {
  vi.useFakeTimers()
  const { transport, deliver, lastRequest } = await connect()
  const next = vi.fn()
  const fail = vi.fn()
  try {
    transport.stream('agentSession.subscribe', {}, next, fail)
    const id = lastRequest().id
    deliver({ id, ok: true })
    deliver({ id, ok: true, result: { type: 'snapshot' } })
    expect(next).not.toHaveBeenCalled()
    expect(fail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'invalid_protocol' }))
  } finally {
    transport.end()
  }
})

test('a disconnect fails an in-flight send without replaying it', async () => {
  vi.useFakeTimers()
  const { transport, lost, ws } = await connect()
  const pending = expect(transport.call('agentSession.send', { sessionId: 'one' })).rejects.toMatchObject({
    code: 'disconnected',
  })
  ws.emit('close')
  ws.emit('error', new Error('late mock socket error'))
  await pending
  expect(ws.send).toHaveBeenCalledTimes(3)
  expect(lost).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})
