import { assertRasterImagePreviewWithinLimits } from '../../vendor/native-chat/src/shared/file-preview/raster-image-preview-limits'

const maxPreviewBytes = 8 * 1024 * 1024
const maxPreviewEdge = 1200
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
let decoding = 0

export function rasterType(bytes: Uint8Array, declared: string) {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  const ascii = (offset: number, text: string) => Array.from(text).every((letter, index) => bytes[offset + index] === letter.charCodeAt(0))
  const type = starts(137, 80, 78, 71, 13, 10, 26, 10) ? 'image/png'
    : starts(255, 216, 255) ? 'image/jpeg'
      : ascii(0, 'GIF87a') || ascii(0, 'GIF89a') ? 'image/gif'
        : ascii(0, 'RIFF') && ascii(8, 'WEBP') ? 'image/webp' : undefined
  if (!type || (declared && declared !== type) || bytes.byteLength > maxPreviewBytes) return
  try {
    if (assertRasterImagePreviewWithinLimits(bytes, type)) return type
  } catch {
    // The original file still follows the existing upload and provider policies.
  }
}

export async function rasterPreviewBlob(file: File): Promise<Blob | null | undefined> {
  if (!file.size || file.size > maxPreviewBytes ||
      (file.type ? !imageTypes.has(file.type) : !/\.(png|jpe?g|gif|webp)$/i.test(file.name)) ||
      decoding >= 2) return
  decoding++
  let bitmap: ImageBitmap | undefined
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const type = rasterType(bytes, file.type)
    if (!type) return
    bitmap = await createImageBitmap(new Blob([bytes], { type }))
    const scale = Math.min(1, maxPreviewEdge / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  } finally {
    bitmap?.close()
    decoding--
  }
}
