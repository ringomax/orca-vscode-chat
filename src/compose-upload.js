const {
  AGENT_SESSION_ATTACHMENT_MAX_BYTES: fileLimit,
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES: chunkLimit,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT: countLimit,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES: batchLimit,
  agentSessionAttachmentUploadIdOfPath,
  isCommittedAgentSessionAttachmentPath
} = require('../vendor/native-chat/src/shared/agent-session/agent-session-attachments')
const { isAgentInlineImagePath } = require('../vendor/native-chat/src/shared/native-chat/input/composer/agent-inline-image-types')
const { getAgentImageHandling } = require('../vendor/native-chat/src/shared/native-chat/input/composer/agent-image-paste')

const ticketPattern = /^[a-f0-9-]{36}$/
const scopeChanged = 'The attachment was cancelled or its chat changed.'

class ComposerUploads {
  constructor(call, current, save) {
    this.call = call
    this.current = current
    this.save = save
    this.offset = 0
  }

  async run(message) {
    if (this.busy || this.cancelled || !this.current()) throw new Error(scopeChanged)
    clearTimeout(this.timer)
    this.busy = true
    try {
      if (message.action === 'start') {
        if (this.uploadId || typeof message.name !== 'string' || !message.name ||
            message.name.length > 1024 || /[\\/\u0000-\u001f]/u.test(message.name) ||
            !Number.isSafeInteger(message.byteLength) || message.byteLength < 0 || message.byteLength > fileLimit) {
          throw new Error('Invalid attachment name or size.')
        }
        this.length = message.byteLength
        const value = await this.call('uploadStart', { name: message.name, byteLength: this.length })
        if (!ticketPattern.test(value?.uploadId)) throw new Error('Orca did not acknowledge the attachment.')
        this.uploadId = value.uploadId
      } else if (message.action === 'append' && this.uploadId) {
        const { offset, contentBase64 } = message
        if (offset !== this.offset || typeof contentBase64 !== 'string' ||
            contentBase64.length > 4 * (chunkLimit / 3) || !/^[A-Za-z0-9+/]*={0,2}$/.test(contentBase64)) {
          throw new Error('Invalid attachment chunk.')
        }
        const bytes = Buffer.from(contentBase64, 'base64')
        if (bytes.toString('base64') !== contentBase64 || bytes.length + offset > this.length ||
            (!bytes.length && (this.length || this.appended))) throw new Error('Invalid attachment bytes.')
        const result = await this.call('uploadAppend', { uploadId: this.uploadId, offset, contentBase64 })
        if (result?.receivedBytes !== offset + bytes.length) throw new Error('Orca did not confirm the attachment bytes.')
        this.offset = result.receivedBytes
        this.appended = true
      } else if (message.action === 'commit' && this.uploadId && this.appended && this.offset === this.length) {
        const result = await this.call('uploadCommit', { uploadId: this.uploadId })
        const uploadId = this.uploadId
        this.uploadId = undefined
        if (this.cancelled || !this.current()) throw new Error(scopeChanged)
        if (typeof result?.path !== 'string' || result.path.length > 4096 ||
            !isCommittedAgentSessionAttachmentPath(result.path) || agentSessionAttachmentUploadIdOfPath(result.path) !== uploadId ||
            result.byteLength !== this.length || typeof result.name !== 'string' || result.name.length > 1024) {
          throw new Error('Orca did not confirm the staged attachment.')
        }
        this.save(result)
        this.cancelled = true
        return
      } else {
        throw new Error('Invalid attachment operation.')
      }
      if (this.cancelled || !this.current()) throw new Error(scopeChanged)
      this.timer = setTimeout(() => this.cancel(), 45_000)
      this.timer.unref()
    } catch (error) {
      this.cancelled = true
      throw error
    } finally {
      this.busy = false
      if (this.cancelled) this.abort()
    }
  }

  cancel() {
    this.cancelled = true
    clearTimeout(this.timer)
    if (!this.busy) this.abort()
  }

  abort() {
    if (!this.uploadId) return
    const uploadId = this.uploadId
    this.uploadId = undefined
    void this.call('uploadAbort', { uploadId }).catch(() => {})
  }
}

function uploadedBlocks(files, agent, fileReference) {
  return files.map(file => getAgentImageHandling(agent) === 'attachment' && isAgentInlineImagePath(file.name)
    ? { type: 'image-ref', path: file.path, alt: file.name }
    : { type: 'text', text: '\n' + fileReference(file.path) })
}

module.exports = { ComposerUploads, ticketPattern, fileLimit, chunkLimit, countLimit, batchLimit, uploadedBlocks }
