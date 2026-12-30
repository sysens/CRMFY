/** Profilga yuklanadigan eng yangi qo'ng'iroqlar soni; ro'yxat shu songa yetsa UI ogohlantiradi */
export const CUSTOMER_PROFILE_CALL_LIMIT = 50

export type CustomerProfileFileSource = "contact" | "lead" | "deal" | "document"

export interface CustomerProfileNamedRef {
  id: string
  name: string | null
}

export interface CustomerProfileOwnerRef extends CustomerProfileNamedRef {
  email: string | null
  avatarUrl: string | null
}

export interface CustomerProfileServiceRef extends CustomerProfileNamedRef {
  key: string | null
}

export interface CustomerProfileProgramRef extends CustomerProfileNamedRef {
  degree: string | null
}

export interface CustomerProfileIdentity {
  id: string
  provider: string
  externalId: string
  username: string | null
  phone: string | null
  firstName: string | null
  lastName: string | null
}

export interface CustomerProfileCustomField {
  id: string
  entityId: string
  entityType: "contact" | "lead" | "deal"
  label: string
  type: string
  value: string | null
}

export interface CustomerProfileFile {
  id: string
  label: string
  fileName: string
  url: string
  sourceType: CustomerProfileFileSource
  sourceLabel: string
  createdAt: string
}

export interface CustomerProfileDocument {
  id: string
  title: string
  status: string
  fileName: string | null
  fileUrl: string | null
  publicUrl: string | null
  createdAt: string
  updatedAt: string
}

export interface CustomerProfileLead {
  id: string
  title: string | null
  name: string | null
  phone: string | null
  email: string | null
  status: string
  /** Bosqich nomi: `status` maxsus bosqichlarda ID bo'ladi */
  statusLabel: string
  createdAt: string
  statusChangedAt: string
  serviceType: CustomerProfileServiceRef | null
  university: CustomerProfileNamedRef | null
  faculty: CustomerProfileNamedRef | null
  program: CustomerProfileProgramRef | null
  owner: CustomerProfileOwnerRef | null
}

export interface CustomerProfileDeal {
  id: string
  title: string
  status: string
  valueCents: number
  currency: string
  createdAt: string
  closedAt: string | null
  stageChangedAt: string
  pipeline: CustomerProfileNamedRef
  stage: CustomerProfileNamedRef & { color: string; stageType: string }
  serviceType: CustomerProfileServiceRef | null
  university: CustomerProfileNamedRef | null
  faculty: CustomerProfileNamedRef | null
  program: CustomerProfileProgramRef | null
  owner: CustomerProfileOwnerRef | null
}

export interface CustomerProfileApplication {
  id: string
  status: string
  statusLabel: string
  visaStatus: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  statusChangedAt: string
  submittedAt: string | null
  acceptedAt: string | null
  university: CustomerProfileNamedRef
  program: CustomerProfileProgramRef
  deal: (CustomerProfileNamedRef & { stage: CustomerProfileNamedRef | null }) | null
  paymentCount: number
  deadlineCount: number
}

export interface CustomerProfileCall {
  id: string
  direction: string
  status: string
  callerNumber: string
  calledNumber: string
  externalNumber: string | null
  extension: string | null
  owner: CustomerProfileOwnerRef | null
  startedAt: string
  answeredAt: string | null
  endedAt: string | null
  durationSeconds: number
  conversationSeconds: number
  recordingUrl: string | null
  recordingUtelUrl: string | null
  transferredFrom: string | null
  transferredTo: string | null
  transferType: string | null
}

export interface CustomerProfile {
  id: string
  crmfyId: string
  name: string
  phone: string | null
  email: string | null
  avatarUrl: string | null
  archivedAt: string | null
  createdAt: string
  primaryStage: string
  owner: CustomerProfileOwnerRef | null
  leadSource: CustomerProfileNamedRef | null
  serviceType: CustomerProfileServiceRef | null
  university: CustomerProfileNamedRef | null
  faculty: CustomerProfileNamedRef | null
  program: CustomerProfileProgramRef | null
  identities: CustomerProfileIdentity[]
  customFields: CustomerProfileCustomField[]
  files: CustomerProfileFile[]
  documents: CustomerProfileDocument[]
  calls: CustomerProfileCall[]
  leads: CustomerProfileLead[]
  deals: CustomerProfileDeal[]
  applications: CustomerProfileApplication[]
  stats: {
    leads: number
    deals: number
    applications: number
    documents: number
    files: number
    calls: number
  }
}
