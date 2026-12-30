/**
 * POST /api/utel/account/test
 * Test Utel credentials without saving them.
 */

import { NextRequest, NextResponse } from "next/server"

import { createHandler } from "@/lib/server/api-utils"
import { utelTestConnection } from "@/lib/server/utel/client"
import { utelCredentialsSchema } from "@/lib/server/utel/types"

export const POST = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin tekshira oladi" }, { status: 403 })
  }

  const parsed = utelCredentialsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validatsiya xatosi", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const result = await utelTestConnection(parsed.data)
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 })
  }

  // Don't return the access token to the client — just confirmation
  return NextResponse.json({
    ok: true,
    data: {
      apiBaseUrl: result.apiBaseUrl,
      domain: result.domain,
    },
  })
})
