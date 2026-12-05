// Presentation follows Orca native chat (stablyai/orca, v1.4.290, MIT).
const { marked } = require('marked')
const highlight = require('highlight.js/lib/common')

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" }
const decode = text => String(text ?? '').replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name) => entities[name])

function codeSegments(source, language) {
  if (!language || !highlight.getLanguage(language) || source.length > 24_000) return [{ text: source }]
  try {
    const html = highlight.highlight(source, { language, ignoreIllegals: true }).value
    const result = []
    const classes = []
    for (const token of html.match(/<span class="[\w -]+">|<\/span>|[^<]+|</g) || []) {
      if (token.startsWith('<span class="')) classes.push(token.slice(13, -2).split(' ').find(c => c.startsWith('hljs-')))
      else if (token === '</span>') classes.pop()
      else result.push({ text: decode(token), className: classes.at(-1) })
    }
    if (result.map(part => part.text).join('') === source) return result
  } catch {
    // Keep the original code when a grammar cannot tokenize it.
  }
  return [{ text: source }]
}

function renderMarkdown(doc, source, copy) {
  const fragment = doc.createDocumentFragment()
  const add = (parent, tag, value) => {
    const node = doc.createElement(tag)
    if (value !== undefined) node.textContent = value
    parent.append(node)
    return node
  }
  function append(parent, tokens, depth) {
    if (depth > 32) return
    for (const token of tokens) {
      const nested = (tag, list = token.tokens) => append(add(parent, tag), list || [], depth + 1)
      switch (token.type) {
        case 'paragraph': nested('p'); break
        case 'heading': nested('h' + Math.min(6, Math.max(1, token.depth))); break
        case 'blockquote': nested('blockquote'); break
        case 'strong': nested('strong'); break
        case 'em': nested('em'); break
        case 'del': nested('del'); break
        case 'br': add(parent, 'br'); break
        case 'hr': add(parent, 'hr'); break
        case 'space': break
        case 'codespan': add(parent, 'code', decode(token.text)); break
        case 'code': {
          const language = /^([a-z0-9+#-]{1,32})(?:\s|$)/i.exec(token.lang || '')?.[1]
          const frame = add(parent, 'section')
          frame.className = 'code-block'
          const toolbar = add(frame, 'div')
          toolbar.className = 'code-toolbar'
          add(toolbar, 'span', language || 'Code')
          const button = add(toolbar, 'button', 'Copy')
          button.type = 'button'
          button.className = 'secondary'
          button.setAttribute('aria-label', 'Copy code')
          button.onclick = () => copy(token.text)
          const code = add(add(frame, 'pre'), 'code')
          for (const part of codeSegments(token.text, language)) {
            if (part.className) add(code, 'span', part.text).className = part.className
            else code.append(doc.createTextNode(part.text))
          }
          break
        }
        case 'list': {
          const list = add(parent, token.ordered ? 'ol' : 'ul')
          if (token.ordered && Number.isSafeInteger(token.start)) list.start = token.start
          for (const item of token.items) append(add(list, 'li'), item.tokens, depth + 1)
          break
        }
        case 'table': {
          const wrap = add(parent, 'div')
          wrap.className = 'table-scroll'
          const table = add(wrap, 'table')
          const head = add(add(table, 'thead'), 'tr')
          for (const cell of token.header) append(add(head, 'th'), cell.tokens, depth + 1)
          const body = add(table, 'tbody')
          for (const row of token.rows) {
            const tr = add(body, 'tr')
            for (const cell of row) append(add(tr, 'td'), cell.tokens, depth + 1)
          }
          break
        }
        case 'link': if (token.tokens) append(parent, token.tokens, depth + 1); break
        case 'image': parent.append(doc.createTextNode(decode(token.text))); break
        case 'html': parent.append(doc.createTextNode(token.raw)); break
        default:
          if (token.tokens) append(parent, token.tokens, depth + 1)
          else parent.append(doc.createTextNode(decode(token.text ?? token.raw)))
      }
    }
  }
  try {
    append(fragment, source.length < 128_000 ? marked.lexer(source) : [], 0)
    if (!fragment.childNodes.length && source) fragment.append(doc.createTextNode(source))
  } catch {
    fragment.replaceChildren(doc.createTextNode(source))
  }
  return fragment
}

module.exports = { codeSegments, renderMarkdown }
