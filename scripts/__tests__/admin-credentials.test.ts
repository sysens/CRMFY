import { describe, expect, it } from "vitest"

import {
  AdminCredentialError,
  E2E_DEFAULT_ADMIN_EMAIL,
  getAdminPasswordPolicyViolation,
  resolveAdminCredentials,
} from "../lib/admin-credentials"

describe("resolveAdminCredentials", () => {
  it("requires ADMIN_EMAIL and ADMIN_PASSWORD (no shipped defaults)", () => {
    expect(() => resolveAdminCredentials({})).toThrow(AdminCredentialError)
    expect(() => resolveAdminCredentials({ ADMIN_EMAIL: "owner@example.com" })).toThrow(/ADMIN_PASSWORD/)
    expect(() => resolveAdminCredentials({ ADMIN_PASSWORD: "x" })).toThrow(/ADMIN_EMAIL/)
  })

  it("does not reset the password unless ADMIN_RESET_PASSWORD=true", () => {
    const base = { ADMIN_EMAIL: "Owner@Example.com", ADMIN_PASSWORD: "local-dev-pass" }
    expect(resolveAdminCredentials(base)).toMatchObject({ email: "owner@example.com", resetPassword: false })
    expect(resolveAdminCredentials({ ...base, ADMIN_RESET_PASSWORD: "true" }).resetPassword).toBe(true)
  })

  it("rejects weak passwords in production", () => {
    expect(() =>
      resolveAdminCredentials({ NODE_ENV: "production", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "Short1!" })
    ).toThrow(/at least 12/)
    expect(() =>
      resolveAdminCredentials({ NODE_ENV: "production", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "alllowercaseletters" })
    ).toThrow(/3 of/)
    expect(
      resolveAdminCredentials({
        NODE_ENV: "production",
        ADMIN_EMAIL: "owner@example.com",
        ADMIN_PASSWORD: "Strong-Passw0rd-2026",
      }).email
    ).toBe("owner@example.com")
  })

  it("uses a test-only email and a random password only for ephemeral E2E databases", () => {
    const first = resolveAdminCredentials({}, { allowEphemeralDefaults: true })
    const second = resolveAdminCredentials({}, { allowEphemeralDefaults: true })
    expect(first.email).toBe(E2E_DEFAULT_ADMIN_EMAIL)
    expect(first.passwordGenerated).toBe(true)
    expect(first.password).not.toBe(second.password)
    expect(first.password.length).toBeGreaterThanOrEqual(24)
  })

  it("never applies ephemeral defaults in production", () => {
    expect(() => resolveAdminCredentials({ NODE_ENV: "production" }, { allowEphemeralDefaults: true })).toThrow(
      /ADMIN_EMAIL/
    )
  })
})

describe("getAdminPasswordPolicyViolation", () => {
  it("accepts long passphrases", () => {
    expect(getAdminPasswordPolicyViolation("correct horse battery staple")).toBeNull()
  })

  it("rejects passwords containing the email name", () => {
    expect(getAdminPasswordPolicyViolation("Owner-2026-secure!", "owner@example.com")).toMatch(/email/)
  })
})
