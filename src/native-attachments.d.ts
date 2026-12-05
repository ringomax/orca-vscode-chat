// This adapter exposes the attachment API of the vendored, build-only Orca source subset.
export const AGENT_SESSION_ATTACHMENT_MAX_BYTES: number
export const AGENT_SESSION_ATTACHMENT_CHUNK_BYTES: number
export const AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT: number
export const AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES: number
export function agentSessionAttachmentUploadIdOfPath(path: string): string | undefined
export function isCommittedAgentSessionAttachmentPath(path: string): boolean
export function isAgentInlineImagePath(path: string): boolean
export function getAgentImageHandling(agent: string | null | undefined): 'attachment' | 'unsupported'
