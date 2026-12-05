import {
  AGENT_SESSION_ATTACHMENT_MAX_BYTES as fileLimit,
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES as chunkLimit,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT as countLimit,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES as batchLimit,
  agentSessionAttachmentUploadIdOfPath,
  isCommittedAgentSessionAttachmentPath,
  isAgentInlineImagePath,
  getAgentImageHandling,
} from './native-attachments.js'
import { isRecord, type RpcParams } from './rpc'

export const ticketPattern = /^[a-f0-9-]{36}$/
const scopeChanged = 'The attachment was cancelled or its chat changed.'

export interface StagedFile {
  path: string
  name: string
  byteLength: number
}

type UploadMethod = 'uploadStart' | 'uploadAppend' | 'uploadCommit' | 'uploadAbort'

export class ComposerUploads {
  busy = false
  cancelled = false
  private offset = 0
  private length = 0
  private uploadId?: string
  private appended = false
  private timer?: ReturnType<typeof setTimeout>

  constructor(
    private readonly call: (method: UploadMethod, args: RpcParams) => Promise<unknown>,
    private readonly current: () => boolean,
    private readonly save: (file: StagedFile) => void
  ) {}

  async run(message: unknown): Promise<void> {
    if (this.busy || this.cancelled || !this.current()) throw new Error(scopeChanged)
    clearTimeout(this.timer)
    this.busy = true
    try {
      if (!isRecord(message)) throw new Error('Invalid attachment operation.')
      if (message.action === 'start') {
        if (this.uploadId || typeof message.name !== 'string' || !message.name ||
            message.name.length > 1024 || /[\\/\u0000-\u001f]/u.test(message.name) ||
            typeof message.byteLength !== 'number' || !Number.isSafeInteger(message.byteLength) || message.byteLength < 0 || message.byteLength > fileLimit) {
          throw new Error('Invalid attachment name or size.')
        }
        this.length = message.byteLength
        const value = await this.call('uploadStart', { name: message.name, byteLength: this.length })
        if (!isRecord(value) || typeof value.uploadId !== 'string' || !ticketPattern.test(value.uploadId)) throw new Error('Orca did not acknowledge the attachment.')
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
        if (!isRecord(result) || result.receivedBytes !== offset + bytes.length) throw new Error('Orca did not confirm the attachment bytes.')
        this.offset = result.receivedBytes
        this.appended = true
      } else if (message.action === 'commit' && this.uploadId && this.appended && this.offset === this.length) {
        const result = await this.call('uploadCommit', { uploadId: this.uploadId })
        const uploadId = this.uploadId
        // A resolved commit closes the lease on the host even if the pane moved.
        this.uploadId = undefined
        if (this.cancelled || !this.current()) throw new Error(scopeChanged)
        if (!isRecord(result) || typeof result.path !== 'string' || result.path.length > 4096 ||
            !isCommittedAgentSessionAttachmentPath(result.path) || agentSessionAttachmentUploadIdOfPath(result.path) !== uploadId ||
            result.byteLength !== this.length || typeof result.name !== 'string' || result.name.length > 1024) {
          throw new Error('Orca did not confirm the staged attachment.')
        }
        this.save({ path: result.path, byteLength: result.byteLength, name: result.name })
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
      clearTimeout(this.timer)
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
    void Promise.resolve().then(() => this.call('uploadAbort', { uploadId })).catch(() => {})
  }
}

export function uploadedBlocks(files: readonly StagedFile[], agent: string | undefined, fileReference: (path: string) => string) {
  return files.map(file => getAgentImageHandling(agent) === 'attachment' && isAgentInlineImagePath(file.name)
    ? { type: 'image-ref' as const, path: file.path, alt: file.name }
    : { type: 'text' as const, text: '\n' + fileReference(file.path) })
}

export { fileLimit, chunkLimit, countLimit, batchLimit }
