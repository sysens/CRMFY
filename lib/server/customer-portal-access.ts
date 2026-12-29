import { getCustomerProfileForContact } from "@/lib/server/customer-profile"
import { prisma } from "@/lib/server/db"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import { CustomerPortalAccessStatus, type CustomerPortalAccessStatus as AccessStatus } from "@/lib/shared/prisma-enums"
import type { CustomerProfile } from "@/lib/types/customer-profile"

export type CustomerPortalAccessRequestInput = {
  contactId: string
  externalUserId: string
  externalUserEmail: string | null
  externalApp: string
}

export type CustomerPortalAccessRequestResult =
  | {
      found: true
      request: {
        id: string
        status: AccessStatus
        requestedAt: string
        decidedAt: string | null
      }
    }
  | {
      found: false
    }

export type CustomerPortalProfileResult =
  | {
      kind: "approved"
      status: AccessStatus
      profile: CustomerProfile
    }
  | {
      kind: "missing_request"
      status: null
    }
  | {
      kind: "not_approved"
      status: AccessStatus
    }
  | {
      kind: "missing_profile"
      status: AccessStatus
    }

export async function requestCustomerPortalAccess(
  input: CustomerPortalAccessRequestInput
): Promise<CustomerPortalAccessRequestResult> {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, deletedAt: null },
    select: { id: true, workspaceId: true },
  })

  // Portal integratsiyasi faqat "tr_residence" moduli yoqilgan workspace'lar uchun ishlaydi
  if (!contact || !(await isWorkspaceModuleEnabled(contact.workspaceId, "tr_residence"))) {
    return { found: false }
  }

  const lookup = {
    workspaceId: contact.workspaceId,
    externalApp: input.externalApp,
    externalUserId: input.externalUserId,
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
            ? { externalUserEmail: input.externalUserEmail }
            : {
                status: CustomerPortalAccessStatus.pending,
                requestedAt: new Date(),
                decidedAt: null,
                decidedByUserId: null,
                externalUserEmail: input.externalUserEmail,
              },
        select: { id: true, status: true, requestedAt: true, decidedAt: true },
      })
    : await prisma.customerPortalAccessGrant.create({
        data: {
          ...lookup,
          externalUserEmail: input.externalUserEmail,
        },
        select: { id: true, status: true, requestedAt: true, decidedAt: true },
      })

  return {
    found: true,
    request: {
      id: grant.id,
      status: grant.status,
      requestedAt: grant.requestedAt.toISOString(),
      decidedAt: grant.decidedAt?.toISOString() ?? null,
    },
  }
}

export async function readCustomerPortalProfile(input: {
  contactId: string
  externalUserId: string
  externalApp: string
}): Promise<CustomerPortalProfileResult> {
  const grant = await prisma.customerPortalAccessGrant.findFirst({
    where: {
      contactId: input.contactId,
      externalUserId: input.externalUserId,
      externalApp: input.externalApp,
    },
    select: { id: true, status: true, workspaceId: true, contactId: true },
  })

  if (!grant || !(await isWorkspaceModuleEnabled(grant.workspaceId, "tr_residence"))) {
    return { kind: "missing_request", status: null }
  }

  if (grant.status !== CustomerPortalAccessStatus.approved) {
    return { kind: "not_approved", status: grant.status }
  }

  const profile = await getCustomerProfileForContact(grant.workspaceId, grant.contactId)
  if (!profile) {
    return { kind: "missing_profile", status: grant.status }
  }

  return { kind: "approved", status: grant.status, profile }
}
