import { isRecord } from './rpc'
import { OrcaError } from './pairing'

type StatusRow = Record<string, unknown> & { sessionId: string }
type StatusEvent =
  | { type: 'snapshot'; sessions: StatusRow[] }
  | { type: 'status'; session: StatusRow }
  | { type: 'removed'; sessionIds: string[] }
  | { type: 'end' }

function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
}

function isStatusRow(value: unknown): value is StatusRow {
  return isRecord(value) && isSessionId(value.sessionId)
}

export function readChatStatus(event: unknown): StatusEvent | undefined {
  if (!isRecord(event) || typeof event.type !== 'string') throw new OrcaError('invalid_protocol')
  switch (event.type) {
    case 'snapshot':
      if (Array.isArray(event.sessions) && event.sessions.every(isStatusRow)) {
        return { type: 'snapshot', sessions: event.sessions }
      }
      break
    case 'status':
      if (isStatusRow(event.session)) return { type: 'status', session: event.session }
      break
    case 'removed':
      if (Array.isArray(event.sessionIds) && event.sessionIds.every(isSessionId)) {
        return { type: 'removed', sessionIds: event.sessionIds }
      }
      break
    case 'end':
      return { type: 'end' }
    default:
      return undefined // A newer host can add events to this stream.
  }
  throw new OrcaError('invalid_protocol')
}
