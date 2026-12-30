import type { z } from "zod"

const REQUIRED = "To'ldirilishi shart"
const INVALID = "Noto'g'ri qiymat"

const EXPECTED: Record<string, string> = {
  string: "Matn kiriting",
  number: "Son kiriting",
  int: "Butun son kiriting",
  boolean: "\"Ha\" yoki \"yo'q\" ni tanlang",
  array: "Ro'yxat bo'lishi kerak",
  date: "Sana noto'g'ri",
}

const FORMATS: Record<string, string> = {
  email: "Email noto'g'ri yozilgan",
  url: "Havola noto'g'ri yozilgan",
  date: "Sana noto'g'ri",
  datetime: "Sana yoki vaqt noto'g'ri",
  time: "Vaqt noto'g'ri",
}

/** Chegara nimada o'lchanadi: belgi, element yoki sonning o'zi */
const UNITS: Record<string, string> = { string: " ta belgi", array: " ta element", set: " ta element", file: " bayt" }

/**
 * Zod xatolarining forma maydoni ostida ko'rinadigan matni. Zod'ning o'z `uz` lokali
 * "string", "number" kabi inglizcha tur nomlarini aralashtiradi.
 */
export const zodUzbekError: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined || issue.input === null ? REQUIRED : EXPECTED[issue.expected] ?? INVALID
    case "too_small": {
      const unit = UNITS[issue.origin] ?? ""
      if (unit && issue.minimum === 1) return issue.origin === "string" ? REQUIRED : "Kamida bittasini tanlang"
      if (issue.exact) return `Aynan ${issue.minimum}${unit} bo'lishi kerak`
      return issue.inclusive ? `Kamida ${issue.minimum}${unit} bo'lishi kerak` : `${issue.minimum} dan katta bo'lishi kerak`
    }
    case "too_big": {
      const unit = UNITS[issue.origin] ?? ""
      if (issue.exact) return `Aynan ${issue.maximum}${unit} bo'lishi kerak`
      return issue.inclusive ? `Ko'pi bilan ${issue.maximum}${unit} bo'lishi kerak` : `${issue.maximum} dan kichik bo'lishi kerak`
    }
    case "invalid_format":
      return FORMATS[issue.format] ?? "Noto'g'ri formatda yozilgan"
    case "invalid_value":
      return "Ro'yxatdagi qiymatlardan birini tanlang"
    case "unrecognized_keys":
      return `Noma'lum maydon: ${issue.keys.join(", ")}`
    default:
      return INVALID
  }
}
