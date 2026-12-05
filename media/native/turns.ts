import { nativeChatTurnDiffs } from '../../vendor/native-chat/src/shared/native-chat/tools/native-chat-turn-diffs'
import { projectStructuredItemToNativeChat } from '../../vendor/native-chat/src/shared/agent-session/view/structured-agent-session-projection'
import { nativeChatRowOffersRewind } from '../../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-rewind-eligibility'
import { isRootAgentJournalItem } from '../../vendor/native-chat/src/shared/agent-session/journal/agent-session-journal-producer'
import { nativeChatTurnMembership } from '../../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-turn-membership'
import { selectStructuredAgentTurnBars } from '../../vendor/native-chat/src/shared/agent-session/view/structured-agent-session-turn-timing'
import type { AgentJournalRenderItem, AgentJournalSubmission } from '../../vendor/native-chat/src/shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionLatestTurn } from '../../vendor/native-chat/src/shared/agent-session/agent-session-wire'

export function projectTurns(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  latestTurn?: AgentSessionLatestTurn
) {
  const projected = items.flatMap(row => {
    const message = projectStructuredItemToNativeChat(row)
    return message ? [{ row, message }] : []
  })
  const messages = projected.map(({ message }) => message)
  const { turnKeys, drawOrder, unresolvedRowIds, liveTurnKey, partialTurnKey } =
    nativeChatTurnMembership(messages, { items, submissions, latestTurn })
  const entries = (drawOrder ?? projected.map((_, index) => index)).map(index => ({
    row: projected[index].row,
    rewind: isRootAgentJournalItem(projected[index].row) &&
      nativeChatRowOffersRewind(projected[index].message, { depth: 0, turnKey: turnKeys[index] }, false),
    turn: unresolvedRowIds?.has(projected[index].message.id) ? undefined : turnKeys[index]
  }))
  const shown = new Set(entries.map(({ row }) => row.itemId))
  for (const row of items) {
    if (!shown.has(row.itemId) && row.body.kind !== 'turn') {
      const next = entries.findIndex(entry => entry.row.sequence > row.sequence)
      entries.splice(next < 0 ? entries.length : next, 0, { row, turn: undefined, rewind: false })
    }
  }
  const { settledTurns } = selectStructuredAgentTurnBars(items, submissions, latestTurn?.turn.turnId ?? null, latestTurn)
  return { entries, settledTurns, liveTurnKey, diffs: nativeChatTurnDiffs(messages, turnKeys, undefined, partialTurnKey) }
}

export function projectPromptHistory(items: readonly AgentJournalRenderItem[]) {
  return items.flatMap(row => {
    if (row.body.kind !== 'message' || row.body.role !== 'user') return []
    const message = projectStructuredItemToNativeChat(row)
    return message ? [message] : []
  })
}
