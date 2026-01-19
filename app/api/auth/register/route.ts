import { Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { hashPassword, setSessionCookie, createSession } from "@/lib/server/auth"
import { isAllowedEmailDomain } from "@/lib/email-validation"
import { validatePassword } from "@/lib/server/password-policy"
import { rateLimit, getIP } from "@/lib/server/rate-limit"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1).max(120).optional(),
  workspaceName: z.string().min(1).max(120).optional(),
})

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `register:${ip}`,
    limit: 3,
    windowSeconds: 3600
  })

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Too many registration attempts. Please try again in ${Math.ceil(limiter.reset / 60)} minutes.` },
      { status: 429 }
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { email, password, name, workspaceName } = parsed.data
  const normalizedEmail = email.trim().toLowerCase()
  const cleanName = name?.trim()
  const cleanWorkspaceName = workspaceName?.trim()

  const passwordValidation = validatePassword(password)
  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }
  
  if (!isAllowedEmailDomain(normalizedEmail)) {
    return NextResponse.json({ error: "Faqat gmail.com, mail.ru va duck.com emaillari qabul qilinadi." }, { status: 400 })
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } })

  if (existing) {
    return NextResponse.json({ error: "Email already registered" }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)
  const workspaceLabel = cleanWorkspaceName ?? "My Workspace"
  const trialEndsAt = new Date()
  trialEndsAt.setDate(trialEndsAt.getDate() + 14)

  const { user, workspace, membership } = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email: normalizedEmail, passwordHash, name: cleanName } })
    const workspace = await tx.workspace.create({ data: { name: workspaceLabel, trialEndsAt } })
    const membership = await tx.workspaceMember.create({
      data: { workspaceId: workspace.id, userId: user.id, role: Role.admin },
    })
    return { user, workspace, membership }
  })

  const sessionResult = await createSession(user.id, workspace.id, req, {
    invalidateExisting: false,
  })

  const userAgent = req.headers.get("user-agent")
  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "user",
    entityId: user.id,
    userId: user.id,
    workspaceId: workspace.id,
    ipAddress: ip,
    userAgent,
    payload: { email: user.email, name: user.name }
  })

  const res = NextResponse.json({
    user: { id: user.id, email: user.email, name: user.name },
    workspace: { id: workspace.id, name: workspace.name },
    membership: { role: membership.role },
  })

  setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt)
  return res
}
