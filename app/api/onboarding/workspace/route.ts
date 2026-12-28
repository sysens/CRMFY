import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { buildWorkspaceSettingsData, ensureIndustryDefaultPipeline } from "@/lib/server/workspace-provisioning"
import { invalidateWorkspaceSettings } from "@/lib/server/workspace-settings"

const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace nomi majburiy").max(100),
  industry: z.string().trim().max(50).optional(),
  defaultCurrency: z.string().trim().max(3).optional(),
  timezone: z.string().trim().max(64).optional(),
  locale: z.string().trim().max(5).optional(),
  country: z.string().trim().max(2).optional(),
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

  const { name, ...settingsInput } = parsed.data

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
    // Create new workspace — sanoat presetidan modullar, lokalizatsiya va voronka bilan
    const settingsData = buildWorkspaceSettingsData(settingsInput)
    workspace = await prisma.$transaction(async (tx: TransactionClient) => {
      const created = await tx.workspace.create({
        data: {
          name,
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days trial
          ...settingsData,
        }
      })

      // Add user as admin member
      const adminRole = await ensureWorkspaceAdminRole(created.id, tx)
      await tx.workspaceMember.create({
        data: {
          workspaceId: created.id,
          userId: auth.user.id,
          role: 'admin',
          customRoleId: adminRole.id,
        }
      })

      await ensureIndustryDefaultPipeline(tx, created.id, settingsData.industry)
      return created
    })
    await invalidateWorkspaceSettings(workspace.id)
  }

  // Update current session to include this workspaceId
  await prisma.session.update({
    where: { id: auth.session.id },
    data: { workspaceId: workspace.id }
  })

  return NextResponse.json({ success: true, workspaceId: workspace.id })
}
