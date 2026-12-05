import { test } from 'vitest'
import assert from 'node:assert/strict'
import { sourceContext, sourceHost } from '../src/source-context'
import { capture, sourceDescription, sendBody } from '../src/conversation'

function uri(scheme, path, query = '', authority = '') {
  return { scheme, path, query, authority, toString: () => JSON.stringify([scheme, path, query, authority]) }
}

test('SCM diff sides retain the Git API identity, source metadata and exact selected text', () => {
  const root = uri('file', '/private/demo')
  const working = uri('file', '/private/demo/src/format.ts')
  const toGitUri = (file, ref) => uri('git', file.path, JSON.stringify([file.path, ref]))
  const staged = toGitUri(working, '')
  const before = toGitUri(working, 'HEAD')
  const repository = { rootUri: root, state: {
    HEAD: { name: 'review', commit: 'b'.repeat(40) }, refs: [],
    indexChanges: [{ uri: working }], workingTreeChanges: [{ uri: working }]
  } }
  const workspace = { name: 'Review workspace', getWorkspaceFolder: () => ({ uri: root }) }
  const git = { repositories: [repository], getRepository: () => repository, toGitUri }
  const args = { git, workspace, hostname: 'review-host.example.com' }
  const left = sourceContext({ ...args, document: { uri: before }, diff: { original: before, modified: staged } })
  assert.equal(left.side, 'Before')
  assert.equal(left.base, 'HEAD')
  assert.equal(left.target, 'Index')
  assert.equal(left.path, 'src/format.ts')
  assert.equal(left.sourceHost, 'review-host.example.com')
  const right = sourceContext({ ...args, document: { uri: working, isDirty: true },
    diff: { original: staged, modified: working } })
  assert.equal(right.side, 'After')
  assert.equal(right.base, 'Index')
  assert.equal(right.target, 'Working tree')
  assert.equal(right.buffer, 'Unsaved editor text')
  const [item] = capture({ document: { languageId: 'typescript', getText: () => 'selected();' },
    selections: [{ start: { line: 6, character: 1 }, end: { line: 6, character: 12 } }] }, right)
  repository.state.HEAD.name = 'different-branch'
  const shown = sourceDescription(item)
  assert.match(shown, /Source: src\/format.ts:7 \(typescript\)/)
  assert.match(shown, /Branch: review/)
  assert.match(shown, /Checkout HEAD: b{40}/)
  assert.doesNotMatch(shown, /different-branch|private|git:\/\//)
  assert.ok(sendBody('', [item]).blocks[0].text.includes(shown + '\n```typescript\nselected();'))
})

test('Remote SSH uses only the environment label and never a raw authority or local hostname', () => {
  const remote = uri('vscode-remote', '/home/test/file', '', 'ssh-remote+alias')
  assert.equal(sourceHost(remote, 'ssh-remote', 'editor-host.example.com'), 'Remote SSH')
  assert.equal(sourceHost(remote, 'dev-container', 'editor-host.example.com'), 'Dev Container')
  assert.equal(sourceHost(remote, 'unknown', 'editor-host.example.com'), undefined)
  assert.equal(sourceHost(uri('file', '/local/file'), 'ssh-remote', 'editor-host.example.com'), undefined)
  assert.equal(sourceHost(uri('untitled', 'Untitled'), undefined, 'editor-host.example.com'), undefined)
})

test('unrecognized remote identifiers never read inherited properties or leak URI authority', () => {
  const remote = uri('vscode-remote', '/test.ts', '', 'opaque-private-authority')
  for (const remoteName of ['constructor', '__proto__', 'hasOwnProperty']) {
    assert.equal(sourceHost(remote, remoteName, 'editor-host.example.com'), undefined)
  }
})
