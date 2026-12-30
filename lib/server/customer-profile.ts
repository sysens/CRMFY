import type { Prisma } from "@prisma/client"

import {
  buildEntityRefs,
  readCustomFieldValues,
  readCustomerProfileRecord,
  readLeadStatusLabels,
  readSipCallMessages,
  type CustomerProfileAccess,
  type CustomerProfileRecord,
  type CustomValueRecord,
  type EntityRef,
  type EntityType,
  type SipCallMessageRecord,
} from "@/lib/server/customer-profile-record"
import { getApplicationWorkflowStageDefinition } from "@/lib/shared/application-workflow"
import { CustomFieldType } from "@/lib/shared/prisma-enums"
import { CUSTOMER_PROFILE_CALL_LIMIT } from "@/lib/types/customer-profile"
import type {
  CustomerProfile,
  CustomerProfileApplication,
  CustomerProfileCustomField,
  CustomerProfileCall,
  CustomerProfileDeal,
  CustomerProfileDocument,
  CustomerProfileFile,
  CustomerProfileLead,
} from "@/lib/types/customer-profile"

type JsonRecord = Record<string, Prisma.JsonValue>

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null
}

function toIsoRequired(value: Date): string {
  return value.toISOString()
}

function jsonRecord(value: Prisma.JsonValue | null): JsonRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }

  return value as JsonRecord
}

function jsonString(value: Prisma.JsonValue | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

function jsonValueLabel(value: Prisma.JsonValue | null): string | null {
  if (value === null) return null
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) {
    return value
      .map((item) => jsonValueLabel(item))
      .filter((item): item is string => Boolean(item))
      .join(", ")
  }

  const record = jsonRecord(value)
  if (!record) return null
  return jsonString(record.text) ?? jsonString(record.label) ?? jsonString(record.name) ?? jsonString(record.url)
}

function customerName(contact: CustomerProfileRecord): string {
  return contact.name?.trim() || contact.email?.trim() || contact.phone?.trim() || "Nomsiz mijoz"
}

function customFieldValueLabel(value: CustomValueRecord): string | null {
  if (value.valueString) return value.valueString
  if (value.valueNumber !== null) return value.valueNumber.toString()
  if (value.valueBool !== null) return value.valueBool ? "Ha" : "Yo'q"
  // Custom field sanasida vaqt yo'q: YYYY-MM-DD
  if (value.valueDate) return toIsoRequired(value.valueDate).slice(0, 10)
  return jsonValueLabel(value.valueJson)
}

function fileFromCustomField(value: CustomValueRecord, ref: EntityRef): CustomerProfileFile | null {
  if (value.field.type !== CustomFieldType.file) {
    return null
  }

  const record = jsonRecord(value.valueJson)
  const url = record ? jsonString(record.url) : null
  const fallbackUrl = value.valueString?.startsWith("http") ? value.valueString : null
  const finalUrl = url ?? fallbackUrl
  if (!finalUrl) return null

  const fileName = record
    ? jsonString(record.text) ?? jsonString(record.name) ?? value.field.label
    : value.field.label

  return {
    id: value.id,
    label: value.field.label,
    fileName,
    url: finalUrl,
    sourceType: ref.entityType,
    sourceLabel: ref.sourceLabel,
    createdAt: toIsoRequired(value.createdAt),
  }
}

function fileFromDocument(document: CustomerProfileRecord["crmDocuments"][number]): CustomerProfileFile | null {
  const url = document.fileUrl ?? document.publicUrl
  if (!url) return null

  return {
    id: document.id,
    label: document.title,
    fileName: document.fileName ?? document.title,
    url,
    sourceType: "document",
    sourceLabel: "CRM hujjati",
    createdAt: toIsoRequired(document.createdAt),
  }
}

function documentDto(document: CustomerProfileRecord["crmDocuments"][number]): CustomerProfileDocument {
  return {
    id: document.id,
    title: document.title,
    status: document.status,
    fileName: document.fileName,
    fileUrl: document.fileUrl,
    publicUrl: document.publicUrl,
    createdAt: toIsoRequired(document.createdAt),
    updatedAt: toIsoRequired(document.updatedAt),
  }
}

function leadDto(
  lead: CustomerProfileRecord["leads"][number],
  statusLabels: Map<string, string>
): CustomerProfileLead {
  return {
    id: lead.id,
    title: lead.title,
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    status: lead.status,
    statusLabel: statusLabels.get(lead.status) ?? lead.status,
    createdAt: toIsoRequired(lead.createdAt),
    statusChangedAt: toIsoRequired(lead.statusChangedAt),
    serviceType: lead.serviceType,
    university: lead.university,
    faculty: lead.faculty,
    program: lead.program,
    owner: lead.owner,
  }
}

function dealDto(deal: CustomerProfileRecord["deals"][number]): CustomerProfileDeal {
  return {
    id: deal.id,
    title: deal.title,
    status: deal.status,
    valueCents: deal.valueCents,
    currency: deal.currency,
    createdAt: toIsoRequired(deal.createdAt),
    closedAt: toIso(deal.closedAt),
    stageChangedAt: toIsoRequired(deal.stageChangedAt),
    pipeline: deal.pipeline,
    stage: deal.stage,
    serviceType: deal.serviceType,
    university: deal.university,
    faculty: deal.faculty,
    program: deal.program,
    owner: deal.owner,
  }
}

function applicationDto(application: CustomerProfileRecord["applications"][number]): CustomerProfileApplication {
  return {
    id: application.id,
    status: application.status,
    statusLabel: getApplicationWorkflowStageDefinition(application.status).name,
    visaStatus: application.visaStatus,
    notes: application.notes,
    createdAt: toIsoRequired(application.createdAt),
    updatedAt: toIsoRequired(application.updatedAt),
    statusChangedAt: toIsoRequired(application.statusChangedAt),
    submittedAt: toIso(application.submittedAt),
    acceptedAt: toIso(application.acceptedAt),
    university: application.university,
    program: application.program,
    deal: application.deal
      ? {
          id: application.deal.id,
          name: application.deal.title,
          stage: application.deal.stage,
        }
      : null,
    paymentCount: application._count.payments,
    deadlineCount: application._count.deadlines,
  }
}

function callDto(call: CustomerProfileRecord["calls"][number]): CustomerProfileCall {
  return {
    id: call.id,
    direction: call.direction,
    status: call.status,
    callerNumber: call.callerNumber,
    calledNumber: call.calledNumber,
    externalNumber: call.externalNumber,
    extension: call.extension,
    owner: call.owner,
    startedAt: toIsoRequired(call.startedAt),
    answeredAt: toIso(call.answeredAt),
    endedAt: toIso(call.endedAt),
    durationSeconds: call.durationSeconds,
    conversationSeconds: call.conversationSeconds,
    recordingUrl: call.recordingUrl,
    recordingUtelUrl: call.recordingUtelUrl,
    transferredFrom: call.transferredFrom,
    transferredTo: call.transferredTo,
    transferType: call.transferType,
  }
}

function sipCallDto(message: SipCallMessageRecord): CustomerProfileCall {
  const isOutgoing = message.direction === "out"
  const customerNumber = message.conversation.externalChatId
  const lineNumber = message.conversation.channelAccount.externalId ?? "SIP"
  // Eski yozuvlarda o'tkazib yuborilgan qo'ng'iroqning jiringlash vaqti davomiylik bo'lib saqlangan.
  const talkSeconds = message.callType === "missed" ? null : message.callDurationSeconds
  return {
    id: message.id,
    direction: isOutgoing ? "outgoing" : "incoming",
    // Davomiylik null: ATS javob ham, o'tkazib yuborish ham haqida xabar bermagan.
    status: message.callType === "missed" ? "missed" : talkSeconds === null ? "unknown" : "ended",
    callerNumber: isOutgoing ? lineNumber : customerNumber,
    calledNumber: isOutgoing ? customerNumber : lineNumber,
    externalNumber: lineNumber,
    extension: null,
    owner: null,
    startedAt: toIsoRequired(message.createdAt),
    answeredAt: null,
    endedAt: null,
    durationSeconds: talkSeconds ?? 0,
    conversationSeconds: talkSeconds ?? 0,
    recordingUrl: message.mediaUrl,
    recordingUtelUrl: null,
    transferredFrom: null,
    transferredTo: null,
    transferType: null,
  }
}

function resolvePrimaryStage(contact: CustomerProfileRecord, leadStatusLabels: Map<string, string>): string {
  const activeDeal = contact.deals.find((deal) => deal.status === "open")
  if (activeDeal) return activeDeal.stage.name
  const latestApplication = contact.applications[0]
  if (latestApplication) {
    return latestApplication.deal?.stage?.name ?? getApplicationWorkflowStageDefinition(latestApplication.status).name
  }
  const latestLead = contact.leads[0]
  if (latestLead) return leadStatusLabels.get(latestLead.status) ?? latestLead.status
  return contact.archivedAt ? "Arxivlangan" : "Mijoz"
}

function customFieldDto(value: CustomValueRecord): CustomerProfileCustomField {
  return {
    id: value.id,
    entityId: value.entityId,
    entityType: value.entityType as EntityType,
    label: value.field.label,
    type: value.field.type,
    value: customFieldValueLabel(value),
  }
}

function portalOwner<T extends { email: string | null } | null>(owner: T): T {
  // Mijozga xodim ismi ko'rsatiladi, lekin ichki email manzili emas.
  return (owner ? { ...owner, email: null } : owner) as T
}

/**
 * Mijoz portali (tashqi ilova) uchun xavfsiz profil: xodimlarga mo'ljallangan ichki
 * ma'lumotlar olib tashlanadi —
 *  - barcha custom field qiymatlari va ulardan olingan fayllar (CustomFieldDefinition'da
 *    "mijozga ko'rinadi" belgisi yo'q, shuning uchun hech biri chiqarilmaydi);
 *  - qo'ng'iroq yozuvlari (recording URL'lar), ichki raqam (extension) va transfer tafsilotlari;
 *  - ariza izohlari (xodimlar bir-birini eslatib yozadigan ichki qaydlar);
 *  - mas'ul xodimlarning email manzillari (ism saqlanadi).
 * Xodimlar uchun `getCustomerProfileForContact` to'liq ma'lumotni qaytarishda davom etadi.
 */
export function toCustomerPortalProfile(profile: CustomerProfile): CustomerProfile {
  const files = profile.files.filter((file) => file.sourceType === "document")

  return {
    ...profile,
    owner: portalOwner(profile.owner),
    customFields: [],
    files,
    calls: profile.calls.map((call) => ({
      ...call,
      owner: portalOwner(call.owner),
      extension: null,
      recordingUrl: null,
      recordingUtelUrl: null,
      transferredFrom: null,
      transferredTo: null,
      transferType: null,
    })),
    leads: profile.leads.map((lead) => ({ ...lead, owner: portalOwner(lead.owner) })),
    deals: profile.deals.map((deal) => ({ ...deal, owner: portalOwner(deal.owner) })),
    applications: profile.applications.map((application) => ({ ...application, notes: null })),
    stats: {
      ...profile.stats,
      files: files.length,
    },
  }
}

export async function getCustomerPortalProfileForContact(
  workspaceId: string,
  contactId: string
): Promise<CustomerProfile | null> {
  const profile = await getCustomerProfileForContact(workspaceId, contactId)
  return profile ? toCustomerPortalProfile(profile) : null
}

export async function getCustomerProfileForContact(
  workspaceId: string,
  contactId: string,
  access?: CustomerProfileAccess
): Promise<CustomerProfile | null> {
  const contact = await readCustomerProfileRecord(workspaceId, contactId, access)
  if (!contact) return null
  const hideRecordings = access?.recordings === false

  const refs = buildEntityRefs(contact)
  const refByKey = new Map(refs.map((ref) => [`${ref.entityType}:${ref.entityId}`, ref]))
  const [customValues, leadStatusLabels, sipCalls] = await Promise.all([
    readCustomFieldValues(workspaceId, refs),
    readLeadStatusLabels(workspaceId, [...new Set(contact.leads.map((lead) => lead.status))]),
    readSipCallMessages(workspaceId, contactId),
  ])
  const calls = [...contact.calls.map(callDto), ...sipCalls.messages.map(sipCallDto)]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, CUSTOMER_PROFILE_CALL_LIMIT)
  const customFields = customValues.map(customFieldDto)
  const files = [
    ...customValues
      .map((value) => fileFromCustomField(value, refByKey.get(`${value.entityType}:${value.entityId}`) ?? refs[0]))
      .filter((file): file is CustomerProfileFile => Boolean(file)),
    ...contact.crmDocuments
      .map(fileFromDocument)
      .filter((file): file is CustomerProfileFile => Boolean(file)),
  ]

  return {
    id: contact.id,
    crmfyId: contact.id,
    name: customerName(contact),
    phone: contact.phone,
    email: contact.email,
    avatarUrl: contact.avatarUrl,
    archivedAt: toIso(contact.archivedAt),
    createdAt: toIsoRequired(contact.createdAt),
    primaryStage: resolvePrimaryStage(contact, leadStatusLabels),
    owner: contact.owner,
    leadSource: contact.leadSource,
    serviceType: contact.serviceType,
    university: contact.university,
    faculty: contact.faculty,
    program: contact.program,
    identities: contact.identities.map((identity) => ({ ...identity, provider: identity.provider })),
    customFields,
    files,
    documents: contact.crmDocuments.map(documentDto),
    calls: calls.map((call) => (hideRecordings ? { ...call, recordingUrl: null, recordingUtelUrl: null } : call)),
    leads: contact.leads.map((lead) => leadDto(lead, leadStatusLabels)),
    deals: contact.deals.map(dealDto),
    applications: contact.applications.map(applicationDto),
    // Ro'yxatlar cheklangan (25/50 ta) — hisoblagichlar esa haqiqiy sonni ko'rsatadi
    stats: {
      leads: contact._count.leads,
      deals: contact._count.deals,
      applications: contact._count.applications,
      documents: contact._count.crmDocuments,
      files: files.length,
      calls: contact._count.calls + sipCalls.total,
    },
  }
}
