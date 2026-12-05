import { isRecord } from './rpc'

export function rasterPreview(result: unknown): string | undefined {
  if (!isRecord(result) || result.isImage !== true || result.isBinary !== true || typeof result.content !== 'string' ||
      result.content.length > 4 * 1024 * 1024 || result.content.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(result.content)) return
  const header = Buffer.from(result.content.slice(0, 24), 'base64')
  const signature = header.toString('hex')
  const type = signature.startsWith('89504e470d0a1a0a') ? 'image/png'
    : signature.startsWith('ffd8ff') ? 'image/jpeg'
      : signature.startsWith('474946383761') || signature.startsWith('474946383961') ? 'image/gif'
        : header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP'
          ? 'image/webp' : undefined
  if (type && type === result.mimeType) return 'data:' + type + ';base64,' + result.content
}
