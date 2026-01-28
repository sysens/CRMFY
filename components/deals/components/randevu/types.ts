/**
 * Randevu PDF Upload Types
 */

export interface RandevuCheckResult {
  success: boolean;
  extractedData: {
    registrationNumber: string;
    documentNumber: string;
    phone?: string;
    email?: string;
  };
  checkType: 'email' | 'phone';
  randevuStatus?: {
    status?: string;
    permitType?: string;
    dates?: string;
    pttBarcode?: string;
  };
  error?: string;
  attempts?: number;
}

export type FileType = 'randevu' | 'boshqa';
export type CheckType = 'email' | 'phone';
