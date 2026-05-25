import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { createHandler } from "@/lib/server/api-utils"
import { syncUtelCallHistory } from "@/lib/server/utel/service"

const syncSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  pagesLimit: z.number().int().min(1).max(100).optional(),
})

export const POST = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin sync qila oladi" }, { status: 403 })
  }

  const parsed = syncSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "Validatsiya xatosi", issues: parsed.error.flatten() }, { status: 400 })
  }

  const result = await syncUtelCallHistory({
    workspaceId: auth.workspace!.id,
    from: parsed.data.from,
    to: parsed.data.to,
    pagesLimit: parsed.data.pagesLimit,
  })

  if (!result.success) {
    return NextResponse.json({ error: result.error ?? "Utel call history sync xatoligi" }, { status: 400 })
  }

  return NextResponse.json({ data: result })
})
