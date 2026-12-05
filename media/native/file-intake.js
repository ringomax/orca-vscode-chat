const { mountAttachButton } = require('./composer-attachments')
const { mountDraftImages } = require('./draft-image-chips')
const {
  AGENT_SESSION_ATTACHMENT_MAX_BYTES: fileLimit,
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES: chunkLimit
} = require('../../vendor/native-chat/src/shared/agent-session/agent-session-attachments')

function encode(bytes) {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  }
  return btoa(binary)
}

function mountFileIntake(host, attachHost, composer, send, changed) {
  host.classList.add('composer-files')
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.hidden = true
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'secondary'
  cancel.textContent = 'Cancel upload'
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  const chips = document.createElement('div')
  chips.className = 'composer-file-chips'
  host.append(input, cancel, status, chips)
  const pick = mountAttachButton(attachHost, () => {
    if (!state?.canUpload || active) return
    pickerSession = state.id
    input.click()
  })
  let state
  let active
  let pickerSession
  let requestId = 0
  let pending
  let filesSignature
  let generation = 0
  const images = mountDraftImages(host, ticket => {
    generation++
    images.discard(ticket)
    if (state?.files?.some(file => file.ticket === ticket)) {
      send('removeFile', { sessionId: state.id, ticket })
    } else if (active?.ticket === ticket) abort(true)
    update(state)
  })

  function update(next) {
    if (state?.id !== next?.id) {
      generation++
      images.retain(new Set())
    }
    if (state?.id !== next?.id || !next?.canUpload) {
      pickerSession = undefined
      abort()
    }
    state = next
    attachHost.hidden = !state?.canUpload
    pick.update(Boolean(active))
    cancel.hidden = !active
    const files = state?.files ?? []
    const uploading = active && !files.some(file => file.ticket === active.ticket) &&
      active.name && images.has(active.ticket) ? { ticket: active.ticket, name: active.name } : undefined
    images.retain(new Set([...files.map(file => file.ticket), active?.ticket]))
    const signature = JSON.stringify([state?.id, files.map(file => [file, images.has(file.ticket)]), uploading])
    if (filesSignature === signature) return
    filesSignature = signature
    chips.replaceChildren(...files.map(file => {
      const image = images.chip(file, false)
      if (image) return image
      const chip = document.createElement('span')
      chip.className = 'composer-file-chip'
      const filename = document.createElement('span')
      filename.textContent = `${file.name} (${file.byteLength} B)`
      filename.title = filename.textContent
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'secondary'
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label', 'Remove ' + file.name)
      const sessionId = state.id
      remove.onclick = () => send('removeFile', { sessionId, ticket: file.ticket })
      chip.append(filename, remove)
      return chip
    }))
    if (uploading) chips.append(images.chip(uploading, true))
  }

  function request(owner, action, fields = {}) {
    if (active !== owner || !state?.canUpload || state.id !== owner.sessionId) {
      return Promise.reject(new Error('Attachment cancelled.'))
    }
    return new Promise((resolve, reject) => {
      const id = ++requestId
      const timeout = setTimeout(() => {
        pending = undefined
        reject(new Error('Orca did not confirm the attachment.'))
      }, 30_000)
      pending = { id, finish(error) {
        clearTimeout(timeout)
        pending = undefined
        if (error) reject(new Error(error))
        else resolve()
      } }
      send('composerUpload', { ...fields, action, requestId: id, ticket: owner.ticket, sessionId: owner.sessionId })
    })
  }

  function abort(removeCommitted = false) {
    const owner = active
    if (!owner) return
    active = undefined
    images.discard(owner.ticket)
    pending?.finish('Attachment cancelled.')
    if (!state?.files?.some(file => file.ticket === owner.ticket)) {
      send('composerUpload', { action: removeCommitted ? 'cancel' : 'abandon', ticket: owner.ticket, sessionId: owner.sessionId, requestId: ++requestId })
    }
    status.textContent = ''
    update(state)
    changed()
  }

  async function attach(files, sessionId) {
    if (!state?.canUpload || state.id !== sessionId || active || !files.length) return
    const owner = { sessionId, ticket: '' }
    active = owner
    update(state)
    changed()
    try {
      for (const file of files) {
        if (file.size > fileLimit) throw new Error(file.name + ' exceeds Orca’s 50 MiB file limit.')
        owner.ticket = crypto.randomUUID()
        owner.name = file.name
        const ticket = owner.ticket
        const scope = generation
        void images.prepare(ticket, file, () => scope === generation && state?.id === sessionId &&
          (active === owner && owner.ticket === ticket || state.files?.some(item => item.ticket === ticket)))
          .then(prepared => { if (prepared) update(state) })
        status.textContent = 'Attaching ' + file.name + '…'
        await request(owner, 'start', { name: file.name, byteLength: file.size })
        let offset = 0
        do {
          const bytes = new Uint8Array(await file.slice(offset, offset + chunkLimit).arrayBuffer())
          await request(owner, 'append', { offset, contentBase64: encode(bytes) })
          offset += bytes.length
        } while (offset < file.size)
        await request(owner, 'commit')
      }
      status.textContent = ''
    } catch (error) {
      if (active === owner) {
        abort()
        status.textContent = error.message
      }
    } finally {
      if (active === owner) {
        active = undefined
        update(state)
        changed()
      }
    }
  }

  cancel.onclick = () => abort(true)
  input.oncancel = () => { pickerSession = undefined }
  input.onchange = () => {
    const files = Array.from(input.files)
    const sessionId = pickerSession
    pickerSession = undefined
    input.value = ''
    void attach(files, sessionId)
  }

  function dragover(event) {
    if (state?.canUpload && event.dataTransfer?.types.includes('Files')) event.preventDefault()
  }
  function drop(event) {
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    void attach(files, state?.id)
  }
  function paste(event) {
    if (!state?.canUpload) return
    const files = Array.from(event.clipboardData?.files ?? [])
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    void attach(files, state.id)
  }
  composer.addEventListener('dragover', dragover)
  composer.addEventListener('drop', drop, true)
  composer.addEventListener('paste', paste, true)

  return {
    update,
    get busy() { return Boolean(active) },
    receive(frame) {
      if (active && frame.sessionId === active.sessionId && frame.ticket === active.ticket && frame.requestId === pending?.id) {
        pending.finish(frame.ok ? undefined : frame.error ?? 'Orca refused the attachment.')
      }
    },
    dispose() {
      abort()
      state = undefined
      images.dispose()
      pick.dispose()
      composer.removeEventListener('dragover', dragover)
      composer.removeEventListener('drop', drop, true)
      composer.removeEventListener('paste', paste, true)
    }
  }
}

module.exports = { mountFileIntake }
