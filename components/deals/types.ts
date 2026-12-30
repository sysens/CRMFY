/**
 * Deal Detail Modal Types
 * 
 * Bitim detallari modal uchun type definitions
 */

/**
 * Custom field types
 */
export type CustomFieldType = 
  | 'text' 
  | 'phone' 
  | 'email' 
  | 'number' 
  | 'date' 
  | 'boolean' 
  | 'single_select' 
  | 'multi_select' 
  | 'file'

/**
 * Custom field definition structure
 */
export interface CustomFieldDefinition {
  id: string
  label: string
  type: CustomFieldType
  optionsJson?: string[]
  required?: boolean
  order?: number
}

/**
 * Custom field value structure from database
 */
export interface CustomFieldValue {
  id: string
  fieldId: string
  valueString: string | null
  valueNumber: unknown | null
  valueBool: boolean | null
  valueDate: Date | string | null
  valueJson: string[] | { url: string; text?: string } | null
}

/**
 * Pipeline stage structure
 */
export interface Stage {
  id: string
  name: string
  color: string
  stageType?: 'normal' | 'won' | 'lost'
}

export interface PipelineRef {
  id: string
  name: string
}

export interface ContactRef {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  avatarUrl?: string | null
  identities?: Array<{
    firstName: string | null
    lastName: string | null
  }>
}

export interface OwnerRef {
  id?: string
  name: string | null
  email: string | null
  avatarUrl?: string | null
  roleLabel?: string | null
}

export interface LeadRef {
  id: string
  firstName: string | null
  lastName: string | null
  name: string | null
}

/**
 * Deal structure
 */
export interface Deal {
  id: string
  title: string
  pipelineId: string
  stageId: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  valueCents: number
  currency: string
  createdAt: Date | string
  stageChangedAt?: Date | string
  closedAt?: Date | string | null
  status: string | { label: string; color: string; dotColor?: string }
  tags?: Array<{ label: string; color: string }>
  dealId?: string // Frontend ID format (#1234)
  value: number // Formatted value
  date: string // Formatted date
  overdueTaskCount?: number
  completedTaskCount?: number
  totalTaskCount?: number
  crmDocumentsCount?: number
  mentionCount?: number
  pipeline?: PipelineRef
  stage?: Stage
  contact?: ContactRef | null
  ownerId?: string | null
  owner?: OwnerRef | null
  lead?: LeadRef | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string | null } | null
  leadSource?: string | null
  leadSourceId?: string | null
  customFields: CustomFieldValue[]
  /** Optimistic locking versiyasi (PATCH da `x-deal-version` header sifatida yuboriladi) */
  version?: number
}

/**
 * Deal column structure for Kanban board
 */
export interface DealColumn {
  id: string
  title: string
  name?: string
  color: string
  stageType?: 'normal' | 'won' | 'lost'
  borderClass?: string
  deals: Deal[]
  /** Joriy filtrlar bo'yicha ustundagi bitimlar soni (server hisoblaydi) */
  totalDeals?: number
  /** Muddati o'tgan vazifasi bor bitimlar soni (server hisoblaydi) */
  overdueDeals?: number
  /** Yopiq ustun: bitimlari bor, lekin "Berkitish" holatida ko'rsatilmaydi */
  closedHidden?: boolean
  /** Valyuta bo'yicha jami qiymat (cents), masalan { USD: 1250000, UZS: 300000000 } */
  totalsByCurrency?: Record<string, number>
  /** Ustunda yuklanmagan bitimlar bormi */
  hasMore?: boolean
  /** Keyingi sahifa uchun cursor */
  nextCursor?: string | null
}

/**
 * Deal edit form data
 */
export interface DealEditForm {
  title: string
  value: string
  /** CURRENCY_SELECT_OPTIONS qiymati */
  currency: string
  stageId: string
}

/**
 * Tab types for modal
 */
export type DealDetailTab = 'info' | 'notes' | 'timeline' | 'tasks'

/**
 * Editable custom field value (union type for all possible values)
 */
export type EditableCustomFieldValue = 
  | string 
  | number 
  | boolean 
  | string[] 
  | { url: string; text?: string } 
  | null

/**
 * Custom field save payload
 */
export interface CustomFieldSavePayload {
  fieldId: string
  entityType: 'deal'
  entityId: string
  valueString?: string | null
  valueNumber?: number | null
  valueBool?: boolean
  valueDate?: string | null
  valueJson?: string[] | { url: string; text?: string } | null
}

/**
 * File upload result
 */
export interface FileUploadResult {
  url: string
  text?: string
}

/**
 * Deal fetch response
 */
export interface DealFetchResponse {
  deal: Deal
}

/**
 * Stages fetch response
 */
export interface StagesFetchResponse {
  stages: Stage[]
}

/**
 * Custom fields fetch response
 */
export interface CustomFieldsFetchResponse {
  definitions: CustomFieldDefinition[]
}
