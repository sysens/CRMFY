/**
 * Randevu Service Constants
 * 
 * Barcha magic number'lar va configuration
 */

export const RANDEVU_CONFIG = {
  // Retry settings
  MAX_ATTEMPTS: 5,
  RETRY_DELAY_MS: 1000,
  CHECK_TIMEOUT_MS: 45_000, // butun tekshiruv uchun, barcha urinishlar bilan
  
  // Captcha settings
  CAPTCHA_LENGTH: 8,
  CAPTCHA_MAX_TOKENS: 20,
  
  // API settings
  BASE_URL: 'https://e-ikamet.goc.gov.tr',
  USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0',
  
  // OpenRouter settings
  OPENROUTER_API_URL: 'https://openrouter.ai/api/v1/chat/completions',
  OPENROUTER_MODEL: 'google/gemma-3-27b-it:free',
  
  // Rate limiting
  RATE_LIMIT_MAX: 5,
  RATE_LIMIT_WINDOW_SECONDS: 300, // 5 minutes
  
  // File upload
  MAX_FILE_SIZE: 10 * 1024 * 1024, // 10MB
  ALLOWED_FILE_TYPES: ['application/pdf'],
} as const;

/** PDF ariza kartasidan ham, kontakt formasidan ham yuklanadi. "applications" esa ta'lim moduli o'chiq bo'lsa hech kimda yo'q. */
export const RANDEVU_PERMISSIONS = [
  { resource: 'applications', action: 'view' },
  { resource: 'contacts', action: 'create' },
  { resource: 'contacts', action: 'edit' },
] as const;

export const RANDEVU_MESSAGES = {
  // Success messages
  SUCCESS: 'Muvaffaqiyatli!',
  
  // Error messages
  API_LIMIT_REACHED: 'Captcha yechilmadi (yechish xizmatining limiti tugagan bo\'lishi mumkin). Iltimos, keyinroq qayta urinib ko\'ring.',
  SITE_UNAVAILABLE: 'e-ikamet sayti hozir javob bermayapti. Birozdan keyin qayta urinib ko\'ring.',
  CAPTCHA_SOLVER_DISABLED: 'Avtomatik tekshirish o\'chirilgan (captcha yechish xizmati sozlanmagan).',
  INVALID_CREDENTIALS: 'Ma\'lumotlar noto\'g\'ri yoki ariza topilmadi',
  MAX_ATTEMPTS_REACHED: (attempts: number) => `${attempts} ta urinishdan keyin muvaffaqiyatsiz`,
  CHECK_FAILED: 'Tekshirib bo\'lmadi. Birozdan keyin qayta urinib ko\'ring.',
  FILE_READ_FAILED: 'Faylni o\'qib bo\'lmadi. Qayta urinib ko\'ring.',
  
  // Validation messages
  NO_FILE: 'Fayl yuklanmadi',
  FILE_TOO_LARGE: 'Fayl hajmi juda katta (max 10MB)',
  INVALID_FILE_TYPE: 'Faqat PDF fayl qabul qilinadi',
  UNREADABLE_PDF: 'PDF fayl ochilmadi: u shikastlangan yoki parol bilan yopilgan bo\'lishi mumkin. Faylni qaytadan yuklab olib, yana urinib ko\'ring.',
  MISSING_CHECK_TYPE: 'checkType (email yoki phone) ko\'rsatilishi kerak',
  MISSING_DATA: 'PDF\'dan kerakli ma\'lumotlar topilmadi',
  MISSING_PHONE: 'PDF\'da telefon raqami topilmadi. Email orqali tekshirishni tanlang yoki PDF\'ni tekshiring.',
  INVALID_PHONE: 'Telefon raqami Turkiya formatida bo\'lishi kerak (masalan, +90 555 123 45 67)',
  MISSING_EMAIL: 'PDF\'da email topilmadi. Telefon orqali tekshirishni tanlang yoki PDF\'ni tekshiring.',
  
  // Info messages
  CAPTCHA_SOLVING: 'Captcha yechilmoqda...',
  CHECKING_STATUS: 'Randevu holati tekshirilmoqda...',
  SESSION_CREATING: 'Session yaratilmoqda...',
} as const;

export const RANDEVU_ENDPOINTS = {
  LOGIN: '/Ikamet/DevamEdenBasvuruGiris',
  LOGIN_POST: '/Ikamet/DevamEdenBasvuruGiris/Ara',
  OPTIONS: '/Ikamet/DevamEdenBasvuruSecenekler',
  STATUS: '/Ikamet/BasvuruDurum',
} as const;

export const RANDEVU_REGEX = {
  // PDF parsing regex patterns
  REGISTRATION_NUMBER: /Registration\s+Number[:\s]*(\d{4}-\d{2}-\d{7})/i,
  DOCUMENT_NUMBER: /Number\s+of\s+Document[:\s]*([A-Z0-9]+)/i,
  PHONE: /Phone\s+1[:\s]*(\d{10})/i,
  PHONE_ALT: /Phone[:\s]*(\d{10})/i,
  EMAIL: /E-mail[:\s]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i,
  
  // HTML parsing regex patterns
  STATUS: /txt-md[^>]*>([^<]+)</,
  PERMIT_TYPE: /Type of Residence Permit[\s\S]*?form-control-label[^>]*>([^<]+)/i,
  PERMIT_TYPE_TR: /İkamet İzni Türü[\s\S]*?form-control-label[^>]*>([^<]+)/i,
  DATES: /Starting-Ending dates[\s\S]*?form-control-label[^>]*>([^<]+)/i,
  DATES_TR: /Başlangıç - Bitiş[\s\S]*?form-control-label[^>]*>([^<]+)/i,
  PTT_BARCODE: /PTT Barkod[\s\S]*?form-control-label[^>]*>([^<]+)/i,
  BASVURU_KAYIT_NO: /href="[^"]*basvuruKayitNo=(\d+)/,
} as const;
