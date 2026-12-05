const { projectTurns } = require('./turns')
const { mountNativeRows, isNativeDisplayRow, subagentRoster, openNativeChatSubagent } = require('./surface')

function mountTimeline({ rows, scroll: transcript }, copy, send, requestImage, getSession) {
  const displayed = new Map()
  const turnGroups = new Map()
  const nativeRows = mountNativeRows(copy, href => {
    const sessionId = getSession()
    if (href && sessionId) send('revealFile', { sessionId, href })
  })
  let keepScroll
  let following = true
  const nearEnd = () => transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 36
  function onScroll() { following = nearEnd() }
  transcript.addEventListener('scroll', onScroll)
  const observer = new ResizeObserver(() => {
    if (following && !keepScroll) transcript.scrollTop = transcript.scrollHeight
  })
  observer.observe(rows)

  function element(tag, text, className) {
    const node = document.createElement(tag)
    if (text) node.textContent = text
    if (className) node.className = className
    return node
  }

  function renderRow(row, rewind, fork, image, openSubagent, openForkSource) {
    const body = row.body
    const content = element('article')
    if (isNativeDisplayRow(row)) {
      content.className = 'portable-native-row' + (body.role === 'user' ? ' native-user-row' : '')
      content.nativeRow = nativeRows.mountRow(content)
      content.nativeRow.render(row, rewind, fork, image, openSubagent, openForkSource)
      return content
    }
    if (body.kind === 'turn') return undefined
    if (body.kind === 'status' && typeof body.text === 'string' && body.text.trim()) {
      content.append(element('p', body.text, body.failure ? 'message failure' : 'message'))
      return content
    }
    if (body.kind === 'approval' || body.kind === 'question') {
      content.append(element('strong', body.title || body.question))
      content.append(element('p', body.resolution?.state === 'pending' ? 'Awaiting response' : body.resolution?.state))
      return content
    }
    const details = element('details')
    details.append(element('summary', body.title || body.toolName || body.kind.replaceAll('-', ' ')))
    details.append(element('pre', typeof body.text === 'string' ? body.text : JSON.stringify(body, null, 2)))
    content.append(details)
    return content
  }

  function render(current, isCurrent) {
    let { rows: nextRows, submissions = [], latestTurn, id } = current
    const scroll = transcript.scrollTop
    const height = transcript.scrollHeight
    const follow = nearEnd()
    const keep = new Set()
    const { entries: roster } = subagentRoster(nextRows)
    const hasRequest = current.requests.some(prompt => !prompt.agentId || !roster.has(prompt.agentId))
    if (roster.size) nextRows = nextRows.filter(row => !roster.has(row.agentId))
    const { entries, settledTurns, liveTurnKey, diffs } = projectTurns(nextRows, submissions, latestTurn)
    const groups = new Map()
    const forkIds = new Set(current?.forkIds)
    let previousTurn
    let group
    for (const { row, turn, rewind: offersRewind } of entries) {
      if (!group || turn !== previousTurn || turn === undefined) {
        const key = turn === undefined ? 'row:' + row.itemId : 'turn:' + turn + ':' + row.itemId
        group = turnGroups.get(key)
        if (!group) {
          const section = element('section', '', turn === undefined ? 'journal-standalone' : 'journal-turn')
          if (turn !== undefined) section.dataset.nativeChatTurn = turn
          const content = element('div')
          const status = element('div')
          const summary = element('div')
          section.append(content, status, summary)
          group = { section, content, statusNode: status, status: nativeRows.mountTurnStatus(status),
            summary: nativeRows.mountTurnDiff(summary) }
          turnGroups.set(key, group)
        }
        group.position = group.content.firstChild
        groups.set(key, group)
        const timing = turn === undefined ? null : settledTurns.get(turn)
        const active = turn !== undefined && turn === liveTurnKey && latestTurn?.turn.state === 'running' && !hasRequest
        const signature = JSON.stringify([timing, active])
        if (group.signature !== signature) {
          group.status.render(timing, active)
          group.signature = signature
        }
        const diff = turn !== undefined && settledTurns.has(turn) ? diffs.get(turn) : undefined
        const diffSignature = JSON.stringify(diff)
        if (group.diffSignature !== diffSignature) {
          group.summary.render(diff)
          group.diffSignature = diffSignature
        }
        previousTurn = turn
      }
      keep.add(row.itemId)
      const session = id
      const canRewind = Boolean(current?.canRewind && offersRewind && row.body.kind === 'message' &&
        row.body.role === 'user' && row.body.blocks.length && row.body.blocks.every(block => block.type === 'text'))
      const rewind = canRewind ? itemId => {
        if (isCurrent(session)) send('rewind', { sessionId: session, itemId, revision: row.revision })
      } : undefined
      const fork = forkIds.has(row.itemId) ? {
        support: { kind: 'known', fork: current.forkMode }, pendingItemId: current.pendingFork,
        request: itemId => {
          if (isCurrent(session)) send('fork', { sessionId: session, itemId, revision: row.revision })
        }
      } : undefined
      const forkState = fork ? current.pendingFork ?? 'ready' : null
      const hasImage = Boolean(current?.canPreviewImage && row.body.kind === 'message' &&
        row.body.blocks.some(block => block.type === 'image-ref'))
      const image = hasImage ? index => isCurrent(session) ? requestImage(row, index, session) : Promise.resolve(undefined) : undefined
      const openSubagent = agentId => {
        if (isCurrent(session) && roster.has(agentId)) openNativeChatSubagent(session, agentId)
      }
      const sourceId = row.body.kind === 'status' ? row.body.forkedFrom?.sessionId : undefined
      const canOpenSource = Boolean(sourceId && current.forkSources.includes(sourceId))
      const openForkSource = canOpenSource ? source => {
        if (isCurrent(session) && source === sourceId) send('forkSource', { sessionId: session, sourceId })
      } : undefined
      let record = displayed.get(row.itemId)
      if (!record || record.revision !== row.revision || record.canRewind !== canRewind || record.forkState !== forkState || record.hasImage !== hasImage || record.canOpenSource !== canOpenSource ||
          (row.body.kind === 'message' &&
            (record.messageState !== row.body.state || record.blocks !== JSON.stringify(row.body.blocks)))) {
        let node = record?.node
        if (node?.nativeRow && isNativeDisplayRow(row)) {
          node.nativeRow.render(row, rewind, fork, image, openSubagent, openForkSource)
        } else {
          node = renderRow(row, rewind, fork, image, openSubagent, openForkSource)
          if (record?.node && record.node === group.position) group.position = group.position.nextSibling
          record?.node?.nativeRow?.unmount()
          record?.node?.remove()
        }
        record = { canRewind, forkState, hasImage, canOpenSource, revision: row.revision, node, blocks: JSON.stringify(row.body.blocks), messageState: row.body.state }
        displayed.set(row.itemId, record)
      }
      if (!record.node) continue
      if (record.node !== group.position) group.content.insertBefore(record.node, group.position)
      group.position = record.node.nextSibling
    }
    for (const [key, record] of displayed) {
      if (!keep.has(key)) {
        record.node?.nativeRow?.unmount()
        record.node?.remove()
        displayed.delete(key)
      }
    }
    for (const [key, stale] of turnGroups) {
      if (!groups.has(key)) {
        stale.status.unmount()
        stale.summary.unmount()
        stale.section.remove()
        turnGroups.delete(key)
      }
    }
    let position = rows.firstChild
    for (const next of groups.values()) {
      if (next.section !== position) rows.insertBefore(next.section, position)
      position = next.section.nextSibling
    }
    if (keepScroll && height !== transcript.scrollHeight) {
      transcript.scrollTop = scroll + transcript.scrollHeight - height
      keepScroll = false
    } else if (follow) {
      transcript.scrollTop = transcript.scrollHeight
    }
  }

  function reset() {
    for (const record of displayed.values()) record.node?.nativeRow?.unmount()
    for (const group of turnGroups.values()) { group.status.unmount(); group.summary.unmount() }
    displayed.clear()
    turnGroups.clear()
    rows.replaceChildren()
    keepScroll = false
    following = true
  }

  return {
    render: state => render(state, session => session === getSession()),
    keepPosition: () => { keepScroll = true },
    reset,
    unmount() {
      transcript.removeEventListener('scroll', onScroll)
      observer.disconnect()
      reset()
    }
  }
}

module.exports = { mountTimeline }
