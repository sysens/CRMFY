export type WorkspaceRealtimeScope = "inbox" | "deals" | "leads" | "notifications"

const PRIVATE_WORKSPACE_PREFIX = "private-workspace-"
const PRIVATE_USER_PREFIX = "private-user-"

const VALID_SCOPES: ReadonlySet<WorkspaceRealtimeScope> = new Set([
  "inbox",
  "deals",
  "leads",
  "notifications",
])

export function getPrivateWorkspaceChannel(
  workspaceId: string,
  scope: WorkspaceRealtimeScope
): string {
  return `${PRIVATE_WORKSPACE_PREFIX}${workspaceId}-${scope}`
}

export function getPrivateUserChannel(userId: string): string {
  return `${PRIVATE_USER_PREFIX}${userId}`
}

export function parsePrivateWorkspaceScope(
  channelName: string,
  workspaceId: string
): WorkspaceRealtimeScope | null {
  const prefix = `${PRIVATE_WORKSPACE_PREFIX}${workspaceId}-`
  if (!channelName.startsWith(prefix)) {
    return null
  }

  const scope = channelName.slice(prefix.length)
  if (!VALID_SCOPES.has(scope as WorkspaceRealtimeScope)) {
    return null
  }

  return scope as WorkspaceRealtimeScope
}

export function isPrivateUserChannel(channelName: string, userId: string): boolean {
  return channelName === getPrivateUserChannel(userId)
}

export function getRealtimeScopeForEvent(event: string): WorkspaceRealtimeScope {
  switch (event) {
    case "message.received":
    case "message:new":
    case "message.created":
    case "message.sent":
    case "message.read":
    case "conversation.updated":
    case "conversation_updated":
    case "typing":
    case "user.status":
    case "telegram.session_terminated":
    case "telegram.auth_code_sent":
    case "telegram.user_info_updated":
    case "telegram.user_info_failed":
      return "inbox"
    case "deal.updated":
    case "deal.created":
    case "deal_created":
    case "deal_updated":
    case "deal:change":
    case "deal.stage_changed":
      return "deals"
    case "lead.created":
    case "lead.updated":
    case "lead_created":
    case "lead_updated":
      return "leads"
    case "notification":
    case "TASK_REMINDER":
    case "task_reminder":
    case "contact_updated":
    default:
      return "notifications"
  }
}
