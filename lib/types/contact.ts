import type { Provider, CustomFieldType, CustomFieldEntityType } from "@/lib/shared/prisma-enums"

export interface ContactIdentity {
  id: string
  workspaceId: string
  contactId: string
  provider: Provider
  externalId: string
  username: string | null
  phone: string | null
  createdAt: Date
}

export interface ContactOwner {
  id: string
  email: string
  name: string | null
  avatarUrl?: string | null
}

export interface CustomFieldDefinition {
  id: string
  workspaceId: string
  entityType: CustomFieldEntityType
  key: string
  label: string
  type: CustomFieldType
  optionsJson: string[] | null
  required: boolean
  order: number
  createdAt: Date
  serviceType?: {
    id: string
    key: string
    name: string
  }
}

export interface CustomFieldValue {
  id: string
  fieldId: string
  entityId: string
  valueString: string | null
  valueNumber: string | null
  valueBool: boolean | null
  valueDate: string | null
  valueJson: string[] | { url: string; text?: string } | null
  field: CustomFieldDefinition
}

/** Turkiya randevu PDF'idan olinadigan maydonlar (tr_residence moduli) */
export interface RandevuPayload {
  randevuRegistrationNumber?: string
  randevuDocumentNumber?: string
  randevuPhone?: string
  randevuEmail?: string
}

export interface Contact {
  id: string
  workspaceId: string
  ownerId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
  name: string | null
  phone: string | null
  email: string | null
  avatarUrl?: string | null
  randevuRegistrationNumber?: string | null
  randevuDocumentNumber?: string | null
  archivedAt: string | null
  createdAt: string
  identities: ContactIdentity[]
  owner: ContactOwner | null
  leadSource: { id: string; name: string; slug: string } | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string } | null
  customFields: CustomFieldValue[]
}

export interface ContactsResponse {
  contacts: Contact[]
  total: number
  nextOffset: number | null
}

export interface CreateContactPayload extends RandevuPayload {
  name?: string
  phone?: string
  email?: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  ownerId?: string
  leadSourceId?: string
  customFields?: { fieldId: string; value: string | number | boolean | string[] | { url: string; text?: string } | null }[]
}

export interface UpdateContactPayload extends RandevuPayload {
  name?: string
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  ownerId?: string | null
  leadSourceId?: string | null
  archived?: boolean
  customFields?: { fieldId: string; value: string | number | boolean | string[] | { url: string; text?: string } | null }[]
}
