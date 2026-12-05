import { Journal } from './conversation'
import { isRecord, type Cancel, type RpcStream } from './rpc'

export function canCreateSideWithQuestion(host: { features: readonly string[]; cli?: { rowActions: readonly string[] } }) {
  return host.features.includes('agentSession.create.message.v1') &&
    (!host.cli || host.cli.rowActions.includes('forkWithQuestion'))
}

export function readSideFence(transport: RpcStream, sessionId: string, current: () => boolean, timeout = 8000): Promise<number | undefined> {
  const journal = new Journal(sessionId)
  return new Promise(resolve => {
    let unsubscribe: Cancel | undefined
    let finished = false
    const finish = (value?: number) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      unsubscribe?.()
      resolve(value)
    }
    const timer = setTimeout(() => finish(undefined), timeout)
    try {
      unsubscribe = transport.stream('agentSession.subscribe', { sessionId }, event => {
        if (finished) return
        if (!current() || !isRecord(event) || typeof event.type !== 'string' || !['snapshot', 'reset', 'batch'].includes(event.type) || event.sessionId !== sessionId) {
          return finish(undefined)
        }
        try {
          journal.apply(event)
          if (journal.ready && Number.isSafeInteger(journal.fence)) finish(journal.fence)
        } catch {
          finish(undefined)
        }
      }, () => finish(undefined))
      if (finished) unsubscribe?.()
    } catch {
      finish(undefined)
    }
  })
}
