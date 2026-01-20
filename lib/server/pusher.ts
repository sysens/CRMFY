import Pusher from "pusher"

export const pusher = new Pusher({
  appId: process.env.PUSHER_APP_ID!,
  key: process.env.NEXT_PUBLIC_PUSHER_KEY!,
  secret: process.env.PUSHER_SECRET!,
  cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
  useTLS: true,
})

export async function broadcastToWorkspace(
  workspaceId: string,
  event: string,
  data: any
) {
  try {
    await pusher.trigger(`workspace-${workspaceId}`, event, data)
  } catch (error) {
    console.error("Failed to broadcast to workspace:", error)
  }
}

export async function sendRealtimeNotification(
  workspaceId: string,
  event: string,
  data: any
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
