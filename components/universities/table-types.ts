import type { University, Faculty, Program } from './types'

/** Universitet jadvali qatori – API dan keladigan universitet + _count */
export interface UniversityTableRow extends University {
  _count?: { applications: number }
}

/** Ariza (o'quvchi) jadvali uchun deal stage */
export interface DealStageInfo {
  id: string
  name: string
  color: string | null
}

/** Ariza jadvali qatori – GET /api/applications dan keladigan element */
export interface ApplicationTableRow {
  id: string
  contactId: string
  contact: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
  }
  university: { id: string; name: string; city: string }
  program: { id: string; name: string; degree: string }
  status: string
  deal: {
    id: string
    title: string
    stageId: string
    stage: DealStageInfo
  } | null
}

/** O'quvchi tafsilotlari modal uchun – bitta application + contact */
export interface StudentDetailData {
  application: ApplicationTableRow
  /** Kelajakda custom field qiymatlari qo'shilishi mumkin */
  customFieldValues?: { fieldName: string; value: string | number | boolean }[]
}
