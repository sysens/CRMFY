import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { getPusherServer } from "@/lib/server/pusher"
import { logger } from "@/lib/server/logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

const WORKSPACE_REALTIME_VIEW_RESOURCES = [
  "inbox",
  "deals",
  "leads",
  "contacts",
  "tasks",
  "analytics",
  "applications",
  "universities",
  "reports",
  "workflows",
  "automations",
  "settings",
] as const

export async function POST(req: NextRequest) {
  const startedAt = Date.now()
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const pusher = getPusherServer()
  if (!pusher) {
    return NextResponse.json({ error: "Pusher not configured" }, { status: 500 })
  }

  const formData = await req.formData()
  const socketId = formData.get("socket_id") as string
  const channelName = formData.get("channel_name") as string

  if (!socketId || !channelName) {
    return NextResponse.json({ error: "Missing socket_id or channel_name" }, { status: 400 })
  }

  const expectedWorkspaceChannel = auth.workspace?.id
    ? `private-workspace-${auth.workspace.id}`
    : null
  const expectedUserChannel = `private-user-${auth.user.id}`
  if (channelName !== expectedWorkspaceChannel && channelName !== expectedUserChannel) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (channelName === expectedWorkspaceChannel) {
    const viewChecks = await Promise.all(
      WORKSPACE_REALTIME_VIEW_RESOURCES.map((resource) =>
        hasResourceActionForAuth(auth, resource, "view")
      )
    )
    if (!viewChecks.some(Boolean)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const authResponse = pusher.authorizeChannel(socketId, channelName, {
    user_id: auth.user.id,
    user_info: {
      name: auth.user.name,
      email: auth.user.email,
    },
  })

  const latencyMs = Date.now() - startedAt
  const logData = {
    workspaceId: auth.workspace?.id,
    userId: auth.user.id,
    channelName,
    latencyMs,
  }
  if (latencyMs >= 500) {
    logger.warn(logData, "Pusher auth slow")
  } else {
    logger.debug(logData, "Pusher auth ok")
  }

  return NextResponse.json(authResponse)
}
