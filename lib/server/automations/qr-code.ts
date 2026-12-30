export const QR_ENTITY_TYPE = "automation_qr_code"

/** Mijoz telefoni ochadigan manzil. `id` — CrmEntityDetails qatorining ID'si. */
export function publicQrCodeUrl(id: string): string {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").replace(/\/$/, "")
  return `${baseUrl}/api/public/qr/${id}`
}
