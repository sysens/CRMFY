import Pusher from "pusher"
import { logger } from "./logger"

export const pusher = new Pusher({
  appId: process.env.PUSHER_APP_ID!,
  key: process.env.NEXT_PUBLIC_PUSHER_KEY!,
  secret: process.env.PUSHER_SECRET!,
  cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
  useTLS: true,
})

// Aliases for backward compatibility
export function getPusherInstance() {
  return pusher
}

export function getPusherServer() {
  return pusher
}

/** Inbox va boshqa clientlar obuna bo'lgan kanal (auth kerak). */
const PRIVATE_WORKSPACE_PREFIX = 'private-workspace-'
/** Eski / dashboard obunachilari uchun public kanal (backward compat). */
const PUBLIC_WORKSPACE_PREFIX = 'workspace-'

export async function broadcastToWorkspace(
  workspaceId: string,
  event: string,
  data: unknown
) {
  const privateChannel = `${PRIVATE_WORKSPACE_PREFIX}${workspaceId}`
  const publicChannel = `${PUBLIC_WORKSPACE_PREFIX}${workspaceId}`
  try {
    await pusher.trigger([privateChannel, publicChannel], event, data)
  } catch (error) {
    logger.error({ err: error, workspaceId, event }, "Failed to broadcast to workspace")
  }
}

export async function broadcastTypingIndicator(
  workspaceId: string,
  data: {
    userId: string
    conversationId: string
    isTyping: boolean
  }
) {
  await broadcastToWorkspace(workspaceId, "typing", data)
}

export async function sendRealtimeNotification(
  workspaceId: string,
  event: string,
  data: unknown
) {
  await broadcastToWorkspace(workspaceId, event, data)
}

export async function sendTaskReminder(
  workspaceId: string,
  taskData: {
    title: string
    description?: string
    dueAt: Date
    assignedToId: string
  }
) {
  await sendRealtimeNotification(workspaceId, "TASK_REMINDER", taskData)
}

