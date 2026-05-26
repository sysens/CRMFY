import type {
  UtelSoftphoneConfig,
  UtelSoftphoneConfigResponse,
} from "./types"

export function createUtelSoftphoneTabId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  return `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export async function readUtelSoftphoneConfig(): Promise<UtelSoftphoneConfig> {
  const res = await fetch("/api/utel/softphone/config", {
    credentials: "include",
    cache: "no-store",
  })
  const text = await res.text()
  const body = text ? (JSON.parse(text) as UtelSoftphoneConfigResponse) : {}
  if (!res.ok || !body.data) {
    throw new Error(body.error || "UTEL softphone sozlamasi olinmadi")
  }
  return body.data
}

function exhaustiveReason(reason: never): string {
  return reason
}

export function softphoneDisabledMessage(config: UtelSoftphoneConfig): string {
  if (config.enabled) return ""
  switch (config.reason) {
    case "not_operator":
      return "CRM softphone call center operator rolidagi hodimlar uchun yoqiladi."
    case "mapping_not_found":
      return "Sizga CRM softphone yoqilgan UTEL extension biriktirilmagan."
    case "admin_mapping_not_found":
      return "Admin UTEL'ni workspace uchun ulaydi. Qo'ng'iroq qilish uchun operator userga extension biriktiring va o'sha user orqali kiring."
    case "account_not_connected":
      return "UTEL akkaunt ulanmagan."
    case "sip_credentials_missing":
      return "UTEL extension uchun SIP login yoki parol topilmadi."
    default:
      return exhaustiveReason(config.reason)
  }
}

export function normalizeUtelDialTarget(phoneNumber: string): string {
  const compact = phoneNumber.replace(/\s+/g, "").replace(/[()\-]/g, "")
  if (compact.startsWith("+")) {
    return `+${compact.slice(1).replace(/[^\d*#]/g, "")}`
  }
  return compact.replace(/[^\d*#]/g, "")
}
