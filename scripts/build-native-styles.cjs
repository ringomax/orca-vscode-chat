const fs = require('node:fs')
const { compile } = require('@tailwindcss/node')
const { Scanner } = require('@tailwindcss/oxide')

async function main() {
  const graph = JSON.parse(fs.readFileSync('dist/native-renderer-graph.json', 'utf8'))
  const files = Object.keys(graph.inputs)
    .filter(file => file.startsWith('vendor/native-chat/') || file.startsWith('media/'))
    .filter(file => /\.(tsx?|jsx?|css)$/.test(file))
    .map(file => ({ content: fs.readFileSync(file, 'utf8'), extension: file.split('.').at(-1) }))
  const candidates = new Scanner({ sources: [] }).scanFiles(files)
  const compiler = await compile(fs.readFileSync('media/native-utilities.input.css', 'utf8'), {
    base: process.cwd(), onDependency() {}
  })
  fs.writeFileSync('dist/native-utilities.css', compiler.build(candidates))
}

main().catch(error => { console.error(error); process.exitCode = 1 })
