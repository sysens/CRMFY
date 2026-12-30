import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  accountUpdate: vi.fn(),
  channelUpdate: vi.fn(),
  history: vi.fn(),
  persist: vi.fn(),
  login: vi.fn(),
  psUsers: vi.fn(),
  mappingUpsert: vi.fn(),
  mappingDeleteMany: vi.fn(),
  memberFindUnique: vi.fn(),
  testConnection: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    utelAccount: { findFirst: mocks.findFirst, update: mocks.accountUpdate },
    utelExtensionMapping: { upsert: mocks.mappingUpsert, deleteMany: mocks.mappingDeleteMany },
    channelAccount: { update: mocks.channelUpdate },
    workspaceMember: { findUnique: mocks.memberFindUnique },
    $transaction: vi.fn(async (steps: unknown[]) => steps),
  },
}))
vi.mock("@/lib/server/crypto", () => ({
  decryptSecret: (value: string) => value,
  encryptSecret: (value: string) => value,
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/utel/projection", () => ({ persistUtelCallProjection: mocks.persist, toInputJson: vi.fn() }))
vi.mock("@/lib/server/utel/extension-access", () => ({ isUtelOperatorMember: vi.fn() }))
vi.mock("@/lib/server/utel/payload", () => ({
  normalizeUtelCallHistoryRecord: ({ record }: { record: { id: string | null } }) => ({ callId: record.id }),
}))
vi.mock("@/lib/server/utel/client", () => ({
  utelGetCallHistory: mocks.history,
  utelLogin: mocks.login,
  utelListPsUsers: mocks.psUsers,
  utelTestConnection: mocks.testConnection,
  utelListWebhooks: vi.fn(async () => []),
  utelSetWebhooks: vi.fn(async () => {}),
}))

import {
  connectUtelAccount,
  disconnectUtelAccount,
  syncUtelCallHistory,
  syncUtelExtensions,
} from "@/lib/server/utel/service"
import { UtelApiError } from "@/lib/server/utel/types"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findFirst.mockImplementation(async () => ({
    id: "utel-1",
    accessTokenEncrypted: "encrypted",
    apiBaseUrl: "https://api.cc999.utel.uz",
    domain: "cc999.utel.uz",
    channelAccountId: "channel-1",
  }))
})

it("says that older calls were left out when the page limit stops the sync", async () => {
  mocks.history.mockImplementation(async ({ filters }: { filters: { page: number } }) => ({
    data: [{ id: `call-${filters.page}` }, { id: null }],
    meta: { last_page: 3 },
  }))

  await expect(syncUtelCallHistory({ workspaceId: "ws-1", pagesLimit: 2 })).resolves.toEqual({
    success: true,
    processed: 2,
    skipped: 2,
    pages: 2,
    hasMore: true,
  })
  await expect(syncUtelCallHistory({ workspaceId: "ws-1", pagesLimit: 10 })).resolves.toMatchObject({
    processed: 3,
    pages: 3,
    hasMore: false,
  })
})

it("logs in again once when Utel revoked the token", async () => {
  mocks.history.mockImplementation(async ({ token }: { token: string }) => {
    if (token !== "fresh") throw new UtelApiError(401, "Unauthorized")
    return { data: [{ id: "call-1" }], meta: { last_page: 1 } }
  })
  mocks.login.mockResolvedValue({ accessToken: "fresh" })

  await expect(syncUtelCallHistory({ workspaceId: "ws-1" })).resolves.toMatchObject({ success: true, processed: 1 })
  expect(mocks.login).toHaveBeenCalledTimes(1)

  // Parol o'zgargan: xato xodimga aytiladi va akkaunt "error" bo'ladi.
  mocks.login.mockRejectedValue(new UtelApiError(401, "Bad credentials"))
  await expect(syncUtelCallHistory({ workspaceId: "ws-1" })).resolves.toEqual({
    success: false,
    error: expect.stringContaining("Akkauntni qayta ulang"),
  })
  expect(mocks.accountUpdate).toHaveBeenCalledWith({
    where: { id: "utel-1" },
    data: { status: "error", lastError: expect.any(String) },
  })
})

it("removes extensions that no longer exist in Utel, but never on an empty list", async () => {
  mocks.psUsers.mockResolvedValueOnce([])
  await expect(syncUtelExtensions({ workspaceId: "ws-1" })).resolves.toEqual({ success: true, synced: 0 })
  expect(mocks.mappingDeleteMany).not.toHaveBeenCalled()

  mocks.psUsers.mockResolvedValueOnce([{ id: 101, username: "101" }])
  await expect(syncUtelExtensions({ workspaceId: "ws-1" })).resolves.toEqual({ success: true, synced: 1 })
  expect(mocks.mappingDeleteMany).toHaveBeenCalledWith({
    where: { workspaceId: "ws-1", utelAccountId: "utel-1", extension: { notIn: ["101"] } },
  })
})

it("refuses a default owner from another workspace before logging in to Utel", async () => {
  const account = { workspaceId: "ws-1", subdomain: "cc999", email: "pbx@example.com", password: "secret" }
  mocks.testConnection.mockResolvedValue({ ok: false, error: "stop here" })
  mocks.memberFindUnique.mockResolvedValueOnce(null)

  await expect(connectUtelAccount({ ...account, defaultOwnerUserId: "stranger" })).resolves.toEqual({
    success: false,
    error: "Tanlangan xodim workspace a'zosi emas",
  })
  expect(mocks.testConnection).not.toHaveBeenCalled()

  mocks.memberFindUnique.mockResolvedValueOnce({ id: "member-1" })
  await connectUtelAccount({ ...account, defaultOwnerUserId: "user-1" })
  expect(mocks.testConnection).toHaveBeenCalledTimes(1)
})

it("marks an intentionally disconnected channel so it is not reported as broken", async () => {
  await expect(disconnectUtelAccount({ workspaceId: "ws-1", channelAccountId: "channel-1" })).resolves.toEqual({
    success: true,
  })
  expect(mocks.channelUpdate).toHaveBeenCalledWith({
    where: { id: "channel-1" },
    data: { status: "disconnected", disconnectedAt: expect.any(Date) },
  })
})
