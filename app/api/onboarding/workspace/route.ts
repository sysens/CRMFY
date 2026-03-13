import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { hasPermissionForAuth } from "@/lib/server/permissions"

const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace nomi majburiy").max(100),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsed = workspaceSchema.safeParse(body)
  
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message || "Invalid body" }, { status: 400 })
  }

  const { name } = parsed.data

  const activeWorkspaceId = auth.membership?.workspaceId ?? auth.workspace?.id ?? null

  let workspace

  if (activeWorkspaceId) {
    const canManageWorkspace = await hasPermissionForAuth(auth, "workspace:manage")
    if (!canManageWorkspace) {
      return NextResponse.json({ error: "Workspace nomini o'zgartirishga ruxsat yo'q" }, { status: 403 })
    }

    // Update existing workspace
    workspace = await prisma.workspace.update({
      where: { id: activeWorkspaceId },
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
    const adminRole = await ensureWorkspaceAdminRole(workspace.id)
    await prisma.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: auth.user.id,
        role: 'admin',
        customRoleId: adminRole.id,
      }
    })

    // Create default pipeline with stages
    await prisma.pipeline.create({
      data: {
        name: "Sotuv voronkasi",
        workspaceId: workspace.id,
        stages: {
          create: [
            { name: "Yangi", color: "#3B82F6", order: 0, stageType: "normal" },
            { name: "Aloqa qilindi", color: "#8B5CF6", order: 1, stageType: "normal" },
            { name: "Taklif yuborildi", color: "#EC4899", order: 2, stageType: "normal" },
            { name: "Muzokara", color: "#F59E0B", order: 3, stageType: "normal" },
            { name: "Yopildi (Muvaffaqiyatli)", color: "#10B981", order: 4, stageType: "won" },
            { name: "Yopildi (Rad etildi)", color: "#EF4444", order: 5, stageType: "lost" },
          ]
        }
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
