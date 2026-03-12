import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import {
  hashPassword,
  hashToken,
  createSession,
  setSessionCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
} from "@/lib/server/auth"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { validatePassword } from "@/lib/server/password-policy"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"

const setupPasswordSchema = z.object({
  token: z.string().min(1, "Token majburiy"),
  password: z.string().min(1, "Parol majburiy").max(128),
})

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  
  const parsed = setupPasswordSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message || "Invalid body" }, { status: 400 })
  }

  const { token, password } = parsed.data
  const existingRefreshToken = req.cookies.get("rid")?.value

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
  const passwordHash = await hashPassword(password)
  const claimedAt = new Date()

  interface SetupPasswordResult {
    userId: string
    workspaceId: string
    isInvited: boolean
  }

  let setupResult: SetupPasswordResult

  try {
    setupResult = await prisma.$transaction(async (tx) => {
      const claimed = await tx.onboardingToken.updateMany({
        where: {
          tokenHash,
          usedAt: null,
          expiresAt: { gt: claimedAt },
        },
        data: { usedAt: claimedAt },
      })

      if (claimed.count !== 1) {
        throw new Error("invalid_or_expired_token")
      }

      const onboardingToken = await tx.onboardingToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      })

      if (!onboardingToken) {
        throw new Error("invalid_or_expired_token")
      }

      await tx.user.update({
        where: { id: onboardingToken.userId },
        data: { passwordHash },
      })

      await tx.session.deleteMany({
        where: { userId: onboardingToken.userId },
      })

      let membership = await tx.workspaceMember.findFirst({
        where: { userId: onboardingToken.userId },
      })

      if (!membership) {
        const workspace = await tx.workspace.create({
          data: {
            name: onboardingToken.user.name ? `${onboardingToken.user.name}'s Workspace` : "Workspace",
            trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          },
        })
        const adminRole = await ensureWorkspaceAdminRole(workspace.id, tx)
        membership = await tx.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId: onboardingToken.userId,
            role: "admin",
            customRoleId: adminRole.id,
          },
        })
      }

      const memberCount = await tx.workspaceMember.count({
        where: { workspaceId: membership.workspaceId },
      })

      return {
        userId: onboardingToken.userId,
        workspaceId: membership.workspaceId,
        isInvited: memberCount > 1,
      }
    })
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_or_expired_token") {
      return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400 })
    }

    logger.error({ err: error }, "Failed to finalize setup-password")
    return NextResponse.json({ error: "Parolni o'rnatishda xatolik yuz berdi" }, { status: 500 })
  }

  try {
    const sessionResult = await createSession(setupResult.userId, setupResult.workspaceId, req, {
      invalidateExisting: true,
    })

    const res = NextResponse.json({ 
      success: true, 
      userId: setupResult.userId,
      isInvited: setupResult.isInvited
    })
    await revokeRefreshTokenValue(existingRefreshToken)
    setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt, req)
    clearRefreshCookie(res, req)
    return res
  } catch (err) {
    logger.error({ err }, "Session creation failed during setup-password")
    return NextResponse.json({ 
      error: "Sessiya yaratishda xatolik yuz berdi"
    }, { status: 500 })
  }
}
