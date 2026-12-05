import { randomUUID } from 'node:crypto'
import { OrcaError } from './pairing'
import { isRecord, type Cancel, type RpcClient, type RpcParams } from './rpc'

export const localHost = 'local'
export const chatKey = (host: string, sessionId: string) => JSON.stringify([host, sessionId])

export function chatAddress(key: unknown) {
  if (typeof key !== 'string' || key.length > 10_000) return undefined
  try {
    const parsed = JSON.parse(key)
    if (!Array.isArray(parsed) || parsed.length !== 2) return undefined
    const [host, sessionId] = parsed
    return typeof host === 'string' && host.length > 0 && host.length < 1024 &&
      typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 512
      ? { host, sessionId } : undefined
  } catch {
    return undefined
  }
}

export class PairedChatHost implements RpcClient {
  constructor(private readonly parent: RpcClient, private readonly key: string) {}

  private request(method: string, params: RpcParams | null) {
    return { host: this.key, method, params,
      sessionId: params?.envelope?.sessionId ?? params?.sessionId ?? null }
  }

  private value(frame: unknown) {
    if (!isRecord(frame) || frame.host !== this.key || !Object.hasOwn(frame, 'value')) {
      throw new OrcaError('chat_bridge_host_changed')
    }
    return frame.value
  }

  async call(method: string, params: RpcParams | null) {
    return this.value(await this.parent.call('orcaChatBridge.call', this.request(method, params)))
  }

  stream(method: string, params: RpcParams | null, next: (value: unknown) => void, fail: (error: Error) => void): Cancel {
    const streamId = randomUUID()
    let closed = false
    let cancel: Cancel | undefined
    const stop = () => {
      if (closed) return
      closed = true
      cancel?.()
      void this.parent.call('orcaChatBridge.close', { host: this.key, streamId }).catch(() => {})
    }
    cancel = this.parent.stream('orcaChatBridge.subscribe',
      { ...this.request(method, params), streamId },
      frame => {
        if (closed) return
        try {
          const value = this.value(frame)
          if (isRecord(value) && value.type === 'end') stop()
          next(value)
        } catch (error) {
          stop()
          fail(error instanceof Error ? error : new OrcaError('invalid_protocol'))
        }
      },
      error => {
        if (closed) return
        stop()
        fail(error)
      })
    if (closed) cancel()
    return stop
  }
}
