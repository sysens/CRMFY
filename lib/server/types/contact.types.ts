export interface ContactTypeRecord {
  id: string
  workspaceId: string
  ownerId: string | null
  leadSourceId: string | null
  name: string | null
  email: string | null
  phone: string | null
  createdAt: Date
  deletedAt: Date | null
}

export interface ContactTypeIdentityRecord {
  id: string
  contactId: string
  workspaceId: string
  provider: string
  externalId: string
  username: string | null
  phone: string | null
}

export interface ContactTypeUserRecord {
  id: string
  name: string | null
  email: string
}

export interface ContactTypeLeadSourceRecord {
  id: string
  name: string
  slug: string
}

export interface ContactTypeCustomFieldValueRecord {
  id: string
  entityId: string
  fieldId: string
  valueString: string | null
  valueNumber: number | null
  valueBool: boolean | null
  valueDate: Date | null
  valueJson: unknown
}

export type ContactWithRelations = ContactTypeRecord & {
  owner?: ContactTypeUserRecord | null
  leadSource?: ContactTypeLeadSourceRecord | null
  identities?: ContactTypeIdentityRecord[]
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
  customFields: (ContactTypeCustomFieldValueRecord & {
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
