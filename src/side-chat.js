const { Journal } = require('./conversation')

function canCreateSideWithQuestion(host) {
  return host.features.includes('agentSession.create.message.v1') &&
    (!host.cli || host.cli.rowActions.includes('forkWithQuestion'))
}

function readSideFence(transport, sessionId, current, timeout = 8000) {
  const journal = new Journal(sessionId)
  return new Promise(resolve => {
    let unsubscribe
    let finished = false
    const finish = value => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      unsubscribe?.()
      resolve(value)
    }
    const timer = setTimeout(() => finish(undefined), timeout)
    try {
      unsubscribe = transport.stream('agentSession.subscribe', { sessionId }, event => {
        if (!current() || !['snapshot', 'reset', 'batch'].includes(event.type) || event.sessionId !== sessionId) {
          return finish(undefined)
        }
        try {
          journal.apply(event)
          if (journal.ready && Number.isSafeInteger(journal.fence)) finish(journal.fence)
        } catch {
          finish(undefined)
        }
      }, () => finish(undefined))
      if (finished) unsubscribe?.()
    } catch {
      finish(undefined)
    }
  })
}

module.exports = { canCreateSideWithQuestion, readSideFence }
