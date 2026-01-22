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
  email: z.string().transform((val) => val.trim().toLowerCase()).pipe(z.string().email()),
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

  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/48c89eed-fbb4-40db-a5db-46eab41a839c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'app/api/auth/register/route.ts:27',message:'Rate limit check',data:{isAllowed:limiter.isAllowed,reset:limiter.reset},timestamp:Date.now(),sessionId:'debug-session',runId:'rate-limit-debug',hypothesisId:'rate-limit-header'})}).catch(()=>{})
  // #endregion

  if (!limiter.isAllowed) {
    const response = NextResponse.json(
      { error: `Too many registration attempts. Please try again in ${Math.ceil(limiter.reset / 60)} minutes.` },
      { status: 429, headers: { 'Retry-After': limiter.reset.toString() } }
    )

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/48c89eed-fbb4-40db-a5db-46eab41a839c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'app/api/auth/register/route.ts:30',message:'Rate limit exceeded response',data:{status:response.status,headers:Object.fromEntries(response.headers.entries())},timestamp:Date.now(),sessionId:'debug-session',runId:'rate-limit-debug',hypothesisId:'rate-limit-header'})}).catch(()=>{})
    // #endregion

    return response
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { email, password, name, workspaceName } = parsed.data
  const normalizedEmail = email // Already normalized by schema
  const cleanName = name?.trim()
  const cleanWorkspaceName = workspaceName?.trim()

  const passwordValidation = validatePassword(password)

  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/48c89eed-fbb4-40db-a5db-46eab41a839c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'app/api/auth/register/route.ts:44',message:'Password validation result',data:{passwordValidation,password},timestamp:Date.now(),sessionId:'debug-session',runId:'password-validation-debug',hypothesisId:'password-validation-undefined'})}).catch(()=>{})
  // #endregion

  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }
  
  if (!isAllowedEmailDomain(normalizedEmail)) {
    return NextResponse.json({ error: "Faqat gmail.com, mail.ru va duck.com emaillari qabul qilinadi." }, { status: 400 })
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } })

  if (existing) {
    return NextResponse.json({ error: "User already exists" }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)
  const workspaceLabel = cleanWorkspaceName ?? "My Workspace"
  const trialEndsAt = new Date()
  trialEndsAt.setDate(trialEndsAt.getDate() + 14)

  let user, workspace, membership
  try {
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: normalizedEmail, passwordHash, name: cleanName } })
      const workspace = await tx.workspace.create({ data: { name: workspaceLabel, trialEndsAt } })
      const membership = await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: user.id, role: Role.admin },
      })
      return { user, workspace, membership }
    })
    user = result.user
    workspace = result.workspace
    membership = result.membership
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }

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
    user: { id: user.id, email: user.email, name: user.name, isAdmin: user.isAdmin },
    workspace: { id: workspace.id, name: workspace.name, trialEndsAt: workspace.trialEndsAt },
    membership: { role: membership.role },
  })

  setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt)
  return res
}
