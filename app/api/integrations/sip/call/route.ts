import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { originateSipCall } from "@/lib/server/telephony/sip.service"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"

const callSchema = z.object({
  accountId: z.string().min(1).optional(),
  dealId: z.string().min(1).optional(),
  contactId: z.string().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
}).superRefine((data, ctx) => {
  if (!data.dealId && !data.contactId && !data.phone) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["contactId"],
      message: "dealId, contactId yoki phone talab qilinadi",
    })
  }
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const parsed = callSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const isRootAdmin = isWorkspaceRootAdmin(auth)
  if (!isRootAdmin && !parsed.data.dealId && !parsed.data.contactId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const result = await originateSipCall({
    workspaceId: auth.workspace.id,
    dealId: parsed.data.dealId,
    contactId: parsed.data.contactId,
    phone: isRootAdmin ? parsed.data.phone : undefined,
    accountId: parsed.data.accountId,
  })

  return NextResponse.json(result, { status: result.success ? 200 : 422 })
}
