import { isRecord } from './rpc'

export interface DraftRevision {
  text: string
  editVersion: number
  sentVersion?: number
}

/** Apply only the current editor revision, preserving a newer draft after a delayed UI message. */
export function applyDraftEdit(draft: DraftRevision, message: unknown): boolean {
  if (!isRecord(message) || typeof message.text !== 'string' || message.text.length > 512 * 1024 ||
      typeof message.editVersion !== 'number' || !Number.isSafeInteger(message.editVersion) ||
      message.editVersion < draft.editVersion ||
      (message.editVersion === draft.editVersion && message.text !== draft.text)) {
    return false
  }
  draft.text = message.text
  draft.editVersion = message.editVersion
  return true
}

/** Busy operations and duplicate submissions must not change the pending draft's revision. */
export function admitDraftSend(draft: DraftRevision, message: unknown, available: boolean): boolean {
  if (!available || !isRecord(message) || typeof message.editVersion !== 'number' ||
      (draft.sentVersion !== undefined && message.editVersion <= draft.sentVersion) ||
      !applyDraftEdit(draft, message)) return false
  draft.sentVersion = draft.editVersion
  return true
}

export interface SendSettlement {
  type: 'sendSettled'
  sessionId: string
  editVersion: number
}

/** Allow typing while an earlier Send settles, but block another submission in that conversation. */
export class ComposerSubmissions {
  private readonly pending = new Map<string, number>()

  has(sessionId: string | undefined): boolean {
    return sessionId !== undefined && this.pending.has(sessionId)
  }

  start(sessionId: string, editVersion: number): boolean {
    if (this.has(sessionId)) return false
    this.pending.set(sessionId, editVersion)
    return true
  }

  settle(message: SendSettlement): boolean {
    if (this.pending.get(message.sessionId) !== message.editVersion) return false
    return this.pending.delete(message.sessionId)
  }
}
