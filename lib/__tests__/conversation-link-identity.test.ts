import { beforeEach, describe, expect, it, vi } from "vitest"

type Row = Record<string, unknown> & { id: string }
type Where = Record<string, unknown>

const { db, matches } = vi.hoisted(() => {
  const db = {
    contacts: [] as Row[],
    identities: [] as Row[],
    chats: [] as Row[],
    accounts: {} as Record<string, string>,
  }
  const matches = (row: Row, where: Where): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === "channelAccount") return db.accounts[row.channelAccountId as string] === (value as { provider: string }).provider
      if (key.includes("_")) return matches(row, value as Where)
      return row[key] === value
    })
  return { db, matches }
})

vi.mock("@/lib/server/db", () => {
  const table = (rows: () => Row[], prefix: string) => {
    const find = (where: Where) => rows().find((row) => matches(row, where)) ?? null
    const create = (data: Where) => {
      const row = { id: `${prefix}-${rows().length + 1}`, ...data } as Row
      rows().push(row)
      return row
    }
    const withContact = (row: Row | null) =>
      row && { ...row, contact: db.contacts.find((contact) => contact.id === row.contactId) ?? null, deal: null }
    return {
      findUnique: async ({ where }: { where: Where }) => withContact(find(where)),
      findFirst: async ({ where }: { where: Where }) => withContact(find(where)),
      findMany: async ({ where }: { where: Where }) => rows().filter((row) => matches(row, where)),
      count: async ({ where }: { where: Where }) => rows().filter((row) => matches(row, where)).length,
      create: async ({ data }: { data: Where }) => create(data),
      update: async ({ where, data }: { where: Where; data: Where }) => withContact(Object.assign(find(where)!, data)),
      updateMany: async ({ where, data }: { where: Where; data: Where }) => {
        const found = rows().filter((row) => matches(row, where))
        for (const row of found) Object.assign(row, data)
        return { count: found.length }
      },
      upsert: async ({ where, create: data, update }: { where: Where; create: Where; update: Where }) => {
        const row = find(where)
        return row ? Object.assign(row, update) : create(data)
      },
    }
  }
  const prisma = {
    contact: table(() => db.contacts, "contact"),
    contactIdentity: table(() => db.identities, "identity"),
    conversation: table(() => db.chats, "chat"),
    message: { create: async () => ({ id: "m-1", externalMessageId: "1", text: "Salom", mediaUrl: null, mediaType: null }) },
    workspace: { findUnique: async () => ({ inboxRoutingMode: "centralized" }) },
    $executeRaw: async () => 1,
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  }
  return { prisma }
})
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: async () => ({ id: "source-1" }) }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))

import { updateConversationLinks } from "@/lib/server/services/conversation.repository"
import { findOrCreateContact, saveIncomingMessage } from "@/lib/server/services/telegram/messaging"
import {
  ensureZernioContact,
  upsertZernioConversation,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"

function addContact(id: string) {
  db.contacts.push({ id, workspaceId: "ws-1", name: id, avatarUrl: null, deletedAt: null })
}
function addIdentity(contactId: string, provider: string, externalId: string) {
  db.identities.push({ id: `identity-${externalId}`, workspaceId: "ws-1", contactId, provider, externalId, username: null })
}
function addChat(id: string, channelAccountId: string, externalChatId: string, contactId: string) {
  db.chats.push({ id, workspaceId: "ws-1", channelAccountId, externalChatId, contactId })
}
const chatContact = (id: string) => db.chats.find((chat) => chat.id === id)?.contactId
const link = (chatId: string, contactId: string) => {
  const chat = db.chats.find((item) => item.id === chatId)!
  return updateConversationLinks(
    "ws-1",
    {
      id: chat.id,
      contactId: chat.contactId as string,
      externalChatId: chat.externalChatId as string,
      channelAccount: { provider: db.accounts[chat.channelAccountId as string] as "telegram" | "instagram" },
    },
    { contactId }
  )
}

beforeEach(() => {
  db.contacts = []
  db.identities = []
  db.chats = []
  db.accounts = { "tg-1": "telegram", "tg-2": "telegram", "ig-1": "instagram", "ig-2": "instagram" }
  for (const id of ["auto", "chosen", "other"]) addContact(id)
})

describe("a chat linked to a contact by an employee, then a new incoming message", () => {
  it("keeps the chosen contact in Telegram, in the customer's other chats too", async () => {
    addIdentity("auto", "telegram", "42")
    addChat("chat-1", "tg-1", "42", "auto")
    addChat("chat-2", "tg-2", "42", "auto")
    addChat("chat-3", "tg-1", "43", "auto")

    await expect(link("chat-1", "chosen")).resolves.toMatchObject({ id: "chat-1", contact: { id: "chosen" } })

    const contactId = await findOrCreateContact("ws-1", "42", "Ali")
    await saveIncomingMessage({
      workspaceId: "ws-1",
      accountId: "tg-1",
      chatId: "42",
      contactId,
      message: { message_id: 1, date: 1_700_000_000, text: "Salom", chat: { id: 42 } } as never,
    })

    expect(chatContact("chat-1")).toBe("chosen")
    expect(chatContact("chat-2")).toBe("chosen")
    expect(chatContact("chat-3")).toBe("auto")
    expect(db.contacts.map((contact) => contact.id)).toEqual(["auto", "chosen", "other"])
  })

  const account = (id: string) => ({ id, workspaceId: "ws-1", userId: null, provider: "instagram" }) as ZernioSyncChannelAccount
  const receive = async (accountId: string, chatId: string, participantId: string) => {
    const tx = prisma as unknown as TransactionClient
    const conversation = { id: chatId, participantId, participantName: "Ali" } as Parameters<typeof ensureZernioContact>[2]
    const contactId = await ensureZernioContact(tx, account(accountId), conversation, "source-1")
    await upsertZernioConversation(tx, account(accountId), conversation, contactId)
    return contactId
  }

  it("moves the Instagram customer, whose ID is not the chat ID", async () => {
    addIdentity("auto", "instagram", "p-1")
    addChat("chat-1", "ig-1", "zc-1", "auto")
    addChat("chat-2", "ig-2", "zc-2", "auto")

    await link("chat-1", "chosen")

    expect(await receive("ig-1", "zc-1", "p-1")).toBe("chosen")
    expect(await receive("ig-2", "zc-2", "p-1")).toBe("chosen")
    expect(chatContact("chat-1")).toBe("chosen")
    expect(chatContact("chat-2")).toBe("chosen")
  })

  it("leaves another customer of the same contact alone and still keeps the link", async () => {
    addIdentity("auto", "instagram", "p-1")
    addIdentity("auto", "instagram", "p-2")
    addChat("chat-1", "ig-1", "zc-1", "auto")
    addChat("chat-2", "ig-1", "zc-2", "auto")

    await link("chat-1", "chosen")

    expect(await receive("ig-1", "zc-1", "p-1")).toBe("chosen")
    expect(await receive("ig-1", "zc-2", "p-2")).toBe("auto")
    expect(chatContact("chat-1")).toBe("chosen")
    expect(chatContact("chat-2")).toBe("auto")
  })
})
