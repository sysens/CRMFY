import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { getAuth, switchWorkspace } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { buildWorkspaceSettingsData, ensureIndustryDefaultPipeline } from "@/lib/server/workspace-provisioning"
import { invalidateWorkspaceSettings } from "@/lib/server/workspace-settings"

const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace nomi majburiy").max(100, "Workspace nomi 100 ta belgidan oshmasligi kerak"),
  industry: z.string().trim().max(50).optional(),
  defaultCurrency: z.string().trim().max(3).optional(),
  timezone: z.string().trim().max(64).optional(),
  locale: z.string().trim().max(5).optional(),
  country: z.string().trim().max(2).optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsed = workspaceSchema.safeParse(body)
  
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Kiritilgan ma'lumotlar noto'g'ri" }, { status: 400 })
  }

  // Bu sahifa faqat yangi ish maydoni ochadi; mavjudining nomi va soha sozlamalari Sozlamalarda o'zgaradi
  if (auth.membership || auth.workspace) {
    return NextResponse.json({ error: "Sizda ish maydoni allaqachon mavjud" }, { status: 409 })
  }

  const { name, ...settingsInput } = parsed.data

  // Create new workspace — sanoat presetidan modullar, lokalizatsiya va voronka bilan
  const settingsData = buildWorkspaceSettingsData(settingsInput)
  const workspace = await prisma.$transaction(async (tx: TransactionClient) => {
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

  // Faqat DB yangilansa, Redis sessiyasi ish maydonisiz qoladi va foydalanuvchi shu sahifaga qaytaveradi
  await switchWorkspace(auth.session.id, workspace.id, auth.user.id)

  return NextResponse.json({ success: true, workspaceId: workspace.id })
}
