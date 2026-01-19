import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"

const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace nomi majburiy").max(100),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  const parsed = workspaceSchema.safeParse(body)
  
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message || "Invalid body" }, { status: 400 })
  }

  const { name } = parsed.data

  // Check if user already has a workspace (e.g. created by admin)
  const existingMembership = await prisma.workspaceMember.findFirst({
    where: { userId: auth.user.id },
    include: { workspace: true }
  })

  let workspace;

  if (existingMembership) {
    // Update existing workspace
    workspace = await prisma.workspace.update({
      where: { id: existingMembership.workspaceId },
      data: { name }
    })
  } else {
    // Create new workspace
    workspace = await prisma.workspace.create({
      data: {
        name,
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days trial
      }
    })

    // Add user as admin member
    await prisma.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: auth.user.id,
        role: 'admin'
      }
    })
  }

  // Update current session to include this workspaceId
  await prisma.session.update({
    where: { id: auth.session.id },
    data: { workspaceId: workspace.id }
  })

  return NextResponse.json({ success: true, workspaceId: workspace.id })
}
