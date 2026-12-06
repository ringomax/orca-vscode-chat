const { readChatStatus } = require('./chat-status')
const { admitDraftSend, applyDraftEdit } = require('./draft')
const { isRecord } = require('./rpc')
const { ComposerUploads, ticketPattern, countLimit, batchLimit, uploadedBlocks } = require('./compose-upload')
const { formatNativeChatFileReference } = require('../vendor/native-chat/src/shared/native-chat/input/composer/agent-image-paste')
const { canCreateSideWithQuestion, readSideFence } = require('./side-chat')
const { childStopIds } = require('./child-stop')
const { rasterPreview } = require('./attachment')
const { isCommittedAgentSessionAttachmentPath } = require('../vendor/native-chat/src/shared/agent-session/agent-session-attachments')
const { randomUUID } = require('node:crypto')
const { forkRows, needsOriginalFork } = require('./fork')
const { nativeChatForkSupport } = require('../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-fork-offer')
const { isRootAgentJournalItem } = require('../vendor/native-chat/src/shared/agent-session/journal/agent-session-journal-producer')
const { projectStructuredItemToNativeChat, projectStructuredItemsToNativeChat } = require('../vendor/native-chat/src/shared/agent-session/view/structured-agent-session-projection')
const { nativeChatTurnMembership } = require('../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-turn-membership')
const { buildEditSummaries } = require('../vendor/native-chat/src/shared/native-chat/tools/native-chat-edit-cards')
const { nativeChatRowOffersRewind } = require('../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-rewind-eligibility')
const { realpath, stat } = require('node:fs/promises')
const { isAbsolute, relative, resolve, sep } = require('node:path')
const { routeNativeChatHref } = require('../vendor/native-chat/src/shared/native-chat/file-access/native-chat-href-routing')
const { botMentionTokens, botMentionOffersChat } = require('../vendor/native-chat/src/shared/bots/bot-mention-context')
const vscode = require('vscode')
const { hostname } = require('node:os')
const { sourceContext } = require('./source-context')
const { CliChatHost } = require('./cli-chat-host')
const { localHost, chatKey, chatAddress, PairedChatHost } = require('./chat-host')
const { randomBytes } = require('node:crypto')
const { Transport, capabilities } = require('./transport')
const { parseOffer, validateOffer, OrcaError } = require('./pairing')
const { Journal, capture, envelope, sendBody, sourceDescription } = require('./conversation')

// Keep the existing SecretStorage key so older direct Mobile pairings survive an update.
const credentialKey = 'orca.mobilePairing'
const selectedKey = 'orca.selectedConversation'
const queueCapability = 'agent-session.queued-messages.v2'
const temporaryHostErrors = new Set(['disconnected', 'connect_timeout', 'response_timeout',
  'chat_bridge_host_unavailable', 'chat_bridge_host_changed', 'runtime_unreachable',
  'runtime_manually_disconnected', 'runtime_replaced'])
const permanent = new Set([
  'unauthorized', 'device_revoked', 'invalid_protocol', 'bad_auth', 'unsupported_protocol',
  'method_not_found', 'permission_denied', 'forbidden', 'structured_agent_session_unsupported'
])
const descriptions = {
  unauthorized: 'Pairing was refused. Create a fresh access link or pairing code in Orca.',
  device_revoked: 'This pairing was revoked. Create a fresh access link or pairing code in Orca.',
  invalid_protocol: 'This Orca host returned an unsupported protocol response.',
  unsupported_protocol: 'This host does not advertise compatible structured Orca Chat RPC.',
  bad_auth: 'This host refused encrypted authentication. Check the Orca build and pairing code.',
  permission_denied: 'This device lacks permission to access Orca Chat on the host.',
  forbidden: 'This device lacks permission to access Orca Chat on the host.',
  relay_unsupported: 'Use a This computer access link or a LAN mobile pairing code.',
  invalid_pairing_code: 'Paste an Orca access link or direct mobile pairing code.',
  runtime_link_requires_loopback: 'Use the This computer access link for the Orca app on this Mac.',
  structured_agent_session_unsupported: 'This Orca runtime could not open its structured chat host.',
  method_not_found: 'This host does not provide the required Orca Chat methods.'
}

function supportsRowAction(host, action, capability) {
  return Boolean(host?.available && host.features?.includes(capability) &&
    (host.key === localHost || host.cli?.rowActions?.includes(action)))
}

function clientOrigin(host) {
  return supportsRowAction(host, 'originatingClient', 'agent-session.originating-client.v1')
    ? { originatingClient: 'vscode' } : {}
}

function describe(error) {
  if (!error?.code) return 'Orca Chat could not complete the operation.'
  return descriptions[error.code] ?? `Orca returned ${error.code.replaceAll('_', ' ')}.`
}

function supportsChat(id) {
  return typeof id === 'string' && id.length > 0 && !id.startsWith('bot-group-')
}

class ChatView {
  constructor(context) {
    this.context = context
    this.hosts = new Map()
    this.catalogMessage = ''
    this.drafts = new Map()
    this.uploads = new Map()
    this.retryDelay = 1000
    this.connectionText = 'Pair an Orca Host to open its chats.'
    this.renderNumber = 0
  }

  resolveWebviewView(view) {
    this.view = view
    this.viewReady = false
    const { webview } = view
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media')
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist')
    webview.options = { enableScripts: true, localResourceRoots: [media, dist] }
    const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'chat.js'))
    const nativeStyles = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'chat.css'))
    const utilities = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'native-utilities.css'))
    const nonce = randomBytes(24).toString('base64')
    const uri = (file) => webview.asWebviewUri(vscode.Uri.joinPath(media, file))
    webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="${nativeStyles}"><link rel="stylesheet" href="${utilities}"><link rel="stylesheet" href="${uri('chat.css')}"><link rel="stylesheet" href="${uri('native-chat-appearance.css')}"><title>Orca Chat</title></head>
      <body class="native-chat-appearance" data-native-chat-root><div id="chat-panes"><section id="source-pane"><div id="source-content"><header>
        <div class="toolbar"><div class="destination-picker"><input id="chats" type="text" role="combobox" aria-label="Orca conversation" placeholder="Search conversations" aria-controls="destination-list" aria-autocomplete="list" aria-expanded="false" autocomplete="off"><div id="destination-list" role="listbox" aria-label="Conversations" hidden></div></div>
        <button id="pair" class="secondary">Pair Host</button><button id="refresh" class="secondary" hidden>Reconnect</button><button id="reviewChanges" class="secondary" hidden>Review changes</button><button id="revealChat" class="secondary" hidden>Open in Orca</button><button id="sessionOptions" class="secondary" hidden>Options</button></div>
        <p id="connection" role="status"></p><p id="notice" aria-live="polite"></p>
      </header><main id="transcript">
        <button id="older" class="secondary" hidden>Load earlier messages</button><div id="native-transcript"></div>
      </main><footer>
        <div id="requests"></div><div id="queue" aria-label="Queued messages"></div><div id="attachments"></div>
        <form id="compose"><div id="picker"></div><div class="native-chat-composer-card portable-composer-card"><div id="file-intake"></div><div id="draft"></div>
        <div class="portable-composer-toolbar"><div class="composer-leading"><div class="composer-attach" id="native-attach" hidden></div><div id="editor-selection"></div></div>
        <div id="native-actions" class="composer-trailing"></div></div></div></form>
      </footer></div><div id="subagent-sheet"></div></section><section id="side-pane" aria-label="Side chat" hidden></section></div><script nonce="${nonce}" src="${script}"></script></body></html>`
    const listener = webview.onDidReceiveMessage(async message => {
      if (this.view !== view) return
      try {
        await this.onMessage(message)
      } catch {
        if (this.view === view) {
          this.notice = 'Orca Chat could not complete the operation.'
          this.render()
        }
      } finally {
        if (this.view === view && message?.type === 'send' &&
            typeof message.sessionId === 'string' && Number.isSafeInteger(message.editVersion)) {
          void webview.postMessage({ type: 'sendSettled', sessionId: message.sessionId, editVersion: message.editVersion })
        }
      }
    })
    view.onDidDispose(() => {
      listener.dispose()
      if (this.view === view) {
        this.view = undefined
        this.sweepUploads()
      }
    })
    this.render()
  }

  hasJournal(journal) {
    return Boolean(journal && (this.journal === journal || (this.side?.source === this.journal && this.side?.journal === journal)))
  }

  setNotice(journal, notice) {
    if (!this.hasJournal(journal)) return
    if (this.side?.journal === journal) this.side.notice = notice
    else this.notice = notice
  }

  get draft() {
    if (!this.journal) return undefined
    const id = chatKey(this.journal.host, this.journal.sessionId)
    if (!this.drafts.has(id)) this.drafts.set(id, { text: '', attachments: [], editVersion: 0 })
    return this.drafts.get(id)
  }

  async restore() {
    try {
      const saved = await this.context.secrets.get(credentialKey)
      if (!saved || this.disposed) return
      this.offer = validateOffer(JSON.parse(saved))
      const selection = this.context.globalState.get(selectedKey)
      if (selection?.host === this.offer.publicKeyB64 && supportsChat(selection.id)) {
        this.journal = new Journal(selection.id)
        this.journal.host = typeof selection.route === 'string' ? selection.route : localHost
      }
      await this.connect()
    } catch {
      this.connectionText = 'The saved pairing could not be opened. Pair the host again.'
      this.render()
    }
  }

  async pair() {
    const raw = await vscode.window.showInputBox({
      title: 'Pair an Orca Host', prompt: 'Paste a This computer access link or a direct mobile pairing code',
      password: true, ignoreFocusOut: true
    })
    if (!raw) return
    let probe
    try {
      let offer = parseOffer(raw)
      probe = new Transport(offer, () => {})
      await probe.open()
      const status = await this.checkHost(probe)
      if (offer.scope === 'runtime' && status.capabilities.includes('pairing.ticket-exchange.v1')) {
        const deviceToken = randomBytes(24).toString('hex')
        const exchanged = await probe.call('pairing.exchangeTicket', { deviceToken })
          .then(() => true, () => false)
        if (exchanged) {
          probe.end('disconnected', true)
          offer = { ...offer, deviceToken }
          probe = new Transport(offer, () => {})
          await probe.open()
          await this.checkHost(probe)
        }
      }
      await this.context.secrets.store(credentialKey, JSON.stringify(offer))
      if (this.offer?.publicKeyB64 !== offer.publicKeyB64) this.clearHostState()
      this.offer = offer
      if (!this.journal) await this.context.globalState.update(selectedKey, undefined)
      await this.connect()
    } catch (error) {
      void vscode.window.showErrorMessage(describe(error))
    } finally {
      probe?.end('disconnected', true)
    }
  }

  async checkHost(transport) {
    const status = await transport.call('status.get', {})
    if (status?.deviceScope !== transport.offer.scope) throw new OrcaError('permission_denied')
    if (status.runtimeProtocolVersion !== 3 || status.minCompatibleRuntimeClientVersion > 3 ||
        !Array.isArray(status.capabilities) || !status.capabilities.includes('agent-session.structured.v1')) {
      throw new OrcaError('unsupported_protocol')
    }
    return status
  }

  clearHostState() {
    this.closeTransport()
    this.closeSide()
    this.journal = undefined
    this.drafts.clear()
    this.hosts.clear()
    this.catalogMessage = ''
    this.notice = ''
  }

  async forget() {
    this.clearHostState()
    this.offer = undefined
    this.connectionText = 'Pair an Orca Host to open its chats.'
    await Promise.all([
      this.context.secrets.delete(credentialKey),
      this.context.globalState.update(selectedKey, undefined)
    ])
    this.render()
  }

  closeTransport() {
    clearTimeout(this.retry)
    this.transport?.end('disconnected', true)
    this.transport = undefined
    this.connected = false
    this.catalogReady = false
    for (const host of this.hosts.values()) {
      clearTimeout(host.retry)
      host.available = false
      host.transport?.close?.()
    }
    if (this.journal) this.journal.ready = false
  }

  lost(transport, error) {
    if (this.transport !== transport || this.disposed) return
    this.closeTransport()
    const blocked = permanent.has(error.code)
    this.connectionText = blocked ? describe(error) : 'Disconnected from Orca. Reconnecting…'
    this.render()
    if (!blocked) {
      this.retry = setTimeout(() => void this.connect(), this.retryDelay)
      this.retryDelay = Math.min(15000, this.retryDelay * 2)
    }
  }

  async connect() {
    if (!this.offer || this.disposed) return
    this.closeTransport()
    this.connectionText = 'Connecting to Orca…'
    this.render()
    const transport = new Transport(this.offer, error => this.lost(transport, error))
    this.transport = transport
    try {
      await transport.open()
      const status = await this.checkHost(transport)
      // Orca 1.4.284 accepts capability updates only on mobile devices. Runtime links
      // declare capabilities in the authenticated v2 handshake.
      if (transport.offer.scope === 'mobile') {
        await transport.call('runtime.clientCapabilities.update', { clientCapabilities: capabilities })
      }
      if (this.transport !== transport) return
      this.connected = true
      const localLabel = status.machineName || 'This Mac'
      this.connectionText = `${localLabel} · ${status.appVersion || 'Orca'}`
      this.catalogMessage = ''
      this.hosts.clear()
      this.registerHost(transport, localHost, localLabel + ' (local)', transport, status.capabilities, status.runtimeId)
      void this.discoverHosts(transport)
      this.render()
    } catch (error) {
      this.lost(transport, error)
    }
  }

  registerHost(parent, key, label, transport, features, runtimeId) {
    const host = {
      key, label, transport, parent, available: true, features, runtimeId,
      statuses: new Map(), tabs: new Map(), botHomeNames: new Map()
    }
    this.hosts.set(key, host)
    void this.refreshTabs(host)
    void this.refreshBotNames(host)
    this.subscribeStatus(host)
    if (this.journal?.host === key) this.subscribe()
    if (this.side?.journal.host === key) this.watchSide()
  }

  async discoverHosts(parent) {
    const cli = vscode.workspace.getConfiguration('orcaChat').inspect('namedEnvironment')?.globalValue
    if (cli && typeof cli === 'object' && cli.enabled === true) {
      return this.discoverCliHost(parent, cli)
    }
    if (parent.offer.scope !== 'runtime') return
    try {
      const catalog = await parent.call('orcaChatBridge.list', null)
      if (this.transport !== parent) return
      if (catalog?.version !== 1 || !Array.isArray(catalog.hosts)) {
        throw new OrcaError('invalid_protocol')
      }
      const seen = new Set()
      for (const row of catalog.hosts.slice(0, 32)) {
        if (typeof row?.key !== 'string' || !row.key || row.key.length >= 1024 ||
            typeof row?.label !== 'string' || row.key === localHost || seen.has(row.key)) continue
        seen.add(row.key)
        void this.openRemoteHost(parent, row)
      }
    } catch (error) {
      if (this.transport !== parent) return
      this.catalogMessage = ['method_not_found', 'chat_bridge_not_authorized'].includes(error.code)
        ? 'Only this Mac is available over this pairing.'
        : describe(error)
      this.render()
    }
  }

  async discoverCliHost(parent, config, previous) {
    try {
      const discovery = new CliChatHost(config)
      const { binding, status, rowActions } = await discovery.call('status.get', null)
      if (this.transport !== parent) return
      if (typeof binding !== 'string' || !binding || binding.length >= 980 ||
          status?.runtimeProtocolVersion !== 3 || !status.capabilities?.includes('agent-session.structured.v1')) {
        throw new OrcaError('unsupported_protocol')
      }
      const key = 'cli:' + binding
      const remote = new CliChatHost(config, binding)
      this.registerHost(parent, key, config.environment + ' (CLI)', remote, status.capabilities, status.runtimeId)
      this.hosts.get(key).cli = { config, binding, rowActions: Array.isArray(rowActions) ? rowActions : [] }
    } catch (error) {
      if (this.transport === parent) {
        this.catalogMessage = describe(error)
        if (previous && temporaryHostErrors.has(error.code)) this.retryRemoteHost(previous)
      }
    }
    this.render()
  }

  async openRemoteHost(parent, row) {
    const remote = new PairedChatHost(parent, row.key)
    try {
      const status = await remote.call('status.get', {})
      if (this.transport !== parent) return
      if (status?.runtimeProtocolVersion !== 3 ||
          !Array.isArray(status.capabilities) || !status.capabilities.includes('agent-session.structured.v1')) {
        throw new OrcaError('unsupported_protocol')
      }
      this.registerHost(parent, row.key, row.label, remote, status.capabilities, status.runtimeId)
    } catch {
      if (this.transport === parent) {
        const host = { key: row.key, label: row.label, parent, available: false }
        this.hosts.set(row.key, host)
        this.retryRemoteHost(host)
      }
    }
    this.render()
  }

  retryRemoteHost(host) {
    if (host.retry || !this.currentHost(host)) return
    host.retry = setTimeout(() => {
      host.retry = undefined
      if (!this.currentHost(host)) return
      if (host.cli) {
        host.transport.close()
        void this.discoverCliHost(host.parent, host.cli.config, host)
      } else {
        void this.openRemoteHost(host.parent, host)
      }
    }, 8000)
  }

  currentHost(host) {
    return Boolean(host && this.transport === host.parent && this.hosts.get(host.key) === host)
  }

  hostUnavailable(host, error) {
    if (!this.currentHost(host)) return
    if (host.key === localHost && error.code === 'disconnected') {
      return this.lost(host.parent, error)
    }
    if (host.key !== localHost) {
      host.available = false
      if (this.journal?.host === host.key) {
        this.journal.ready = false
        this.unsubscribe?.()
      }
      host.cancelStatus?.()
      host.transport?.close?.()
      if (temporaryHostErrors.has(error.code)) this.retryRemoteHost(host)
    }
    host.statusUnavailable = true
    if (this.journal?.host === host.key) this.notice = describe(error)
    this.render()
  }

  subscribeStatus(host) {
    host.statusUnavailable = false
    host.cancelStatus?.()
    host.cancelStatus = host.transport.stream('agentSession.subscribeStatus', null, frame => {
      if (!this.currentHost(host) || !host.available) return
      let event
      try {
        event = readChatStatus(frame)
      } catch (error) {
        host.cancelStatus?.()
        return this.hostUnavailable(host, error)
      }
      if (!event) return
      if (event.type === 'end') return this.hostUnavailable(host, new OrcaError('disconnected'))
      if (event.type === 'snapshot') {
        host.statuses = new Map(event.sessions.map(row => [row.sessionId, row]))
        this.catalogReady = true
        if (host.key === localHost) this.retryDelay = 1000
      } else if (event.type === 'status') {
        host.removed?.delete(event.session.sessionId)
        host.statuses.set(event.session.sessionId, event.session)
      } else if (event.type === 'removed') {
        for (const id of event.sessionIds) {
          (host.removed ??= new Set()).add(id)
          host.statuses.delete(id)
          host.tabs.delete(id)
          if (this.journal?.host === host.key && this.journal.sessionId === id) {
            this.unsubscribe?.()
            this.journal.ready = false
            this.notice = 'This conversation was removed from its Orca host.'
          }
          if (this.side?.journal.host === host.key && this.side.journal.sessionId === id) this.closeSide()
        }
      }
      this.render()
    }, error => this.hostUnavailable(host, error))
  }

  async refreshTabs(host) {
    try {
      const inventory = await host.transport.call('session.tabs.listAll', null)
      if (!this.currentHost(host) || !Array.isArray(inventory?.snapshots)) return
      host.tabs = new Map(inventory.snapshots.flatMap(snapshot =>
        snapshot.tabs.filter(tab => tab.type === 'agent-session').map(tab => [
          tab.sessionId, { ...tab, workspaceId: snapshot.worktree }
        ])))
    } catch {
      // The status feed still supplies existing journal-backed sessions.
    }
    if (this.currentHost(host)) {
      this.catalogReady = true
      this.render()
    }
  }

  async refreshBotNames(host) {
    try {
      const result = await host.transport.call('bots.list', null)
      if (!this.currentHost(host) || !Array.isArray(result?.bots)) return
      host.mentionBots = result.bots.filter(bot => typeof bot.name === 'string' && bot.name.length <= 120 &&
        typeof bot.id === 'string' && /^[a-zA-Z0-9_.-]{1,160}$/.test(bot.id) && !bot.paused)
        .slice(0, 80).map(({ id, name }) => ({ id, name }))
      host.botHomeNames = new Map(result.bots
        .filter(bot => typeof bot.chatSessionId === 'string' && typeof bot.name === 'string')
        .map(bot => [bot.chatSessionId, bot.name]))
      this.render()
    } catch {
      // Workspace chat discovery also works on hosts where Bots is unavailable.
    }
  }

  select(key) {
    const address = chatAddress(key)
    if (!address || !supportsChat(address.sessionId)) return
    const { host: route, sessionId } = address
    const host = this.hosts.get(route)
    if (!host?.available || (!host.statuses.has(sessionId) && !host.tabs.has(sessionId))) return
    const previous = this.journal
    if (previous?.host === route && previous.sessionId === sessionId) return
    this.unsubscribe?.()
    if (previous?.host === localHost && this.connected) {
      void this.transport.call('agentSession.unsubscribe', { sessionId: previous.sessionId }).catch(() => {})
    }
    this.closeSide()
    this.selectedLabel = undefined
    this.journal = new Journal(sessionId)
    this.journal.host = route
    this.notice = ''
    void this.context.globalState.update(selectedKey, {
      id: sessionId, host: this.offer.publicKeyB64, route
    })
    if (this.connected) this.subscribe()
    this.render()
  }

  subscribe() {
    const { journal } = this
    const host = this.hosts.get(journal.host)
    if (!host?.available) return
    const { transport } = host
    const sessionId = journal.sessionId
    journal.ready = false
    journal.currentRequests = undefined
    journal.requestVersion = undefined
    this.unsubscribe = transport.stream('agentSession.subscribe', {
      sessionId, ...(journal.cursor ? { cursor: journal.cursor } : {})
    }, event => {
      if (!this.currentHost(host) || !host.available || this.journal !== journal) return
      const invalidate = code => {
        journal.ready = false
        this.unsubscribe?.()
        this.hostUnavailable(host, new OrcaError(code))
      }
      if (event?.type === 'end') return invalidate('disconnected')
      if (!isRecord(event) || !['snapshot', 'reset', 'batch'].includes(event.type) || event.sessionId !== sessionId) {
        return invalidate('invalid_protocol')
      }
      try {
        journal.apply(event)
      } catch {
        return invalidate('invalid_protocol')
      }
      if (host.key === localHost && host.statusUnavailable && journal.ready) this.subscribeStatus(host)
      if (event.currentRequests?.version && journal.requestVersion !== event.currentRequests.version) {
        journal.requestVersion = event.currentRequests.version
        journal.currentRequests = undefined
        void this.readRequests(journal, host, event.currentRequests)
      }
      this.render()
    }, error => {
      if (!this.currentHost(host) || this.journal !== journal) return
      if (host.key !== localHost && temporaryHostErrors.has(error.code)) {
        return this.hostUnavailable(host, error)
      }
      journal.ready = false
      this.notice = describe(error)
      this.render()
    })
  }

  async readRequests(journal, host, marker) {
    const { transport } = host
    const current = () => (this.journal === journal || this.side?.journal === journal) && this.currentHost(host) && host.available &&
      journal.requestVersion === marker.version
    try {
      let cursor = 0
      let text = ''
      while (current()) {
        const result = await transport.call('agentSession.currentRequests', {
          sessionId: journal.sessionId, version: marker.version, cursor
        })
        if (!current()) return
        if (result.marker?.version !== marker.version || result.restart ||
            typeof result.json !== 'string') throw new OrcaError('request_changed')
        text += result.json
        if (text.length > 8 * 1024 * 1024) throw new OrcaError('invalid_protocol')
        if (result.nextCursor === null) {
          const items = JSON.parse(text)
          if (!Array.isArray(items)) throw new OrcaError('invalid_protocol')
          journal.currentRequests = items
          this.render()
          return
        }
        if (!Number.isSafeInteger(result.nextCursor) || result.nextCursor <= cursor) throw new OrcaError('invalid_protocol')
        cursor = result.nextCursor
      }
    } catch {
      if (current()) {
        this.notice = 'Approval or question state could not be refreshed. Check Orca Desktop.'
        this.render()
      }
    }
  }

  async older(journal = this.journal) {
    const host = this.hosts.get(journal?.host)
    const cursor = journal?.olderCursor
    if (!host?.available || !cursor || !journal.ready || journal.loading) return
    try {
      journal.loading = true
      this.render()
      const result = await host.transport.call('agentSession.history', {
        sessionId: journal.sessionId, direction: 'before', cursor, limit: 40
      })
      if (!this.hasJournal(journal) || !this.currentHost(host) || journal.olderCursor !== cursor) return
      if (!result.ok || result.page.epoch !== journal.cursor.epoch) throw new OrcaError('history_changed')
      journal.mergeHistory(result.page.items, result.page.submissions)
      journal.hasOlder = result.page.hasOlder
      journal.olderCursor = result.page.window.oldest
    } catch (error) {
      if (this.hasJournal(journal)) this.notice = describe(error)
    } finally {
      journal.loading = false
      this.render()
    }
  }

  async attach(resource, destination = this.journal) {
    const active = vscode.window.activeTextEditor
    const initialJournal = this.journal
    const scopedDraft = this.side?.journal === destination && destination ? this.side.draft : undefined
    const targetHost = this.offer
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
    const diff = input instanceof vscode.TabInputTextDiff ? input : undefined
    const builtinGit = vscode.extensions.getExtension('vscode.git')
    let git
    try {
      git = builtinGit?.isActive ? builtinGit.exports.getAPI(1) : undefined
    } catch {
      // The checkout context is optional when the built-in Git extension is unavailable.
    }
    const editors = [...new Set([active, ...vscode.window.visibleTextEditors].filter(Boolean))]
    const selected = editor => editor.selections.some(selection => !selection.isEmpty)
    const snapshot = editor => capture(editor, sourceContext({
      document: editor.document, diff, git, workspace: vscode.workspace,
      remoteName: vscode.env.remoteName, hostname: hostname()
    }))
    let items
    if (resource instanceof vscode.Uri) {
      const editor = editors.find(item => item.document.uri.toString() === resource.toString())
      if (editor && selected(editor)) items = snapshot(editor)
    } else if (diff) {
      // A diff tab can keep a selected range on the other side after focus changes.
      // The command palette has no resource argument to identify the side the user meant.
      const sides = editors.filter(editor => selected(editor) &&
        [diff.original, diff.modified].some(uri => uri.toString() === editor.document.uri.toString()))
        .map(editor => {
          const before = editor.document.uri.toString() === diff.original.toString()
          const ranges = snapshot(editor)
          return { label: before ? 'Before' : 'After', description: ranges[0]?.path, ranges }
        })
      if (sides.length) {
        const confirmed = await vscode.window.showQuickPick(sides, {
          title: 'Confirm the review side to attach', placeHolder: 'Choose the side with the text you selected'
        })
        items = confirmed?.ranges
      }
    } else if (active && selected(active)) {
      items = snapshot(active)
    }
    if (this.offer !== targetHost || this.journal !== initialJournal || (destination && !this.hasJournal(destination))) return
    if (!items?.length) {
      void vscode.window.showInformationMessage('Select text in a review editor that exposes its selection to extensions.')
      return
    }
    if (!this.draft) {
      const chats = this.chatChoices().filter(chat => !chat.unavailable)
      if (!chats.length) {
        void vscode.window.showInformationMessage('Pair an Orca host with an existing structured chat before attaching editor text.')
        await vscode.commands.executeCommand('orca.chat.focus')
        return
      }
      const target = await vscode.window.showQuickPick(chats.map(chat => ({
        ...chat, description: chat.agent
      })), { title: 'Attach selection to an Orca conversation' })
      if (!target || this.offer !== targetHost || this.journal !== initialJournal) return
      this.select(target.id)
      if (!this.journal || chatKey(this.journal.host, this.journal.sessionId) !== target.id) return
    }
    const target = scopedDraft ? destination : this.journal
    const targetDraft = scopedDraft ?? this.draft
    targetDraft.attachments.push(...items)
    this.render()
    await vscode.commands.executeCommand('orca.chat.focus')
    if (!this.hasJournal(target)) return
    this.attachmentFocus = target
    this.render()
  }

  async mutate(method, fields, fingerprint = method, journal = this.journal) {
    const host = this.hosts.get(journal?.host)
    if (!this.hasJournal(journal) || !this.connected || !host?.available || !journal?.ready || !Number.isSafeInteger(journal.fence) || journal.writing) return
    journal.writing = true
    this.setNotice(journal, '')
    this.render()
    try {
      const result = await host.transport.call(method, {
        envelope: envelope(fingerprint, journal.sessionId, journal.fence, fields), ...fields
      })
      if (result?.ok === true) {
        if (method === 'agentSession.conversationCommand' && result.value?.state !== 'completed') {
          this.setNotice(journal, 'The command result is unconfirmed. Check Orca before retrying.')
          return false
        }
        const dispatch = result.value?.submission?.dispatchState
        if (method === 'agentSession.send' && ['pending', 'unknown', 'rejected'].includes(dispatch)) {
          this.setNotice(journal, dispatch === 'rejected'
            ? 'The provider rejected this send. Review the draft before trying again.'
            : 'Orca recorded the send. Check the conversation for delivery status before sending again.')
          return dispatch === 'pending'
        }
        return true
      }
      this.setNotice(journal, describe(new OrcaError(result?.refusal?.code)))
      return false
    } catch (error) {
      if (['method_not_found', 'forbidden'].includes(error.code) && method.startsWith('agentSession.queuedMessage')) {
        host.queueActionsUnavailable = true
      }
      if (this.hasJournal(journal)) {
        this.setNotice(journal, ['disconnected', 'response_timeout', 'invalid_protocol'].includes(error.code)
          ? method === 'agentSession.rewind'
            ? 'Rewind outcome unconfirmed. Check the conversation before trying again.'
            : 'Delivery unconfirmed. Check the conversation before sending again.'
          : describe(error))
      }
      return false
    } finally {
      journal.writing = false
      this.render()
    }
  }

  recordedDiff(journal, host) {
    if (!journal?.ready || !supportsRowAction(host, 'reviewChanges', 'agent-session.recorded-diff-review.v1')) return
    const workspaceId = this.sessionLocation(journal, host)?.workspaceId
    if (!workspaceId || typeof host.runtimeId !== 'string' || !host.runtimeId) return
    let latest
    for (const item of journal.items.values()) {
      if (latest && item.sequence <= latest.sequence) continue
      const message = projectStructuredItemToNativeChat(item)
      if (message && buildEditSummaries(message.blocks).size) latest = item
    }
    return latest && { runtimeId: host.runtimeId, workspaceId, itemId: latest.itemId, revision: latest.revision }
  }

  async reviewChanges(journal) {
    const host = this.hosts.get(journal.host)
    const recordedDiff = this.recordedDiff(journal, host)
    if (!recordedDiff || journal.revealing) return
    journal.revealing = true
    try {
      const result = await host.transport.call('agentSession.reveal', {
        sessionId: journal.sessionId, recordedDiff
      })
      if (!result?.ok || result.sessionId !== journal.sessionId ||
          result.runtimeId !== recordedDiff.runtimeId || result.workspaceId !== recordedDiff.workspaceId || result.itemId !== recordedDiff.itemId ||
          result.revision !== recordedDiff.revision) {
        if (this.hasJournal(journal)) this.notice = 'Orca could not open these recorded changes.'
      }
    } catch (error) {
      if (this.hasJournal(journal)) this.notice = describe(error)
    } finally {
      journal.revealing = false
      this.render()
    }
  }

  async revealConversation(journal) {
    const host = this.hosts.get(journal.host)
    if (!supportsRowAction(host, 'reveal', 'agent-session.structured.reveal.v1')) return
    if (journal.revealing) return
    journal.revealing = true
    try {
      const result = await host.transport.call('agentSession.reveal', { sessionId: journal.sessionId })
      if (this.hasJournal(journal) && (!result?.ok || result.sessionId !== journal.sessionId)) {
        this.notice = 'Orca could not confirm that this conversation was opened.'
      }
    } catch (error) {
      if (this.hasJournal(journal)) this.notice = describe(error)
    } finally {
      journal.revealing = false
      this.render()
    }
  }

  async previewImage(journal, message) {
    const host = this.hosts.get(journal.host)
    const row = journal.items.get(message.itemId)
    const block = row?.body.kind === 'message' && row.body.blocks[message.blockIndex]
    const selected = () => this.hasJournal(journal) || this.side?.journal === journal
    const current = () => {
      const latest = journal.items.get(message.itemId)
      return selected() && this.currentHost(host) && host.available && latest?.revision === message.revision &&
        latest.body.kind === 'message' && latest.body.blocks[message.blockIndex]?.type === 'image-ref' &&
        latest.body.blocks[message.blockIndex].path === block.path
    }
    let src
    try {
      if (row?.revision === message.revision && block?.type === 'image-ref' && typeof block.path === 'string' &&
          block.path.length <= 4096 && isCommittedAgentSessionAttachmentPath(block.path) &&
          supportsRowAction(host, 'image', 'agent-session.attachments.v1')) {
        const result = await host.transport.call('agentSessionAttachment.read', host.cli ? {
          sessionId: journal.sessionId, itemId: row.itemId, revision: row.revision, blockIndex: message.blockIndex
        } : { path: block.path })
        if (current()) src = rasterPreview(result)
      }
    } catch {
      // Unavailable and rejected previews use the same fallback.
    }
    if (selected()) void this.view?.webview.postMessage({
      type: 'imagePreview', requestId: message.requestId, sessionId: chatKey(journal.host, journal.sessionId), src
    })
  }

  sessionLocation(journal, host) {
    const status = host?.statuses.get(journal.sessionId)
    const tab = host?.tabs.get(journal.sessionId)
    if (status?.workspaceId && status.agent) return status
    if (tab?.workspaceId && tab.agent) return tab
    return undefined
  }

  readForkSupport(journal, host) {
    if (!supportsRowAction(host, 'fork', 'agentSession.create.fork.v1') || journal.forkIdentity) return
    if (journal.forkRead) return journal.forkRead
    const status = this.sessionLocation(journal, host)
    if (!status?.agent || !status.workspaceId) return
    journal.forkRead = Promise.all([
      host.transport.call('agentSession.agents', {}),
      host.transport.call('agentSession.options', { sessionId: journal.sessionId })
    ]).then(([catalog, options]) => {
      if (!this.hasJournal(journal) || !this.currentHost(host)) return
      const support = nativeChatForkSupport('supported',
        catalog?.agents?.find(entry => entry.agent === status.agent), options?.forkSupport,
        host.features.includes('agentSession.create.fork.original.v1') ? 'supported' : 'unsupported')
      journal.forkIdentity = { agent: status.agent, workspaceId: status.workspaceId, support,
        floor: options?.contextUsage?.contextFloor }
    }, () => {
      if (this.hasJournal(journal) && this.currentHost(host)) journal.forkIdentity = { support: { kind: 'none' } }
    }).finally(() => {
      journal.forkRead = undefined
      if (this.hasJournal(journal)) this.render()
    })
    return journal.forkRead
  }

  forkCandidates(journal) {
    if (!journal?.ready || journal.forkIdentity?.support.kind !== 'known') return new Set()
    return forkRows({ items: journal.ordered(), submissions: [...journal.submissions.values()],
      latestTurn: journal.latestTurn }, journal.forkIdentity.support, journal.forkIdentity.floor, journal.cursor?.epoch)
  }

  async forkRow(journal, message, composerCommand) {
    const host = this.hosts.get(journal.host)
    const identity = journal.forkIdentity
    if (!supportsRowAction(host, 'fork', 'agentSession.create.fork.v1') || journal.pendingFork ||
        journal.writing || identity?.support.kind !== 'known') return
    const row = journal.items.get(message.itemId)
    const current = () => {
      const status = this.sessionLocation(journal, host)
      return this.hasJournal(journal) && this.currentHost(host) && host.available && journal.ready &&
        status?.workspaceId === identity.workspaceId && status.agent === identity.agent &&
        journal.items.get(message.itemId)?.revision === message.revision &&
        this.forkCandidates(journal).has(message.itemId)
    }
    if (row?.revision !== message.revision || !current()) return
    const inherited = needsOriginalFork({ items: journal.ordered(), submissions: [...journal.submissions.values()],
      latestTurn: journal.latestTurn }, identity.support.fork, row.itemId)
    if (inherited && !identity.support.inheritedOriginal) return
    const sessionId = 'session-' + randomUUID()
    const fields = { worktree: 'id:' + identity.workspaceId, agent: identity.agent,
      forkFrom: { sessionId: journal.sessionId, throughItemId: row.itemId } }
    const deferredQuestion = canCreateSideWithQuestion(host) && !clientOrigin(host).originatingClient
      ? undefined : composerCommand?.question
    if (composerCommand?.question && !deferredQuestion) {
      fields.firstMessage = { clientMessageId: randomUUID(), body: sendBody(composerCommand.question, []) }
    }
    journal.pendingFork = row.itemId
    this.render()
    try {
      if (!current()) return
      const result = await host.transport.call('agentSession.create', {
        ...fields, envelope: envelope('agentSession.create', sessionId, null, fields)
      })
      if (!this.currentHost(host)) return
      if (result?.ok !== true || result.value?.sessionId !== sessionId) {
        this.setNotice(journal, result?.refusal?.message ??
          'Orca could not confirm the fork. Check Session History before trying again.')
        return
      }
      await this.refreshTabs(host)
      if (!this.hasJournal(journal) || !this.currentHost(host)) return
      let sideDelivery = result.value.firstMessage?.dispatchState
      let sideMessageId = fields.firstMessage?.clientMessageId
      if (deferredQuestion) {
        const sourceStillSelected = () => this.hasJournal(journal) && this.currentHost(host) && host.available &&
          composerCommand.draft.editVersion === composerCommand.version
        const fence = await readSideFence(host.transport, sessionId, sourceStillSelected)
        if (host.key === localHost && this.currentHost(host)) {
          void host.transport.call('agentSession.unsubscribe', { sessionId }).catch(() => {})
        }
        if (Number.isSafeInteger(fence) && sourceStillSelected()) {
          const delivery = { body: sendBody(deferredQuestion, []), ...clientOrigin(host) }
          try {
            const sent = await host.transport.call('agentSession.send', {
              ...delivery, envelope: envelope('agentSession.send', sessionId, fence, delivery)
            })
            if (sent?.ok) {
              sideDelivery = sent.value?.submission?.dispatchState
              sideMessageId = sent.value?.clientMessageId
            }
          } catch {
            // A created side chat is still visible if its opening send could not be confirmed.
          }
        }
      }
      if (!this.hasJournal(journal) || !this.currentHost(host)) return
      if (composerCommand) {
        const { draft, version, side, question } = composerCommand
        const delivered = !question || sideDelivery === 'accepted'
        if (delivered && draft.editVersion === version) {
          draft.text = ''
          draft.clearedVersion = version
        }
        if (side) {
          if (sideDelivery !== 'rejected') {
            this.openSide(this.journal, host, sessionId, !delivered && sideMessageId
              ? { clientMessageId: sideMessageId, draft, version } : undefined)
          }
          if (!delivered) this.setNotice(journal, 'Orca opened the side chat. Check its delivery before sending the question again.')
          return
        }
      }
      if (host.tabs.has(sessionId) || host.statuses.has(sessionId)) {
        if (this.side?.journal === journal) this.openSide(this.journal, host, sessionId)
        else this.select(chatKey(host.key, sessionId))
      } else {
        this.setNotice(journal, 'Orca saved the fork. Look for the new chat in Session History.')
      }
    } catch (error) {
      this.setNotice(journal, ['forbidden', 'permission_denied', 'method_not_found', 'invalid_argument'].includes(error.code)
        ? describe(error) : 'Orca could not confirm the fork. Check Session History before trying again.')
    } finally {
      journal.pendingFork = null
      this.render()
    }
  }

  openSide(source, host, sessionId, opening) {
    if (this.journal !== source || !this.currentHost(host) || !host.available) return
    this.closeSide()
    const journal = new Journal(sessionId)
    journal.host = host.key
    const id = chatKey(host.key, sessionId)
    if (!this.drafts.has(id)) this.drafts.set(id, { text: '', attachments: [], editVersion: 0 })
    this.side = { id, journal, source, opening, draft: this.drafts.get(id) }
    this.watchSide()
  }

  closeSide() {
    const side = this.side
    this.side = undefined
    if (!side) return
    side.unsubscribe?.()
    const host = this.hosts.get(side.journal.host)
    if (host?.key === localHost && host.available) {
      void host.transport.call('agentSession.unsubscribe', { sessionId: side.journal.sessionId }).catch(() => {})
    }
  }

  watchSide() {
    const side = this.side
    const { journal } = side
    const host = this.hosts.get(journal.host)
    if (!host?.available) return
    side.unsubscribe?.()
    journal.ready = false
    const fail = error => {
      if (this.side !== side || !this.currentHost(host)) return
      journal.ready = false
      side.notice = describe(error)
      this.render()
    }
    side.unsubscribe = host.transport.stream('agentSession.subscribe', {
      sessionId: journal.sessionId, ...(journal.cursor ? { cursor: journal.cursor } : {})
    }, event => {
      if (this.side !== side || !this.currentHost(host) || !host.available) return
      if (!isRecord(event) || !['snapshot', 'reset', 'batch'].includes(event.type) || event.sessionId !== journal.sessionId) {
        side.unsubscribe?.()
        return fail(new OrcaError(event?.type === 'end' ? 'disconnected' : 'invalid_protocol'))
      }
      try {
        journal.apply(event)
        side.notice = ''
        const opening = side.opening
        if (opening && journal.submissions.get(opening.clientMessageId)?.dispatchState === 'accepted') {
          if (opening.draft.editVersion === opening.version) {
            opening.draft.text = ''
            opening.draft.clearedVersion = opening.version
          }
          side.opening = undefined
          this.notice = ''
        }
        if (event.currentRequests?.version && journal.requestVersion !== event.currentRequests.version) {
          journal.requestVersion = event.currentRequests.version
          journal.currentRequests = undefined
          void this.readRequests(journal, host, event.currentRequests)
        }
        this.render()
      } catch {
        side.unsubscribe?.()
        fail(new OrcaError('invalid_protocol'))
      }
    }, fail)
  }

  forkSources(journal, host, status) {
    return journal?.ordered().flatMap(row => {
      const source = row.body.kind === 'status' && row.body.presentation === 'forked-from' && row.body.forkedFrom
      const known = source && !source.sourceMissing && host?.statuses.get(source.sessionId)
      return known && status && known.agent === status.agent && known.workspaceId === status.workspaceId
        ? [source.sessionId] : []
    }) ?? []
  }

  sideState(attachmentFocus) {
    const side = this.side
    if (!side) return undefined
    const { journal, draft } = side
    const host = this.hosts.get(journal.host)
    const status = host?.statuses.get(journal.sessionId)
    const active = journal.latestTurn?.turn?.state === 'running' || ['working', 'attention'].includes(status?.status)
    const writable = Boolean(host?.available && journal.ready && !journal.writing && Number.isSafeInteger(journal.fence))
    if (journal.ready && host?.available) void this.readForkSupport(journal, host)
    return { id: side.id, label: status?.conversationName || host?.tabs.get(journal.sessionId)?.title || 'Side chat',
      agent: status?.agent || host?.tabs.get(journal.sessionId)?.agent, notice: side.notice,
      focusComposer: attachmentFocus === journal,
      rows: journal.ordered(), submissions: [...journal.submissions.values()], latestTurn: journal.latestTurn,
      text: draft.text, editVersion: draft.editVersion, clearedVersion: draft.clearedVersion,
      rewindVersion: draft.rewindVersion,
      attachments: draft.attachments.map(item => ({ ...item, contextText: sourceDescription(item) })),
      requests: this.pendingRequests(journal), writable,
      childStopIds: this.stoppableChildren(journal, host),
      canCancelChildPrompt: host?.features.includes('agent-session.prompt-cancel.v1') === true,
      canUpload: writable && !this.pendingRequests(journal).length && supportsRowAction(host, 'upload', 'agent-session.attachments.v1'),
      uploadBusy: Boolean(this.uploads.get(journal) && !this.uploads.get(journal).transfer.cancelled),
      files: this.stagedFiles(draft, host).map(({ name, ticket, byteLength }) => ({ name, ticket, byteLength })),
      canPreviewImage: supportsRowAction(host, 'image', 'agent-session.attachments.v1'),
      canSend: writable && this.pendingRequests(journal).length === 0,
      canStop: writable && active,
      canQueue: writable && active && host.features.includes(queueCapability),
      canManageQueue: writable && (host.cli || journal.host === localHost) && !host.queueActionsUnavailable,
      canOptions: writable && !active && (host.cli || journal.host === localHost) && !host.optionsUnavailable,
      canSideChat: journal.forkIdentity?.support.kind === 'known',
      canRewind: writable && !active && !journal.rewindChecking && !draft.text.trim() && !draft.attachments.length && !draft.files?.length &&
        supportsRowAction(host, 'rewind', 'agent-session.rewind.v1'),
      forkSources: this.forkSources(journal, host, status),
      forkIds: [...this.forkCandidates(journal)], forkMode: journal.forkIdentity?.support.fork, pendingFork: journal.pendingFork ?? null,
      queue: (journal.queuedMessages ?? []).map(card => ({
        messageId: card.messageId, actionable: !card.steers,
        text: card.body?.blocks?.filter(block => block.type === 'text').map(block => block.text).join('\n') ?? '',
        state: card.steers ? 'Steering' : card.paused || journal.queuePause ? 'Held' : card.state === 'returned' ? 'Returned' : 'Queued'
      })),
      queuePaused: Boolean(journal.queuePause),
      hasOlder: Boolean(journal.hasOlder && journal.ready), loading: Boolean(journal.loading)
    }
  }

  async rewindRow(journal, draft, message) {
    const host = this.hosts.get(journal.host)
    if (!supportsRowAction(host, 'rewind', 'agent-session.rewind.v1') ||
        !journal.ready || journal.writing || journal.rewindChecking || !journal.cursor?.epoch) return
    const epoch = journal.cursor.epoch
    const sequence = journal.cursor.sequence
    const fence = journal.fence
    const row = journal.items.get(message.itemId)
    if (!row || row.revision !== message.revision || row.body.kind !== 'message' ||
        row.body.role !== 'user' || draft.text.trim() || draft.attachments.length || draft.files?.length) return
    // Text-only return preserves the original draft. Native image restoration needs a separate resource provider.
    if (!row.body.blocks.length || row.body.blocks.some(block => block.type !== 'text')) return
    const text = row.body.blocks.map(block => block.text).join('\n\n')
    const version = draft.editVersion
    const current = () => this.hasJournal(journal) && this.currentHost(host) && host.available &&
      Number.isSafeInteger(fence) && journal.fence === fence && journal.ready && !journal.writing &&
      journal.cursor?.epoch === epoch && journal.cursor.sequence === sequence &&
      draft.editVersion === version && !draft.text.trim() && !draft.attachments.length && !draft.files?.length &&
      this.pendingRequests(journal).length === 0 && journal.latestTurn?.turn?.state !== 'running'
    journal.rewindChecking = true
    try {
      if (!current()) return
      const items = journal.ordered()
      const rows = projectStructuredItemsToNativeChat(items)
      const target = projectStructuredItemToNativeChat(row)
      const { turnKeys } = nativeChatTurnMembership(rows, {
        items, submissions: [...journal.submissions.values()], latestTurn: journal.latestTurn
      })
      const own = isRootAgentJournalItem(row)
      if (!target || !own || !nativeChatRowOffersRewind(target, {
        depth: 0, turnKey: turnKeys[rows.findIndex(entry => entry.id === target.id)]
      }, false)) return
      const options = await host.transport.call('agentSession.options', { sessionId: journal.sessionId })
      if (!current()) return
      if (options?.rewind?.supported !== true) {
        this.notice = 'Orca does not currently allow rewinding this conversation.'
        return
      }
      const confirmed = await vscode.window.showWarningMessage(
        'Rewind this Orca chat to before this message? Orca will remove this message and the turns after it.',
        { modal: true }, 'Rewind'
      )
      if (confirmed !== 'Rewind') return
      if (!current()) {
        if (this.hasJournal(journal)) this.notice = 'The conversation changed. Review it before rewinding.'
        return
      }
      if (await this.mutate('agentSession.rewind', { itemId: row.itemId, expectedEpoch: epoch }, undefined, journal) &&
          draft.editVersion === version && !draft.text && !draft.attachments.length && !draft.files?.length) {
        draft.text = text
        draft.rewindVersion = version
      }
    } catch (error) {
      if (this.hasJournal(journal)) this.notice = describe(error)
    } finally {
      journal.rewindChecking = false
      this.render()
    }
  }

  async revealChatFile(journal, href) {
    const unavailable = text => {
      if (this.hasJournal(journal)) {
        this.setNotice(journal, text)
        this.render()
      }
    }
    const route = routeNativeChatHref(href)
    if (route.kind !== 'file') return unavailable('Open this link in Orca Desktop.')
    const destination = this.hosts.get(journal.host)
    if (destination?.available && destination.cli?.rowActions?.includes('openFile') &&
        route.pathText && !isAbsolute(route.pathText)) {
      try {
        const result = await destination.transport.call('files.open', {
          sessionId: journal.sessionId, relativePath: route.pathText
        })
        if (result?.opened !== true || result.relativePath !== route.pathText) {
          return unavailable('Orca could not confirm opening this file.')
        }
      } catch (error) {
        return unavailable(error.code === 'file_not_available' ? 'This file is unavailable in the chat’s checkout.' : describe(error))
      }
      return
    }
    if (journal.host !== localHost || this.offer?.scope !== 'runtime' || vscode.env.remoteName) {
      return unavailable('Open this file on the Orca host that owns the chat.')
    }
    const host = this.hosts.get(journal.host)
    const workspaceId = host?.statuses.get(journal.sessionId)?.workspaceId
    if (!workspaceId || !host.available) return unavailable('The chat workspace is unavailable.')
    const current = () => this.hasJournal(journal) && this.currentHost(host) && host.available &&
      host.statuses.get(journal.sessionId)?.workspaceId === workspaceId
    try {
      const { worktrees } = await host.transport.call('worktree.list', {})
      if (!current()) return
      const workspace = worktrees?.find(row => row.id === workspaceId)
      if (typeof workspace?.path !== 'string' || !isAbsolute(workspace.path)) {
        return unavailable('This chat has no verified local checkout.')
      }
      const root = await realpath(workspace.path)
      const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => folder.uri.scheme === 'file')
      const owned = await Promise.all(folders.map(folder => realpath(folder.uri.fsPath).catch(() => null)))
      if (!owned.includes(root)) return unavailable('Open the chat’s exact checkout in VS Code first.')
      if (!route.pathText || /[\x00-\x1f\x7f\\]/.test(route.pathText) ||
          route.pathText.split('/').includes('..')) return unavailable('The file path is unavailable.')
      const contains = candidate => {
        const inside = relative(root, candidate)
        return inside && inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside)
      }
      const path = resolve(root, route.pathText)
      if (!contains(path)) return unavailable('The file is outside the verified chat checkout.')
      const candidate = await realpath(path)
      if (!contains(candidate) || !(await stat(candidate)).isFile()) {
        return unavailable('The file is outside the verified chat checkout.')
      }
      if (!current()) return
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(candidate))
      if (!current()) return
      const line = Number.isSafeInteger(route.line) && route.line > 0
        ? Math.min(route.line - 1, doc.lineCount - 1) : undefined
      await vscode.window.showTextDocument(doc, {
        preview: true,
        ...(line === undefined ? {} : { selection: new vscode.Range(line, 0, line, 0) })
      })
    } catch {
      unavailable('The file is unavailable in this VS Code checkout.')
    }
  }

  async mentionChats(host, journal, botId) {
    const result = host.cli
      ? await host.transport.call('picker.botChats', { botId, sessionId: journal.sessionId })
      : await host.transport.call('bots.chats', { botId, callerSessionId: journal.sessionId })
    return (Array.isArray(result?.chats) ? result.chats : [])
      .filter(chat => typeof chat?.id === 'string' && /^[a-zA-Z0-9_.-]{1,160}$/.test(chat.id) &&
        chat.id !== journal.sessionId && botMentionOffersChat(chat))
      .slice(0, 80)
      .map(({ id, title, home }) => ({ id, title: typeof title === 'string' ? title.slice(0, 200) : 'Untitled chat', home: home === true }))
  }

  async forkCommand(journal, draft, side, question = '') {
    if (draft.attachments.length || draft.files?.length) {
      this.notice = 'Remove the attached code before running this chat command.'
      this.render()
      return
    }
    const eligible = this.forkCandidates(journal)
    const target = journal.ordered().findLast(row => eligible.has(row.itemId))
    if (!target || journal.pendingFork) {
      this.notice = journal.pendingFork ? 'Forking this chat…' : 'There is no finished response to fork yet.'
      this.render()
      return
    }
    return this.forkRow(journal, { itemId: target.itemId, revision: target.revision },
      { draft, version: draft.editVersion, side, question })
  }

  async nativeCommand(command, draft, journal = this.journal) {
    const host = this.hosts.get(journal.host)
    if (!host?.available || !journal.ready || journal.writing) return
    const current = () => this.hasJournal(journal) && this.currentHost(host) && host.available
    const version = draft.editVersion
    if (command === 'fork') {
      await this.readForkSupport(journal, host)
      if (!current() || draft.editVersion !== version || journal.forkIdentity?.support.kind !== 'known') return
      if (/^\s*\/(?:f(?:o(?:r(?:k)?)?)?)?\s*$/i.test(draft.text)) return this.forkCommand(journal, draft, false)
      return
    }
    try {
      const reported = await host.transport.call('agentSession.commands', { sessionId: journal.sessionId })
      if (!current()) return
      if (!reported?.commands?.some(item => item.kind === 'command' && item.name.replace(/^\//, '') === command)) return
      if (command === 'model' || command === 'effort') return this.chooseOption(command, journal)
      if (command !== 'clear' && command !== 'compact') {
        this.setNotice(journal, '/' + command + ' has no supported action in this sidebar.')
        return this.render()
      }
      const { conversationCommands } = await host.transport.call('agentSession.options', { sessionId: journal.sessionId })
      if (!current()) return
      if (!conversationCommands?.includes(command)) {
        this.setNotice(journal, 'Orca does not offer /' + command + ' for this chat.')
        return this.render()
      }
      if (command === 'clear') {
        const answer = await vscode.window.showWarningMessage(
          'Clear context for this Orca conversation?', { modal: true }, 'Clear'
        )
        if (answer !== 'Clear' || !current()) return
      }
      if (draft.editVersion !== version) return
      if (await this.mutate('agentSession.conversationCommand', { command }, undefined, journal) && draft.editVersion === version) {
        draft.text = ''
        draft.clearedVersion = version
        this.render()
      }
    } catch (error) {
      if (!current()) return
      this.setNotice(journal, describe(error))
      this.render()
    }
  }

  async chooseOption(kind, journal = this.journal) {
    const host = this.hosts.get(journal?.host)
    if (!journal?.ready || !host?.available || (!host.cli && host.key !== localHost) || journal.writing) return
    const current = () => this.hasJournal(journal) && this.currentHost(host) && journal.ready
    try {
      const { models, current: effective } = await host.transport.call('agentSession.options', { sessionId: journal.sessionId })
      if (!current() || !effective) return
      const choices = Array.isArray(models) ? models.filter(model =>
        typeof model?.id === 'string' && model.id && model.id.length <= 512 &&
        typeof model.label === 'string' && model.label && model.id !== effective.model
      ).map(model => ({ label: model.label, description: 'Model', key: 'model', value: model.id })) : []
      if (!kind && host.features?.includes('agent-session.permission-modes.v1') &&
          ['accept-edits', 'auto', 'full-access'].includes(effective.permissionMode)) {
        choices.push({ label: 'Ask before acting', description: 'Permissions', key: 'permissionMode', value: 'ask' })
      }
      if (kind === 'effort') {
        const model = models?.find(entry => entry.id === effective.model || (!effective.model && entry.isDefault))
        choices.splice(0, choices.length, ...(model?.efforts ?? [])
          .filter(effort => typeof effort?.value === 'string' && effort.value !== effective.effort)
          .map(effort => ({ label: effort.label ?? effort.value, key: 'effort', value: effort.value })))
      }
      if (!choices.length) {
        void vscode.window.showInformationMessage('Orca reported no alternative model or more restrictive permission mode.')
        return
      }
      const choice = await vscode.window.showQuickPick(choices, {
        title: 'Orca Chat options',
        placeHolder: [effective.model, effective.permissionMode].filter(Boolean).join(' · ')
      })
      if (!choice || !current()) return
      const accepted = await vscode.window.showInformationMessage(
        'Apply ' + choice.label + ' to this Orca chat?', { modal: true }, 'Apply'
      )
      if (accepted !== 'Apply' || !current()) return
      const fresh = await host.transport.call('agentSession.options', { sessionId: journal.sessionId })
      if (!current()) return
      if (fresh.current?.[choice.key] !== effective[choice.key]) {
        this.setNotice(journal, 'The option changed in Orca. Reopen Options to see the current choice.')
        this.render()
        return
      }
      if (await this.mutate('agentSession.setOption', { key: choice.key, value: choice.value }, undefined, journal) && current()) {
        const verified = await host.transport.call('agentSession.options', { sessionId: journal.sessionId })
        if (!current()) return
        this.setNotice(journal, verified.current?.[choice.key] === choice.value
          ? 'Orca saved the choice for this chat.' : 'Orca has not reported the new choice yet.')
        this.render()
      }
    } catch (error) {
      if (!current()) return
      if (['method_not_found', 'forbidden'].includes(error.code)) host.optionsUnavailable = true
      this.setNotice(journal, describe(error))
      this.render()
    }
  }

  stoppableChildren(journal, host) {
    if (!journal?.ready || !supportsRowAction(host, 'childStop', 'agent-session.background-task-row-stop.v1')) return []
    return childStopIds(journal.backgroundTasks, journal.latestTurn?.turn?.turnId ?? null)
  }

  openForkSource(journal, sourceId) {
    const host = this.hosts.get(journal.host)
    const source = host?.statuses.get(sourceId)
    const current = host?.statuses.get(journal.sessionId)
    if (!host?.available || !source || !current || source.workspaceId !== current.workspaceId ||
        source.agent !== current.agent) return
    const marker = journal.ordered().find(row => row.body.kind === 'status' &&
      row.body.presentation === 'forked-from' && row.body.forkedFrom?.sessionId === sourceId &&
      row.body.forkedFrom.sourceMissing !== true)
    if (!marker) return
    if (this.side?.journal === journal) {
      if (this.journal?.sessionId === sourceId && this.journal.host === journal.host) {
        void this.view?.webview.postMessage({ type: 'focusComposer', id: chatKey(journal.host, sourceId) })
      } else this.openSide(this.journal, host, sourceId)
    } else {
      this.select(chatKey(journal.host, sourceId))
    }
  }

  pendingRequests(j = this.journal) {
    if (!j?.ready) return []
    if (j.requestVersion) return j.currentRequests ?? []
    return j.ordered().filter(row => ['approval', 'question'].includes(row.body.kind) &&
      row.body.resolution?.state === 'pending')
  }

  sweepUploads() {
    for (const [journal, entry] of this.uploads) {
      if (!entry.transfer.cancelled && entry.current()) continue
      this.uploads.delete(journal)
      entry.transfer.cancel()
    }
  }

  stagedFiles(draft, host) {
    if (!draft) return []
    if (draft.uploadHost !== host) {
      draft.files = []
      draft.uploadHost = host
    }
    return draft.files ??= []
  }

  async composerUpload(message, journal, draft) {
    const host = this.hosts.get(journal.host)
    const view = this.view
    const current = () => Boolean(view && this.view === view && this.currentHost(host) && host.available &&
      this.hasJournal(journal) && journal.ready && Number.isSafeInteger(journal.fence))
    const reply = (ok, error) => {
      if (this.view === view) void view?.webview.postMessage({
        type: 'uploadResult', sessionId: message.sessionId, ticket: message.ticket,
        requestId: message.requestId, ok, error
      })
    }
    if (typeof message.ticket !== 'string' || !ticketPattern.test(message.ticket) || !Number.isSafeInteger(message.requestId)) return
    let entry = this.uploads.get(journal)
    if (message.action === 'cancel' || message.action === 'abandon') {
      if (entry?.ticket === message.ticket) {
        this.uploads.delete(journal)
        entry.transfer.cancel()
      }
      const files = this.stagedFiles(draft, host)
      const committed = files.findIndex(file => file.ticket === message.ticket)
      if (message.action === 'cancel' && committed >= 0) files.splice(committed, 1)
      return this.render()
    }
    if (!current() || !supportsRowAction(host, 'upload', 'agent-session.attachments.v1')) {
      return reply(false, 'This chat cannot stage files.')
    }
    const files = this.stagedFiles(draft, host)
    if (message.action === 'start') {
      if (journal.writing || !Number.isSafeInteger(message.byteLength) || this.pendingRequests(journal).length || (entry && !entry.transfer.cancelled) ||
          files.length >= countLimit || files.reduce((sum, file) => sum + file.byteLength, 0) + message.byteLength > batchLimit) {
        return reply(false, 'This chat is busy or the draft attachment limit was reached.')
      }
      entry = { ticket: message.ticket, current,
        transfer: new ComposerUploads(
          (method, fields) => host.transport.call('agentSessionAttachment.' + method,
            { ...(host.cli || method === 'uploadStart' ? { sessionId: journal.sessionId } : {}), ...fields }),
          current, result => files.push({ ...result, ticket: message.ticket })
        ) }
      this.uploads.set(journal, entry)
    }
    if (entry?.ticket !== message.ticket || entry.transfer.cancelled) return reply(false, 'Attachment was cancelled.')
    try {
      await entry.transfer.run(message)
      this.render()
      return reply(true)
    } catch (error) {
      this.render()
      reply(false, error.code ? describe(error) : 'Attachment could not be staged. Check the file and Orca connection.')
    }
  }

  async onMessage(message) {
    if (!message || typeof message !== 'object') return
    if (message.type === 'ready') {
      this.viewReady = true
      return this.render()
    }
    if (message.type === 'copyCode' && typeof message.text === 'string' && message.text.length <= 128_000) {
      const ok = await vscode.env.clipboard.writeText(message.text).then(() => true, () => false)
      if (Number.isSafeInteger(message.requestId)) {
        void this.view?.webview.postMessage({ type: 'copyResult', requestId: message.requestId, ok })
      }
      return
    }
    if (message.type === 'pair') return this.pair()
    if (message.type === 'refresh' && !this.journal?.writing) return this.connect()
    if (message.type === 'select') return this.select(message.id)
    const side = this.side?.id === message.sessionId ? this.side : undefined
    const journal = side?.journal ?? this.journal
    const draft = side?.draft ?? this.draft
    if (!draft || !this.hasJournal(journal) || message.sessionId !== chatKey(journal.host, journal.sessionId)) return
    if (message.type === 'composerUpload') return this.composerUpload(message, journal, draft)
    if (message.type === 'removeFile') {
      const files = this.stagedFiles(draft, this.hosts.get(journal.host))
      const index = files.findIndex(file => file.ticket === message.ticket)
      if (index >= 0) files.splice(index, 1)
      return this.render()
    }
    if (side && message.type === 'sideClose') { this.closeSide(); this.render(); return }
    if (side && message.type === 'sideOpen') return this.select(side.id)
    if (message.type === 'attachSelection') return this.attach(undefined, journal)
    if (message.type === 'draft') {
      applyDraftEdit(draft, message)
      return
    }
    if (message.type === 'remove' && Number.isInteger(message.index) &&
        message.index >= 0 && message.index < draft.attachments.length) {
      draft.attachments.splice(message.index, 1)
      return this.render()
    }
    if (message.type === 'older') return this.older(journal)
    if (message.type === 'options') return this.chooseOption(undefined, journal)
    if (message.type === 'forkSource' && typeof message.sourceId === 'string') return this.openForkSource(journal, message.sourceId)
    if (message.type === 'childPromptCancel' && typeof message.childId === 'string' &&
        this.hosts.get(journal.host)?.features.includes('agent-session.prompt-cancel.v1')) {
      const row = this.pendingRequests(journal).find(item => item.agentId === message.childId &&
        item.itemId === message.itemId && item.revision === message.revision)
      if (row) return this.mutate('agentSession.cancel', {
        prompt: { itemId: row.itemId, expectedRevision: row.revision }
      }, undefined, journal)
    }
    if (message.type === 'childStop' && typeof message.taskId === 'string' &&
        this.stoppableChildren(journal, this.hosts.get(journal.host)).includes(message.taskId)) {
      return this.mutate('agentSession.cancel', { turnId: 'background-tasks', scope: 'background-tasks', taskId: message.taskId }, undefined, journal)
    }
    if (!side && message.type === 'reviewChanges') return this.reviewChanges(journal)
    if (message.type === 'revealChat') return this.revealConversation(journal)
    if (message.type === 'previewImage' && Number.isSafeInteger(message.requestId) &&
        typeof message.itemId === 'string' && Number.isSafeInteger(message.revision) &&
        Number.isSafeInteger(message.blockIndex) && message.blockIndex >= 0) {
      return this.previewImage(journal, message)
    }
    if (message.type === 'fork' && typeof message.itemId === 'string' && Number.isSafeInteger(message.revision)) {
      return this.forkRow(journal, message)
    }
    if (message.type === 'rewind' && typeof message.itemId === 'string' && Number.isSafeInteger(message.revision)) {
      return this.rewindRow(journal, draft, message)
    }
    if (message.type === 'revealFile' && typeof message.href === 'string' && message.href.length <= 4096) {
      return this.revealChatFile(journal, message.href)
    }
    if (message.type === 'nativeCommand' && typeof message.command === 'string' &&
        /^[a-zA-Z0-9_:/.-]{1,180}$/.test(message.command)) return this.nativeCommand(message.command, draft, journal)
    if (message.type === 'send') {
      const upload = this.uploads.get(journal)
      const available = journal.ready && !journal.writing && !journal.pendingFork &&
        (!upload || upload.transfer.cancelled)
      if (!admitDraftSend(draft, message, available)) return
      const text = draft.text
      const editVersion = draft.editVersion
      const attachments = [...draft.attachments]
      const host = this.hosts.get(journal.host)
      const staged = this.stagedFiles(draft, host)
      const files = [...staged]
      try {
        const action = text.match(/^\s*\/(fork|btw)(?:\s+([\s\S]*))?$/i)
        if (action) {
          if (files.length) throw new Error('Remove the staged files before using a conversation command.')
          await this.readForkSupport(journal, host)
          if (!this.hasJournal(journal) || draft.editVersion !== editVersion || !this.currentHost(host)) return
          if (journal.forkIdentity?.support.kind !== 'known') {
            this.setNotice(journal, 'This chat has no confirmed support for ' + action[1] + '.')
            this.render()
            return
          }
          const side = action[1].toLowerCase() === 'btw'
          const question = action[2]?.trim() ?? ''
          if (!side && question) {
            this.setNotice(journal, '/fork does not take a question. Use /btw to ask in a side chat.')
            this.render()
            return
          }
          return this.forkCommand(journal, draft, side, question)
        }
        const mentions = botMentionTokens(text)
        if (mentions.length > 16) throw new Error('Use at most 16 Bot mentions per message.')
        for (const mention of mentions) {
          if (mention.server || mention.client || !host?.mentionBots?.some(bot => bot.id === mention.id)) {
            throw new Error('The mentioned Bot is unavailable on this chat’s host.')
          }
          if (mention.chatId && !(await this.mentionChats(host, journal, mention.id))
            .some(chat => chat.id === mention.chatId)) {
            throw new Error('The mentioned Bot chat is unavailable.')
          }
        }
        const features = host?.features
        const skills = []
        if (features?.includes('agent-session.send-skills.v1') && Array.isArray(message.skillRefs) &&
            message.skillRefs.length > 0) {
          if (message.skillRefs.length > 16) throw new Error('Orca accepts up to 16 picked skill references.')
          const reported = await host.transport.call('agentSession.commands', { sessionId: journal.sessionId })
          const pickedPaths = new Set()
          for (const ref of message.skillRefs) {
            if (!ref || typeof ref.name !== 'string' || typeof ref.path !== 'string' ||
                !/^[a-zA-Z0-9_:/.-]{1,180}$/.test(ref.name) || ref.path.length > 4096) continue
            if (pickedPaths.has(ref.path)) continue
            const escaped = ref.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            if (!new RegExp('(?:\\$|' + '(?:^|\\s)/)' + escaped + '(?![\\w:-])', 'u').test(text)) continue
            if (!reported?.commands?.some(item => item.kind === 'skill' && item.name === ref.name && item.path === ref.path)) {
              throw new Error('A picked skill is no longer available in this Orca chat.')
            }
            pickedPaths.add(ref.path)
            skills.push({ name: ref.name, path: ref.path })
          }
        }
        if (!this.hasJournal(journal) || this.hosts.get(journal.host) !== host || draft.editVersion !== editVersion) return
        if (files.some(file => !staged.includes(file))) return
        const agent = host?.statuses.get(journal.sessionId)?.agent || host?.tabs.get(journal.sessionId)?.agent
        const fields = {
          body: sendBody(text, attachments, skills, uploadedBlocks(files, agent, formatNativeChatFileReference)),
          ...clientOrigin(host)
        }
        if (message.queue === true) {
          if (!features?.includes(queueCapability)) return
          fields.delivery = 'queue-if-active'
        }
        if (await this.mutate('agentSession.send', fields, undefined, journal)) {
          if (draft.editVersion === editVersion) {
            draft.text = ''
            draft.clearedVersion = editVersion
          }
          draft.attachments = draft.attachments.filter(item => !attachments.includes(item))
          for (const file of files) {
            const index = staged.indexOf(file)
            if (index >= 0) staged.splice(index, 1)
          }
        }
      } catch (error) {
        this.setNotice(journal, error.message)
      }
      return this.render()
    }
    if (message.type === 'picker') {
      const host = this.hosts.get(journal.host)
      if (!host?.available || !Number.isSafeInteger(message.requestId)) return
      const publish = (files, commands, unavailable = false, bots = [], chats = []) => {
        if (!this.hasJournal(journal) || !this.currentHost(host) || !host.available) return
        void this.view?.webview.postMessage({
          type: 'picker', id: chatKey(journal.host, journal.sessionId), requestId: message.requestId,
          files, commands, unavailable, bots, chats
        })
      }
      try {
        if (message.mode === 'botChats') {
          if (!host.mentionBots?.some(bot => bot.id === message.botId)) return publish([], [], true)
          const chats = await this.mentionChats(host, journal, message.botId)
          return publish([], [], false, [], chats)
        }
        if (message.mode === 'mention') {
          const workspaceId = this.sessionLocation(journal, host)?.workspaceId
          if (!workspaceId && !host.cli) return publish([], [], true, host.mentionBots)
          const listed = host.cli
            ? await host.transport.call('picker.files', { sessionId: journal.sessionId })
            : await host.transport.call('files.listAll', {
                worktree: 'id:' + workspaceId, followSymlinks: false, includeIgnored: false, maxResults: 5000
              })
          const files = (Array.isArray(listed) ? listed : []).slice(0, 5000).filter(path =>
            typeof path === 'string' && path.length < 512 && !path.startsWith('/') &&
            !path.includes('\\') && !path.split('/').some(part => part === '..' || part === '.') &&
            !/[\x00-\x1f\x7f]/.test(path)
          )
          publish(files, [], false, host.mentionBots)
        } else if (message.mode === 'slash') {
          const result = await host.transport.call('agentSession.commands', { sessionId: journal.sessionId })
          const commands = (result?.commands ?? []).filter(item => item &&
            ['command', 'skill'].includes(item.kind) &&
            typeof item.name === 'string' && /^[a-zA-Z0-9_:/.-]{1,180}$/.test(item.name))
          if (journal.forkIdentity?.support.kind === 'known') {
            for (const item of [
              { kind: 'command', name: 'fork', description: 'Fork from the latest finished response' },
              { kind: 'command', name: 'btw', description: 'Ask a side question in a fork' }
            ]) {
              if (!commands.some(existing => existing.name.replace(/^\//, '') === item.name)) commands.push(item)
            }
          }
          publish([], commands)
        }
      } catch {
        publish([], [], true, message.mode === 'mention' ? host.mentionBots : [])
      }
      return
    }
    if (message.type === 'queueAction') {
      const host = this.hosts.get(journal.host)
      if (!host || (!host.cli && journal.host !== localHost) || host.queueActionsUnavailable) return
      const method = new Map([
        ['send', 'agentSession.queuedMessageSend'],
        ['remove', 'agentSession.queuedMessageDelete'],
        ['resume', 'agentSession.queuedMessagesResume']
      ]).get(message.action)
      if (!method) return
      const find = () => journal.queuedMessages?.find(card => card?.messageId === message.messageId)
      const card = find()
      const resuming = message.action === 'resume'
      if (resuming ? !journal.queuePause : !card || card.steers) return
      if (message.action === 'remove') {
        const accepted = await vscode.window.showWarningMessage(
          'Remove this message from the Orca queue?', { modal: true }, 'Remove'
        )
        if (accepted !== 'Remove' || !this.hasJournal(journal) || find() !== card) return
      }
      return this.mutate(method, resuming ? {} : { messageId: card.messageId }, undefined, journal)
    }
    if (message.type === 'stop') {
      const turn = journal.latestTurn?.turn
      const status = this.hosts.get(journal.host)?.statuses?.get(journal.sessionId)?.status
      if (turn?.state === 'running' || ['working', 'attention'].includes(status)) {
        return this.mutate('agentSession.cancel', turn?.state === 'running' ? { turnId: turn.turnId } : {}, undefined, journal)
      }
    }
    if (message.type === 'respond') {
      const row = this.pendingRequests(journal).find(item => item.itemId === message.itemId && item.revision === message.revision)
      if (!row || (message.childId !== undefined && row.agentId !== message.childId)) return
      const reference = { itemId: row.itemId, expectedRevision: row.revision }
      if (row.body.kind === 'approval' && row.body.options.some(option => option.id === message.optionId)) {
        return this.mutate('agentSession.respondToApproval', { ...reference, optionId: message.optionId },
          'agentSession.respondTo:approval', journal)
      }
      if (row.body.kind === 'question') {
        const question = row.body
        if (!question.questions && !question.freeTextInput && question.options.some(option => option.id === message.optionId)) {
          return this.mutate('agentSession.respondToQuestion', { ...reference, optionId: message.optionId },
            'agentSession.respondTo:question', journal)
        }
        if (Array.isArray(message.answers)) {
          return this.mutate('agentSession.respondToQuestion', { ...reference, answers: message.answers },
            'agentSession.respondTo:question', journal)
        }
      }
    }
  }

  destinationLabel(host) {
    if (!host) return 'Paired host'
    const twins = [...this.hosts.values()].filter(row => row.label === host.label)
      .sort((a, b) => a.key.localeCompare(b.key))
    return twins.length === 1 ? host.label : `${host.label} [${twins.indexOf(host) + 1}]`
  }

  chatChoices() {
    const j = this.journal
    const chats = []
    for (const host of this.hosts.values()) {
      if (!host.available) continue
      const selected = j?.host === host.key && !host.removed?.has(j.sessionId) ? [j.sessionId] : []
      const ids = new Set([...host.statuses.keys(), ...host.tabs.keys(), ...selected])
      for (const id of ids) {
        if (!supportsChat(id) || host.removed?.has(id)) continue
        const status = host.statuses.get(id)
        const tab = host.tabs.get(id)
        const botName = host.botHomeNames.get(id) || status?.botName || tab?.botName
        const title = status?.conversationName || tab?.title || status?.latestPrompt?.slice(0, 75)
        const label = botName ? `${botName} — ${title || 'Home'}` : title || 'Orca conversation'
        chats.push({
          id: chatKey(host.key, id), label, botName, host: this.destinationLabel(host),
          updatedAt: status?.updatedAt ?? tab?.updatedAt
        })
      }
    }
    if (j && !chats.some(chat => chat.id === chatKey(j.host, j.sessionId))) {
      const label = this.hosts.get(j.host)?.label || (j.host === localHost ? 'This Mac' : 'Paired host')
      chats.push({ id: chatKey(j.host, j.sessionId), label: this.selectedLabel || 'Selected conversation', host: label, unavailable: true })
    }
    const selected = j && chats.find(chat => chat.id === chatKey(j.host, j.sessionId))
    if (selected && !selected.unavailable) this.selectedLabel = selected.label
    return chats
  }

  render() {
    this.sweepUploads()
    if (!this.view) return
    const j = this.journal
    const draft = this.draft
    const chats = this.chatChoices()
    const destination = this.hosts.get(j?.host)
    const status = destination?.statuses?.get(j?.sessionId)
    const selected = j && chats.find(chat => chat.id === chatKey(j.host, j.sessionId))
    const writable = Boolean(selected && !selected.unavailable && this.connected && destination?.available && j?.ready && Number.isSafeInteger(j.fence) && !j.writing)
    const active = j?.latestTurn?.turn?.state === 'running' || ['working', 'attention'].includes(status?.status)
    if (j?.ready && destination?.available) void this.readForkSupport(j, destination)
    const forkIds = [...this.forkCandidates(j)]
    const unavailable = [...this.hosts.values()].filter(host => host.key !== localHost && !host.available)
      .map(host => host.label)
    // Deliver focus alongside the attachment state once the webview can receive it.
    const attachmentFocus = this.viewReady ? this.attachmentFocus : undefined
    if (attachmentFocus) this.attachmentFocus = undefined
    void this.view.webview.postMessage({
      type: 'state', side: this.sideState(attachmentFocus), renderNumber: ++this.renderNumber,
      focusComposer: Boolean(j && attachmentFocus === j),
      connection: this.connectionText,
      notice: this.notice || (unavailable.length ? `Unavailable: ${unavailable.join(', ')}` : this.catalogMessage),
      destination: selected && [selected.label, selected.host].join(' · '),

      paired: Boolean(this.offer), connected: this.connected, chats,
      empty: this.catalogReady && !chats.length, id: j && chatKey(j.host, j.sessionId),
      agent: status?.agent || destination?.tabs?.get(j?.sessionId)?.agent,
      status: [status?.agent, status?.model, status?.status].filter(Boolean).join(' · '),
      canStop: writable && active,
      canUpload: writable && !this.pendingRequests(j).length && supportsRowAction(destination, 'upload', 'agent-session.attachments.v1'),
      uploadBusy: Boolean(this.uploads.get(j) && !this.uploads.get(j).transfer.cancelled),
      files: this.stagedFiles(draft, destination).map(({ name, ticket, byteLength }) => ({ name, ticket, byteLength })),
      canPreviewImage: supportsRowAction(destination, 'image', 'agent-session.attachments.v1'),
      childStopIds: this.stoppableChildren(j, destination),
      canCancelChildPrompt: destination?.features.includes('agent-session.prompt-cancel.v1') === true,
      forkSources: this.forkSources(j, destination, status),
      canSideChat: j?.forkIdentity?.support.kind === 'known',
      forkIds, forkMode: j?.forkIdentity?.support.fork, pendingFork: j?.pendingFork ?? null,
      canReviewChanges: Boolean(this.recordedDiff(j, destination)),
      canRevealChat: supportsRowAction(destination, 'reveal', 'agent-session.structured.reveal.v1'),
      canRewind: Boolean(writable && !active && !j?.rewindChecking && !draft?.text.trim() && !draft?.attachments.length && !draft?.files?.length &&
        supportsRowAction(destination, 'rewind', 'agent-session.rewind.v1')),
      canQueue: writable && active && destination.features?.includes(queueCapability),
      canOptions: writable && !active && (destination.cli || j.host === localHost) && !destination.optionsUnavailable,
      canManageQueue: writable && (destination.cli || j.host === localHost) && !destination.queueActionsUnavailable,
      queuePaused: Boolean(j?.queuePause),
      queue: (j?.queuedMessages ?? []).map(card => ({
        messageId: card.messageId, actionable: !card.steers,
        text: card.body?.blocks?.filter(block => block.type === 'text').map(block => block.text).join('\n') ?? '',
        state: card.steers ? 'Steering' : card.paused || j.queuePause ? 'Held' : card.state === 'returned' ? 'Returned' : 'Queued'
      })),
      writable, writing: j?.writing,
      hasOlder: Boolean(j?.hasOlder && j.ready), loading: j?.loading,
      text: draft?.text, editVersion: draft?.editVersion,
      clearedVersion: draft?.clearedVersion, rewindVersion: draft?.rewindVersion, attachments: draft?.attachments.map(item => ({ ...item, contextText: sourceDescription(item) })) ?? [],
      rows: j?.ordered() ?? [], submissions: [...(j?.submissions.values() ?? [])], latestTurn: j?.latestTurn, requests: this.pendingRequests()
    })
  }

  dispose() {
    this.disposed = true
    for (const entry of this.uploads.values()) entry.transfer.cancel()
    this.uploads.clear()
    this.closeTransport()
  }
}

function activate(context) {
  const chat = new ChatView(context)
  context.subscriptions.push(chat,
    vscode.window.registerWebviewViewProvider('orca.chat', chat, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('orca.pair', () => chat.pair()),
    vscode.commands.registerCommand('orca.forget', () => chat.forget()),
    vscode.commands.registerCommand('orca.attachSelection', resource => chat.attach(resource)))
  void chat.restore()
}

module.exports = { activate }
