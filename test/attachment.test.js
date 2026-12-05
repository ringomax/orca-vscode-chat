const test = require('node:test')
const assert = require('node:assert/strict')
const { rasterPreview } = require('../src/attachment')

test('raster previews require matched encoded bytes and declared image type', () => {
  const content = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64')
  const image = { isImage: true, isBinary: true, mimeType: 'image/png', content }
  assert.equal(rasterPreview(image), 'data:image/png;base64,' + content)
  assert.equal(rasterPreview({ ...image, mimeType: 'image/webp' }), undefined)
  assert.equal(rasterPreview({ ...image, content: Buffer.from('<svg/>').toString('base64') }), undefined)
  assert.equal(rasterPreview({ ...image, content: 'A'.repeat(4 * 1024 * 1024 + 4) }), undefined)
  assert.equal(rasterPreview({ ...image, content: 'AAAA=AAA' }), undefined)
})
