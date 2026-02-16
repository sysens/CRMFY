import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { hashPassword, hashToken, createSession, setSessionCookie } from "@/lib/server/auth"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { validatePassword } from "@/lib/server/password-policy"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"

const setupPasswordSchema = z.object({
  token: z.string().min(1, "Token majburiy"),
  password: z.string().min(8, "Parol kamida 8 ta belgi bo'lishi kerak").max(128),
})

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  
  const parsed = setupPasswordSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message || "Invalid body" }, { status: 400 })
  }
  
  const { token, password } = parsed.data

  // Magic link orqali keladigan so'rovda CSRF cookie bo'lmasligi mumkin.
  // Token borligi endpointni himoya qiladi, shuning uchun CSRF bo'lmasa bloklamaymiz.
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid && csrf.reason !== 'missing_header' && csrf.reason !== 'missing_cookie') {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const passwordValidation = validatePassword(password)
  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }

  const tokenHash = hashToken(token)

  const onboardingToken = await prisma.onboardingToken.findUnique({
    where: { tokenHash },
    include: { user: true }
  })

  if (!onboardingToken || onboardingToken.expiresAt < new Date() || onboardingToken.usedAt) {
    return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: onboardingToken.userId },
      data: { passwordHash }
    })
    await tx.session.deleteMany({
      where: { userId: onboardingToken.userId }
    })
  })

  const existingMembership = await prisma.workspaceMember.findFirst({
    where: { userId: onboardingToken.userId }
  })

  let membership = existingMembership

  if (!membership) {
    const workspace = await prisma.workspace.create({
      data: {
        name: onboardingToken.user.name ? `${onboardingToken.user.name}'s Workspace` : "Workspace",
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      }
    })
    const adminRole = await ensureWorkspaceAdminRole(workspace.id)
    membership = await prisma.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: onboardingToken.userId,
        role: 'admin',
        customRoleId: adminRole.id,
      }
    })
  }

  const memberCount = await prisma.workspaceMember.count({
    where: { workspaceId: membership.workspaceId }
  })

  try {
    const sessionResult = await createSession(onboardingToken.userId, membership.workspaceId, req, {
      invalidateExisting: true,
    })
    
    await prisma.onboardingToken.update({
      where: { id: onboardingToken.id },
      data: { usedAt: new Date() }
    })

    const res = NextResponse.json({ 
      success: true, 
      userId: onboardingToken.userId,
      isInvited: memberCount > 1
    })
    setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt, req)
    return res
  } catch (err) {
    const error = err as Error
    logger.error({ err: error }, "Session creation failed during setup-password")
    return NextResponse.json({ 
      error: "Sessiya yaratishda xatolik yuz berdi", 
      details: error.message 
    }, { status: 500 })
  }
}
