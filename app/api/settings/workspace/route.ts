import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth, sanitizeAuth } from "@/lib/server/auth"
import { updateSessionWorkspace } from "@/lib/server/auth/redis-session"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { prisma } from "@/lib/server/db"
import { invalidateCache } from "@/lib/server/cache"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { getWorkspaceSettings, updateWorkspaceSettings } from "@/lib/server/workspace-settings"
import {
  WORKSPACE_MODULE_KEYS,
  isIndustryKey,
  isSupportedCurrency,
  isSupportedLocale,
  isValidTimeZone,
} from "@/lib/shared/workspace-modules"

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  autoAssignLeads: z.boolean().optional(),
  structureMode: z.enum(["FLAT", "DEPARTMENT_ONLY", "BRANCH_DEPARTMENT", "CUSTOM"]).optional(),
  industry: z.string().refine(isIndustryKey, "Noma'lum soha").optional(),
  enabledModules: z.array(z.enum(WORKSPACE_MODULE_KEYS)).max(WORKSPACE_MODULE_KEYS.length).optional(),
  defaultCurrency: z.string().refine(isSupportedCurrency, "Qo'llab-quvvatlanmaydigan valyuta").optional(),
  timezone: z.string().refine(isValidTimeZone, "Noto'g'ri timezone").optional(),
  locale: z.string().refine(isSupportedLocale, "Qo'llab-quvvatlanmaydigan til").optional(),
  country: z.string().trim().length(2).toUpperCase().nullable().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const workspaceId = auth.workspace?.id
  if (!workspaceId) return NextResponse.json({ error: "No workspace" }, { status: 400 })

  // Eslatma: bu javob foydalanuvchiga xos (membership) — workspace kaliti bilan keshlash
  // bir a'zoning rolini boshqalarga ko'rsatib yuborardi.
  const sanitized = sanitizeAuth(auth)
  const settings = await getWorkspaceSettings(workspaceId)

  return NextResponse.json({ workspace: sanitized.workspace, membership: sanitized.membership, settings })
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = updateWorkspaceSchema.safeParse(body)
    
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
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

      const updated = await prisma.workspace.update({
        where: { id: auth.workspace!.id },
        data: updateData,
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
