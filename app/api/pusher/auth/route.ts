import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { getPusherServer } from "@/lib/server/pusher"

export async function POST(req: NextRequest) {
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

  const expectedChannel = `private-workspace-${auth.workspace?.id}`
  if (channelName !== expectedChannel) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const authResponse = pusher.authorizeChannel(socketId, channelName, {
    user_id: auth.user.id,
    user_info: {
      name: auth.user.name,
      email: auth.user.email,
    },
  })

  return NextResponse.json(authResponse)
}
