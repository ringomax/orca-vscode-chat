import { test } from 'vitest'
import assert from 'node:assert/strict'
import { PairedChatHost, chatAddress, chatKey, localHost } from '../src/chat-host'

test('scopes equal native chat IDs by host and captures the host on every operation', async () => {
  const messages = []
  const parent = { async call(method, params) {
    messages.push({ method, params })
    return { host: params.host, value: { ok: true } }
  } }
  const one = new PairedChatHost(parent, 'server-one')
  const two = new PairedChatHost(parent, 'server-two')
  const envelope = { sessionId: 'shared' }
  await Promise.all([one.call('agentSession.send', { envelope }), two.call('agentSession.cancel', { envelope })])
  assert.deepEqual(messages.map(m => [m.params.host, m.params.sessionId]),
    [['server-one', 'shared'], ['server-two', 'shared']])
  assert.notEqual(chatKey(localHost, 'shared'), chatKey('server-one', 'shared'))
  assert.deepEqual(chatAddress(chatKey('server-one', 'shared')), { host: 'server-one', sessionId: 'shared' })
})

test('stream cancellation is scoped and stale or misrouted frames cannot advance a journal', () => {
  const requests = []
  const handlers = []
  const values = []
  const errors = []
  const parent = {
    call(method, params) { requests.push({ method, params }); return Promise.resolve() },
    stream(method, params, next) { requests.push({ method, params }); handlers.push(next); return () => {} }
  }
  const a = new PairedChatHost(parent, 'alpha')
  const b = new PairedChatHost(parent, 'beta')
  const stop = a.stream('agentSession.subscribe', { sessionId: 'equal' }, x => values.push(x), e => errors.push(e.code))
  b.stream('agentSession.subscribe', { sessionId: 'equal' }, x => values.push(x), e => errors.push(e.code))
  stop()
  handlers[0]({ host: 'alpha', value: 'late' })
  handlers[1]({ host: 'alpha', value: 'wrong' })
  handlers[1]({ host: 'beta', value: 'after failure' })
  assert.deepEqual(values, [])
  assert.deepEqual(errors, ['chat_bridge_host_changed'])
  const [first, second, closeFirst, closeSecond] = requests
  assert.equal(closeFirst.params.streamId, first.params.streamId)
  assert.equal(closeSecond.params.streamId, second.params.streamId)
})

test('the bridge closes a synchronously refused subscription exactly once', () => {
  const closes = []
  let cancelled = 0
  let failAfterStop
  const parent = {
    async call(method, params) { closes.push({ method, params }) },
    stream(_method, _params, _next, fail) {
      failAfterStop = fail
      fail(new Error('early refusal'))
      return () => { cancelled++ }
    }
  }
  const host = new PairedChatHost(parent, 'peer')
  const failures = []
  const stop = host.stream('agentSession.subscribe', { sessionId: 'test' },
    () => assert.fail('refused stream emitted a value'), error => failures.push(error.message))
  stop()
  failAfterStop(new Error('late refusal'))

  assert.deepEqual(failures, ['early refusal'])
  assert.equal(closes.length, 1)
  assert.equal(cancelled, 1)
})
