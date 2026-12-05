import { test } from 'vitest'
import assert from 'node:assert/strict'
import { ComposerUploads, chunkLimit } from '../src/compose-upload'
const uploadId = '9f9814af-2638-4748-abcb-d9fc8436cd8b'

function fixture() {
  const calls = []
  const files = []
  let current = true
  let finishStart
  const transfer = new ComposerUploads(async (method, args) => {
    calls.push({ method, args })
    if (method === 'uploadStart') return new Promise(resolve => { finishStart = () => resolve({ uploadId }) })
    if (method === 'uploadAppend') return { receivedBytes: args.offset + Buffer.from(args.contentBase64, 'base64').length }
    if (method === 'uploadCommit') return { path: '/orca/agent-session-attachments/' + uploadId + '/sample.txt',
      name: 'sample.txt', byteLength: transfer.length }
  }, () => current, file => files.push(file))
  return { transfer, calls, files, finishStart: () => finishStart(), switchChat: () => { current = false } }
}

test('stages canonical bytes at acknowledged offsets and commits only the complete file', async () => {
  const { transfer, calls, files, finishStart } = fixture()
  const start = transfer.run({ action: 'start', name: 'sample.txt', byteLength: chunkLimit + 1 })
  finishStart()
  await start
  await transfer.run({ action: 'append', offset: 0, contentBase64: Buffer.alloc(chunkLimit, 7).toString('base64') })
  await transfer.run({ action: 'append', offset: chunkLimit, contentBase64: 'Bw==' })
  await transfer.run({ action: 'commit' })
  assert.deepEqual(calls.map(call => call.method), ['uploadStart', 'uploadAppend', 'uploadAppend', 'uploadCommit'])
  assert.equal(files[0].byteLength, chunkLimit + 1)
})

test('aborts an upload admitted just after the original pane goes away', async () => {
  const { transfer, calls, files, finishStart, switchChat } = fixture()
  const start = transfer.run({ action: 'start', name: 'sample.txt', byteLength: 1 })
  switchChat()
  transfer.cancel()
  finishStart()
  await assert.rejects(start, /chat changed/)
  assert.deepEqual(calls.at(-1), { method: 'uploadAbort', args: { uploadId } })
  assert.equal(files.length, 0)
})

test('invalid offsets abort without forwarding the rejected chunk', async () => {
  const { transfer, calls, files, finishStart } = fixture()
  const start = transfer.run({ action: 'start', name: 'sample.txt', byteLength: 1 })
  finishStart()
  await start
  await assert.rejects(transfer.run({ action: 'append', offset: 1, contentBase64: 'Bw==' }), /Invalid attachment chunk/)
  assert.deepEqual(calls.map(call => call.method), ['uploadStart', 'uploadAbort'])
  assert.equal(files.length, 0)
})

test('a commit response arriving after a chat switch cannot stage a file in either draft', async () => {
  let rejectScope = false
  let finishCommit
  const files = []
  const transfer = new ComposerUploads(async method => {
    if (method === 'uploadStart') return { uploadId }
    if (method === 'uploadAppend') return { receivedBytes: 1 }
    if (method === 'uploadCommit') return new Promise(resolve => {
      finishCommit = () => resolve({ path: '/orca/agent-session-attachments/' + uploadId + '/sample.txt',
        name: 'sample.txt', byteLength: 1 })
    })
  }, () => !rejectScope, file => files.push(file))

  await transfer.run({ action: 'start', name: 'sample.txt', byteLength: 1 })
  await transfer.run({ action: 'append', offset: 0, contentBase64: 'Bw==' })
  const commit = transfer.run({ action: 'commit' })
  rejectScope = true
  transfer.cancel()
  finishCommit()

  await assert.rejects(commit, /chat changed/)
  assert.deepEqual(files, [])
})
