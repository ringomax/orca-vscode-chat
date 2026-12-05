function filterDestinations(chats, query) {
  const normalize = value => value.normalize('NFKC').toLocaleLowerCase()
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean)
  return chats.filter(chat => {
    const text = normalize([chat.label, chat.botName, chat.host].filter(Boolean).join(' '))
    return terms.every(term => text.includes(term))
  }).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

function mountDestination(input, list, select) {
  let chats = []
  let selected
  let active
  let open = false
  let composing = false
  let query = ''
  let signature

  function draw(scroll = false) {
    input.setAttribute('aria-expanded', String(open))
    list.hidden = !open
    input.removeAttribute('aria-activedescendant')
    if (!open) {
      list.replaceChildren()
      input.value = chats.find(chat => chat.id === selected)?.label ?? ''
      return
    }
    const matches = filterDestinations(chats, query)
    if (!matches.some(chat => chat.id === active && !chat.unavailable)) active = undefined
    list.replaceChildren(...matches.map((chat, index) => {
      const option = document.createElement('div')
      option.role = 'option'
      option.id = 'orca-destination-' + index
      option.setAttribute('aria-selected', String(chat.id === selected))
      option.setAttribute('aria-disabled', String(Boolean(chat.unavailable)))
      const title = document.createElement('strong')
      title.textContent = chat.label
      const context = document.createElement('small')
      context.textContent = [chat.host, chat.unavailable ? 'Unavailable' : chat.id === selected ? 'Selected' : ''].filter(Boolean).join(' · ')
      option.append(title, context)
      if (chat.id === active) {
        option.classList.add('active')
        input.setAttribute('aria-activedescendant', option.id)
      }
      option.onpointerdown = event => event.preventDefault()
      option.onclick = () => choose(chat)
      return option
    }))
    if (!matches.length) {
      const empty = document.createElement('div')
      empty.className = 'destination-empty'
      empty.textContent = 'No matching conversations'
      list.append(empty)
    }
    if (scroll && active) document.getElementById(input.getAttribute('aria-activedescendant'))?.scrollIntoView({ block: 'nearest' })
  }

  function choose(chat) {
    if (!chat || chat.unavailable || composing) return
    open = false
    draw()
    select(chat.id)
  }

  function begin() {
    if (open) return
    open = true
    query = ''
    active = selected
    input.select()
    draw(true)
  }

  input.onfocus = begin
  input.onclick = begin
  input.onblur = () => {
    open = false
    composing = false
    draw()
  }
  input.oncompositionstart = () => { composing = true }
  input.oncompositionend = () => {
    composing = false
    if (open) {
      query = input.value
      draw()
    }
  }
  input.oninput = () => {
    if (composing) return
    open = true
    query = input.value
    active = undefined
    draw()
  }
  input.onkeydown = event => {
    if (event.isComposing || composing || event.keyCode === 229) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      open = false
      draw()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open) choose(chats.find(chat => chat.id === active) ?? filterDestinations(chats, query).find(chat => !chat.unavailable))
      else begin()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      begin()
      const matches = filterDestinations(chats, query).filter(chat => !chat.unavailable)
      if (!matches.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      const at = matches.findIndex(chat => chat.id === active)
      active = matches[at < 0 ? (step > 0 ? 0 : matches.length - 1) :
        (at + step + matches.length) % matches.length].id
      draw(true)
    }
  }
  return (next, id) => {
    const key = JSON.stringify([next, id])
    if (signature === key) return
    signature = key
    chats = next
    selected = id
    input.disabled = !chats.length
    if (!composing) draw()
  }
}

module.exports = { filterDestinations, mountDestination }
