"use server"

import { z } from "zod"
import { cookies } from "next/headers"
import { prisma } from "@/lib/server/db"
import {
  createSession,
  verifyPassword,
  createRefreshToken,
  revokeRefreshTokenValue,
  SESSION_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  shouldUseSecureCookies,
} from "@/lib/server/auth"

const loginSchema = z.object({
  email: z.string().email("Email noto'g'ri"),
  password: z.string().min(1, "Parol kiritilishi shart"),
  workspaceId: z.string().optional(),
  rememberMe: z.boolean().optional(),
  csrfToken: z.string().min(1, "CSRF token kiritilishi shart"),
})

type LoginWorkspaceRow = {
  id: string
  name: string
}

type LoginMembershipRow = {
  workspaceId: string
  workspace: LoginWorkspaceRow
}

type UserWorkspaceMembershipRow = {
  workspace: LoginWorkspaceRow
}

export async function loginAction(values: z.infer<typeof loginSchema>) {
  const parsed = loginSchema.safeParse(values)
  if (!parsed.success) {
    return { error: "Ma'lumotlar noto'g'ri", issues: parsed.error.flatten() }
  }

  const { email, password, workspaceId, rememberMe, csrfToken } = parsed.data
  const normalizedEmail = email.trim().toLowerCase()

  // ✅ Validate CSRF token
  const cookieStore = await cookies()
  const csrfCookie = cookieStore.get('csrf_token')?.value
  
  if (!csrfCookie || csrfCookie !== csrfToken) {
    return { error: "Xavfsizlik tekshiruvi muvaffaqiyatsiz. Sahifani yangilang va qaytadan urinib ko'ring." }
  }

  try {
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } })
    if (!user) {
      return { error: "Email yoki parol noto'g'ri" }
    }

    const ok = await verifyPassword(password, user.passwordHash)
    if (!ok) {
      return { error: "Email yoki parol noto'g'ri" }
    }

    const memberships = (await prisma.workspaceMember.findMany({
      where: { userId: user.id },
      include: { workspace: true },
    })) as LoginMembershipRow[]

    if (memberships.length === 0) {
      return { error: "Sizda hech qanday ish joyi (workspace) yo'q" }
    }

    const chosen = workspaceId
      ? memberships.find((m: LoginMembershipRow) => m.workspaceId === workspaceId)
      : memberships[0]

    if (!chosen) {
      return { error: "Tanlangan ish joyi topilmadi" }
    }

    const sessionResult = await createSession(user.id, chosen.workspaceId)
    
    // ✅ cookieStore allaqachon yuqorida e'lon qilingan, qayta e'lon qilmaslik kerak
    const existingRefreshToken = cookieStore.get(REFRESH_COOKIE_NAME)?.value
    await revokeRefreshTokenValue(existingRefreshToken)

    cookieStore.set({
      name: SESSION_COOKIE_NAME,
      value: sessionResult.session.id,
      httpOnly: true,
      secure: shouldUseSecureCookies(),
      sameSite: "lax",
      path: "/",
      expires: sessionResult.session.expiresAt,
    })

    if (rememberMe) {
      const { token, expiresAt } = await createRefreshToken(user.id)
      cookieStore.set({
        name: REFRESH_COOKIE_NAME,
        value: token,
        httpOnly: true,
        secure: shouldUseSecureCookies(),
        sameSite: "strict",
        path: "/",
        expires: expiresAt,
      })
    } else {
      cookieStore.delete(REFRESH_COOKIE_NAME)
    }

    return { 
      success: true, 
      isAdmin: user.isAdmin,
      workspace: { id: chosen.workspace.id, name: chosen.workspace.name }
    }
  } catch (error) {
    console.error("Login error:", error)
    return { error: "Tizimda xatolik yuz berdi" }
  }
}

export async function getWorkspacesForEmail(email: string) {
  if (!email || !email.includes("@")) return []
  
  try {
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: {
        memberships: {
          select: {
            workspace: {
              select: {
                id: true,
                name: true
              }
            }
          }
        }
      }
    })

    return user?.memberships.map((m: UserWorkspaceMembershipRow) => m.workspace) || []
  } catch (error) {
    console.error("Get workspaces error:", error)
    return []
  }
}
