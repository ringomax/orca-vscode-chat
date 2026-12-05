import { expect, test } from 'vitest'
import { readChatStatus } from '../src/chat-status'

test('a mixed-version status snapshot preserves host fields and ignores an unknown event type', () => {
  const snapshot = { type: 'snapshot', sessions: [{ sessionId: 'chat', model: 'model', futureField: true }] }
  expect(readChatStatus(snapshot)).toEqual(snapshot)
  expect(readChatStatus({ type: 'future-event' })).toBeUndefined()
})

test('malformed catalog events cannot partially add or remove conversations', () => {
  for (const frame of [
    null,
    { type: 'snapshot', sessions: [{ sessionId: 'good' }, null] },
    { type: 'status', session: { sessionId: '' } },
    { type: 'removed', sessionIds: ['good', 3] },
  ]) {
    expect(() => readChatStatus(frame)).toThrow(expect.objectContaining({ code: 'invalid_protocol' }))
  }
})
