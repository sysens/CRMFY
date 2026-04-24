import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth, sanitizeAuth } from "@/lib/server/auth"
import { updateSessionWorkspace } from "@/lib/server/auth/redis-session"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { prisma } from "@/lib/server/db"
import { withCache, invalidateCache, CACHE_TTL } from "@/lib/server/cache"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  autoAssignLeads: z.boolean().optional(),
  structureMode: z.enum(["FLAT", "DEPARTMENT_ONLY", "BRANCH_DEPARTMENT", "CUSTOM"]).optional(),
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

  const data = await withCache(`workspace:${workspaceId}`, CACHE_TTL.WORKSPACE, async () => {
    return { workspace: sanitizeAuth(auth).workspace, membership: sanitizeAuth(auth).membership }
  })

  return NextResponse.json(data)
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

    const { name, autoAssignLeads, structureMode } = parsed.data
    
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

      await recordAuditLog({
        workspaceId: auth.workspace!.id,
        userId: auth.user.id,
        action: "workspace.update",
        entityType: "workspace",
        entityId: auth.workspace!.id,
        payload: updateData,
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

    return NextResponse.json({ workspace: updated })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
