import { NextRequest, NextResponse } from "next/server"

import { isCustomerPortalAuthorized, customerPortalUnauthorized } from "@/lib/server/customer-portal-auth"
import { readCustomerPortalProfile } from "@/lib/server/customer-portal-access"
import { toCustomerPortalProfile } from "@/lib/server/customer-profile"

export async function GET(req: NextRequest) {
  if (!isCustomerPortalAuthorized(req)) {
    return customerPortalUnauthorized()
  }

  const contactId = req.nextUrl.searchParams.get("contactId")?.trim()
  const externalUserId = req.nextUrl.searchParams.get("externalUserId")?.trim()
  const externalApp = req.nextUrl.searchParams.get("externalApp")?.trim() || "bitrx"

  if (!contactId || !externalUserId) {
    return NextResponse.json({ error: "contactId and externalUserId are required" }, { status: 400 })
  }

  const result = await readCustomerPortalProfile({ contactId, externalUserId, externalApp })

  if (result.kind === "missing_request") {
    return NextResponse.json({ error: "Access request not found", status: null }, { status: 403 })
  }

  if (result.kind === "not_approved") {
    return NextResponse.json({ error: "Access is not approved", status: result.status }, { status: 403 })
  }

  if (result.kind === "missing_profile") {
    return NextResponse.json({ error: "Contact profile not found" }, { status: 404 })
  }

  // Tashqi portalga faqat mijozga mo'ljallangan ma'lumot: custom field'lar, qo'ng'iroq
  // yozuvlari, ichki raqamlar va xodim email'lari olib tashlanadi (idempotent).
  return NextResponse.json({ profile: toCustomerPortalProfile(result.profile), status: result.status })
}
