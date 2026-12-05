import assert from 'node:assert/strict'
import { test } from 'vitest'
import { parseOffer, validateOffer } from '../src/pairing'

const key = Buffer.alloc(32, 1).toString('base64')
const offer = (scope, endpoint, extra) =>
  'orca://pair?code=' + Buffer.from(JSON.stringify({
    v: 2, scope, endpoint, publicKeyB64: key, deviceToken: 'synthetic-test-token', ...extra
  })).toString('base64url')

test('accepts the stock This computer link on loopback', () => {
  assert.equal(parseOffer(offer('runtime', 'ws://127.0.0.1:6677')).scope, 'runtime')
  assert.equal(parseOffer(offer('runtime', 'ws://[::1]:6677')).scope, 'runtime')
})

test('rejects runtime links to another computer and URLs that embed credentials', () => {
  for (const host of ['example.test', '192.168.1.22', '127.0.0.1.example.test']) {
    assert.throws(() => parseOffer(offer('runtime', 'wss://' + host)),
      { code: 'runtime_link_requires_loopback' })
  }
  assert.throws(() => parseOffer(offer('runtime', 'ws://secret@127.0.0.1:6677')),
    { code: 'invalid_pairing_code' })
})

test('retains direct mobile pairing and previously saved mobile credentials', () => {
  const mobile = parseOffer(offer('mobile', 'ws://192.168.1.22:6677'))
  const { scope, ...old } = mobile
  assert.equal(scope, 'mobile')
  assert.deepEqual(validateOffer(old), mobile)
  assert.throws(() => parseOffer(offer('mobile', 'ws://127.0.0.1:6677', { relay: {} })),
    { code: 'relay_unsupported' })
})

test('corrupt persisted offers and URLs fail with a stable error code', () => {
  for (const value of [null, [], {}, { endpoint: 'not-a-url', publicKeyB64: 'A'.repeat(43) + '=', deviceToken: 'token' }]) {
    assert.throws(() => validateOffer(value), { code: 'invalid_pairing_code' })
  }
})
