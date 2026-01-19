import { Prisma, Provider, type Contact } from "@prisma/client"

import { prisma } from "./db"

export type ContactIdentityInput = {
  provider: Provider
  externalId: string
  username?: string | null
  phone?: string | null
}

export class IdentityConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "IdentityConflictError"
  }
}

export async function assertNoIdentifierConflicts(params: {
  workspaceId: string
  contactId?: string
  email?: string | null
  phone?: string | null
  identities?: ContactIdentityInput[]
}) {
  const normalizedEmail = normalizeEmail(params.email ?? null)
  if (normalizedEmail) {
    const conflict = await prisma.contact.findFirst({
      where: {
        workspaceId: params.workspaceId,
        email: normalizedEmail,
        ...(params.contactId ? { NOT: { id: params.contactId } } : {}),
      },
    })
    if (conflict) {
      throw new IdentityConflictError("Email already used by another contact")
    }
  }

  const normalizedPhone = normalizePhone(params.phone ?? null)
  if (normalizedPhone) {
    const conflict = await prisma.contact.findFirst({
      where: {
        workspaceId: params.workspaceId,
        phone: normalizedPhone,
        ...(params.contactId ? { NOT: { id: params.contactId } } : {}),
      },
    })
    if (conflict) {
      throw new IdentityConflictError("Phone already used by another contact")
    }
  }

  const identityFilters: Prisma.ContactIdentityWhereInput[] = []
  for (const ident of params.identities ?? []) {
    identityFilters.push({ provider: ident.provider, externalId: ident.externalId })
    if (ident.username) identityFilters.push({ provider: ident.provider, username: ident.username })
    const normalizedIdentityPhone = normalizePhone(ident.phone ?? null)
    if (normalizedIdentityPhone) {
      identityFilters.push({ provider: ident.provider, phone: normalizedIdentityPhone })
    }
  }

  if (identityFilters.length) {
    const conflict = await prisma.contactIdentity.findFirst({
      where: {
        workspaceId: params.workspaceId,
        OR: identityFilters,
        ...(params.contactId ? { contactId: { not: params.contactId } } : {}),
      },
    })

    if (conflict) {
      throw new IdentityConflictError("Identity already linked to another contact")
    }
  }
}

export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null
  return email.trim().toLowerCase()
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, "")
  if (!digits) return null
  return `+${digits}`
}

export function formatName(name?: string | null): string | null {
  if (!name) return null
  return name
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ")
}

export async function findContactByIdentifiers(params: {
  workspaceId: string
  email?: string | null
  phone?: string | null
  identities?: ContactIdentityInput[]
}): Promise<Contact | null> {
  const email = normalizeEmail(params.email)
  const phone = normalizePhone(params.phone)

  const identityFilters = (params.identities ?? []).flatMap((ident) => {
    const filters: Prisma.ContactIdentityWhereInput[] = [
      { provider: ident.provider, externalId: ident.externalId },
    ]
    if (ident.username) {
      filters.push({ provider: ident.provider, username: ident.username })
    }
    const normalizedIdentityPhone = normalizePhone(ident.phone)
    if (normalizedIdentityPhone) {
      filters.push({ provider: ident.provider, phone: normalizedIdentityPhone })
    }
    return filters
  })

  if (identityFilters.length > 0) {
    const identity = await prisma.contactIdentity.findFirst({
      where: { workspaceId: params.workspaceId, OR: identityFilters },
      include: { contact: true },
    })
    if (identity?.contact) {
      return identity.contact
    }
  }

  const orFilters: Prisma.ContactWhereInput[] = []
  if (email) orFilters.push({ email })
  if (phone) orFilters.push({ phone })

  if (orFilters.length === 0) {
    return null
  }

  return prisma.contact.findFirst({ where: { workspaceId: params.workspaceId, OR: orFilters } })
}

export async function upsertIdentitiesForContact(
  workspaceId: string,
  contactId: string,
  identities: ContactIdentityInput[],
): Promise<void> {
  for (const ident of identities) {
    const normalizedIdentityPhone = normalizePhone(ident.phone)

    const existingExternal = await prisma.contactIdentity.findUnique({
      where: {
        workspaceId_provider_externalId: {
          workspaceId,
          provider: ident.provider,
          externalId: ident.externalId,
        },
      },
    })

    if (existingExternal && existingExternal.contactId !== contactId) {
      throw new IdentityConflictError("Identity already linked to another contact")
    }

    if (normalizedIdentityPhone) {
      const conflict = await prisma.contactIdentity.findFirst({
        where: {
          workspaceId,
          provider: ident.provider,
          phone: normalizedIdentityPhone,
          contactId: { not: contactId },
        },
      })
      if (conflict) {
        throw new IdentityConflictError("Identity phone already linked to another contact")
      }
    }

    await prisma.contactIdentity.upsert({
      where: {
        workspaceId_provider_externalId: {
          workspaceId,
          provider: ident.provider,
          externalId: ident.externalId,
        },
      },
      create: {
        workspaceId,
        contactId,
        provider: ident.provider,
        externalId: ident.externalId,
        username: ident.username ?? undefined,
        phone: normalizedIdentityPhone ?? undefined,
      },
      update: {
        contactId,
        username: ident.username ?? undefined,
        phone: normalizedIdentityPhone ?? undefined,
      },
    })
  }
}