import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { canReadStorageKey, resolveStoredObjectKey } from "@/lib/server/storage"
import { storedFileResponse } from "@/lib/server/stored-file-response"

export const runtime = "nodejs"

export const GET = withAuth(async (req: NextRequest, auth) => {
  const rawKey = req.nextUrl.searchParams.get("key")
  if (!rawKey?.trim()) {
    return NextResponse.json({ error: "Storage key is required" }, { status: 400 })
  }

  const key = resolveStoredObjectKey(rawKey)
  if (!canReadStorageKey(key, auth.workspace.id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  return storedFileResponse(key, req.headers.get("range"))
}, { requireCsrf: false })
