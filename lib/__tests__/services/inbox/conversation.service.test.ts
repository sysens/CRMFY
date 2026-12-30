import { beforeEach, describe, expect, it, vi } from "vitest"
import { Provider } from "@/lib/shared/prisma-enums"

const findConversationDetail = vi.fn()
const findWorkspaceInboxRoutingMode = vi.fn()
const findAvailableConversationProviders = vi.fn()
const countConversationTotals = vi.fn()
const hasPermissionForAuth = vi.fn()
const normalizePublicFileUrl = vi.fn((value: string | null) => value)
const getCachedConversations = vi.fn()
const getCachedConversationListMeta = vi.fn(
  (_workspaceId: string, _params: Record<string, unknown>, loader: () => Promise<unknown>) => loader()
)
const getCachedUnreadConversationCount = vi.fn()
const findConversationPermissionRecord = vi.fn()
const updateConversationUnreadState = vi.fn()
const updateConversationLinks = vi.fn()
const invalidateConversationsCache = vi.fn()
const broadcastConversationUpdated = vi.fn()
const broadcastRealtime = vi.fn()
const getTelegramUserStatus = vi.fn()
const markTelegramChatRead = vi.fn()

vi.mock("@/lib/server/services/conversation.repository", () => ({
  findConversationDetail,
  findWorkspaceInboxRoutingMode,
  findAvailableConversationProviders,
  countConversationTotals,
  findConversationPermissionRecord,
  updateConversationUnreadState,
  updateConversationLinks,
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({
  getCachedConversations,
  getCachedConversationListMeta,
  getCachedUnreadConversationCount,
  invalidateConversationsCache,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth,
}))

vi.mock("@/lib/server/realtime", () => ({
  broadcastConversationUpdated,
  broadcastRealtime,
}))

vi.mock("@/lib/server/telegram/contact-status", () => ({
  getTelegramUserStatus,
}))

vi.mock("@/lib/server/telegram/messaging/sender", () => ({
  markTelegramChatRead,
}))

vi.mock("@/lib/server/storage", () => ({
  normalizePublicFileUrl,
}))

type AuthContext = Parameters<typeof import("@/lib/server/services/conversation.service").conversationService.getConversation>[0]

function createAuth(userId: string): AuthContext {
  return {
    user: {
      id: userId,
      email: "agent@example.com",
      isAdmin: false,
      createdAt: new Date(),
    },
    workspace: {
      id: "ws-1",
      name: "Workspace",
      createdAt: new Date(),
      hasBranches: false,
      autoAssignLeads: false,
    },
    membership: {
      workspaceId: "ws-1",
      userId,
      role: "manager",
      departmentId: "dep-1",
      branchId: null,
      joinedAt: new Date(),
      permissions: [],
    },
    session: {
      id: "sess-1",
      userId,
      workspaceId: "ws-1",
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
  } as AuthContext
}

describe("conversation service access", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findWorkspaceInboxRoutingMode.mockResolvedValue("centralized")
    findAvailableConversationProviders.mockResolvedValue([])
    countConversationTotals.mockResolvedValue({ totalCount: 0, unreadConversationCount: 0 })
    getCachedConversations.mockResolvedValue({ conversations: [], nextCursor: null })
    getCachedUnreadConversationCount.mockResolvedValue(0)
  })

  it("blocks users from viewing conversations outside their own scope", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findConversationDetail.mockResolvedValue({
      id: "conv-1",
      externalChatId: "chat-1",
      unreadCount: 0,
      lastMessageAt: new Date(),
      assignedUserId: "other-user",
      archivedAt: null,
      blockedAt: null,
      channelAccount: { id: "chan-1", name: "Inbox", provider: "telegram", userId: "owner-user" },
      contact: null,
      deal: null,
    })

    const { conversationService } = await import("@/lib/server/services/conversation.service")

    await expect(conversationService.getConversation(createAuth("agent-1"), "conv-1")).rejects.toThrow("Forbidden")
  })

  it("returns the conversation for the assigned owner scope", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findConversationDetail.mockResolvedValue({
      id: "conv-1",
      externalChatId: "chat-1",
      unreadCount: 2,
      lastMessageAt: new Date("2026-04-22T10:00:00.000Z"),
      assignedUserId: "agent-1",
      archivedAt: null,
      blockedAt: null,
      channelAccount: { id: "chan-1", name: "Inbox", provider: "telegram", userId: "owner-user" },
      contact: {
        id: "contact-1",
        name: "Ali",
        phone: "+998901234567",
        email: "ali@example.com",
        avatarUrl: "/avatar.png",
        ownerId: "agent-1",
      },
      deal: { id: "deal-1", title: "Deal", stageId: "stage-1", ownerId: "agent-1" },
    })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.getConversation(createAuth("agent-1"), "conv-1")

    expect(result.channel).toEqual({
      id: "chan-1",
      name: "Inbox",
      provider: "telegram",
    })
    expect(result.contact?.avatarUrl).toBe("/avatar.png")
  })

  it("does not show a deal or lead from the trash as linked", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    const row = {
      id: "conv-1",
      externalChatId: "chat-1",
      unreadCount: 0,
      lastMessageAt: null,
      assignedUserId: null,
      archivedAt: null,
      blockedAt: null,
      channelAccount: { id: "chan-1", name: "Inbox", provider: "whatsapp", userId: null },
      contact: null,
      messages: [],
      lead: { id: "lead-1", title: "Lid", deletedAt: null },
      deal: { id: "deal-1", title: "Deal", deletedAt: new Date() },
    }
    findConversationDetail.mockResolvedValue(row)
    getCachedConversations.mockResolvedValue({ conversations: [row], nextCursor: null })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const detail = await conversationService.getConversation(createAuth("agent-1"), "conv-1")
    const { conversations } = await conversationService.listConversations(createAuth("agent-1"), {
      limit: 50,
      unreadOnly: false,
      includeArchived: false,
      includeStatus: false,
    })

    for (const item of [detail, conversations[0]]) {
      expect(item.deal).toBeNull()
      expect(item.lead?.id).toBe("lead-1")
    }
  })

  it("counts unread conversations with the same centralized scope used by the list", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findWorkspaceInboxRoutingMode.mockResolvedValue("centralized")
    getCachedUnreadConversationCount.mockResolvedValue(20)

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.getUnreadCount(createAuth("agent-1"))

    expect(result).toBe(20)
    expect(getCachedUnreadConversationCount).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      userId: "agent-1",
      canViewAll: false,
      inboxRoutingMode: "centralized",
    })
  })

  it("uses unread filtering for the page without shrinking total tab counts", async () => {
    hasPermissionForAuth.mockResolvedValue(true)

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    await conversationService.listConversations(createAuth("agent-1"), {
      limit: 100,
      unreadOnly: true,
      includeArchived: false,
      includeStatus: false,
    })

    expect(getCachedConversations).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ unreadOnly: true }),
      undefined,
      100
    )
    expect(countConversationTotals).toHaveBeenCalledWith(
      expect.not.objectContaining({ unreadCount: { gt: 0 } })
    )
  })

  it("applies provider filtering to list and counts without shrinking provider options", async () => {
    hasPermissionForAuth.mockResolvedValue(true)

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    await conversationService.listConversations(createAuth("agent-1"), {
      limit: 100,
      provider: Provider.telegram,
      unreadOnly: false,
      includeArchived: false,
      includeStatus: false,
    })

    expect(getCachedConversations).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ provider: Provider.telegram }),
      undefined,
      100
    )
    expect(countConversationTotals).toHaveBeenCalledWith(
      expect.objectContaining({ channelAccount: { provider: Provider.telegram } })
    )
    expect(findAvailableConversationProviders).toHaveBeenCalledWith(
      expect.not.objectContaining({ channelAccount: { provider: Provider.telegram } })
    )
  })

  it("searches the list and counts inside the user's scope without shrinking provider options", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findWorkspaceInboxRoutingMode.mockResolvedValue("per_user")

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    await conversationService.listConversations(createAuth("agent-1"), {
      limit: 100,
      q: "+998 90 123-45-67",
      unreadOnly: false,
      includeArchived: false,
      includeStatus: false,
    })

    expect(getCachedConversations).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ q: "+998 90 123-45-67", restrictToCurrentUser: true }),
      undefined,
      100
    )
    const countWhere = countConversationTotals.mock.calls[0]?.[0]
    // Scope'ning OR'i va qidiruvning OR'i bir-birini almashtirmasligi kerak
    expect(countWhere.OR).toEqual(expect.arrayContaining([expect.objectContaining({ assignedUserId: "agent-1" })]))
    expect(countWhere.AND).toEqual([
      expect.objectContaining({ OR: expect.arrayContaining([{ externalChatId: { contains: "998901234567" } }]) }),
    ])
    expect(findAvailableConversationProviders).toHaveBeenCalledWith(
      expect.not.objectContaining({ AND: expect.anything() })
    )
  })

  it("lists only blocked chats, archived ones included, when blockedOnly is set", async () => {
    hasPermissionForAuth.mockResolvedValue(true)

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    await conversationService.listConversations(createAuth("agent-1"), {
      limit: 100,
      blockedOnly: true,
      unreadOnly: false,
      includeArchived: false,
      includeStatus: false,
    })

    expect(getCachedConversations).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ blockedOnly: true }),
      undefined,
      100
    )
    const countWhere = countConversationTotals.mock.calls[0]?.[0]
    expect(countWhere.blockedAt).toEqual({ not: null })
    expect(countWhere).not.toHaveProperty("archivedAt")
  })

  it("allows ChannelAccountMember users to open unassigned chats in per_user mode", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findWorkspaceInboxRoutingMode.mockResolvedValue("per_user")
    findConversationDetail.mockResolvedValue({
      id: "conv-1",
      externalChatId: "chat-1",
      unreadCount: 0,
      lastMessageAt: new Date(),
      assignedUserId: null,
      archivedAt: null,
      blockedAt: null,
      channelAccount: {
        id: "chan-1",
        name: "Inbox",
        provider: "telegram",
        userId: "owner-user",
        members: [{ userId: "agent-1" }],
      },
      contact: null,
      deal: null,
    })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.getConversation(createAuth("agent-1"), "conv-1")

    expect(result.id).toBe("conv-1")
  })

  it("scopes cached list meta by user, routing mode and filters", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    findWorkspaceInboxRoutingMode.mockResolvedValue("per_user")

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    await conversationService.listConversations(createAuth("agent-1"), {
      limit: 50,
      unreadOnly: false,
      includeArchived: true,
      includeStatus: false,
    })

    expect(getCachedConversationListMeta).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({
        kind: "counts",
        restricted: true,
        userId: "agent-1",
        inboxRoutingMode: "per_user",
        includeArchived: true,
      }),
      expect.any(Function)
    )
  })

  it("returns archivedAt from cached (JSON string) rows without crashing", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    getCachedConversations.mockResolvedValue({
      conversations: [
        {
          id: "conv-1",
          externalChatId: "chat-1",
          unreadCount: 0,
          lastMessageAt: "2026-10-01T10:00:00.000Z",
          archivedAt: "2026-10-01T11:00:00.000Z",
          contact: null,
          deal: null,
          channelAccount: { id: "chan-1", name: "Inbox", provider: "telegram" },
          messages: [],
        },
      ],
      nextCursor: null,
    })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.listConversations(createAuth("agent-1"), {
      limit: 50,
      unreadOnly: false,
      includeArchived: true,
      includeStatus: false,
    })

    expect(result.conversations[0]?.archivedAt).toBe("2026-10-01T11:00:00.000Z")
  })

  it("broadcasts the recomputed unread count when marking a chat read", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    findConversationPermissionRecord.mockResolvedValue({
      id: "conv-1",
      externalChatId: "chat-1",
      unreadCount: 3,
      lastMessageAt: new Date("2026-10-01T10:05:00.000Z"),
      assignedUserId: "agent-1",
      channelAccount: { id: "chan-1", provider: "whatsapp", userId: "agent-1", members: [] },
      contact: null,
      lead: null,
    })
    updateConversationUnreadState.mockResolvedValue({ count: 1, unreadCount: 1 })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.markRead(
      createAuth("agent-1"),
      "conv-1",
      "2026-10-01T10:00:00.000Z"
    )

    expect(updateConversationUnreadState).toHaveBeenCalledWith(
      "conv-1",
      "ws-1",
      new Date("2026-10-01T10:00:00.000Z")
    )
    expect(broadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", { unreadCount: 1 })
    expect(result).toEqual({ provider: "whatsapp", readApplied: true, unreadCount: 1 })
  })

  it("drops the cached chat list only after the contact link is saved and tells the other operators", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    findConversationPermissionRecord.mockResolvedValue({
      id: "conv-1",
      assignedUserId: "agent-1",
      channelAccount: { id: "chan-1", provider: "telegram", userId: "agent-1", members: [] },
    })
    updateConversationLinks.mockResolvedValue({ id: "conv-1", contact: { id: "contact-1" }, deal: null })

    const { conversationService } = await import("@/lib/server/services/conversation.service")
    const result = await conversationService.linkConversation(createAuth("agent-1"), "conv-1")

    expect(result.id).toBe("conv-1")
    expect(broadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", { contactId: "contact-1", dealId: null })
    expect(invalidateConversationsCache).toHaveBeenCalledWith("ws-1")
    expect(updateConversationLinks.mock.invocationCallOrder[0]).toBeLessThan(
      invalidateConversationsCache.mock.invocationCallOrder[0]
    )
  })
})
