import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"

const updateWorkspaceSchema = z.object({
  isPaid: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})

interface MembershipWorkspaceRow {
  workspaceId: string
}

interface MembershipUserRow {
  userId: string
}

interface UserIdRow {
  id: string
}

interface WorkspaceMemberCountRow {
  workspaceId: string
  _count: {
    _all: number
  }
}

interface UserMembershipCountRow {
  userId: string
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

    const updated = await prisma.workspace.update({
      where: { id },
      data: {
        isPaid,
        expiresAt: expiresAt ? new Date(expiresAt) : null
      }
    })

    return NextResponse.json(updated)
  } catch {
    return NextResponse.json({ error: "Update failed" }, { status: 500 })
  }
}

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
  if (type && type !== "user" && type !== "workspace") {
    return NextResponse.json({ error: "Invalid type" }, { status: 400 })
  }

  try {
    if (type === 'user') {
      const user = await prisma.user.findUnique({
        where: { id },
        include: { memberships: true }
      })

      if (!user) {
        return NextResponse.json({ error: "User not found" }, { status: 404 })
      }

      if (user.isAdmin) {
        return NextResponse.json({ error: "Admin cannot be deleted" }, { status: 403 })
      }

      const workspaceIds = user.memberships.map(
        (membership: MembershipWorkspaceRow) => membership.workspaceId
      )

      await prisma.$transaction([
        prisma.auditLog.updateMany({ where: { userId: id }, data: { userId: null } }),
        prisma.channelAccount.updateMany({ where: { userId: id }, data: { userId: null } }),
        prisma.onboardingToken.deleteMany({ where: { userId: id } }),
        prisma.passwordResetToken.deleteMany({ where: { userId: id } }),
        prisma.refreshToken.deleteMany({ where: { userId: id } }),
        prisma.session.deleteMany({ where: { userId: id } }),
        prisma.workspaceMember.deleteMany({ where: { userId: id } }),
        prisma.user.delete({ where: { id } })
      ])

      if (workspaceIds.length > 0) {
        const memberCounts = await prisma.workspaceMember.groupBy({
          by: ['workspaceId'],
          where: { workspaceId: { in: workspaceIds } },
          _count: { _all: true },
        })

        const memberCountMap = new Map(
          memberCounts.map((memberCount: WorkspaceMemberCountRow) => [
            memberCount.workspaceId,
            memberCount._count._all,
          ])
        )
        
        const orphanWorkspaceIds = workspaceIds.filter(
          (workspaceIdValue: string) => (memberCountMap.get(workspaceIdValue) || 0) === 0
        )
        
        if (orphanWorkspaceIds.length > 0) {
          await prisma.workspace.deleteMany({
            where: { id: { in: orphanWorkspaceIds } }
          }).catch(() => {
            logger.warn("Some workspaces could not be deleted, might have other relations.")
          })
        }
      }

      return NextResponse.json({ success: true })
    } else {
      const members = await prisma.workspaceMember.findMany({
        where: { workspaceId: id },
        select: { userId: true }
      })
      const userIds = members.map((member: MembershipUserRow) => member.userId)

      await prisma.workspace.delete({ where: { id } })

      if (userIds.length > 0) {
        const userMembershipCounts = await prisma.workspaceMember.groupBy({
          by: ['userId'],
          where: { userId: { in: userIds } },
          _count: { _all: true },
        })

        const membershipCountMap = new Map(
          userMembershipCounts.map((userMembershipCount: UserMembershipCountRow) => [
            userMembershipCount.userId,
            userMembershipCount._count._all,
          ])
        )
        
        const orphanUserIds = userIds.filter(
          (userIdValue: string) => (membershipCountMap.get(userIdValue) || 0) === 0
        )
        
        if (orphanUserIds.length > 0) {
          const nonAdminOrphanUsers = await prisma.user.findMany({
            where: { 
              id: { in: orphanUserIds },
              isAdmin: false
            },
            select: { id: true }
          })
          
          if (nonAdminOrphanUsers.length > 0) {
            await prisma.user.deleteMany({
              where: {
                id: {
                  in: nonAdminOrphanUsers.map((userRecord: UserIdRow) => userRecord.id),
                },
              }
            }).catch(() => {})
          }
        }
      }

      return NextResponse.json({ success: true })
    }
  } catch (err) {
    logger.error({ err }, "Delete failed")
    return NextResponse.json({ error: "Delete failed: " + (err instanceof Error ? err.message : String(err)) }, { status: 500 })
  }
}
