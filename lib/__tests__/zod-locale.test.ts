import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { z } from "zod"

import { zodUzbekError } from "@/lib/shared/zod-locale"

const message = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues[0]?.message

describe("zod xabarlari o'zbekcha", () => {
  const previous = z.config().localeError
  beforeAll(() => {
    z.config({ localeError: zodUzbekError })
  })
  afterAll(() => {
    z.config({ localeError: previous })
  })

  it.each<[string, z.ZodType, unknown, string]>([
    ["kiritilmagan maydon", z.object({ name: z.string() }), {}, "To'ldirilishi shart"],
    ["bo'sh matn", z.string().min(1), "", "To'ldirilishi shart"],
    ["matn o'rniga son", z.string(), 5, "Matn kiriting"],
    ["son o'rniga matn", z.number(), "besh", "Son kiriting"],
    ["kasr son", z.number().int(), 1.5, "Butun son kiriting"],
    ["qisqa matn", z.string().min(6), "abc", "Kamida 6 ta belgi bo'lishi kerak"],
    ["uzun matn", z.string().max(3), "abcd", "Ko'pi bilan 3 ta belgi bo'lishi kerak"],
    ["aniq uzunlik", z.string().length(2), "uzb", "Aynan 2 ta belgi bo'lishi kerak"],
    ["bo'sh ro'yxat", z.array(z.string()).min(1), [], "Kamida bittasini tanlang"],
    ["uzun ro'yxat", z.array(z.string()).max(1), ["a", "b"], "Ko'pi bilan 1 ta element bo'lishi kerak"],
    ["kichik son", z.number().min(0), -1, "Kamida 0 bo'lishi kerak"],
    ["musbat son", z.number().positive(), 0, "0 dan katta bo'lishi kerak"],
    ["ro'yxatdan tashqari", z.enum(["a", "b"]), "c", "Ro'yxatdagi qiymatlardan birini tanlang"],
    ["email", z.string().email(), "ali", "Email noto'g'ri yozilgan"],
    ["shablon", z.string().regex(/^\d+$/), "ali", "Noto'g'ri formatda yozilgan"],
    ["sxemaning o'z matni", z.string().min(1, "Ismni kiriting"), "", "Ismni kiriting"],
  ])("%s", (_name, schema, value, expected) => {
    expect(message(schema, value)).toBe(expected)
  })
})
