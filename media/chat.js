const { ComposerSubmissions } = require('../src/draft')
const { mountDestination } = require('./destination')
const { mountFileIntake } = require('./native/file-intake')
const { mountTimeline } = require('./native/timeline')
const { mountSidePane } = require('./native/side-pane')
const { projectPromptHistory } = require('./native/turns')
const { createComposerPicker } = require('./picker.jsx')
const { mountComposer, mountTranscript, mountComposerActions, mountNativeRows, subagentRoster, openNativeChatSubagent } = require('./native/surface')

;(() => {
  const api = acquireVsCodeApi()
  const composerSubmissions = new ComposerSubmissions()
  const byId = id => document.getElementById(id)
  const renderDestination = mountDestination(byId('chats'), byId('destination-list'), id => send('select', { id }))
  const field = byId('draft')
  mountComposerActions(byId('native-actions'), byId('editor-selection'))
  const { rows, scroll: transcript } = mountTranscript(byId('native-transcript'))
  const requests = byId('requests')
  const attachments = byId('attachments')
  let id
  let current
  let renderedAttachments
  let renderedRequests
  const clipboardPending = new Map()
  let clipboardId = 0
  let renderedQueue
  let latestRender
  let editVersion = 0
  let clearedVersion
  const imageReads = new Map()
  let imageRequest = 0
  let imageQueue = Promise.resolve()
  const readImage = (row, blockIndex, scope) => new Promise(resolve => {
    if (scope !== id && scope !== current?.side?.id) return resolve(undefined)
    const requestId = ++imageRequest
    const timeout = setTimeout(() => { imageReads.delete(requestId); resolve(undefined) }, 25000)
    imageReads.set(requestId, { sessionId: scope, finish: src => { clearTimeout(timeout); resolve(src) } })
    send('previewImage', { sessionId: scope, requestId, itemId: row.itemId, revision: row.revision, blockIndex })
  })
  const requestImage = (row, blockIndex, scope = id) => {
    const pending = imageQueue.then(() => readImage(row, blockIndex, scope))
    imageQueue = pending.then(() => undefined)
    return pending
  }
  let rewindVersion

  function send(type, fields = {}) {
    void api.postMessage({ type, sessionId: id, ...fields })
  }

  const copyText = text => new Promise((resolve, reject) => {
    const requestId = ++clipboardId
    const timer = setTimeout(() => {
      clipboardPending.delete(requestId)
      reject(new Error('Clipboard unavailable'))
    }, 2000)
    clipboardPending.set(requestId, ok => {
      clearTimeout(timer)
      if (ok) resolve()
      else reject(new Error('Clipboard unavailable'))
    })
    send('copyCode', { requestId, text })
  })
  const nativeRows = mountNativeRows(copyText, href => { if (href) send('revealFile', { href }) })
  function updateSend() {
    if (!current || !composer.input) return
    byId('send').disabled = composerSubmissions.has(id) || !current.writable || fileIntake.busy || current.uploadBusy ||
      (!composer.input.value.trim() && !current.attachments.length && !current.files.length)
    byId('enqueue').disabled = byId('send').disabled
  }
  const fileIntake = mountFileIntake(byId('file-intake'), byId('native-attach'), byId('compose'), send, updateSend)
  window.addEventListener('pagehide', () => {
    fileIntake.dispose()
    renderSidePane(undefined)
  }, { once: true })
  const renderSidePane = mountSidePane(byId('side-pane'), send, () => composer.input?.focus(),
    (scope, row, blockIndex) => requestImage(row, blockIndex, scope), copyText, composerSubmissions)
  const timeline = mountTimeline({ rows, scroll: transcript }, copyText, send, requestImage, () => id)
  const renderNativeRequests = nativeRows.mountRequests(requests)

  function element(tag, text, className) {
    const node = document.createElement(tag)
    if (text) node.textContent = text
    if (className) node.className = className
    return node
  }

  function button(label, handler, kind = 'secondary') {
    const node = element('button', label, kind)
    node.type = 'button'
    node.onclick = handler
    return node
  }

  const drawSubagents = nativeRows.mountSubagents(byId('subagent-sheet'))
  window.addEventListener('message', ({ data: state }) => {
    if (state.type === 'sendSettled') {
      if (composerSubmissions.settle(state)) {
        if (state.sessionId === id) updateSend()
        renderSidePane.refreshSend(state.sessionId)
      }
      return
    }
    if (state.type === 'uploadResult') {
      fileIntake.receive(state)
      renderSidePane.receiveUpload(state)
      return
    }
    if (state.type === 'copyResult') {
      clipboardPending.get(state.requestId)?.(state.ok)
      clipboardPending.delete(state.requestId)
      return
    }
    if (state.type === 'imagePreview') {
      const pending = imageReads.get(state.requestId)
      if (pending) {
        imageReads.delete(state.requestId)
        pending.finish(pending.sessionId === state.sessionId && (state.sessionId === id || state.sessionId === current?.side?.id) &&
          /^data:image\/(png|jpeg|gif|webp);base64,/.test(state.src) ? state.src : undefined)
      }
      return
    }
    if (state.type === 'focusComposer' && state.id === id) {
      composer.input?.focus()
      return
    }
    if (state.type === 'picker') {
      if (state.id === id) picker.receive(state)
      else renderSidePane.receive(state)
      return
    }
    if (state.type !== 'state' || state.renderNumber <= (latestRender ?? 0)) return
    latestRender = state.renderNumber
    const changedChat = id !== state.id
    id = state.id
    if (state.id && state.id === current?.side?.id && !state.side) renderSidePane(undefined)
    current = state
    fileIntake.update(state)
    const connection = state.empty ? 'No structured chats on this host.' : state.connection
    byId('connection').textContent = [connection, state.destination && `Destination: ${state.destination}`, state.status].filter(Boolean).join(' · ')
    byId('notice').textContent = state.notice
    byId('pair').hidden = state.paired && state.connected
    byId('refresh').hidden = !state.paired
    byId('refresh').disabled = Boolean(state.writing)
    byId('refresh').textContent = state.connected ? 'Refresh' : 'Reconnect'
    renderDestination(state.chats, id)
    if (changedChat) {
      if (id) openNativeChatSubagent(id, null)
      timeline.reset()
    }
    const serverText = state.text ?? ''
    composer.render(id ?? '', serverText, !id, {
      canStop: state.canStop, canSideChat: state.canSideChat,
      canSendHead: state.canManageQueue && state.queue[0]?.actionable,
      chordSendsHead: state.queuePaused,
      hasAttachments: state.attachments.length > 0 || state.files.length > 0,
      history: projectPromptHistory(state.rows)
    })
    const draft = composer.input
    if (changedChat) {
      draft.value = serverText
      editVersion = state.editVersion ?? 0
    } else if (state.clearedVersion === editVersion && clearedVersion !== state.clearedVersion) {
      draft.value = serverText
    }
    if (!changedChat && state.rewindVersion === editVersion && rewindVersion !== state.rewindVersion) {
      draft.value = serverText
    }
    clearedVersion = state.clearedVersion
    rewindVersion = state.rewindVersion
    updateSend()
    byId('send').setAttribute('aria-label', state.writing ? 'Working…' : 'Send')
    byId('stop').hidden = !state.canStop
    byId('reviewChanges').hidden = !state.canReviewChanges
    byId('revealChat').hidden = !state.canRevealChat
    byId('sessionOptions').hidden = !state.canOptions
    byId('enqueue').hidden = !state.canQueue
    byId('enqueue').disabled = byId('send').disabled
    const queueKey = JSON.stringify([state.queue, state.queuePaused, state.canManageQueue])
    if (queueKey !== renderedQueue) {
      renderedQueue = queueKey
      byId('queue').replaceChildren(...state.queue.map(card => {
        const item = element('details', '', 'attachment')
        item.append(element('summary', card.state), element('pre', card.text))
        if (state.canManageQueue && card.actionable) {
          item.append(
            button('Send now', () => send('queueAction', { action: 'send', messageId: card.messageId })),
            button('Remove', () => send('queueAction', { action: 'remove', messageId: card.messageId }))
          )
        }
        return item
      }))
      if (state.queuePaused && state.canManageQueue && state.queue.length) {
        byId('queue').append(button('Resume queue', () => send('queueAction', { action: 'resume' })))
      }
    }
    byId('older').hidden = !state.hasOlder
    byId('older').disabled = Boolean(state.loading)
    const attachmentKey = JSON.stringify(state.attachments)
    if (renderedAttachments !== attachmentKey || changedChat) {
      renderedAttachments = attachmentKey
      attachments.replaceChildren(...state.attachments.map((item, index) => {
        const detail = element('details', '', 'attachment')
        detail.append(element('summary', `${item.path}:${item.first === item.last ? item.first : `${item.first}–${item.last}`} · ${item.language}`),
          element('pre', item.contextText), element('pre', item.text),
          button('Remove', () => send('remove', { index })))
        return detail
      }))
    }
    const requestKey = JSON.stringify([state.writable, state.requests])
    if (renderedRequests !== requestKey || changedChat) {
      renderedRequests = requestKey
      const session = id
      const shouldFocus = field.contains(document.activeElement)
      const returnFocus = state.requests.length === 0 && requests.contains(document.activeElement)
      byId('compose').hidden = state.requests.length > 0
      renderNativeRequests(state.requests, !state.writable, (row, response) => {
        if (id !== session || !current?.writable) return
        const { kind, ...fields } = response
        send('respond', { itemId: row.itemId, revision: row.revision, ...fields })
      }, () => { if (id === session && current?.canStop) send('stop') }, shouldFocus)
      if (returnFocus) composer.input?.focus()
    }
    renderSidePane(state.side)
    if (state.focusComposer && !byId('compose').hidden) composer.input?.focus()
    const { rows: nextRows, submissions = [], latestTurn } = state
    const { entries: roster } = subagentRoster(nextRows)
    const paneKey = id ?? ''
    drawSubagents({ paneKey, journal: { items: nextRows, submissions, latestTurn },
      prompts: current.requests, stopIds: current.childStopIds, writable: current.writable,
      stop: taskId => { if (id === paneKey) send('childStop', { taskId }) },
      cancelPrompt: current.canCancelChildPrompt ? (childId, row) => {
        if (id === paneKey) send('childPromptCancel', { childId, itemId: row.itemId, revision: row.revision })
      } : undefined,
      respond: (childId, row, response) => {
        if (id === paneKey) {
          const { kind, ...fields } = response
          send('respond', { childId, itemId: row.itemId, revision: row.revision, ...fields })
        }
      }
    })
    timeline.render(state)
    if (changedChat) transcript.scrollTop = transcript.scrollHeight
    const selected = state.chats.find(chat => chat.id === id)
    picker.update(state.connected && !selected?.unavailable ? id : null, state.agent)
  })

  byId('pair').onclick = () => send('pair')
  byId('refresh').onclick = () => send('refresh')
  byId('older').onclick = () => { timeline.keepPosition(); send('older') }
  byId('reviewChanges').onclick = () => send('reviewChanges')
  byId('revealChat').onclick = () => send('revealChat')
  byId('attachSelection').onclick = () => send('attachSelection')
  byId('sessionOptions').onclick = () => send('options')
  byId('stop').onclick = () => send('stop')
  function draftChanged() {
    const draft = composer.input
    if (!draft || !id) return
    updateSend()
    byId('enqueue').disabled = byId('send').disabled
    send('draft', { text: draft.value, editVersion: ++editVersion })
  }
  const picker = createComposerPicker(() => composer.input, field, byId('picker'), send, draftChanged)
  const composer = mountComposer(field, {
    change: () => { draftChanged(); picker.refresh() },
    selection: () => picker.refresh(),
    pickerKey: event => picker.key(event),
    stop: () => send('stop'),
    head: () => {
      const item = current?.canManageQueue && current.queue[0]
      if (!item?.actionable) return false
      send('queueAction', { action: 'send', messageId: item.messageId })
      return true
    },
    send: alternate => {
      if (alternate && current?.canQueue) submit(true)
      else if (!alternate || !current?.canStop) submit()
    }
  })
  function submit(queue = false) {
    if (!id || byId('send').disabled || byId('compose').hidden || !composerSubmissions.start(id, editVersion + 1)) return
    editVersion++
    updateSend()
    send('send', {
      text: composer.input.value, editVersion, queue,
      skillRefs: composer.input.pickedSkillRefs?.() ?? []
    })
  }
  byId('enqueue').onclick = () => submit(true)
  byId('compose').onsubmit = event => {
    event.preventDefault()
    submit()
  }
  send('ready')
})()
