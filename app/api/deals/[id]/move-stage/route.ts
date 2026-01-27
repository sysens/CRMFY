import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"

const moveSchema = z.object({
  stageId: z.string().min(1),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = moveSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id

  try {
    const updatedDeal = await dealService.moveStage(id, workspaceId, parsed.data.stageId, auth.user.id)
    const result = await serializeDeal(workspaceId, updatedDeal.id)
    return NextResponse.json({ deal: result })
  } catch (error) {
    if (error instanceof Error && error.message === "Deal not found") {
        return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to move stage" }, { status: 400 })
  }
}