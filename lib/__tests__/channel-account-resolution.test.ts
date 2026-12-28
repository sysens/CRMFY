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

    expect(resolution.account).toBeNull()
    expect(resolution.workspaceCount).toBe(2)
    expect(resolution.matchCount).toBe(2)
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
})
