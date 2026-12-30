import { beforeEach, describe, expect, it, vi } from "vitest"
import { Provider, type ChannelAccount } from "@prisma/client"

const findMany = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findMany,
    },
  },
}))

function buildChannelAccount(overrides: Partial<ChannelAccount>): ChannelAccount {
  return {
    id: "account-1",
    workspaceId: "ws-1",
    userId: "user-1",
    provider: Provider.instagram,
    name: "Account",
    externalId: "external-1",
    accessTokenEncrypted: "token",
    status: "connected",
    credentials: null,
    createdAt: new Date("2026-03-09T10:00:00.000Z"),
    disconnectedAt: null,
    ...overrides,
  }
}

describe("channel-account-resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fails closed when duplicates exist in the same workspace", async () => {
    findMany.mockResolvedValue([
      buildChannelAccount({
        id: "account-new",
        workspaceId: "ws-1",
        createdAt: new Date("2026-03-09T12:00:00.000Z"),
      }),
      buildChannelAccount({
        id: "account-old",
        workspaceId: "ws-1",
        createdAt: new Date("2026-03-09T11:00:00.000Z"),
      }),
    ] satisfies ChannelAccount[])

    const { resolveConnectedAccountResolution } = await import("@/lib/server/channel-account-resolution")

    const resolution = await resolveConnectedAccountResolution({
      provider: Provider.instagram,
      externalIds: ["external-1"],
    })

    expect(resolution.account).toBeNull()
    expect(resolution.duplicateInWorkspace).toBe(true)
    expect(resolution.workspaceCount).toBe(1)
    expect(resolution.matchCount).toBe(2)
  })

  it("returns null when matches belong to multiple workspaces", async () => {
    findMany.mockResolvedValue([
      buildChannelAccount({ id: "account-1", workspaceId: "ws-1" }),
      buildChannelAccount({ id: "account-2", workspaceId: "ws-2" }),
    ] satisfies ChannelAccount[])

    const { resolveConnectedAccountResolution } = await import("@/lib/server/channel-account-resolution")

    const resolution = await resolveConnectedAccountResolution({
      provider: Provider.facebook,
      externalIds: ["page-1"],
    })

    expect(resolution).toEqual({ account: null, matchCount: 2, workspaceCount: 2, duplicateInWorkspace: false })
  })

  it("normalizes external ids before querying", async () => {
    findMany.mockResolvedValue([] satisfies ChannelAccount[])

    const { resolveUniqueConnectedAccount } = await import("@/lib/server/channel-account-resolution")

    const resolution = await resolveUniqueConnectedAccount({
      provider: Provider.tiktok,
      externalIds: [" open-id ", "open-id", ""],
    })

    expect(resolution).toBeNull()
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          externalId: { in: ["open-id"] },
        }),
      })
    )
  })

  it("does not query accounts when every external id is blank", async () => {
    const { resolveConnectedAccountResolution } = await import("@/lib/server/channel-account-resolution")

    const resolution = await resolveConnectedAccountResolution({
      provider: Provider.instagram,
      externalIds: ["", "   "],
    })

    expect(resolution).toEqual({ account: null, matchCount: 0, workspaceCount: 0, duplicateInWorkspace: false })
    expect(findMany).not.toHaveBeenCalled()
  })

  it("returns the only connected account of the provider", async () => {
    const account = buildChannelAccount({ status: "active" })
    findMany.mockResolvedValue([account])

    const { resolveConnectedAccountResolution, resolveUniqueConnectedAccount } = await import(
      "@/lib/server/channel-account-resolution"
    )
    const params = { provider: Provider.instagram, externalIds: ["external-1", "external-2"] }

    expect(await resolveConnectedAccountResolution(params)).toEqual({
      account,
      matchCount: 1,
      workspaceCount: 1,
      duplicateInWorkspace: false,
    })
    expect(await resolveUniqueConnectedAccount(params)).toEqual(account)
    // Uzilgan akkauntga xabar yo'naltirilmasligi kerak.
    expect(findMany).toHaveBeenCalledWith({
      where: {
        provider: Provider.instagram,
        status: { in: ["connected", "active"] },
        externalId: { in: ["external-1", "external-2"] },
      },
      orderBy: { createdAt: "desc" },
    })
  })
})
