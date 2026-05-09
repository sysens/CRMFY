import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { downloadFile, resolveStoredObjectKey } from "@/lib/server/storage"

export const runtime = "nodejs"

function getContentType(key: string): string {
  const normalizedKey = key.toLowerCase()
  if (normalizedKey.endsWith(".jpg") || normalizedKey.endsWith(".jpeg")) return "image/jpeg"
  if (normalizedKey.endsWith(".png")) return "image/png"
  if (normalizedKey.endsWith(".webp")) return "image/webp"
  if (normalizedKey.endsWith(".gif")) return "image/gif"
  if (normalizedKey.endsWith(".pdf")) return "application/pdf"
  return "application/octet-stream"
}

function canReadStorageKey(key: string, workspaceId: string): boolean {
  const normalizedKey = key.replace(/^\/+/, "")
  return (
    normalizedKey.startsWith(`uploads/${workspaceId}/`) ||
    normalizedKey.startsWith(`avatars/${workspaceId}/`) ||
    normalizedKey.startsWith("uploads/public/")
  )
}

export const GET = withAuth(async (req: NextRequest, auth) => {
  const rawKey = req.nextUrl.searchParams.get("key")
  if (!rawKey?.trim()) {
    return NextResponse.json({ error: "Storage key is required" }, { status: 400 })
  }

  const key = resolveStoredObjectKey(rawKey)
  if (!canReadStorageKey(key, auth.workspace.id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const buffer = await downloadFile(key)
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Cache-Control": "private, max-age=300",
      "Content-Type": getContentType(key),
    },
  })
}, { requireCsrf: false })
