const { createHash, randomUUID } = require('node:crypto')

function canonical(value) {
  if (!value || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
}

function envelope(method, sessionId, fence, fields) {
  return {
    sessionId,
    expectedRuntimeFence: fence,
    clientOperationId: Date.now() + '-' + randomUUID().replaceAll('-', ''),
    payloadFingerprint: createHash('sha256').update(canonical({ method, sessionId, fields })).digest('hex')
  }
}

class Journal {
  constructor(sessionId) {
    this.sessionId = sessionId
    this.items = new Map()
    this.removals = new Map()
    this.submissions = new Map()
    this.ready = false
  }

  apply(event) {
    if (event.sessionId !== this.sessionId) return
    if (event.type === 'snapshot' || event.type === 'reset') {
      this.items.clear()
      this.removals.clear()
      this.submissions.clear()
      this.cursor = event.page.liveCursor ?? event.page.window.nextCursor
      this.fence = event.fence
      this.latestTurn = event.page.latestTurn
      this.hasOlder = event.page.hasOlder
      this.olderCursor = event.page.window.oldest
      this.merge(event.page.items)
      this.mergeSubmissions(event.page.submissions)
    } else if (event.type === 'batch') {
      const { cursor, items, removedItemIds } = event.batch
      if (!this.cursor || cursor.epoch !== this.cursor.epoch) throw new Error('Unexpected journal epoch')
      if (cursor.sequence < this.cursor.sequence) return
      for (const id of removedItemIds) {
        this.items.delete(id)
        this.removals.set(id, cursor.sequence)
      }
      this.merge(items, true)
      this.mergeSubmissions(event.batch.submissions)
      this.cursor = cursor
      this.fence = event.fence ?? this.fence
      if ('latestTurn' in event) this.latestTurn = event.latestTurn
    } else {
      return
    }
    if (Object.hasOwn(event, 'backgroundTasks')) this.backgroundTasks = event.backgroundTasks
    else if (event.type !== 'batch') this.backgroundTasks = undefined
    const queue = Object.hasOwn(event, 'queuedMessages') ? event : event.page
    if (queue && Object.hasOwn(queue, 'queuedMessages')) {
      this.queuedMessages = Array.isArray(queue.queuedMessages) ? queue.queuedMessages : []
      this.queuePause = queue.queuePause
    } else if (event.type !== 'batch') {
      this.queuedMessages = []
      this.queuePause = undefined
    }
    this.ready = !event.hasNewer
  }

  merge(items, live = false) {
    for (const row of items) {
      if ((this.removals.get(row.itemId) ?? -1) >= row.sequence) continue
      const previous = this.items.get(row.itemId)
      const extendsLiveText = live && previous?.revision === row.revision &&
        row.body.kind === 'message' && previous.body.kind === 'message' &&
        row.body.blocks.length === previous.body.blocks.length &&
        row.body.blocks.every((block, index) => {
          const old = previous.body.blocks[index]
          return block.type === 'text' && old.type === 'text'
            ? block.text.startsWith(old.text)
            : JSON.stringify(block) === JSON.stringify(old)
        })
      if (!previous || previous.revision < row.revision || extendsLiveText) this.items.set(row.itemId, row)
    }
  }

  mergeSubmissions(submissions) {
    for (const item of submissions ?? []) {
      if (typeof item?.clientMessageId === 'string') this.submissions.set(item.clientMessageId, item)
    }
  }

  ordered() {
    return [...this.items.values()].sort((a, b) => a.sequence - b.sequence ||
      (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0) || a.itemId.localeCompare(b.itemId))
  }
}

function capture(editor, context) {
  return editor.selections.filter(selection => !selection.isEmpty).map(selection => ({
    ...context,
    language: editor.document.languageId,
    first: selection.start.line + 1,
    last: selection.end.line + (selection.end.character === 0 ? 0 : 1),
    text: editor.document.getText(selection)
  }))
}

function sourceDescription(item) {
  const clean = value => String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 512)
  const lines = item.first === item.last ? item.first : `${item.first}-${item.last}`
  const description = [`Source: ${clean(item.path)}:${lines} (${clean(item.language)})`]
  for (const [label, value] of [
    ['Source host', item.sourceHost], ['Workspace', item.workspace], ['Repository', item.repository],
    ['Branch', item.branch], ['Checkout HEAD', item.commit], ['Editor', item.buffer]
  ]) {
    if (value) description.push(`${label}: ${clean(value)}`)
  }
  if (item.side) {
    const comparison = [item.base && `base ${clean(item.base)}`, item.target && `target ${clean(item.target)}`]
      .filter(Boolean).join(', ')
    description.push(`Diff: ${item.side}${comparison ? ` (${comparison})` : ''}`)
  }
  return description.join('\n')
}

function sendBody(text, attachments, skills = [], files = []) {
  const blocks = []
  if (text.trim()) blocks.push({ type: 'text', text })
  for (const item of attachments) {
    let fenceLength = 3
    for (const match of item.text.matchAll(/`+/g)) fenceLength = Math.max(fenceLength, match[0].length + 1)
    const fence = '`'.repeat(fenceLength)
    const language = item.language.replace(/[^a-zA-Z0-9_+-]/g, '')
    blocks.push({ type: 'text', text: `\n\n${sourceDescription(item)}\n${fence}${language}\n${item.text}\n${fence}` })
  }
  blocks.push(...files)
  const body = { kind: 'message', role: 'user', blocks, ...(skills.length ? { skills } : {}) }
  if (!blocks.length || blocks.length > 64 || Buffer.byteLength(JSON.stringify(body)) > 256 * 1024) {
    throw new Error('Orca accepts up to 256 KiB and 64 blocks per message.')
  }
  return body
}

module.exports = { Journal, capture, envelope, sendBody, sourceDescription }
