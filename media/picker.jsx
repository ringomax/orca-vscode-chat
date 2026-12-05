import React, { useLayoutEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { PickerListbox, PickerOptionButton } from '../vendor/native-picker/PickerParts'
import {
  applyMentionSuggestion, deriveComposerAutocomplete
} from '../vendor/native-picker/shared/native-chat/input/composer/native-chat-composer-autocomplete'
import { applyPickerSuggestion } from '../vendor/native-picker/shared/native-chat/input/composer/native-chat-picker-triggers'

import { botMentionToken } from '../vendor/native-chat/src/shared/bots/bot-mention-context'
import { withFolderPaths } from '../vendor/native-picker/shared/quick-open/quick-open-folder-paths'
import { getPreparedQuickOpenFiles, rankQuickOpenFiles } from '../vendor/native-picker/shared/quick-open/quick-open-path-search'

function Menu({ listboxId, items, active, busy, unavailable, choose, hover }) {
  const activeItemRef = useRef(null)
  useLayoutEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active, items])
  return <PickerListbox id={listboxId} maxHeight="min(330px, 50vh)">
    {items.map((item, index) => <PickerOptionButton key={item.id} id={listboxId + '-' + index}
      activeItemRef={activeItemRef} selected={index === active} onChoose={() => choose(index)}
      onHover={() => hover(index)}>
      <span>{item.token || item.name}</span>
      {item.description && <small>{item.description}</small>}
    </PickerOptionButton>)}
    {!items.length && <div className="picker-status" role="status">
      {busy ? 'Loading suggestions…' : unavailable ? 'Suggestions unavailable for this chat.' : 'No matching suggestions.'}
    </div>}
  </PickerListbox>
}

export function createComposerPicker(getInput, field, marker, emit, changed, listboxId = 'orca-composer-suggestions') {
  const root = createRoot(marker)
  let session
  let agent
  let query
  let dismissed
  let result
  const catalog = new Map()
  let requestId = 0
  let active = 0
  let items = []
  let composing = false
  let drilled

  function openBotChats(bot) {
    drilled = { bot, trigger: query.triggerKey, busy: true }
    active = 0
    emit('picker', { mode: 'botChats', botId: bot.id, requestId: ++requestId })
    refresh()
  }

  function choose(index, dispatch = true) {
    const draft = getInput()
    const item = items[index]
    if (!item || !query || composing || !field.contains(document.activeElement)) return
    if (dispatch && query.dispatchable && item.kind === 'command' && item.name !== 'btw') {
      dismissed = query.triggerKey
      emit('nativeCommand', { command: item.name })
      refresh()
      return
    }
    if (item.kind === 'botChats') {
      openBotChats(item.bot)
      return
    }
    if (item.kind === 'bot' || item.kind === 'botChat') {
      const start = draft.selectionStart - query.query.length - 1
      draft.insertMention(start, draft.selectionStart, botMentionToken(item.bot, item.chatId))
      drilled = undefined
      changed()
      refresh()
      return
    }
    const next = query.mode === 'mention'
      ? applyMentionSuggestion(draft.value, draft.selectionStart, item.path)
      : applyPickerSuggestion(draft.value, draft.selectionStart, item)
    if (item.kind === 'skill' && next.insertedToken && draft.insertSkill) {
      const start = next.caret - next.insertedToken.length - 1
      draft.insertSkill(start, next.replacedEnd, next.insertedToken, item.path)
    } else if (query.mode === 'mention' && draft.insertMention) {
      draft.insertMention(query.mentionStart ?? draft.selectionStart - query.query.length - 1,
        draft.selectionStart, next.draft.slice(draft.selectionStart - query.query.length - 1, next.caret - 1))
    } else {
      draft.value = next.draft
      draft.setSelectionRange(next.caret, next.caret)
    }
    changed()
    refresh()
  }

  function refresh() {
    const draft = getInput()
    const editor = field.querySelector('[data-native-chat-prompt-editor]')
    if (!draft || !editor) return
    editor.setAttribute('aria-autocomplete', 'list')
    editor.setAttribute('aria-controls', listboxId)
    const profile = agent ? { skillPrefix: agent === 'codex' ? '$' : '/' } : null
    const cachedCommands = catalog.get('slash')
    const commands = cachedCommands?.commands ?? result?.commands ?? []
    const clean = commands.map(item => ({ ...item, name: item.name.replace(/^\//, '') }))
    query = !session || composing || draft.selectionStart !== draft.selectionEnd ||
      !field.contains(document.activeElement) || draft.disabled ? { mode: 'none' } :
      deriveComposerAutocomplete(draft.value, draft.selectionStart,
        clean.filter(item => item.kind === 'command'), [], profile, undefined, dismissed,
        clean.filter(item => item.kind === 'skill'))
    if (query.mode === 'none') {
      if (!composing && !/(?:^|\s)[@/$]\S*$/.test(draft.value.slice(0, draft.selectionStart))) dismissed = undefined
      editor.setAttribute('aria-expanded', 'false')
      editor.removeAttribute('aria-activedescendant')
      drilled = undefined
      root.render(null)
      if (result) { requestId++; result = undefined }
      return
    }
    if (result?.trigger !== query.triggerKey) {
      const cached = catalog.get(query.mode)
      const id = ++requestId
      result = cached ? { ...cached, trigger: query.triggerKey } : { trigger: query.triggerKey, busy: true }
      active = 0
      emit('picker', { mode: query.mode, requestId: id })
    }
    if (query.mode === 'mention') {
      const paths = withFolderPaths(result.files ?? [])
      if (drilled?.trigger === query.triggerKey) {
        items = (drilled.chats ?? []).map(chat => ({
          kind: 'botChat', bot: drilled.bot, id: 'chat:' + chat.id,
          chatId: chat.home ? undefined : chat.id, name: chat.title
        }))
      } else {
        drilled = undefined
        const bots = (result.bots ?? []).filter(bot => bot.name.toLowerCase().includes(query.query.toLowerCase()))
        items = [
          ...bots.flatMap(bot => [
            { kind: 'bot', bot, id: 'bot:' + bot.id, name: bot.name },
            { kind: 'botChats', bot, id: 'botChats:' + bot.id, name: 'Chats · ' + bot.name }
          ]),
          ...rankQuickOpenFiles(query.query, getPreparedQuickOpenFiles(paths), 20)
            .map(({ path }) => ({ id: path, name: path, path }))
        ]
      }
    } else {
      items = query.items
    }
    active = Math.min(active, Math.max(items.length - 1, 0))
    editor.setAttribute('aria-expanded', 'true')
    if (items.length) editor.setAttribute('aria-activedescendant', listboxId + '-' + active)
    else editor.removeAttribute('aria-activedescendant')
    root.render(<Menu listboxId={listboxId} items={items} active={active} busy={(drilled ?? result).busy} unavailable={(drilled ?? result).unavailable}
      choose={choose} hover={index => { active = index; refresh() }} />)
  }

  field.addEventListener('compositionstart', () => { composing = true; refresh() })
  field.addEventListener('compositionend', () => { composing = false; refresh() })
  for (const event of ['focusin', 'focusout', 'click']) field.addEventListener(event, refresh)
  field.addEventListener('keyup', event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) refresh()
  })

  return {
    dispose() { root.unmount() },
    refresh,
    update(nextSession, nextAgent) {
      if (session !== nextSession) {
        session = nextSession
        result = undefined
        catalog.clear()
        dismissed = undefined
        requestId++
      }
      agent = nextAgent
      refresh()
    },
    receive(frame) {
      if (frame.id !== session || frame.requestId !== requestId || !result) return
      if (drilled) {
        drilled = { ...drilled, chats: frame.chats, unavailable: frame.unavailable, busy: false }
        refresh()
        return
      }
      result = { ...result, ...frame, busy: false }
      if (!frame.unavailable) catalog.set(query.mode, result)
      else catalog.delete(query.mode)
      refresh()
    },
    key(event) {
      if (composing || event.isComposing || event.keyCode === 229) {
        if (event.key === 'Enter') event.preventDefault()
        return true
      }
      if (!query || query.mode === 'none' || event.defaultPrevented) return false
      if (event.key === 'Escape') {
        event.preventDefault()
        if (drilled) drilled = undefined
        else dismissed = query.triggerKey
        refresh()
        return true
      }
      if (!event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const item = items[active]
        if (event.key === 'ArrowRight' && (item?.kind === 'bot' || item?.kind === 'botChats')) {
          event.preventDefault()
          openBotChats(item.bot)
          return true
        }
        if (event.key === 'ArrowLeft' && drilled) {
          event.preventDefault()
          drilled = undefined
          refresh()
          return true
        }
      }
      if (['ArrowDown', 'ArrowUp'].includes(event.key) && items.length) {
        event.preventDefault()
        active = (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        refresh()
        return true
      }
      if (!event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey &&
          (event.key === 'Enter' || (event.key === 'Tab' && items.length))) {
        event.preventDefault()
        if (items.length) choose(active, event.key === 'Enter')
        return true
      }
      return false
    }
  }
}
