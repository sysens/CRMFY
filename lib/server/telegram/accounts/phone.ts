export function normalizeTelegramPhone(phone: string): string {
  return phone.replace(/\D/g, "")
}

export function hasTelegramPhoneValue(phone: string | null | undefined): phone is string {
  return typeof phone === "string" && normalizeTelegramPhone(phone).length > 0
}
