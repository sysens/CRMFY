import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasResendConfig } from "@/lib/server/email"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req, { applyWorkspaceScope: false })
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceSelect = {
    id: true,
    name: true,
    isPaid: true,
    trialEndsAt: true,
  } as const

  // Kompaniyalar a'zolikdan emas, alohida o'qiladi: a'zosi qolmagan yoki faqat platforma admini
  // bor kompaniya ham ro'yxatda ko'rinishi kerak
  const [workspaces, users] = await Promise.all([
    prisma.workspace.findMany({ select: workspaceSelect }),
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        isAdmin: true,
        createdAt: true,
        memberships: {
          select: {
            workspace: { select: workspaceSelect },
          },
        },
      },
      orderBy: {
        createdAt: 'desc'
      }
    }),
  ])

  return NextResponse.json({
    workspaces,
    users,
    smtpConfigured: hasResendConfig()
  })
}
