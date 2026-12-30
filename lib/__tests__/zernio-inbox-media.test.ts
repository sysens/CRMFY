import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ upload: vi.fn(), freshUrl: vi.fn() }))

vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/media-storage", () => ({ uploadRemoteMediaToR2: mocks.upload }))
vi.mock("@/lib/server/zernio-inbox-client", () => ({
  ZernioInboxRateLimitError: class extends Error {},
  getInboxMessageAttachmentUrl: mocks.freshUrl,
}))

import { copyZernioMessageMedia } from "@/lib/server/zernio-inbox-media"
import type { ZernioInboxMessage } from "@/lib/server/zernio-inbox-client"
import { Provider } from "@/lib/shared/prisma-enums"

const photo = (id: string): ZernioInboxMessage => ({
  id,
  conversationId: "zc-1",
  accountId: "social-1",
  platform: "instagram",
  attachments: [{ type: "image", url: `https://cdn.test/${id}` }],
})
const copy = (messages: ZernioInboxMessage[], retryMessages: ZernioInboxMessage[] = []) =>
  copyZernioMessageMedia({
    apiKey: "key",
    socialAccountId: "social-1",
    account: {
      id: "ca-1",
      workspaceId: "ws-1",
      userId: null,
      provider: Provider.instagram,
      externalId: "social-1",
      accessTokenEncrypted: "key",
      credentials: null,
    },
    zernioConversationId: "zc-1",
    messages,
    retryMessages,
  })

describe("copyZernioMessageMedia", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("R2_BUCKET_NAME", "bucket")
    // Only live links can be downloaded.
    mocks.upload.mockImplementation(async ({ remoteUrl, sourceId }: { remoteUrl: string; sourceId: string }) =>
      remoteUrl.includes("expired") ? null : { url: `https://r2.test/ws-1/${sourceId}`, mediaType: "image/jpeg", key: "k" }
    )
  })
  afterEach(() => vi.unstubAllEnvs())

  it("asks Zernio for a fresh link when the first one has expired", async () => {
    mocks.freshUrl.mockResolvedValue("https://cdn.test/live")

    const copied = await copy([photo("a"), photo("expired")])

    expect([...copied.keys()].sort()).toEqual(["a", "expired"])
    expect(copied.get("a")).not.toBe(copied.get("expired"))
    expect(mocks.freshUrl).toHaveBeenCalledTimes(1)
    expect(mocks.freshUrl).toHaveBeenCalledWith("key", "zc-1", "expired", 0, "social-1")
  })

  it("asks for the right file of a message that has several", async () => {
    mocks.freshUrl.mockResolvedValue("https://cdn.test/live")
    const extra = { ...photo("expired"), id: "a#2", attachmentSource: { messageId: "a", index: 2 } }

    expect([...(await copy([extra])).keys()]).toEqual(["a#2"])
    expect(mocks.freshUrl).toHaveBeenCalledWith("key", "zc-1", "a", 2, "social-1")
  })

  it("leaves the message without a copy when the media cannot be fetched", async () => {
    mocks.freshUrl.mockRejectedValue(new Error("404"))

    expect((await copy([photo("expired")])).size).toBe(0)
  })

  it("never downloads a web link the customer shared", async () => {
    const link = { ...photo("link"), attachments: [{ type: "fallback", url: "https://example.test/page" }] }

    expect((await copy([link], [link])).size).toBe(0)
    expect(mocks.upload).not.toHaveBeenCalled()
  })

  it("tries again only the newest files that were not copied before", async () => {
    const copied = await copy([photo("new")], ["1", "2", "3", "4", "5", "6"].map(photo))

    expect([...copied.keys()].sort()).toEqual(["2", "3", "4", "5", "6", "new"])
  })

  it("does nothing without a configured storage", async () => {
    vi.stubEnv("R2_BUCKET_NAME", "")

    expect((await copy([photo("a")])).size).toBe(0)
    expect(mocks.upload).not.toHaveBeenCalled()
  })
})
