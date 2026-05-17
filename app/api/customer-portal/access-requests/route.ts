import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { isCustomerPortalAuthorized, customerPortalUnauthorized } from "@/lib/server/customer-portal-auth"
import { prisma } from "@/lib/server/db"
import { CustomerPortalAccessStatus } from "@/lib/shared/prisma-enums"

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

  const contact = await prisma.contact.findFirst({
    where: { id: parsed.data.contactId, deletedAt: null },
    select: { id: true, workspaceId: true },
  })

  if (!contact) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 })
  }

  const lookup = {
    workspaceId: contact.workspaceId,
    externalApp: parsed.data.externalApp,
    externalUserId: parsed.data.externalUserId,
    contactId: contact.id,
  }

  const existing = await prisma.customerPortalAccessGrant.findUnique({
    where: {
      workspaceId_externalApp_externalUserId_contactId: lookup,
    },
    select: { id: true, status: true },
  })

  const grant = existing
    ? await prisma.customerPortalAccessGrant.update({
        where: { id: existing.id },
        data:
          existing.status === CustomerPortalAccessStatus.approved ||
          existing.status === CustomerPortalAccessStatus.pending
            ? { externalUserEmail: parsed.data.externalUserEmail ?? null }
            : {
                status: CustomerPortalAccessStatus.pending,
                requestedAt: new Date(),
                decidedAt: null,
                decidedByUserId: null,
                externalUserEmail: parsed.data.externalUserEmail ?? null,
              },
        select: { id: true, status: true, requestedAt: true, decidedAt: true },
      })
    : await prisma.customerPortalAccessGrant.create({
        data: {
          ...lookup,
          externalUserEmail: parsed.data.externalUserEmail ?? null,
        },
        select: { id: true, status: true, requestedAt: true, decidedAt: true },
      })

  return NextResponse.json({
    request: {
      id: grant.id,
      status: grant.status,
      requestedAt: grant.requestedAt.toISOString(),
      decidedAt: grant.decidedAt?.toISOString() ?? null,
    },
  })
}
