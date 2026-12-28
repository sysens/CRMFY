import { createHmac } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

const findMany = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findMany: (...args: unknown[]) => findMany(...args),
    },
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

vi.mock("@/lib/server/crypto", () => ({
  decryptSecret: (value: string) => value,
}))

import {
  resolveZernioMessageWebhookChannelAccounts,
  verifyZernioWebhookSignature,
} from "@/lib/server/zernio-webhook"
import { Provider } from "@/lib/shared/prisma-enums"

function zernioRow(overrides: {
  id: string
  workspaceId: string
  externalId?: string | null
  credentials?: Record<string, unknown>
}) {
  return {
    id: overrides.id,
    workspaceId: overrides.workspaceId,
    provider: Provider.instagram,
    externalId: overrides.externalId ?? null,
    accessTokenEncrypted: "api-key",
    credentials: {
      zernioApiKey: true,
      ...(overrides.credentials ?? {}),
    },
  }
}

describe("resolveZernioMessageWebhookChannelAccounts", () => {
  beforeEach(() => {
    findMany.mockReset()
  })

  it("queries by account identifiers directly (no global newest-N scan) and ignores disconnected rows", async () => {
    findMany.mockResolvedValue([])

    await resolveZernioMessageWebhookChannelAccounts({
      platform: "instagram",
      account: { _id: "mongo-1", accountId: "social-1", platform: "instagram" },
    })

    expect(findMany).toHaveBeenCalledTimes(1)
    const where = findMany.mock.calls[0][0].where
    expect(where.provider).toBe(Provider.instagram)
    expect(where.status).toEqual({ in: ["connected", "active"] })
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { externalId: "social-1" },
        { externalId: "mongo-1" },
        { credentials: { path: ["zernioSocialAccountId"], equals: "social-1" } },
        { credentials: { path: ["zernioAccountId"], equals: "mongo-1" } },
      ])
    )
  })

  it("omits OR branches for missing identifiers", async () => {
    findMany.mockResolvedValue([])

    await resolveZernioMessageWebhookChannelAccounts({
      account: { accountId: "social-only", platform: "facebook" },
    })

    const where = findMany.mock.calls[0][0].where
    expect(where.provider).toBe(Provider.facebook)
    for (const branch of where.OR as Array<Record<string, unknown>>) {
      expect(JSON.stringify(branch)).toContain("social-only")
    }
  })

  it("returns every matching channel account across workspaces", async () => {
    findMany.mockResolvedValue([
      zernioRow({ id: "ca-1", workspaceId: "ws-1", externalId: "social-1" }),
      zernioRow({
        id: "ca-2",
        workspaceId: "ws-2",
        externalId: "other",
        credentials: { zernioAccountId: "mongo-1" },
      }),
      // Not a Zernio account (no api key flag) — must be ignored.
      {
        ...zernioRow({ id: "ca-3", workspaceId: "ws-3", externalId: "social-1" }),
        credentials: {},
      },
    ])

    const matches = await resolveZernioMessageWebhookChannelAccounts({
      account: { _id: "mongo-1", accountId: "social-1", platform: "instagram" },
    })

    expect(matches.map((match) => match.id)).toEqual(["ca-1", "ca-2"])
    expect(matches.map((match) => match.workspaceId)).toEqual(["ws-1", "ws-2"])
  })

  it("returns no matches without querying when the payload has no account identifiers", async () => {
    const matches = await resolveZernioMessageWebhookChannelAccounts({
      platform: "instagram",
      account: { platform: "instagram" },
    })

    expect(matches).toEqual([])
    expect(findMany).not.toHaveBeenCalled()
  })
})

describe("verifyZernioWebhookSignature", () => {
  const secret = "test-secret"
  const rawBody = JSON.stringify({ event: "message.received" })
  const valid = createHmac("sha256", secret).update(rawBody).digest("hex")

  it("accepts upper-case hex and the legacy header", () => {
    expect(
      verifyZernioWebhookSignature({ secret, rawBody, signature: null, legacySignature: valid.toUpperCase() })
    ).toBe(true)
  })

  it("rejects malformed or truncated signatures", () => {
    expect(
      verifyZernioWebhookSignature({ secret, rawBody, signature: `${valid}zz`, legacySignature: null })
    ).toBe(false)
    expect(
      verifyZernioWebhookSignature({ secret, rawBody, signature: valid.slice(0, 62), legacySignature: null })
    ).toBe(false)
    expect(
      verifyZernioWebhookSignature({ secret, rawBody, signature: null, legacySignature: null })
    ).toBe(false)
  })
})
