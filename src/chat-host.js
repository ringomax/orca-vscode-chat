const { randomUUID } = require('node:crypto')
const { OrcaError } = require('./pairing')

const localHost = 'local'
const chatKey = (host, sessionId) => JSON.stringify([host, sessionId])

function chatAddress(key) {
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

class PairedChatHost {
  constructor(parent, key) {
    this.parent = parent
    this.key = key
  }

  request(method, params) {
    return { host: this.key, method, params,
      sessionId: params?.envelope?.sessionId ?? params?.sessionId ?? null }
  }

  value(frame) {
    if (frame?.host !== this.key || !Object.hasOwn(frame, 'value')) {
      throw new OrcaError('chat_bridge_host_changed')
    }
    return frame.value
  }

  async call(method, params) {
    return this.value(await this.parent.call('orcaChatBridge.call', this.request(method, params)))
  }

  stream(method, params, next, fail) {
    const streamId = randomUUID()
    let closed = false
    let cancel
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
          if (value?.type === 'end') stop()
          next(value)
        } catch (error) {
          stop()
          fail(error)
        }
      },
      error => {
        stop()
        fail(error)
      })
    return stop
  }
}

module.exports = { localHost, chatKey, chatAddress, PairedChatHost }
