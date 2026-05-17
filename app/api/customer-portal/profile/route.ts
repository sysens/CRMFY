import { NextRequest, NextResponse } from "next/server"

import { isCustomerPortalAuthorized, customerPortalUnauthorized } from "@/lib/server/customer-portal-auth"
import { getCustomerProfileForContact } from "@/lib/server/customer-profile"
import { prisma } from "@/lib/server/db"
import { CustomerPortalAccessStatus } from "@/lib/shared/prisma-enums"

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

  const grant = await prisma.customerPortalAccessGrant.findFirst({
    where: {
      contactId,
      externalUserId,
      externalApp,
    },
    select: { id: true, status: true, workspaceId: true, contactId: true },
  })

  if (!grant) {
    return NextResponse.json({ error: "Access request not found", status: null }, { status: 403 })
  }

  if (grant.status !== CustomerPortalAccessStatus.approved) {
    return NextResponse.json({ error: "Access is not approved", status: grant.status }, { status: 403 })
  }

  const profile = await getCustomerProfileForContact(grant.workspaceId, grant.contactId)
  if (!profile) {
    return NextResponse.json({ error: "Contact profile not found" }, { status: 404 })
  }

  return NextResponse.json({ profile, status: grant.status })
}
