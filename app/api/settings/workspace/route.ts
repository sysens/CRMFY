import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { deleteDbAuthFallbackCache, getAuth, sanitizeAuth } from "@/lib/server/auth"
import { updateSessionWorkspace } from "@/lib/server/auth/redis-session"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { invalidateCache } from "@/lib/server/cache"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { forbidden } from "@/lib/server/responses"
import { getWorkspaceSettings, updateWorkspaceSettings } from "@/lib/server/workspace-settings"
import { isCountryCode } from "@/lib/shared/countries"
import {
  WORKSPACE_MODULE_KEYS,
  isIndustryKey,
  isSupportedCurrency,
  isSupportedLocale,
  isValidTimeZone,
} from "@/lib/shared/workspace-modules"

const updateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Ish maydoni nomini kiriting")
    .max(100, "Ish maydoni nomi 100 ta belgidan oshmasin")
    .optional(),
  autoAssignLeads: z.boolean().optional(),
  structureMode: z.enum(["FLAT", "DEPARTMENT_ONLY", "BRANCH_DEPARTMENT", "CUSTOM"]).optional(),
  industry: z.string().refine(isIndustryKey, "Noma'lum soha").optional(),
  enabledModules: z.array(z.enum(WORKSPACE_MODULE_KEYS)).max(WORKSPACE_MODULE_KEYS.length).optional(),
  defaultCurrency: z.string().refine(isSupportedCurrency, "Qo'llab-quvvatlanmaydigan valyuta").optional(),
  timezone: z.string().refine(isValidTimeZone, "Noto'g'ri vaqt mintaqasi").optional(),
  locale: z.string().refine(isSupportedLocale, "Qo'llab-quvvatlanmaydigan til").optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .refine(isCountryCode, "Bunday mamlakat kodi yo'q (masalan: UZ, TR, KZ)")
    .nullable()
    .optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }

  const workspaceId = auth.workspace?.id
  if (!workspaceId) return NextResponse.json({ error: "Ish maydoni tanlanmagan" }, { status: 400 })

  // Eslatma: bu javob foydalanuvchiga xos (membership) — workspace kaliti bilan keshlash
  // bir a'zoning rolini boshqalarga ko'rsatib yuborardi.
  const sanitized = sanitizeAuth(auth)
  const settings = await getWorkspaceSettings(workspaceId)

  return NextResponse.json({ workspace: sanitized.workspace, membership: sanitized.membership, settings })
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return forbidden("Invalid CSRF token")
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = updateWorkspaceSchema.safeParse(body)
    
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0].message, issues: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { name, autoAssignLeads, structureMode, ...settingsPatch } = parsed.data

      const updateData: {
        name?: string
        autoAssignLeads?: boolean
        structureMode?: "FLAT" | "DEPARTMENT_ONLY" | "BRANCH_DEPARTMENT" | "CUSTOM"
      } = {}
      if (name !== undefined) updateData.name = name
      if (autoAssignLeads !== undefined) updateData.autoAssignLeads = autoAssignLeads
      if (structureMode !== undefined) updateData.structureMode = structureMode

      const workspaceId = auth.workspace.id
      const updated = await prisma.$transaction(async (tx: TransactionClient) => {
        if (name !== undefined) {
          // Tashkiliy tuzilmaning yuqori bo'g'ini ish maydoni nomini takrorlaydi
          await tx.orgUnit.updateMany({ where: { workspaceId, type: "ROOT" }, data: { name } })
        }
        return tx.workspace.update({ where: { id: workspaceId }, data: updateData })
      })

      const hasSettingsPatch = Object.values(settingsPatch).some((value) => value !== undefined)
      const settings = hasSettingsPatch
        ? await updateWorkspaceSettings(auth.workspace!.id, settingsPatch)
        : await getWorkspaceSettings(auth.workspace!.id)

      await recordAuditLog({
        workspaceId: auth.workspace!.id,
        userId: auth.user.id,
        action: "workspace.update",
        entityType: "workspace",
        entityId: auth.workspace!.id,
        payload: { ...updateData, ...settingsPatch },
        req,
      })

      await invalidateCache(`workspace:${auth.workspace!.id}`)
      // Yangi yoqilgan modulning standart voronkasi ro'yxat qayta qurilganda yaratiladi
      await invalidateCache(`pipelines:${auth.workspace!.id}`)

      deleteDbAuthFallbackCache(auth.session.id)
      await updateSessionWorkspace(auth.session.id, {
        id: updated.id,
        name: updated.name,
        hasBranches: updated.hasBranches,
        structureMode: updated.structureMode,
        autoAssignLeads: updated.autoAssignLeads ?? false,
        createdAt: updated.createdAt.toISOString(),
      }, auth.membership ? {
        workspaceId: auth.membership.workspaceId,
        userId: auth.membership.userId,
        role: auth.membership.role,
        branchId: auth.membership.branchId,
        departmentId: auth.membership.departmentId,
        orgUnitId: auth.membership.orgUnitId ?? null,
        customRoleId: auth.membership.customRoleId,
        customRoleName: auth.membership.customRoleName,
      } : null)

    return NextResponse.json({ workspace: updated, settings })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
