export interface ExtractedData {
  registrationNumber: string
  documentNumber: string
  phone?: string
  email?: string
}

export interface RandevuCheckResult {
  success: boolean
  extractedData: ExtractedData
  checkType: 'email' | 'phone'
  randevuStatus?: {
    status?: string
    permitType?: string
    dates?: string
    pttBarcode?: string
  }
  error?: string
  attempts?: number
}
