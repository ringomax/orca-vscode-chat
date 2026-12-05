import { expect, test } from 'vitest'
import { admitDraftSend, applyDraftEdit, ComposerSubmissions, type DraftRevision } from '../src/draft'

test('stale and conflicting editor events never replace the latest draft', () => {
  const draft = { text: 'newer draft', editVersion: 4 }
  expect(applyDraftEdit(draft, { text: 'older', editVersion: 3 })).toBe(false)
  expect(applyDraftEdit(draft, { text: 'conflict', editVersion: 4 })).toBe(false)
  expect(draft).toEqual({ text: 'newer draft', editVersion: 4 })
  expect(applyDraftEdit(draft, { text: 'next draft', editVersion: 5 })).toBe(true)
  expect(draft).toEqual({ text: 'next draft', editVersion: 5 })
})

test('a second send during an outstanding write cannot strand the delivered draft', () => {
  const draft: DraftRevision = { text: '', editVersion: 0 }
  const first = { text: 'One message', editVersion: 1 }
  expect(admitDraftSend(draft, first, true)).toBe(true)
  expect(admitDraftSend(draft, { ...first, editVersion: 2 }, false)).toBe(false)
  expect(draft.editVersion).toBe(1)
  expect(admitDraftSend(draft, first, true)).toBe(false)
  expect(admitDraftSend(draft, { ...first, editVersion: 2 }, true)).toBe(true)
})

test('a real edit remains newer than the still-pending sent revision', () => {
  const draft: DraftRevision = { text: '', editVersion: 0 }
  expect(admitDraftSend(draft, { text: 'Submitted', editVersion: 1 }, true)).toBe(true)
  expect(applyDraftEdit(draft, { text: 'A separate new draft', editVersion: 2 })).toBe(true)
  expect(draft).toEqual({ text: 'A separate new draft', editVersion: 2, sentVersion: 1 })
})

test('only the matching webview settlement releases a pending send', () => {
  const sends = new ComposerSubmissions()
  expect(sends.start('chat-a', 2)).toBe(true)
  expect(sends.start('chat-a', 3)).toBe(false)
  expect(sends.start('chat-b', 2)).toBe(true)
  expect(sends.settle({ type: 'sendSettled', sessionId: 'chat-a', editVersion: 1 })).toBe(false)
  expect(sends.settle({ type: 'sendSettled', sessionId: 'chat-a', editVersion: 2 })).toBe(true)
  expect(sends.has('chat-a')).toBe(false)
  expect(sends.has('chat-b')).toBe(true)
})
