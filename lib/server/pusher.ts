import Pusher from "pusher"

import { logger } from "./logger"
import {
  getPrivateUserChannel,
  getPrivateWorkspaceChannel,
  getRealtimeScopeForEvent,
} from "@/lib/shared/realtime-channels"

let pusherInstance: Pusher | null = null
let pusherUnavailableLogged = false

function createPusher(): Pusher | null {
  const appId = process.env.PUSHER_APP_ID
  const key = process.env.NEXT_PUBLIC_PUSHER_KEY
  const secret = process.env.PUSHER_SECRET
  const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER

  if (!appId || !key || !secret || !cluster) {
    if (!pusherUnavailableLogged) {
      logger.warn(
        "[pusher] PUSHER_APP_ID/NEXT_PUBLIC_PUSHER_KEY/PUSHER_SECRET/NEXT_PUBLIC_PUSHER_CLUSTER missing; realtime disabled"
      )
      pusherUnavailableLogged = true
    }
    return null
  }

  pusherUnavailableLogged = false
  return new Pusher({
    appId,
    key,
    secret,
    cluster,
    useTLS: true,
  })
}

export function getPusherServer(): Pusher | null {
  if (!pusherInstance) {
    pusherInstance = createPusher()
  }
  return pusherInstance
}

export function getPusherInstance() {
  return getPusherServer()
}

async function triggerChannels(channels: string[], event: string, data: unknown) {
  const pusher = getPusherServer()
  if (!pusher) return

  if (channels.length === 0) return

  try {
    await pusher.trigger(channels, event, data)
  } catch (error) {
    logger.error({ err: error, channels, event }, "Failed to broadcast realtime event")
  }
}

export async function broadcastToWorkspace(
  workspaceId: string,
  event: string,
  data: unknown
) {
  const scope = getRealtimeScopeForEvent(event)
  const channels = [getPrivateWorkspaceChannel(workspaceId, scope)]

  if (process.env.PUSHER_ENABLE_PUBLIC_WORKSPACE_CHANNEL === "true") {
    channels.push(`workspace-${workspaceId}`)
  }

  await triggerChannels(channels, event, data)
}

export async function broadcastToUser(userId: string, event: string, data: unknown) {
  await triggerChannels([getPrivateUserChannel(userId)], event, data)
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
  data: unknown,
  options?: { userId?: string | null }
) {
  if (options?.userId) {
    await broadcastToUser(options.userId, event, data)
    return
  }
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
  await sendRealtimeNotification(workspaceId, "TASK_REMINDER", taskData, {
    userId: taskData.assignedToId,
  })
}
