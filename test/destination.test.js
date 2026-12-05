const test = require('node:test')
const assert = require('node:assert/strict')
const { filterDestinations } = require('../media/destination')

test('searches Japanese titles, bot names and normalized hosts without merging matching identities', () => {
  const chats = [
    { id: 'local:1', label: '障害調査', host: 'Local', updatedAt: 123 },
    { id: 'peer:1', label: '障害調査', host: 'Ｎａｍｅｄ', botName: '診断 Bot', updatedAt: 456 }
  ]
  assert.deepEqual(filterDestinations(chats, '障害').map(chat => chat.id), ['peer:1', 'local:1'])
  assert.deepEqual(filterDestinations(chats, 'named 診断 bot').map(chat => chat.id), ['peer:1'])
})
