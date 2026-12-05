import { createHash, randomUUID } from 'node:crypto'
import { isRecord } from './rpc'
import type { SourceContext } from './source-context'

function canonical(value: unknown): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (!isRecord(value)) throw new TypeError('Expected a JSON object')
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
}

export function envelope(method: string, sessionId: string, fence: number | null, fields: unknown) {
  return {
    sessionId,
    expectedRuntimeFence: fence,
    clientOperationId: Date.now() + '-' + randomUUID().replaceAll('-', ''),
    payloadFingerprint: createHash('sha256').update(canonical({ method, sessionId, fields })).digest('hex')
  }
}

interface JournalCursor {
  epoch: string
  sequence: number
}

interface JournalRow {
  itemId: string
  sequence: number
  sequenceIndex?: number
  revision: number
  body: Record<string, unknown> & { kind: string }
}

interface Submission {
  clientMessageId: string
}

function isNaturalNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function readCursor(value: unknown): JournalCursor {
  if (!isRecord(value) || typeof value.epoch !== 'string' || !value.epoch || !isNaturalNumber(value.sequence)) {
    throw new Error('Invalid journal cursor')
  }
  return { epoch: value.epoch, sequence: value.sequence }
}

function isRow(value: unknown): value is JournalRow {
  return isRecord(value) && typeof value.itemId === 'string' && value.itemId.length > 0 &&
    isNaturalNumber(value.sequence) && isNaturalNumber(value.revision) &&
    (value.sequenceIndex === undefined || isNaturalNumber(value.sequenceIndex)) &&
    isRecord(value.body) && typeof value.body.kind === 'string' &&
    (value.body.kind !== 'message' || (Array.isArray(value.body.blocks) &&
      value.body.blocks.every(block => isRecord(block) && typeof block.type === 'string' &&
        (block.type !== 'text' || typeof block.text === 'string'))))
}

function readRows(value: unknown): JournalRow[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new Error('Invalid journal rows')
  return value
}

function extendsMessage(previous: JournalRow, row: JournalRow): boolean {
  const old = previous.body.blocks
  const next = row.body.blocks
  return row.body.kind === 'message' && previous.body.kind === 'message' &&
    Array.isArray(old) && Array.isArray(next) && old.length === next.length &&
    next.every((block: unknown, index) => {
      const prior: unknown = old[index]
      return isRecord(block) && isRecord(prior) && block.type === 'text' && prior.type === 'text' &&
        typeof block.text === 'string' && typeof prior.text === 'string'
        ? block.text.startsWith(prior.text)
        : JSON.stringify(block) === JSON.stringify(prior)
    })
}

export class Journal {
  readonly items = new Map<string, JournalRow>()
  readonly removals = new Map<string, number>()
  readonly submissions = new Map<string, Submission>()
  ready = false
  cursor?: JournalCursor
  fence?: number
  olderCursor?: JournalCursor | null
  hasOlder?: boolean
  latestTurn: unknown
  backgroundTasks: unknown
  queuedMessages?: readonly unknown[]
  queuePause: unknown

  constructor(readonly sessionId: string) {}

  apply(event: unknown): void {
    if (!isRecord(event) || event.sessionId !== this.sessionId) return
    let page: Record<string, unknown> | undefined
    if (event.type === 'snapshot' || event.type === 'reset') {
      if (!isRecord(event.page) || !isRecord(event.page.window) || !isNaturalNumber(event.fence)) {
        throw new Error('Invalid journal snapshot')
      }
      page = event.page
      const cursor = readCursor(page.liveCursor ?? event.page.window.nextCursor)
      const oldest = event.page.window.oldest
      const older = oldest === undefined || oldest === null ? oldest : readCursor(oldest)
      const rows = readRows(page.items)

      this.items.clear()
      this.removals.clear()
      this.submissions.clear()
      this.cursor = cursor
      this.fence = event.fence
      this.latestTurn = page.latestTurn
      this.hasOlder = page.hasOlder === true
      this.olderCursor = older
      this.mergeRows(rows)
      this.mergeSubmissions(page.submissions)
    } else if (event.type === 'batch') {
      if (!isRecord(event.batch)) throw new Error('Invalid journal batch')
      const { items, removedItemIds } = event.batch
      const cursor = readCursor(event.batch.cursor)
      if (!this.cursor || cursor.epoch !== this.cursor.epoch) throw new Error('Unexpected journal epoch')
      if (cursor.sequence < this.cursor.sequence) return
      const rows = readRows(items)
      if (!Array.isArray(removedItemIds) || !removedItemIds.every((id): id is string => typeof id === 'string') ||
          (event.fence !== null && event.fence !== undefined && !isNaturalNumber(event.fence))) {
        throw new Error('Invalid journal batch')
      }
      for (const id of removedItemIds) {
        this.items.delete(id)
        this.removals.set(id, cursor.sequence)
      }
      this.mergeRows(rows, true)
      this.mergeSubmissions(event.batch.submissions)
      this.cursor = cursor
      if (typeof event.fence === 'number') this.fence = event.fence
      if ('latestTurn' in event) this.latestTurn = event.latestTurn
    } else {
      return
    }
    if (Object.hasOwn(event, 'backgroundTasks')) this.backgroundTasks = event.backgroundTasks
    else if (event.type !== 'batch') this.backgroundTasks = undefined
    const queue = Object.hasOwn(event, 'queuedMessages') ? event : page
    if (queue && Object.hasOwn(queue, 'queuedMessages')) {
      this.queuedMessages = Array.isArray(queue.queuedMessages) ? queue.queuedMessages : []
      this.queuePause = queue.queuePause
    } else if (event.type !== 'batch') {
      this.queuedMessages = []
      this.queuePause = undefined
    }
    this.ready = !event.hasNewer
  }

  mergeHistory(items: unknown, submissions?: unknown): void {
    this.mergeRows(readRows(items))
    this.mergeSubmissions(submissions, true)
  }

  private mergeRows(items: readonly JournalRow[], live = false): void {
    for (const row of items) {
      if ((this.removals.get(row.itemId) ?? -1) >= row.sequence) continue
      const previous = this.items.get(row.itemId)
      if (!previous || previous.revision < row.revision ||
          (live && previous.revision === row.revision && extendsMessage(previous, row))) {
        this.items.set(row.itemId, row)
      }
    }
  }

  private mergeSubmissions(submissions: unknown, historical = false): void {
    if (!Array.isArray(submissions)) return
    for (const item of submissions) {
      if (isRecord(item) && typeof item.clientMessageId === 'string' &&
          (!historical || !this.submissions.has(item.clientMessageId))) {
        this.submissions.set(item.clientMessageId, { ...item, clientMessageId: item.clientMessageId })
      }
    }
  }

  ordered(): JournalRow[] {
    return [...this.items.values()].sort((a, b) => a.sequence - b.sequence ||
      (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0) || a.itemId.localeCompare(b.itemId))
  }
}

interface EditorSelection {
  isEmpty: boolean
  start: { line: number }
  end: { line: number; character: number }
}

interface SelectionEditor<Selection extends EditorSelection> {
  selections: readonly Selection[]
  document: { languageId: string; getText: (selection: Selection) => string }
}

interface SourceAttachment extends SourceContext {
  language: string
  first: number
  last: number
  text: string
}

interface SkillReference {
  name: string
  path: string
}

type FileBlock = { type: 'text'; text: string } | { type: 'image-ref'; path: string; alt: string }

export function capture<Selection extends EditorSelection>(
  editor: SelectionEditor<Selection>,
  context: SourceContext
): SourceAttachment[] {
  return editor.selections.filter(selection => !selection.isEmpty).map(selection => ({
    ...context,
    language: editor.document.languageId,
    first: selection.start.line + 1,
    last: selection.end.line + (selection.end.character === 0 ? 0 : 1),
    text: editor.document.getText(selection)
  }))
}

export function sourceDescription(item: SourceAttachment): string {
  const clean = (value: string | number) => String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 512)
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

export function sendBody(text: string, attachments: readonly SourceAttachment[],
  skills: readonly SkillReference[] = [], files: readonly FileBlock[] = []) {
  const blocks: FileBlock[] = []
  if (text.trim()) blocks.push({ type: 'text', text })
  for (const item of attachments) {
    let fenceLength = 3
    for (const match of item.text.matchAll(/`+/g)) fenceLength = Math.max(fenceLength, match[0].length + 1)
    const fence = '`'.repeat(fenceLength)
    const language = item.language.replace(/[^a-zA-Z0-9_+-]/g, '')
    blocks.push({ type: 'text', text: `\n\n${sourceDescription(item)}\n${fence}${language}\n${item.text}\n${fence}` })
  }
  blocks.push(...files)
  const body = { kind: 'message' as const, role: 'user' as const, blocks, ...(skills.length ? { skills } : {}) }
  if (!blocks.length || blocks.length > 64 || Buffer.byteLength(JSON.stringify(body)) > 256 * 1024) {
    throw new Error('Orca accepts up to 256 KiB and 64 blocks per message.')
  }
  return body
}
