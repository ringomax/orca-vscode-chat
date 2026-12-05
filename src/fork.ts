import {
  nativeChatForkInventory, nativeChatForkRequiresInheritedOriginal, nativeChatRowOffersFork,
  type NativeChatForkSupport
} from '../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-fork-offer'
import {
  agentSessionContextFloorSequence, latestAgentSessionContextClearSequence
} from '../vendor/native-chat/src/shared/agent-session/conversation-context/agent-session-context-clear'
import { projectStructuredAgentSessionMessages } from '../vendor/native-chat/src/shared/agent-session/view/structured-agent-session-message-projection'
import { nativeChatTurnMembership, type NativeChatTurnJournal } from '../vendor/native-chat/src/shared/native-chat/transcript/turns/native-chat-turn-membership'

export function forkRows(
  journal: NativeChatTurnJournal,
  support: NativeChatForkSupport,
  floor: Parameters<typeof agentSessionContextFloorSequence>[0],
  epoch: string
) {
  const { items, submissions, latestTurn } = journal
  const messages = projectStructuredAgentSessionMessages(items, [], submissions)
  const { turnKeys, liveTurnKey } = nativeChatTurnMembership(messages, journal)
  const latestTurnKey = turnKeys.findLast(key => key !== undefined)
  const chat = {
    ...nativeChatForkInventory(items),
    support,
    contextFloorSequence: Math.max(agentSessionContextFloorSequence(floor, epoch),
      latestAgentSessionContextClearSequence(items))
  }
  const lastReply = new Map()
  for (const [index, message] of messages.entries()) {
    const turn = turnKeys[index]
    if (turn !== undefined && nativeChatRowOffersFork({
      message,
      inSubagentSection: false,
      turnWorking: turn === liveTurnKey && latestTurn?.turn.state === 'running',
      inLatestTurn: turn === latestTurnKey
    }, chat)) lastReply.set(turn, message.id)
  }
  return new Set<string>(lastReply.values())
}

export function needsOriginalFork(journal: NativeChatTurnJournal, mode: 'tip' | 'checkpoint', itemId: string) {
  return nativeChatForkRequiresInheritedOriginal(journal.items, mode, itemId, journal)
}
