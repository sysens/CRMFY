import { describe, expect, it } from "vitest"

import { isValidPhoneInput, normalizePhoneNumber, phoneLookupCandidates } from "@/lib/shared/phone"

describe("normalizePhoneNumber", () => {
  it("keeps explicit international numbers", () => {
    expect(normalizePhoneNumber("+998 (90) 123-45-67")).toBe("+998901234567")
    expect(normalizePhoneNumber("+90 532 123 45 67", { defaultCountry: "UZ" })).toBe("+905321234567")
  })

  it("treats 00 prefix as international", () => {
    expect(normalizePhoneNumber("00998901234567", { defaultCountry: "TR" })).toBe("+998901234567")
  })

  it("adds the workspace country code to local numbers", () => {
    expect(normalizePhoneNumber("90 123 45 67", { defaultCountry: "UZ" })).toBe("+998901234567")
    expect(normalizePhoneNumber("0532 123 45 67", { defaultCountry: "TR" })).toBe("+905321234567")
    expect(normalizePhoneNumber("5321234567", { defaultCountry: "TR" })).toBe("+905321234567")
  })

  it("does not misread a local UZ number as Turkish", () => {
    // "90..." UZ mobil operator kodi — TR (+90) deb o'qilmasligi kerak
    expect(normalizePhoneNumber("901234567", { defaultCountry: "UZ" })).toBe("+998901234567")
  })

  it("recognises numbers already written with the country code", () => {
    expect(normalizePhoneNumber("998901234567", { defaultCountry: "UZ" })).toBe("+998901234567")
    expect(normalizePhoneNumber("905321234567", { defaultCountry: "TR" })).toBe("+905321234567")
  })

  it("handles RU/KZ trunk prefix 8", () => {
    expect(normalizePhoneNumber("8 916 123 45 67", { defaultCountry: "RU" })).toBe("+79161234567")
  })

  it("falls back to +digits when the country is unknown", () => {
    expect(normalizePhoneNumber("998901234567")).toBe("+998901234567")
    expect(normalizePhoneNumber("901234567", { defaultCountry: null })).toBe("+901234567")
  })

  it("returns null for empty input", () => {
    expect(normalizePhoneNumber("")).toBeNull()
    expect(normalizePhoneNumber("  -- ")).toBeNull()
    expect(normalizePhoneNumber(null)).toBeNull()
  })
})

describe("isValidPhoneInput", () => {
  it("accepts the ways a real number is written", () => {
    expect(isValidPhoneInput("+998 (90) 123-45-67", {})).toBe(true)
    expect(isValidPhoneInput("90 123 45 67", { defaultCountry: "UZ" })).toBe(true)
    expect(isValidPhoneInput("0532 123 45 67", { defaultCountry: "TR" })).toBe(true)
  })

  it("rejects text, short and too long numbers", () => {
    expect(isValidPhoneInput("abc123", {})).toBe(false)
    expect(isValidPhoneInput("123", {})).toBe(false)
    expect(isValidPhoneInput("+99890123456789012", {})).toBe(false)
  })
})

describe("phoneLookupCandidates", () => {
  it("includes the normalized and legacy storage formats", () => {
    const candidates = phoneLookupCandidates("901234567", { defaultCountry: "UZ" })
    expect(candidates).toEqual(expect.arrayContaining(["+998901234567", "998901234567", "+901234567", "901234567"]))
  })
})
