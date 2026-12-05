import { Bot } from 'lucide-react'

// The portable sidebar has no Desktop agent icon theme or installed icon packs.
export function AgentTypeIcon({ className }: { className?: string }) {
  return <Bot className={className} aria-hidden="true" />
}

export const BotAvatarTile = AgentTypeIcon
