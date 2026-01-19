import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"

const updateWorkspaceSchema = z.object({
  isPaid: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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
  } catch (err) {
    return NextResponse.json({ error: "Update failed" }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const type = searchParams.get('type')

  try {
    if (type === 'user') {
      // DELETE USER FLOW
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

      const workspaceIds = user.memberships.map(m => m.workspaceId)

      // First, clean up resources that don't have cascade delete from User
      // These resources DO have cascade delete from Workspace, so if we delete the workspace later it's fine.
      // But if we only delete the user, we should at least nullify or delete these.
      // Given the user request, we want to fully purge.
      
      await prisma.$transaction([
        // Delete tokens
        prisma.onboardingToken.deleteMany({ where: { userId: id } }),
        prisma.passwordResetToken.deleteMany({ where: { userId: id } }),
        // Delete sessions
        prisma.session.deleteMany({ where: { userId: id } }),
        // Finally delete the user (this cascades to memberships)
        prisma.user.delete({ where: { id } })
      ])

      // After user is gone, check for orphan workspaces (no members left)
      for (const wsId of workspaceIds) {
        const memberCount = await prisma.workspaceMember.count({
          where: { workspaceId: wsId }
        })
        if (memberCount === 0) {
          await prisma.workspace.delete({ where: { id: wsId } }).catch(() => {
            console.log(`Workspace ${wsId} could not be deleted, might have other relations.`)
          })
        }
      }

      return NextResponse.json({ success: true })
    } else {
      // DELETE WORKSPACE FLOW (Old flow, keeping for compatibility)
      const members = await prisma.workspaceMember.findMany({
        where: { workspaceId: id }
      })
      const userIds = members.map(m => m.userId)

      await prisma.workspace.delete({ where: { id } })

      for (const userId of userIds) {
        const otherMemberships = await prisma.workspaceMember.count({
          where: { userId }
        })
        if (otherMemberships === 0) {
          const user = await prisma.user.findUnique({ where: { id: userId } })
          if (user && !user.isAdmin) {
            await prisma.user.delete({ where: { id: userId } }).catch(() => {})
          }
        }
      }
      return NextResponse.json({ success: true })
    }
  } catch (err) {
    console.error("Delete failed:", err)
    return NextResponse.json({ error: "Delete failed: " + (err instanceof Error ? err.message : String(err)) }, { status: 500 })
  }
}
