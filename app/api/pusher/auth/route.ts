import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { getPusherServer } from "@/lib/server/pusher"
import { logger } from "@/lib/server/logger"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  getPrivateUserChannel,
  getPrivateWorkspaceChannel,
  parsePrivateWorkspaceScope,
  type WorkspaceRealtimeScope,
} from "@/lib/shared/realtime-channels"

const PUSHER_AUTH_NOTICE_MS = 500

function readPositiveMsEnv(name: string, fallbackMs: number): number {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs
}

const PUSHER_AUTH_WARN_MS = readPositiveMsEnv("PUSHER_AUTH_WARN_MS", 1000)

async function canSubscribeToWorkspaceScope(
  auth: NonNullable<Awaited<ReturnType<typeof getAuth>>>,
  scope: WorkspaceRealtimeScope
): Promise<boolean> {
  if (auth.user.isAdmin || auth.membership?.role === "admin") {
    return true
  }

  switch (scope) {
    case "inbox":
      return hasPermissionForAuth(auth, "inbox:view_all")
    case "deals":
      return hasPermissionForAuth(auth, "deals:view_all")
    case "leads":
      return hasResourceActionForAuth(auth, "leads", "view")
    case "notifications":
      return hasPermissionForAuth(auth, "workspace:manage")
    default:
      return false
  }
}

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

  const formData = await req.formData().catch(() => null)
  const socketId = formData?.get("socket_id")
  const channelName = formData?.get("channel_name")

  // pusher kutubxonasi boshqa ko'rinishdagi socket_id'da xato otadi
  if (typeof socketId !== "string" || !/^\d+\.\d+$/.test(socketId) || typeof channelName !== "string" || !channelName) {
    return NextResponse.json({ error: "Invalid socket_id or channel_name" }, { status: 400 })
  }

  const workspaceId = auth.workspace?.id ?? null
  const expectedUserChannel = getPrivateUserChannel(auth.user.id)
  const workspaceScope = workspaceId
    ? parsePrivateWorkspaceScope(channelName, workspaceId)
    : null
  const expectedWorkspaceChannel = workspaceId && workspaceScope
    ? getPrivateWorkspaceChannel(workspaceId, workspaceScope)
    : null

  if (channelName !== expectedUserChannel && channelName !== expectedWorkspaceChannel) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  if (expectedWorkspaceChannel && workspaceScope) {
    if (!(await canSubscribeToWorkspaceScope(auth, workspaceScope))) {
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
  if (latencyMs >= PUSHER_AUTH_WARN_MS) {
    logger.warn(logData, "Pusher auth slow")
  } else if (latencyMs >= PUSHER_AUTH_NOTICE_MS) {
    logger.info(logData, "Pusher auth latency notice")
  } else {
    logger.debug(logData, "Pusher auth ok")
  }

  return NextResponse.json(authResponse)
}
