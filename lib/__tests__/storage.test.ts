import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("storage helpers", () => {
  const originalPublicDomain = process.env.R2_PUBLIC_DOMAIN

  beforeEach(() => {
    process.env.R2_PUBLIC_DOMAIN = "https://cdn.crmfy.test"
  })

  afterEach(() => {
    if (originalPublicDomain) {
      process.env.R2_PUBLIC_DOMAIN = originalPublicDomain
      return
    }

    delete process.env.R2_PUBLIC_DOMAIN
  })

  it("builds a public file url from the configured domain", async () => {
    const { getPublicFileUrl } = await import("@/lib/server/storage")
    expect(getPublicFileUrl("uploads/ws/file.pdf")).toBe(
      "https://cdn.crmfy.test/uploads/ws/file.pdf"
    )
  }, 15_000)

  it("extracts the storage key from a public url", async () => {
    const { resolveStoredObjectKey } = await import("@/lib/server/storage")
    expect(
      resolveStoredObjectKey("https://cdn.crmfy.test/uploads/ws/file.pdf")
    ).toBe("uploads/ws/file.pdf")
  })

  it("keeps raw storage keys unchanged when no url is provided", async () => {
    const { resolveStoredObjectKey } = await import("@/lib/server/storage")
    expect(resolveStoredObjectKey("uploads/ws/file.pdf")).toBe("uploads/ws/file.pdf")
  })

  it("normalizes legacy r2.dev urls to the configured custom domain", async () => {
    const { normalizePublicFileUrl } = await import("@/lib/server/storage")
    expect(
      normalizePublicFileUrl(
        "https://pub-example123.r2.dev/uploads/ws/file.pdf"
      )
    ).toBe("https://cdn.crmfy.test/uploads/ws/file.pdf")
  })
})
