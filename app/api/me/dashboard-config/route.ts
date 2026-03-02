import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"

// Layout config for grid positioning
const layoutItemSchema = z.object({
  i: z.string(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
})

// Widget config for visibility and ordering
const widgetConfigSchema = z.object({
  id: z.string(),
  label: z.string(),
  visible: z.boolean(),
})

const dashboardConfigSchema = z.object({
  layout: z.array(z.union([layoutItemSchema, widgetConfigSchema])).max(50),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const user = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: { dashboardConfig: true }
  })

  return NextResponse.json(user?.dashboardConfig || { layout: [] })
}, { requireCsrf: false })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const body = await req.json().catch(() => null)
    const parsed = dashboardConfigSchema.safeParse(body)
    
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { layout } = parsed.data

    await prisma.user.update({
      where: { id: auth.user.id },
      data: {
        dashboardConfig: { layout }
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
})
