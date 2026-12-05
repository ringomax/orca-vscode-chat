import { test } from 'vitest'
import assert from 'node:assert/strict'
import { Journal, capture, envelope, sendBody } from '../src/conversation'

const id = 'existing-chat'
const point = (sequence, epoch = 'epoch-one') => ({ epoch, sequence })
const row = (itemId, sequence, revision, role, text) => ({
  itemId, sequence, revision, body: { kind: 'message', role, blocks: [{ type: 'text', text }] }
})
const open = (type, items, cursor, fence) => ({
  type, sessionId: id, fence, page: {
    epoch: cursor.epoch, window: { nextCursor: cursor, oldest: cursor },
    liveCursor: cursor, items, hasOlder: true
  }
})
const batch = (items, sequence, extra = {}) => ({
  type: 'batch', sessionId: id,
  batch: { cursor: point(sequence), items, removedItemIds: [], ...extra }
})

test('captures exact unsaved selections with inclusive one-based lines', () => {
  const first = { start: { line: 4, character: 2 }, end: { line: 7, character: 0 } }
  const second = { start: { line: 9, character: 1 }, end: { line: 9, character: 5 } }
  const editor = {
    selections: [first, { isEmpty: true }, second],
    document: { languageId: 'typescript', getText: range => range === first ? 'synthetic edit\n' : 'code' }
  }
  const items = capture(editor, { path: 'src/test.ts' })
  assert.deepEqual(items, [
    { path: 'src/test.ts', language: 'typescript', first: 5, last: 7, text: 'synthetic edit\n' },
    { path: 'src/test.ts', language: 'typescript', first: 10, last: 10, text: 'code' }
  ])
  const body = sendBody('Please review', items)
  assert.equal(body.role, 'user')
  assert.match(body.blocks[1].text, /src\/test.ts:5-7/)
  assert.match(body.blocks[1].text, /synthetic edit/)
})

test('retains literal backticks without breaking the prompt fence and checks the host byte limit', () => {
  const selection = { path: 'notes.md', first: 1, last: 1, language: 'markdown', text: '```' }
  assert.match(sendBody('', [selection]).blocks[0].text, /````markdown/)
  assert.throws(() => sendBody('', [{ ...selection, text: '💬'.repeat(65536) }]), /256 KiB/)
})

test('reduces desktop and sidebar echoes plus same-revision streamed response in host order', () => {
  const journal = new Journal(id)
  const desktop = row('desktop-input', 2, 1, 'user', 'desktop')
  const sidebar = row('sidebar-input', 3, 1, 'user', 'sidebar')
  const partial = row('response', 4, 1, 'assistant', 'Streaming')
  journal.apply(open('snapshot', [desktop], point(2), 7))
  journal.apply(batch([partial, sidebar], 4))
  journal.apply(batch([row('response', 4, 1, 'assistant', 'Streaming text')], 4))
  journal.apply(batch([partial, sidebar], 4))
  journal.apply(batch([desktop], 2))
  assert.deepEqual(journal.ordered().map(item => item.body.blocks[0].text),
    ['desktop', 'sidebar', 'Streaming text'])
  assert.deepEqual(journal.cursor, point(4))
  assert.equal(journal.fence, 7)
})

test('backfills after reconnect without duplicates and waits for the final catch-up page', () => {
  const journal = new Journal(id)
  const old = row('old', 1, 1, 'user', 'one')
  journal.apply(open('snapshot', [old], point(1), 1))
  journal.ready = false
  const newRow = row('new', 2, 1, 'assistant', 'two')
  journal.apply({ ...batch([old, newRow], 2), hasNewer: true })
  assert.equal(journal.ready, false)
  journal.apply({ ...batch([newRow], 3, { removedItemIds: ['old'] }), fence: 2 })
  journal.mergeHistory([old])
  assert.deepEqual(journal.ordered(), [newRow])
  assert.equal(journal.ready, true)
  assert.equal(journal.fence, 2)
  journal.apply(open('reset', [], point(0, 'epoch-two'), 3))
  assert.equal(journal.items.size, 0)
  assert.equal(journal.cursor.epoch, 'epoch-two')
})

test('fingerprints sorted fields and issues a distinct durable ID per explicit Send', () => {
  const one = envelope('agentSession.send', id, 3, { z: 3, a: { b: true, a: false } })
  const two = envelope('agentSession.send', id, 3, { a: { a: false, b: true }, z: 3 })
  assert.equal(one.payloadFingerprint, two.payloadFingerprint)
  assert.notEqual(one.clientOperationId, two.clientOperationId)
  assert.match(one.clientOperationId, /^\d{13}-[a-f0-9]{32}$/)
  assert.equal(one.expectedRuntimeFence, 3)
})

test('keeps host-authoritative queue state across duplicate batches and clears it on reset', () => {
  const journal = new Journal('chat')
  const cursor = { epoch: 'e', sequence: 3 }
  const page = { window: { nextCursor: cursor }, items: [], queuedMessages: [{ messageId: 'q' }], queuePause: { reason: 'stopped' } }
  journal.apply({ type: 'snapshot', sessionId: 'chat', page, fence: 1 })
  journal.apply({ type: 'batch', sessionId: 'chat', batch: { cursor, items: [], removedItemIds: [] } })
  assert.equal(journal.queuedMessages[0].messageId, 'q')
  assert.equal(journal.queuePause.reason, 'stopped')
  journal.apply({ type: 'batch', sessionId: 'chat', batch: { cursor: { ...cursor, sequence: 2 }, items: [], removedItemIds: [] }, queuedMessages: null })
  assert.equal(journal.queuedMessages.length, 1)
  journal.apply({ type: 'reset', sessionId: 'chat', fence: 2, page: { ...page, queuedMessages: null, queuePause: null } })
  assert.deepEqual(journal.queuedMessages, [])
  assert.equal(journal.queuePause, null)
})

test('keeps the host child roster across ordinary batches and clears it on reset', () => {
  const journal = new Journal(id)
  const roster = { state: 'monitoring', supportsTaskStop: true, tasks: [{ id: 'synthetic-child' }] }
  journal.apply({ ...open('snapshot', [], point(3), 7), backgroundTasks: roster })
  journal.apply(batch([], 4))
  assert.deepEqual(journal.backgroundTasks, roster)
  journal.apply({ ...batch([], 2), backgroundTasks: null })
  assert.deepEqual(journal.backgroundTasks, roster)
  journal.apply(open('reset', [], point(1, 'new-epoch'), 8))
  assert.equal(journal.backgroundTasks, undefined)
})

test('a malformed reset preserves the last confirmed journal and fence', () => {
  const journal = new Journal(id)
  const prior = row('kept', 2, 1, 'user', 'Keep this history')
  journal.apply(open('snapshot', [prior], point(2), 7))

  const corrupt = row('invalid', 3, 1, 'assistant', null)
  assert.throws(() => journal.apply(open('reset', [corrupt], point(3, 'next-epoch'), 8)), /Invalid journal rows/)
  assert.deepEqual(journal.ordered(), [prior])
  assert.deepEqual(journal.cursor, point(2))
  assert.equal(journal.fence, 7)
})

test('a malformed live page cannot apply tombstones or advance the fence', () => {
  const journal = new Journal(id)
  const prior = row('kept', 2, 1, 'user', 'Keep this history')
  journal.apply(open('snapshot', [prior], point(2), 7))

  assert.throws(() => journal.apply({ ...batch([null], 3, { removedItemIds: ['kept'] }), fence: 8 }),
    /Invalid journal rows/)
  assert.deepEqual(journal.ordered(), [prior])
  assert.equal(journal.removals.size, 0)
  assert.deepEqual(journal.cursor, point(2))
  assert.equal(journal.fence, 7)
})

test('a batch from a different chat leaves rows, cursor and queue untouched', () => {
  const journal = new Journal(id)
  const prior = row('kept', 2, 1, 'user', 'Keep this history')
  journal.apply(open('snapshot', [prior], point(2), 7))

  journal.apply({ ...batch([], 3, { removedItemIds: ['kept'] }), sessionId: 'other-chat', fence: 99,
    queuedMessages: [{ messageId: 'other-queue' }] })

  assert.deepEqual(journal.ordered(), [prior])
  assert.deepEqual(journal.queuedMessages, [])
  assert.equal(journal.fence, 7)
})

test('a tombstone prevents stale history from resurrecting a deleted row', () => {
  const journal = new Journal(id)
  const prior = row('deleted', 2, 1, 'user', 'Obsolete')
  journal.apply(open('snapshot', [prior], point(2), 7))
  journal.apply(batch([], 3, { removedItemIds: ['deleted'] }))
  journal.mergeHistory([prior])
  assert.deepEqual(journal.ordered(), [])
})

test('older pages fill missing submissions without rolling back live delivery', () => {
  const journal = new Journal(id)
  journal.apply(open('snapshot', [], point(2), 7))
  const accepted = { clientMessageId: 'current', dispatchState: 'accepted' }
  const older = { clientMessageId: 'older', dispatchState: 'pending' }
  journal.apply(batch([], 3, { submissions: [accepted] }))
  journal.mergeHistory([], [{ ...accepted, dispatchState: 'pending' }, older])
  assert.deepEqual(journal.submissions.get('current'), accepted)
  assert.deepEqual(journal.submissions.get('older'), older)
  journal.apply(batch([], 4, { submissions: [{ ...older, dispatchState: 'accepted' }] }))
  assert.equal(journal.submissions.get('older').dispatchState, 'accepted')
})
