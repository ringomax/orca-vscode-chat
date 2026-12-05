export {
  AGENT_SESSION_ATTACHMENT_MAX_BYTES,
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES,
  agentSessionAttachmentUploadIdOfPath,
  isCommittedAgentSessionAttachmentPath
} from '../vendor/native-chat/src/shared/agent-session/agent-session-attachments'
export { isAgentInlineImagePath } from '../vendor/native-chat/src/shared/native-chat/input/composer/agent-inline-image-types'
export { getAgentImageHandling } from '../vendor/native-chat/src/shared/native-chat/input/composer/agent-image-paste'
