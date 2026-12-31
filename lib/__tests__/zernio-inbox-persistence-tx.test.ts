import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))

import {
  splitZernioMessageAttachments,
  syncZernioMessage,
  upsertZernioConversation,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { Provider } from "@/lib/shared/prisma-enums"

const account: ZernioSyncChannelAccount = {
  id: "ca-1",
  workspaceId: "ws-1",
  userId: null,
  provider: Provider.instagram,
  externalId: "social-1",
  accessTokenEncrypted: "key",
  credentials: { zernioApiKey: true },
}

const message = {
  id: "msg-1",
  conversationId: "zc-1",
  accountId: "social-1",
  platform: "instagram",
  direction: "incoming",
  message: "salom",
  createdAt: "2026-01-01T00:00:00.000Z",
}

function txMock(params: { insertedCount: number }) {
  const saved = {
    id: "m-1",
    direction: "in",
    text: "salom",
    mediaUrl: null,
    mediaType: null,
    mediaGroupId: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  }
  const tx = {
    message: {
      findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(saved),
      createMany: vi.fn().mockResolvedValue({ count: params.insertedCount }),
      create: vi.fn(),
      update: vi.fn(),
    },
  }
  return tx
}

describe("syncZernioMessage inside an interactive transaction", () => {
  it("inserts with ON CONFLICT DO NOTHING instead of catching P2002", async () => {
    const tx = txMock({ insertedCount: 1 })

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", message)

    expect(tx.message.create).not.toHaveBeenCalled()
    expect(tx.message.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true })
    )
    expect(outcome.createdIncoming).toBe(true)
    expect(outcome.newRealtimeMessage?.id).toBe("m-1")
  })

  it("treats a concurrently inserted duplicate as already synced", async () => {
    const tx = txMock({ insertedCount: 0 })

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", message)

    expect(outcome).toEqual({ createdIncoming: false })
    // existing-check + no read-back
    expect(tx.message.findUnique).toHaveBeenCalledTimes(1)
  })

  it("stores our own copy of the media instead of the temporary link", async () => {
    const tx = txMock({ insertedCount: 1 })

    await syncZernioMessage(
      tx as unknown as TransactionClient,
      account,
      "conv-1",
      { ...message, message: undefined, attachments: [{ type: "image", url: "https://cdn.test/temp" }] },
      "https://r2.test/ws-1/instagram/photo.jpg"
    )

    expect(tx.message.createMany.mock.calls[0]?.[0].data[0]).toMatchObject({
      text: "[Image]",
      mediaUrl: "https://r2.test/ws-1/instagram/photo.jpg",
    })
  })
})

describe("Zernio re-sync of data the CRM already has", () => {
  const stored = {
    id: "m-1",
    direction: "out",
    text: "Narxlar",
    mediaUrl: "https://r2.test/uploads/ws-1/abc/price.jpg",
    mediaType: "image/png",
    status: "sent",
    createdAt: new Date(message.createdAt),
    deletedAt: null,
  }
  const photo = {
    ...message,
    direction: "outgoing",
    message: undefined,
    attachments: [{ type: "image", url: "https://cdn.test/fresh" }],
  }

  it.each([
    ["keeps the text and the file sent from the CRM", stored, undefined],
    [
      "only renews a temporary media link",
      { ...stored, mediaUrl: "https://cdn.test/expired" },
      { text: "Narxlar", mediaUrl: "https://cdn.test/fresh" },
    ],
  ])("%s", async (_case, existing, expected) => {
    const tx = { message: { findUnique: vi.fn(async () => existing), update: vi.fn() } }

    await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", photo)

    if (expected) {
      expect(tx.message.update).toHaveBeenCalledWith({ where: { id: "m-1" }, data: expect.objectContaining(expected) })
    } else {
      expect(tx.message.update).not.toHaveBeenCalled()
    }
  })

  it.each([
    ["does not bring back a message deleted in the CRM", { deletedAt: new Date("2026-01-02T00:00:00.000Z") }, {}],
    ["does not lower a read message back to sent", { status: "read" }, { deliveryStatus: "delivered" }],
  ])("%s", async (_case, existing, remote) => {
    const tx = { message: { findUnique: vi.fn(async () => ({ ...stored, ...existing })), update: vi.fn() } }

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", { ...photo, ...remote })

    expect(tx.message.update).not.toHaveBeenCalled()
    expect(outcome).toEqual({ createdIncoming: false })
  })

  it("reports a message the customer has read, edited or deleted", async () => {
    const existing = { ...stored, mediaGroupId: "msg-1" }
    const tx = {
      message: {
        findUnique: vi.fn(async () => existing),
        findMany: vi.fn(async () => [{ id: "m-2" }]),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
    }
    const resync = (remote: object) =>
      syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", { ...photo, ...remote })

    expect((await resync({ deliveryStatus: "read" })).changedMessage).toEqual({ ids: ["m-1"], deleted: false, read: true })
    expect((await resync({ message: "Yangi narx" })).changedMessage).toEqual({
      ids: ["m-1"],
      deleted: false,
      editedText: "Yangi narx",
      read: false,
    })
    expect(tx.message.updateMany).not.toHaveBeenCalled()

    // the other files of the album go away together with the message
    const deletedAt = "2026-01-03T00:00:00.000Z"
    const deleted = await resync({ isDeleted: true, deletedAt, attachments: undefined })
    expect(deleted.changedMessage).toMatchObject({ ids: ["m-1", "m-2"], deleted: true })
    expect(tx.message.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["m-1", "m-2"] } },
      data: { deletedAt: new Date(deletedAt) },
    })
  })

  it("splits a message with several files into an album", () => {
    const parts = splitZernioMessageAttachments({
      ...message,
      attachments: [
        { type: "image", url: "https://cdn.test/1" },
        { type: "fallback", url: "https://shop.test/link" },
        { type: "video", url: "https://cdn.test/3" },
      ],
    })

    expect(parts.map(({ id, message: text, mediaGroupId, attachmentSource }) => ({ id, text, mediaGroupId, attachmentSource }))).toEqual([
      { id: "msg-1", text: "salom", mediaGroupId: "msg-1", attachmentSource: undefined },
      { id: "msg-1#2", text: undefined, mediaGroupId: "msg-1", attachmentSource: { messageId: "msg-1", index: 2 } },
    ])
    expect(parts[1]?.attachments).toEqual([{ type: "video", url: "https://cdn.test/3" }])
    expect(splitZernioMessageAttachments(message)).toEqual([message])
  })

  it("keeps the other files of a message deleted in the CRM hidden", async () => {
    const deletedAt = new Date("2026-01-02T00:00:00.000Z")
    const tx = {
      message: {
        findUnique: vi.fn(
          async (args: { where: { workspaceId_conversationId_externalMessageId: { externalMessageId: string } } }) =>
            args.where.workspaceId_conversationId_externalMessageId.externalMessageId === "msg-1" ? { deletedAt } : null
        ),
        createMany: vi.fn(async () => ({ count: 1 })),
      },
    }

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", {
      ...photo,
      id: "msg-1#1",
      mediaGroupId: "msg-1",
      attachmentSource: { messageId: "msg-1", index: 1 },
    })

    expect(tx.message.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ externalMessageId: "msg-1#1", deletedAt })] })
    )
    expect(outcome).toEqual({ createdIncoming: false })
  })

  it("takes the unread count from Zernio only for a new chat", async () => {
    const upsert = vi.fn(async () => ({ id: "conv-1" }))

    await upsertZernioConversation(
      { conversation: { upsert } } as unknown as TransactionClient,
      account,
      { id: "zc-1", platform: "instagram", accountId: "social-1", unreadCount: 7 },
      "contact-1"
    )

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ unreadCount: 7 }),
        update: expect.not.objectContaining({ unreadCount: expect.anything() }),
      })
    )
  })
})
