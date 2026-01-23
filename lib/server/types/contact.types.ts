import { Contact, ContactIdentity, CustomFieldValue, User, LeadSource } from "@prisma/client"

export type ContactWithRelations = Contact & {
  owner?: Pick<User, 'id' | 'name' | 'email'> | null
  leadSource?: Pick<LeadSource, 'id' | 'name' | 'slug'> | null
  identities?: ContactIdentity[]
}

export type ContactIdentityInput = {
  provider: string
  externalId: string
  username?: string | null
  phone?: string | null
}

export type ContactCustomField = {
  fieldId: string
  value: string | number | boolean | null
}

export type SerializedContact = ContactWithRelations & {
  customFields: (CustomFieldValue & {
    field: {
      id: string
      key: string
      label: string
      type: string
    }
  })[]
}

export type ValidatedContactData = {
  email: string | null
  phone: string | null
  name: string
  identities: ContactIdentityInput[]
  leadSourceId?: string
  ownerId?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
}
