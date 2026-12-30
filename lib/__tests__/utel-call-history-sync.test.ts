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
  channelFindFirst: vi.fn(),
  listWebhooks: vi.fn(),
  setWebhooks: vi.fn(),
}))

vi.mock("@/lib/server/db", () => {
  const prisma = {
    utelAccount: {
      findFirst: mocks.findFirst,
      update: mocks.accountUpdate,
      findUniqueOrThrow: vi.fn(async () => ({ id: "utel-1" })),
    },
    utelExtensionMapping: { upsert: mocks.mappingUpsert, deleteMany: mocks.mappingDeleteMany },
    channelAccount: { findFirst: mocks.channelFindFirst, update: mocks.channelUpdate },
    workspaceMember: { findUnique: mocks.memberFindUnique },
    $transaction: vi.fn(async (steps: unknown) => (typeof steps === "function" ? steps(prisma) : steps)),
  }
  return { prisma }
})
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
  utelListWebhooks: mocks.listWebhooks,
  utelSetWebhooks: mocks.setWebhooks,
  buildWebhookConfig: ({ url }: { url: string }) => ({ url }),
}))

import {
  connectUtelAccount,
  disconnectUtelAccount,
  syncUtelCallHistory,
  syncUtelExtensions,
} from "@/lib/server/utel/service"
import { UtelApiError } from "@/lib/server/utel/types"

const webhookUrl = (secret: string) => `https://crm.test/api/public/utel/webhook/${secret}`

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("PUBLIC_BASE_URL", "https://crm.test")
  mocks.listWebhooks.mockResolvedValue([])
  mocks.findFirst.mockImplementation(async () => ({
    id: "utel-1",
    accessTokenEncrypted: "encrypted",
    passwordEncrypted: "saved-password",
    webhookSecret: "own-secret",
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

it("shows the reason of a failed login as it is", async () => {
  mocks.testConnection.mockResolvedValue({ ok: false, error: "Utel login yoki parolni qabul qilmadi." })

  await expect(
    connectUtelAccount({ workspaceId: "ws-1", subdomain: "cc999", email: "pbx@example.com", password: "wrong" }),
  ).resolves.toEqual({ success: false, error: "Utel login yoki parolni qabul qilmadi." })
})

it("keeps the webhook address when the same Utel server is connected again", async () => {
  const connect = (domain: string) => {
    mocks.testConnection.mockResolvedValue({ ok: true, accessToken: "t", apiBaseUrl: "https://api.test", domain })
    return connectUtelAccount({ workspaceId: "ws-1", subdomain: "cc999", email: "pbx@example.com", password: "secret" })
  }
  mocks.channelFindFirst.mockResolvedValue({
    id: "channel-1",
    name: "Utel",
    utelAccount: { id: "utel-1", domain: "cc999.utel.uz", webhookSecret: "own-secret" },
  })
  const others = [{ url: webhookUrl("another-workspace") }, { url: "https://other.example/hook" }]
  mocks.listWebhooks.mockResolvedValue([{ url: webhookUrl("own-secret") }, ...others])

  // Eski manzil almashadi, shu ATS'ga ulangan boshqa workspace va boshqa tizimlarniki qoladi.
  await expect(connect("cc999.utel.uz")).resolves.toMatchObject({ webhookUrl: webhookUrl("own-secret") })
  expect(mocks.setWebhooks.mock.lastCall![0].webhooks).toEqual([...others, { url: webhookUrl("own-secret") }])

  // Utel ro'yxatini yangilab bo'lmasa ham u yerdagi manzil bazadagi secret bilan mos qoladi.
  mocks.listWebhooks.mockRejectedValue(new Error("timeout"))
  await expect(connect("cc999.utel.uz")).resolves.toMatchObject({ webhookUrl: webhookUrl("own-secret") })
  expect(mocks.accountUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ data: expect.objectContaining({ webhookSecret: "own-secret" }) }),
  )

  const moved = await connect("cc111.utel.uz")
  expect(moved.webhookUrl).not.toContain("own-secret")
})

it("removes the webhook with a fresh login on disconnect and forgets the credentials", async () => {
  const other = { url: webhookUrl("another-workspace") }
  mocks.login.mockResolvedValue({ accessToken: "fresh" })
  mocks.listWebhooks.mockImplementation(async ({ token }: { token: string }) => {
    if (token !== "fresh") throw new UtelApiError(401, "Unauthorized")
    return [{ url: webhookUrl("own-secret") }, other]
  })

  await expect(disconnectUtelAccount({ workspaceId: "ws-1", channelAccountId: "channel-1" })).resolves.toEqual({
    success: true,
  })
  expect(mocks.setWebhooks).toHaveBeenCalledWith(expect.objectContaining({ token: "fresh", webhooks: [other] }))
  expect(mocks.accountUpdate).toHaveBeenLastCalledWith({
    where: { id: "utel-1" },
    data: {
      status: "disconnected",
      webhookUrlConfigured: false,
      accessTokenEncrypted: null,
      passwordEncrypted: "",
      lastError: null,
    },
  })
  // disconnectedAt: ataylab uzilgan kanal "xato" bo'lib ko'rinmaydi.
  expect(mocks.channelUpdate).toHaveBeenCalledWith({
    where: { id: "channel-1" },
    data: { status: "disconnected", disconnectedAt: expect.any(Date), accessTokenEncrypted: "" },
  })
})

it("asks to connect again when the saved password was already removed", async () => {
  mocks.findFirst.mockResolvedValue({ id: "utel-1", accessTokenEncrypted: "revoked", passwordEncrypted: "" })
  mocks.history.mockRejectedValue(new UtelApiError(401, "Unauthorized"))

  await expect(syncUtelCallHistory({ workspaceId: "ws-1" })).resolves.toMatchObject({
    success: false,
    error: expect.stringContaining("Avval qaytadan ulang"),
  })
  expect(mocks.login).not.toHaveBeenCalled()
})
