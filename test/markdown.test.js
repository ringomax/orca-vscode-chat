const assert = require('node:assert/strict')
const test = require('node:test')
const { codeSegments, renderMarkdown } = require('../media/markdown')

class Node {
  constructor(tag, text = '') {
    this.tag = tag
    this.text = text
    this.childNodes = []
  }

  set textContent(value) { this.text = value }
  get textContent() { return this.text + this.childNodes.map(child => child.textContent).join('') }
  append(...children) { this.childNodes.push(...children) }
  replaceChildren(...children) { this.childNodes = children }
  setAttribute() {}
  tags() { return [this.tag, ...this.childNodes.flatMap(child => child.tags())] }
}

const document = {
  createDocumentFragment: () => new Node('#fragment'),
  createElement: tag => new Node(tag),
  createTextNode: text => new Node('#text', text)
}

test('syntax tokens preserve exact code, including HTML and encoded text', () => {
  const source = 'const html = "<script>alert(&amp;)</script>"'
  const spans = codeSegments(source, 'javascript')
  assert.equal(spans.map(span => span.text).join(''), source)
  assert.ok(spans.some(span => span.className === 'hljs-keyword'))
})

test('Markdown uses text nodes for raw markup, images and untrusted links', () => {
  const view = renderMarkdown(document, '# Heading\n\n**bold** [run](javascript:alert(1)) ![picture](https://example.com/avatar.png)\n\n<img src=x onerror=alert(1)>', () => {})
  assert.ok(view.tags().includes('strong'))
  assert.ok(view.tags().includes('h1'))
  assert.ok(!view.tags().includes('a'))
  assert.ok(!view.tags().includes('img'))
  assert.match(view.textContent, /<img src=x onerror=alert\(1\)>/)
})
