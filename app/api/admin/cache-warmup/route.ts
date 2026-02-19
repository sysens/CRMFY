import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { getWarmupStatus } = await import("@/scripts/cache-warmup")
  const status = await getWarmupStatus()
  return NextResponse.json(status)
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const { runCacheWarmup } = await import("@/scripts/cache-warmup")
    const stats = await runCacheWarmup({ activeOnly: true, limit: 50 })
    return NextResponse.json({ success: true, stats })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Warmup failed" },
      { status: 500 }
    )
  }
}
