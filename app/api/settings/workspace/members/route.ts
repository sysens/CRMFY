import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth, hashPassword, createResetToken } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { Role } from "@prisma/client"
import { sendEmail } from "@/lib/server/email"
import { isAllowedEmailDomain } from "@/lib/email-validation"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import crypto from "crypto"

const addMemberSchema = z.object({
  email: z.string().email("Invalid email format").max(254).transform(e => e.toLowerCase().trim()),
  role: z.nativeEnum(Role),
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
})

const updateMemberSchema = z.object({
  memberId: z.string().min(1, "Member ID is required"),
  role: z.nativeEnum(Role),
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId: auth.workspace.id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
        branch: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { user: { name: "asc" } },
    })

    return NextResponse.json({ members })
  } catch (error) {
    return handleApiError(error, "Fetching workspace members")
  }
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = addMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { email, role, branchId, departmentId } = parsed.data

    if (!isAllowedEmailDomain(email)) {
      return NextResponse.json({ error: "Faqat gmail.com va mail.ru emaillari qabul qilinadi." }, { status: 400 })
    }


    let user = await prisma.user.findUnique({ where: { email } })
    let setupLink = null

    if (!user) {
      // Create user with a dummy password hash
      const placeholderHash = await hashPassword(crypto.randomBytes(16).toString('hex'))
      user = await prisma.user.create({
        data: {
          email,
          name: email.split('@')[0], // Placeholder name
          passwordHash: placeholderHash,
        }
      })

      // Create onboarding token
      const { token, tokenHash, expiresAt } = createResetToken(24 * 60) // 24 hours
      await prisma.onboardingToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        }
      })

      const appUrl = getAppUrlBase(req.nextUrl.origin)
      setupLink = `${appUrl}/setup-password?token=${token}`

      // Send email
      try {
        await sendEmail({
          to: email,
          subject: `Sizni ${auth.workspace.name} jamoasiga taklif qilishdi`,
          html: `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
                <h2 style="color: #111827;">Salom!</h2>
                <p style="color: #4b5563; line-height: 1.5;">
                  Sizni <strong>${auth.workspace.name}</strong> CRM tizimiga taklif qilishdi. 
                  Hisobingizni faollashtirish va parol o'rnatish uchun quyidagi tugmani bosing:
                </p>
                <div style="margin: 30px 0; text-align: center;">
                  <a href="${setupLink}" style="background-color: #4f46e5; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                    Hisobni faollashtirish
                  </a>
                </div>
                <p style="color: #9ca3af; font-size: 14px;">
                  Agar tugma ishlamasa, ushbu havolani brauzeringizga nusxalab qo'ying:<br>
                  <span style="word-break: break-all; color: #6366f1;">${setupLink}</span>
                </p>
              </div>
            `
        })
      } catch (mailError) {
        logger.warn({ email, err: mailError }, "Failed to send invite email")
      }
    }

    const existing = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: auth.workspace.id, userId: user.id } },
    })

    if (existing) {
      return NextResponse.json({ error: "User is already a member" }, { status: 400 })
    }

    const member = await prisma.workspaceMember.create({
      data: {
        workspaceId: auth.workspace.id,
        userId: user.id,
        role: role as Role,
        branchId,
        departmentId,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
      },
    })

    return NextResponse.json({ member, setupLink })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = updateMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { memberId, role, branchId, departmentId } = parsed.data

    const member = await prisma.workspaceMember.update({
      where: { id: memberId, workspaceId: auth.workspace.id },
      data: {
        role,
        branchId,
        departmentId
      },
    })


    return NextResponse.json({ member })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const memberId = searchParams.get("id")

    if (!memberId) {
      return NextResponse.json({ error: "Member ID is required" }, { status: 400 })
    }

    // Check if it's the last admin
    const member = await prisma.workspaceMember.findUnique({ where: { id: memberId } })
    if (member?.role === Role.admin) {
      const adminCount = await prisma.workspaceMember.count({
        where: { workspaceId: auth.workspace!.id, role: Role.admin },
      })
      if (adminCount <= 1) {
        return NextResponse.json({ error: "Cannot remove the last admin" }, { status: 400 })
      }
    }

    await prisma.workspaceMember.delete({
      where: { id: memberId, workspaceId: auth.workspace!.id },
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
