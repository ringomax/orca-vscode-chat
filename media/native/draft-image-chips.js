// Portable presentation adapted from Orca v1.4.284 NativeChatImageAttachmentPreview.
const { rasterPreviewBlob } = require('./draft-raster')

function mountDraftImages(host, remove) {
  const previews = new Map()
  const dialog = document.createElement('dialog')
  dialog.className = 'draft-image-dialog'
  const title = document.createElement('h2')
  const image = document.createElement('img')
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = 'Close preview'
  const titleId = 'preview-' + crypto.randomUUID()
  title.id = titleId
  dialog.setAttribute('aria-labelledby', titleId)
  dialog.append(title, image, close)
  host.append(dialog)
  let opened
  let opener
  function clearDialog() {
    image.removeAttribute('src')
    if (opener?.isConnected) opener.focus()
    else host.querySelector('[data-preview-ticket="' + opened + '"]')?.focus()
    opened = undefined
    opener = undefined
  }
  close.onclick = () => dialog.close()
  dialog.addEventListener('close', () => { if (!dialog.open) clearDialog() })
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close() })

  function discard(ticket) {
    if (opened === ticket) {
      dialog.close()
      clearDialog()
    }
    const url = previews.get(ticket)
    if (url) URL.revokeObjectURL(url)
    previews.delete(ticket)
  }

  return {
    async prepare(ticket, file, current) {
      const blob = await rasterPreviewBlob(file).catch(() => undefined)
      if (blob && current()) {
        previews.set(ticket, URL.createObjectURL(blob))
        return true
      }
      return false
    },
    retain(tickets) {
      for (const ticket of previews.keys()) if (!tickets.has(ticket)) discard(ticket)
    },
    discard,
    has(ticket) { return previews.has(ticket) },
    chip(file, uploading) {
      const url = previews.get(file.ticket)
      if (!url) return
      const chip = document.createElement('div')
      chip.className = 'draft-image-chip'
      const open = document.createElement('button')
      open.type = 'button'
      open.className = 'draft-image-open'
      open.dataset.previewTicket = file.ticket
      open.setAttribute('aria-label', 'View image: ' + file.name)
      open.setAttribute('aria-busy', String(uploading))
      open.title = file.name
      const thumbnail = document.createElement('img')
      thumbnail.src = url
      thumbnail.alt = file.name
      open.append(thumbnail)
      open.onclick = () => {
        if (previews.get(file.ticket) !== url || dialog.open) return
        opened = file.ticket
        opener = open
        title.textContent = file.name
        image.alt = file.name
        image.src = url
        dialog.showModal()
      }
      if (uploading) {
        const pending = document.createElement('span')
        pending.className = 'draft-image-pending'
        pending.textContent = 'Uploading…'
        chip.append(open, pending)
      } else {
        chip.append(open)
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'draft-image-remove'
      button.textContent = '×'
      button.setAttribute('aria-label', 'Remove ' + file.name)
      button.onclick = () => remove(file.ticket)
      chip.append(button)
      return chip
    },
    dispose() {
      for (const ticket of previews.keys()) discard(ticket)
      dialog.remove()
    }
  }
}

module.exports = { mountDraftImages }
