import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { isCustomerPortalAuthorized, customerPortalUnauthorized } from "@/lib/server/customer-portal-auth"
import { requestCustomerPortalAccess } from "@/lib/server/customer-portal-access"

const requestSchema = z.object({
  contactId: z.string().trim().min(1),
  externalUserId: z.string().trim().min(1),
  externalUserEmail: z.string().trim().email().nullable().optional(),
  externalApp: z.string().trim().regex(/^[a-z0-9_-]{2,32}$/).default("bitrx"),
})

export async function POST(req: NextRequest) {
  if (!isCustomerPortalAuthorized(req)) {
    return customerPortalUnauthorized()
  }

  const body = await req.json().catch(() => null)
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const result = await requestCustomerPortalAccess({
    contactId: parsed.data.contactId,
    externalApp: parsed.data.externalApp,
    externalUserEmail: parsed.data.externalUserEmail ?? null,
    externalUserId: parsed.data.externalUserId,
  })

  if (!result.found) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 })
  }

  return NextResponse.json({ request: result.request })
}
