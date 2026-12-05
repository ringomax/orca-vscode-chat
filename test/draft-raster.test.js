import { test } from 'vitest'
import assert from 'node:assert/strict'
import { rasterType } from '../media/native/draft-raster'

test('requires the matching raster signature and bounded dimensions for draft previews', () => {
  const bytes = Buffer.from('89504e470d0a1a0a0000000d494844520000003000000024', 'hex')
  assert.equal(rasterType(bytes, 'image/png'), 'image/png')
  assert.equal(rasterType(bytes, ''), 'image/png')
  assert.equal(rasterType(bytes, 'image/jpeg'), undefined)
  assert.equal(rasterType(bytes.subarray(0, 13), 'image/png'), undefined)
  assert.equal(rasterType(Buffer.from('<svg></svg>'), 'image/png'), undefined)
  bytes.writeUInt32BE(40_000, 16)
  assert.equal(rasterType(bytes, 'image/png'), undefined)
})
