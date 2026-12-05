const test = require('node:test')
const assert = require('node:assert/strict')
const { canCreateSideWithQuestion, readSideFence } = require('../src/side-chat')

test('old companions use a destination subscription instead of an unsupported create payload', async () => {
  const features = ['agentSession.create.message.v1']
  assert.equal(canCreateSideWithQuestion({ features }), true)
  assert.equal(canCreateSideWithQuestion({ features, cli: { rowActions: ['fork'] } }), false)
  assert.equal(canCreateSideWithQuestion({ features, cli: { rowActions: ['fork', 'forkWithQuestion'] } }), true)
  let closed = 0
  const transport = { stream(method, params, next) {
    assert.equal(method, 'agentSession.subscribe')
    assert.deepEqual(params, { sessionId: 'side' })
    const cursor = { sequence: 5, epoch: 'test' }
    next({ type: 'snapshot', sessionId: 'side', fence: 13, page: { window: { nextCursor: cursor }, items: [] } })
    return () => { closed++ }
  } }
  assert.equal(await readSideFence(transport, 'side', () => true), 13)
  assert.equal(await readSideFence(transport, 'side', () => false), undefined)
  assert.equal(closed, 2)
})
