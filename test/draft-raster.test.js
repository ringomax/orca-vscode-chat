const { buildSync } = require('esbuild')
const { resolve } = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const bundled = buildSync({
  entryPoints: [resolve(__dirname, '../media/native/draft-raster.js')],
  platform: 'node', bundle: true, write: false
}).outputFiles[0].text
const compiled = { exports: {} }
new Function('module', 'exports', bundled)(compiled, compiled.exports)
const { rasterType } = compiled.exports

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
