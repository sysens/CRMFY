import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasResendConfig } from "@/lib/server/email"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req, { applyWorkspaceScope: false })
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const users = await prisma.user.findMany({
    where: {
      isAdmin: false
    },
    select: {
      id: true,
      email: true,
      name: true,
      isAdmin: true,
      createdAt: true,
      memberships: {
        select: {
          workspace: {
            select: {
              id: true,
              name: true,
              isPaid: true,
              trialEndsAt: true,
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: 'desc'
    }
  })

  return NextResponse.json({
    users,
    smtpConfigured: hasResendConfig()
  })
}
