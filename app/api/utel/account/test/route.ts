/**
 * POST /api/utel/account/test
 * Test Utel credentials without saving them.
 */

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { createHandler } from "@/lib/server/api-utils"
import { utelTestConnection } from "@/lib/server/utel/client"

const schema = z.object({
  subdomain: z.string().min(2).max(64).regex(/^[a-z0-9]+$/i),
  email: z.string().email(),
  password: z.string().min(4),
})

export const POST = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin tekshira oladi" }, { status: 403 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Validatsiya xatosi", issues: parsed.error.flatten() }, { status: 400 })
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
