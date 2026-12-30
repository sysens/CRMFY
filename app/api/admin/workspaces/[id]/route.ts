import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { deleteSession, getAuth, hashPassword, invalidateAllUserSessions } from "@/lib/server/auth"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Role } from "@/lib/shared/workspace-role"

const updateWorkspaceSchema = z.object({
  isPaid: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})

interface WorkspaceCountRow {
  workspaceId: string
  _count: {
    _all: number
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req, { applyWorkspaceScope: false })
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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

    const { isPaid, expiresAt } = parsed.data

    const existing = await prisma.workspace.findUnique({ where: { id }, select: { id: true } })
    if (!existing) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 })
    }

    const updated = await prisma.workspace.update({
      where: { id },
      data: {
        ...(isPaid !== undefined ? { isPaid } : {}),
        // expiresAt yuborilmagan bo'lsa (masalan faqat isPaid almashtirilganda) mavjud qiymat saqlanadi
        ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      }
    })

    return NextResponse.json(updated)
  } catch (err) {
    logger.error({ err, workspaceId: id }, "[Admin] Workspace update failed")
    return NextResponse.json({ error: "Update failed" }, { status: 500 })
  }
}

/**
 * Platforma administratori uchun:
 * - `type=user`: foydalanuvchi o'chirilmaydi (uning vazifalari/izohlari cascade bilan yo'qolmasligi uchun) —
 *   barcha a'zoliklari olib tashlanadi, sessiya/tokenlari bekor qilinadi va paroli almashtiriladi (kirish bloklanadi).
 *   Workspace'lar hech qachon avtomatik o'chirilmaydi.
 * - `type=workspace`: faqat aniq so'ralganda workspace o'chiriladi; a'zo foydalanuvchilar o'chirilmaydi.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req, { applyWorkspaceScope: false })
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const type = searchParams.get('type')
  if (type !== "user" && type !== "workspace") {
    return NextResponse.json({ error: "Invalid type: 'user' yoki 'workspace' bo'lishi kerak" }, { status: 400 })
  }

  try {
    if (type === 'user') {
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          isAdmin: true,
          memberships: { select: { id: true, workspaceId: true, role: true } },
        },
      })

      if (!user) {
        return NextResponse.json({ error: "User not found" }, { status: 404 })
      }

      if (user.isAdmin) {
        return NextResponse.json({ error: "Admin cannot be deleted" }, { status: 403 })
      }

      // Boshqa a'zolari bor workspace'ni administratorsiz qoldirmaymiz.
      const adminWorkspaceIds = user.memberships
        .filter((membership) => membership.role === Role.admin)
        .map((membership) => membership.workspaceId)

      if (adminWorkspaceIds.length > 0) {
        const [otherMembers, otherAdmins] = await Promise.all([
          prisma.workspaceMember.groupBy({
            by: ["workspaceId"],
            where: { workspaceId: { in: adminWorkspaceIds }, userId: { not: id } },
            _count: { _all: true },
          }),
          prisma.workspaceMember.groupBy({
            by: ["workspaceId"],
            where: { workspaceId: { in: adminWorkspaceIds }, userId: { not: id }, role: Role.admin },
            _count: { _all: true },
          }),
        ])
        const otherMemberCount = new Map(
          (otherMembers as WorkspaceCountRow[]).map((row) => [row.workspaceId, row._count._all])
        )
        const otherAdminCount = new Map(
          (otherAdmins as WorkspaceCountRow[]).map((row) => [row.workspaceId, row._count._all])
        )
        const blockedWorkspaceIds = adminWorkspaceIds.filter(
          (workspaceId) => (otherMemberCount.get(workspaceId) ?? 0) > 0 && (otherAdminCount.get(workspaceId) ?? 0) === 0
        )

        if (blockedWorkspaceIds.length > 0) {
          return NextResponse.json(
            {
              error:
                "Foydalanuvchi a'zolari bor workspace'ning yagona administratori. Avval boshqa administrator tayinlang yoki workspace'ni o'chiring.",
              workspaceIds: blockedWorkspaceIds,
            },
            { status: 409 }
          )
        }
      }

      // Eski parol bilan kirib bo'lmasligi uchun tasodifiy parol xeshi (hisob qayta tiklanishi faqat email egasi orqali).
      const lockedPasswordHash = await hashPassword(crypto.randomBytes(32).toString("hex"))

      await prisma.$transaction([
        prisma.workspaceMember.deleteMany({ where: { userId: id } }),
        prisma.orgUnit.updateMany({ where: { managerUserId: id }, data: { managerUserId: null } }),
        prisma.utelExtensionMapping.updateMany({ where: { userId: id }, data: { userId: null, softphoneEnabled: false } }),
        prisma.utelAccount.updateMany({ where: { defaultOwnerUserId: id }, data: { defaultOwnerUserId: null } }),
        prisma.onboardingToken.deleteMany({ where: { userId: id } }),
        prisma.passwordResetToken.deleteMany({ where: { userId: id } }),
        prisma.refreshToken.deleteMany({ where: { userId: id } }),
        prisma.session.deleteMany({ where: { userId: id } }),
        prisma.user.update({ where: { id }, data: { passwordHash: lockedPasswordHash } }),
      ])

      // Redis'dagi sessiya va refresh tokenlar
      await invalidateAllUserSessions(id).catch((err: unknown) => {
        logger.warn({ err, userId: id }, "[Admin] Failed to invalidate deactivated user sessions")
      })

      // Dashboard vidjetlarida olib tashlangan xodim qolib ketmasligi uchun
      await Promise.all(user.memberships.map((membership) => bumpDashboardCacheVersion(membership.workspaceId)))

      await Promise.all(
        user.memberships.map((membership) =>
          recordAuditLog({
            workspaceId: membership.workspaceId,
            userId: auth.user.id,
            action: AuditAction.DELETE,
            entityType: "workspace_member",
            entityId: membership.id,
            payload: {
              removedUserId: id,
              role: membership.role,
              reason: "platform_admin_deactivated_user",
            },
            req,
          })
        )
      )

      logger.warn(
        {
          adminUserId: auth.user.id,
          targetUserId: id,
          removedMemberships: user.memberships.length,
        },
        "[Admin] User deactivated (memberships removed, sessions revoked)"
      )

      return NextResponse.json({
        success: true,
        deactivated: true,
        removedMemberships: user.memberships.length,
      })
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id },
      select: { id: true, name: true, _count: { select: { members: true } } },
    })
    if (!workspace) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 })
    }

    const workspaceSessions = await prisma.session.findMany({
      where: { workspaceId: id },
      select: { id: true },
    })

    await prisma.workspace.delete({ where: { id } })

    // DB sessiyalari cascade bilan o'chadi; Redis keshidagi nusxalarini ham darhol bekor qilamiz.
    await Promise.allSettled(workspaceSessions.map((session: { id: string }) => deleteSession(session.id)))

    // Workspace audit loglari cascade bilan o'chadi — shuning uchun platforma logiga yozamiz.
    logger.warn(
      {
        adminUserId: auth.user.id,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        memberCount: workspace._count.members,
      },
      "[Admin] Workspace deleted (member user accounts preserved)"
    )

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error({ err }, "Delete failed")
    return NextResponse.json({ error: "O'chirishda xatolik yuz berdi" }, { status: 500 })
  }
}
