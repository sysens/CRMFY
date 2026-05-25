import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { createHandler } from "@/lib/server/api-utils"
import {
  listUtelExtensions,
  syncUtelExtensions,
  updateUtelExtensionMapping,
} from "@/lib/server/utel/service"

const mappingSchema = z.object({
  mappingId: z.string().min(1),
  userId: z.string().min(1).nullable().optional(),
  softphoneEnabled: z.boolean().optional(),
})

export const GET = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin ko'ra oladi" }, { status: 403 })
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "true"
  if (refresh) {
    const result = await syncUtelExtensions({ workspaceId: auth.workspace!.id })
    if (!result.success) {
      return NextResponse.json({ error: result.error ?? "Utel extension sync xatoligi" }, { status: 400 })
    }
  }

  const data = await listUtelExtensions({ workspaceId: auth.workspace!.id })
  return NextResponse.json({ data })
})

export const POST = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin o'zgartira oladi" }, { status: 403 })
  }

  const parsed = mappingSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Validatsiya xatosi", issues: parsed.error.flatten() }, { status: 400 })
  }

  const result = await updateUtelExtensionMapping({
    workspaceId: auth.workspace!.id,
    mappingId: parsed.data.mappingId,
    ...(parsed.data.userId !== undefined ? { userId: parsed.data.userId } : {}),
    ...(parsed.data.softphoneEnabled !== undefined ? { softphoneEnabled: parsed.data.softphoneEnabled } : {}),
  })

  if (!result.success) {
    return NextResponse.json({ error: result.error ?? "Utel extension mapping saqlash xatoligi" }, { status: 400 })
  }

  return NextResponse.json({ data: { updated: true } })
})
