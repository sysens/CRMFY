import { createHmac } from "node:crypto"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { tx, uploadRemoteMediaToR2, emitEvent, fetchMock } = vi.hoisted(() => ({
  tx: {
    $executeRaw: vi.fn(),
    channelAccount: { findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
    channelAccountMember: { upsert: vi.fn() },
    contact: { create: vi.fn(), update: vi.fn() },
    contactIdentity: { findUnique: vi.fn(), create: vi.fn() },
    conversation: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    message: { findFirst: vi.fn(), createMany: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
  },
  uploadRemoteMediaToR2: vi.fn(),
  emitEvent: vi.fn(),
  fetchMock: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: { ...tx, $transaction: async (run: (client: typeof tx) => unknown) => run(tx) },
}))
vi.mock("@/lib/server/events", () => ({ emitEvent, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({
  broadcastConversationUpdated: async () => {},
  broadcastRealtime: async () => {},
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: async () => {} }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: async () => ({ id: "source-1" }) }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))
vi.mock("@/lib/server/media-storage", () => ({ uploadRemoteMediaToR2 }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: async () => {} }))

import { GET as callback } from "@/app/api/integrations/tiktok/callback/route"
import { decryptSecret, encryptSecret } from "@/lib/server/crypto"
import {
  buildTikTokBusinessOAuthUrl,
  getTikTokAccessToken,
  isTikTokReconnectRequired,
  isTikTokTokenRefused,
  processTikTokWebhook,
  sendTikTokMessage,
} from "@/lib/server/tiktok-client"

const reply = (body: unknown) => ({ ok: true, json: async () => body })
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const account = (expiresAt: string, extra: Record<string, unknown> = {}) => ({
  accessTokenEncrypted: encryptSecret("old-access"),
  credentials: { expiresAt, refreshTokenEncrypted: encryptSecret("old-refresh"), ...extra },
})
const newToken = {
  access_token: "new-access",
  expires_in: 86_400,
  open_id: "business",
  refresh_token: "new-refresh",
  refresh_token_expires_in: 31_536_000,
  scope: "user.info.basic,message.list.read,message.list.send,message.list.manage",
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("SESSION_SECRET", "test-session-secret-0123456789abcdef")
  vi.stubEnv("TIKTOK_STATE_SECRET", "")
  vi.stubEnv("TIKTOK_BUSINESS_APP_ID", "app-1")
  vi.stubEnv("TIKTOK_BUSINESS_APP_SECRET", "secret-1")
  vi.stubEnv("APP_URL", "https://crm.example.com")
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("TikTok webhook (documented Business Messaging payload)", () => {
  const business = { id: "business", role: "business_account" }
  const customer = { id: "customer", role: "personal_account" }
  const event = (name: string, content: Record<string, unknown>) => ({
    client_key: "app-1",
    event: name,
    create_time: 1719447205,
    user_openid: "business",
    content: JSON.stringify({
      ...(name === "im_send_msg"
        ? { from: "my_shop", to: "aziza", from_user: business, to_user: customer }
        : { from: "aziza", to: "my_shop", from_user: customer, to_user: business }),
      conversation_id: "tt-conv-1",
      message_id: "tt-msg-1",
      timestamp: 1719447205701,
      ...content,
    }),
  })
  const handle = (payload: Record<string, unknown>) => processTikTokWebhook("ws-1", "acc-1", payload, "business")
  const saved = () => tx.message.createMany.mock.calls[0]?.[0].data[0]

  beforeEach(() => {
    tx.contact.create.mockResolvedValue({ id: "contact-1" })
    tx.conversation.upsert.mockResolvedValue({ id: "conv-1" })
    tx.message.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "message-1" })
    tx.message.createMany.mockResolvedValue({ count: 1 })
  })

  it("stores a customer's text as incoming, under the customer, and reopens a deleted chat", async () => {
    await handle(event("im_receive_msg", { type: "text", text: { body: "Salom" } }))

    expect(saved()).toMatchObject({
      direction: "in",
      text: "Salom",
      externalMessageId: "tt-msg-1",
      createdAt: new Date(1719447205701),
    })
    expect(tx.contactIdentity.create.mock.calls[0][0].data).toMatchObject({ externalId: "customer", username: "aziza" })
    expect(tx.conversation.upsert.mock.calls[0][0].create.externalChatId).toBe("tt-conv-1")
    expect(tx.conversation.update).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: {
        unreadCount: { increment: 1 },
        archivedAt: null,
        deletedAt: null,
        slaStatus: "ok",
        slaBreachAt: new Date(1719447205701 + 3_600_000),
      },
    })
    expect(emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "message.received" }))
  })

  it("stores our own message as outgoing in the same customer's chat", async () => {
    await handle(event("im_send_msg", { type: "text", text: { body: "Assalomu alaykum" } }))

    expect(saved()).toMatchObject({ direction: "out", text: "Assalomu alaykum" })
    expect(tx.contactIdentity.create.mock.calls[0][0].data.externalId).toBe("customer")
    expect(tx.conversation.update).not.toHaveBeenCalled()
  })

  it("treats a chat answered in the TikTok app as read and stops its response deadline", async () => {
    tx.conversation.findFirst.mockResolvedValue({ id: "conv-1", unreadCount: 2 })

    await handle(event("im_send_msg", { type: "text", text: { body: "Assalomu alaykum" } }))

    expect(tx.conversation.update).toHaveBeenCalledWith({ where: { id: "conv-1" }, data: { unreadCount: 0 } })
    expect(tx.conversation.updateMany).toHaveBeenLastCalledWith({
      where: { workspaceId: "ws-1", id: "conv-1", slaBreachAt: { lte: new Date(1719447205701 + 3_600_000) } },
      data: { slaStatus: "ok", slaBreachAt: null },
    })
  })

  it.each([
    ["read receipt", event("im_mark_read_msg", { type: "text", text: { body: "x" } })],
    ["EU notice without content", event("im_receive_msg_eu", {})],
    ["reaction", event("im_receive_msg", { type: "reaction", reaction: [{ operation: "ADD", emoji: "x" }] })],
  ])("does not store a %s as a message", async (_name, payload) => {
    await handle(payload)
    expect(tx.message.createMany).not.toHaveBeenCalled()
  })

  it("downloads an image with the account token instead of showing raw JSON", async () => {
    tx.channelAccount.findUnique.mockResolvedValue(account(inHours(5)))
    fetchMock.mockResolvedValue(reply({ code: 0, data: { download_url: "https://cdn.example.com/1.jpg" } }))
    uploadRemoteMediaToR2.mockResolvedValue({ url: "https://r2/1.jpg", mediaType: "image/jpeg", key: "k" })

    await handle(event("im_receive_msg", { type: "image", image: { media_id: "media-1" } }))

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      business_id: "business",
      conversation_id: "tt-conv-1",
      message_id: "tt-msg-1",
      media_id: "media-1",
      media_type: "IMAGE",
    })
    expect(uploadRemoteMediaToR2).toHaveBeenCalledWith(
      expect.objectContaining({
        remoteUrl: "https://cdn.example.com/1.jpg",
        requestInit: { headers: { "x-user": "old-access" } },
      })
    )
    expect(saved()).toMatchObject({ text: "[Image]", mediaUrl: "https://r2/1.jpg", mediaType: "image/jpeg" })
  })

  it("keeps the message when its media cannot be downloaded", async () => {
    tx.channelAccount.findUnique.mockResolvedValue(account(inHours(5)))
    fetchMock.mockRejectedValue(new Error("network"))

    await handle(event("im_receive_msg", { type: "video", video: { media_id: "media-1" } }))

    expect(saved()).toMatchObject({ direction: "in", text: "[Video]", mediaUrl: undefined })
  })
})

describe("TikTok access token", () => {
  it("is reused while valid", async () => {
    tx.channelAccount.findUnique.mockResolvedValue(account(inHours(5)))
    await expect(getTikTokAccessToken("acc-1")).resolves.toBe("old-access")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("is refreshed after expiry and both new tokens are saved", async () => {
    const expired = account(inHours(-1))
    tx.channelAccount.findUnique.mockResolvedValue(expired)
    fetchMock.mockResolvedValue(reply({ code: 0, data: newToken }))

    await expect(getTikTokAccessToken("acc-1")).resolves.toBe("new-access")

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/refresh_token/")
    expect(JSON.parse(init.body)).toEqual({
      client_id: "app-1",
      client_secret: "secret-1",
      grant_type: "refresh_token",
      refresh_token: "old-refresh",
    })
    const update = tx.channelAccount.updateMany.mock.calls[0][0]
    expect(update.where).toEqual({ id: "acc-1", accessTokenEncrypted: expired.accessTokenEncrypted })
    expect(update.data.status).toBe("connected")
    expect(decryptSecret(update.data.accessTokenEncrypted)).toBe("new-access")
    expect(decryptSecret(update.data.credentials.refreshTokenEncrypted)).toBe("new-refresh")
    expect(Date.parse(update.data.credentials.expiresAt)).toBeGreaterThan(Date.now() + 23 * 3_600_000)
  })

  it("uses the token another worker refreshed while we waited for the lock", async () => {
    tx.channelAccount.findUnique
      .mockResolvedValueOnce(account(inHours(-1)))
      .mockResolvedValueOnce({ ...account(inHours(24)), accessTokenEncrypted: encryptSecret("other-access") })
    await expect(getTikTokAccessToken("acc-1")).resolves.toBe("other-access")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("is replaced before its time when TikTok says it was revoked", async () => {
    fetchMock.mockResolvedValueOnce(reply({ code: 40105, message: "revoked" }))
    const error = await sendTikTokMessage("old-access", "business", "chat-1", "Salom").catch((caught: unknown) => caught)
    expect(isTikTokTokenRefused(error)).toBe(true)

    tx.channelAccount.findUnique.mockResolvedValue(account(inHours(20)))
    fetchMock.mockResolvedValueOnce(reply({ code: 0, data: newToken }))
    await expect(getTikTokAccessToken("acc-1", "old-access")).resolves.toBe("new-access")
  })

  it("marks the account as broken only when TikTok definitively refuses", async () => {
    tx.channelAccount.findUnique.mockResolvedValue(account(inHours(-1)))

    fetchMock.mockResolvedValueOnce(reply({ code: 40100, message: "Requests made too frequently" }))
    await expect(getTikTokAccessToken("acc-1")).rejects.toThrow("too frequently")
    expect(tx.channelAccount.updateMany).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(reply({ code: 40103, message: "refresh token expired" }))
    await expect(getTikTokAccessToken("acc-1")).resolves.toBeNull()
    expect(tx.channelAccount.updateMany.mock.calls[0][0].data).toEqual({ status: "error" })
  })

  it("asks connections of the old ads login to reconnect, but leaves Zernio accounts alone", async () => {
    const adsAccount = { accessTokenEncrypted: encryptSecret("ads"), credentials: { mode: "business", expiresAt: null } }
    const zernioAccount = { accessTokenEncrypted: encryptSecret("zernio-key"), credentials: { zernioApiKey: true } }

    expect(isTikTokReconnectRequired({ status: "connected", credentials: adsAccount.credentials })).toBe(true)
    tx.channelAccount.findUnique.mockResolvedValue(adsAccount)
    await expect(getTikTokAccessToken("acc-1")).resolves.toBeNull()
    expect(tx.channelAccount.updateMany).toHaveBeenCalledOnce()

    expect(isTikTokReconnectRequired({ status: "connected", credentials: zernioAccount.credentials })).toBe(false)
    tx.channelAccount.findUnique.mockResolvedValue(zernioAccount)
    await expect(getTikTokAccessToken("acc-2")).resolves.toBeNull()
    expect(tx.channelAccount.updateMany).toHaveBeenCalledOnce()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("TikTok login", () => {
  const redirectUri = "https://crm.example.com/api/integrations/tiktok/callback/"
  const callbackRequest = () => {
    const payload = { workspaceId: "ws-1", userId: "user-1", ts: Date.now() }
    const sig = createHmac("sha256", process.env.SESSION_SECRET!).update(JSON.stringify(payload)).digest("hex")
    const state = Buffer.from(JSON.stringify({ payload, sig })).toString("base64")
    return new NextRequest(`https://crm.example.com/api/integrations/tiktok/callback?code=code-1&state=${encodeURIComponent(state)}`, {
      headers: { cookie: `tiktok_oauth=${sig}` },
    })
  }

  beforeEach(() => {
    tx.channelAccount.upsert.mockResolvedValue({ id: "acc-1", status: "connected" })
    tx.workspaceMember.findUnique.mockResolvedValue({ userId: "user-1" })
  })

  it("asks the TikTok account holder for the message permissions", () => {
    const url = new URL(buildTikTokBusinessOAuthUrl("app-1", redirectUri, "state-1"))
    expect(url.origin + url.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/")
    expect(url.searchParams.get("client_key")).toBe("app-1")
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri)
    expect(url.searchParams.get("scope")?.split(",")).toEqual(
      expect.arrayContaining(["message.list.read", "message.list.send", "message.list.manage"])
    )
  })

  it("saves the account under its open_id with the refresh token", async () => {
    fetchMock.mockResolvedValue(reply({ code: 0, data: { ...newToken, advertiser_ids: ["ads-1"] } }))

    const response = await callback(callbackRequest())

    expect(response.headers.get("location")).toContain("tiktok=success")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/")
    expect(JSON.parse(init.body)).toEqual({
      client_id: "app-1",
      client_secret: "secret-1",
      grant_type: "authorization_code",
      auth_code: "code-1",
      redirect_uri: redirectUri,
    })
    const { create, update } = tx.channelAccount.upsert.mock.calls[0][0]
    expect(create).toMatchObject({ workspaceId: "ws-1", userId: "user-1", externalId: "business", status: "connected" })
    expect(update).toMatchObject({ status: "connected", disconnectedAt: null })
    expect(decryptSecret(create.credentials.refreshTokenEncrypted)).toBe("new-refresh")
  })

  it("does not show a connection without message permissions as connected", async () => {
    fetchMock.mockResolvedValue(reply({ code: 0, data: { ...newToken, scope: "user.info.basic" } }))
    const response = await callback(callbackRequest())
    expect(response.headers.get("location")).toContain("tiktok=error")
    expect(tx.channelAccount.upsert).not.toHaveBeenCalled()
  })
})
