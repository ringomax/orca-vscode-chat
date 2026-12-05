import { afterEach, expect, test, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CliChatHost } from '../src/cli-chat-host'

let directory: string | undefined
let client: CliChatHost | undefined

afterEach(async () => {
  client?.close()
  client = undefined
  vi.unstubAllEnvs()
  if (directory) await rm(directory, { recursive: true, force: true })
  directory = undefined
})

async function companion(source: string, binding = 'expected') {
  directory = await mkdtemp(join(tmpdir(), 'orca-cli-test-'))
  const entry = join(directory, 'mock-companion.cjs')
  await writeFile(entry, source, 'utf8')
  const host = new CliChatHost({
    node: process.execPath, entry, profile: directory, environment: 'review-host',
  }, binding)
  client = host
  return host
}

test('the tab inventory keeps its null payload and private environment values stay out of the child', async () => {
  vi.stubEnv('ORCA_PAIRING_CODE', 'test-credential')
  vi.stubEnv('NODE_OPTIONS', '--not-a-node-option')
  const host = await companion(`
    const { readFileSync } = require('node:fs')
    console.log(JSON.stringify({ binding: 'expected', value: {
      operation: process.argv[2],
      payload: JSON.parse(readFileSync(0, 'utf8')),
      clean: !process.env.ORCA_PAIRING_CODE && !process.env.NODE_OPTIONS
    }}))
  `)
  await expect(host.call('session.tabs.listAll', null)).resolves.toEqual({
    operation: 'list', payload: null, clean: true,
  })
})

test('a result from another pairing fails without exposing its contents', async () => {
  const host = await companion(`console.log(JSON.stringify({ binding: 'other', value: { forbidden: true } }))`)
  await expect(host.call('status.get', {})).rejects.toMatchObject({ code: 'runtime_replaced' })
})

test('a terminal stream frame closes delivery before any trailing frame', async () => {
  const host = await companion(`
    for (const value of [{ type: 'snapshot' }, { type: 'end' }, { type: 'batch' }]) {
      console.log(JSON.stringify({ binding: 'expected', value }))
    }
  `)
  const seen: unknown[] = []
  await new Promise<void>((resolve, reject) => {
    host.stream('agentSession.subscribe', { sessionId: 'one' }, value => {
      seen.push(value)
      if ((value as { type: string }).type === 'end') setImmediate(resolve)
    }, reject)
  })
  expect(seen).toEqual([{ type: 'snapshot' }, { type: 'end' }])
})

test('closing the companion rejects a pending call and cancels its stream silently', async () => {
  const host = await companion(`setInterval(() => {}, 1_000)`)
  const pending = host.call('agentSession.send', { sessionId: 'one' })
  const disconnected = expect(pending).rejects.toMatchObject({ code: 'disconnected' })
  const onFrame = vi.fn()
  const onError = vi.fn()
  host.stream('agentSession.subscribe', { sessionId: 'one' }, onFrame, onError)
  host.close()
  host.close()
  await disconnected
  expect(onFrame).not.toHaveBeenCalled()
  expect(onError).not.toHaveBeenCalled()
})
