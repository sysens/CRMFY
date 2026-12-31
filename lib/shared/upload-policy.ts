export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "application/pdf",
] as const

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".pdf",
] as const

export const ALLOWED_UPLOAD_FILE_TYPE_EXTENSIONS = [
  "jpg",
  "png",
  "pdf",
] as const

/** CRM'da yozilgan ovozli xabar: server qabul qiladi, fayl tanlash oynalarida taklif qilinmaydi */
const VOICE_RECORDING = { extension: ".ogg", mimeType: "audio/ogg", detectedMimeType: "audio/ogg; codecs=opus" }

export function isVoiceRecording(extension: string, mimeType: string): boolean {
  return extension === VOICE_RECORDING.extension && mimeType === VOICE_RECORDING.mimeType
}

export const DANGEROUS_UPLOAD_EXTENSIONS = [
  ".html",
  ".htm",
  ".svg",
  ".exe",
  ".js",
  ".php",
  ".sh",
  ".bat",
] as const

export const MAX_UPLOAD_FILE_SIZE_MB = 10
export const MAX_UPLOAD_FILE_SIZE_BYTES = MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024
export const MAX_MESSAGE_ATTACHMENTS = 10
export const UPLOAD_FILE_INPUT_ACCEPT = ALLOWED_UPLOAD_EXTENSIONS.join(",")

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number]
export type AllowedUploadExtension = (typeof ALLOWED_UPLOAD_EXTENSIONS)[number]
export type AllowedUploadFileTypeExtension = (typeof ALLOWED_UPLOAD_FILE_TYPE_EXTENSIONS)[number]

const allowedUploadMimeTypeSet = new Set<string>(ALLOWED_UPLOAD_MIME_TYPES)
const allowedUploadExtensionSet = new Set<string>(ALLOWED_UPLOAD_EXTENSIONS)
const allowedUploadDetectedExtensionSet = new Set<string>(ALLOWED_UPLOAD_FILE_TYPE_EXTENSIONS)
const dangerousUploadExtensionSet = new Set<string>(DANGEROUS_UPLOAD_EXTENSIONS)

export function isAllowedUploadMimeType(value: string): value is AllowedUploadMimeType {
  return allowedUploadMimeTypeSet.has(value)
}

export function isAllowedUploadExtension(value: string): value is AllowedUploadExtension {
  return allowedUploadExtensionSet.has(value)
}

export function isDangerousUploadExtension(value: string): boolean {
  return dangerousUploadExtensionSet.has(value)
}

/** Faylni yuklashdan oldin tekshiradi: yaroqli bo'lsa null, aks holda foydalanuvchiga ko'rsatiladigan sabab. */
export function getUploadFileError(file: { name: string; type: string; size: number }): string | null {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
  if (!isAllowedUploadExtension(extension) || (file.type && !isAllowedUploadMimeType(file.type))) {
    return `${file.name}: faqat JPG, PNG va PDF fayllarni yuborish mumkin`
  }
  if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
    return `${file.name}: fayl hajmi ${MAX_UPLOAD_FILE_SIZE_MB} MB dan oshmasligi kerak`
  }
  return null
}

export function isAllowedDetectedUploadFileType(
  value: { ext: string; mime: string } | null | undefined
): boolean {
  return Boolean(
    value &&
      ((allowedUploadDetectedExtensionSet.has(value.ext) && allowedUploadMimeTypeSet.has(value.mime)) ||
        value.mime === VOICE_RECORDING.detectedMimeType)
  )
}
