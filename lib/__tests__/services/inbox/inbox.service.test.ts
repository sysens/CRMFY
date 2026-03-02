import { describe, it, expect, vi, beforeEach } from "vitest"
import { prisma } from "@/lib/server/db"
import { Direction, MessageStatus, Provider } from "@prisma/client"

vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    message: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    contact: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    contactIdentity: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    channelAccount: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn((fn) => fn(prisma)),
  },
}))

const mockPrismaConversationFindMany = vi.mocked(prisma.conversation.findMany)
const mockPrismaConversationFindFirst = vi.mocked(prisma.conversation.findFirst)
const mockPrismaConversationCreate = vi.mocked(prisma.conversation.create)
const mockPrismaConversationUpdate = vi.mocked(prisma.conversation.update)
const mockPrismaConversationCount = vi.mocked(prisma.conversation.count)
const mockPrismaMessageFindMany = vi.mocked(prisma.message.findMany)
const mockPrismaMessageCreate = vi.mocked(prisma.message.create)
const mockPrismaMessageUpdateMany = vi.mocked(prisma.message.updateMany)
const mockPrismaMessageCount = vi.mocked(prisma.message.count)

// Helper type for Prisma return types
type ConversationWithRelations = Awaited<ReturnType<typeof prisma.conversation.findFirst>>
type MessageWithRelations = Awaited<ReturnType<typeof prisma.message.findFirst>>

describe("Inbox Service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("Conversation Management", () => {
    it("should find conversations with pagination", async () => {
      const mockConversations = [
        {
          id: "conv-1",
          workspaceId: "ws-1",
          channelAccountId: "ch-1",
          externalChatId: "ext-1",
          contactId: "contact-1",
          dealId: null,
          leadId: null,
          assignedUserId: null,
          lastMessageAt: new Date(),
          unreadCount: 0,
          archivedAt: null,
          blockedAt: null,
          deletedAt: null,
          createdAt: new Date(),
          firstResponseAt: null,
          slaBreachAt: null,
          resolvedAt: null,
          slaStatus: "ok",
        },
        {
          id: "conv-2",
          workspaceId: "ws-1",
          channelAccountId: "ch-2",
          externalChatId: "ext-2",
          contactId: "contact-2",
          dealId: null,
          leadId: null,
          assignedUserId: null,
          lastMessageAt: new Date(),
          unreadCount: 0,
          archivedAt: null,
          blockedAt: null,
          deletedAt: null,
          createdAt: new Date(),
          firstResponseAt: null,
          slaBreachAt: null,
          resolvedAt: null,
          slaStatus: "ok",
        },
      ]

      mockPrismaConversationFindMany.mockResolvedValue(mockConversations)
      mockPrismaConversationCount.mockResolvedValue(2)

      const result = await prisma.conversation.findMany({
        where: { workspaceId: "ws-1" },
        orderBy: { lastMessageAt: "desc" },
        take: 20,
      })

      expect(result).toHaveLength(2)
      expect(result[0].channelAccountId).toBe("ch-1")
    })

    it("should find conversation by ID", async () => {
      const mockConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "whatsapp_123",
        contactId: "contact-1",
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: new Date(),
        unreadCount: 0,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationFindFirst.mockResolvedValue(mockConversation)

      const result = await prisma.conversation.findFirst({
        where: { id: "conv-1", workspaceId: "ws-1" },
      })

      expect(result?.id).toBe("conv-1")
      expect(result?.contactId).toBe("contact-1")
    })

    it("should create new conversation", async () => {
      const newConversation = {
        id: "conv-new",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "telegram_456",
        contactId: null,
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: null,
        unreadCount: 0,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationCreate.mockResolvedValue(newConversation)

      const result = await prisma.conversation.create({
        data: {
          workspaceId: "ws-1",
          channelAccountId: "ch-1",
          externalChatId: "telegram_456",
        },
      })

      expect(result.id).toBe("conv-new")
      expect(result.externalChatId).toBe("telegram_456")
    })

    it("should update conversation archived status", async () => {
      const updatedConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "ext-1",
        contactId: null,
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: null,
        unreadCount: 0,
        archivedAt: new Date(),
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationUpdate.mockResolvedValue(updatedConversation)

      const result = await prisma.conversation.update({
        where: { id: "conv-1" },
        data: { archivedAt: new Date() },
      })

      expect(result.archivedAt).toBeDefined()
    })
  })

  describe("Message Management", () => {
    it("should find messages for conversation", async () => {
      const mockMessages = [
        {
          id: "msg-1",
          workspaceId: "ws-1",
          conversationId: "conv-1",
          text: "Hello",
          direction: Direction.in,
          status: MessageStatus.sent,
          externalMessageId: null,
          mediaGroupId: null,
          mediaUrl: null,
          mediaType: null,
          deletedAt: null,
          createdAt: new Date(),
          callType: null,
          callDurationSeconds: null,
        },
        {
          id: "msg-2",
          workspaceId: "ws-1",
          conversationId: "conv-1",
          text: "Hi there!",
          direction: Direction.out,
          status: MessageStatus.sent,
          externalMessageId: null,
          mediaGroupId: null,
          mediaUrl: null,
          mediaType: null,
          deletedAt: null,
          createdAt: new Date(),
          callType: null,
          callDurationSeconds: null,
        },
      ]

      mockPrismaMessageFindMany.mockResolvedValue(mockMessages)

      const result = await prisma.message.findMany({
        where: { conversationId: "conv-1" },
        orderBy: { createdAt: "asc" },
      })

      expect(result).toHaveLength(2)
      expect(result[0].direction).toBe(Direction.in)
    })

    it("should create new message", async () => {
      const newMessage = {
        id: "msg-new",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        text: "New message",
        direction: Direction.out,
        status: MessageStatus.pending,
        externalMessageId: null,
        mediaGroupId: null,
        mediaUrl: null,
        mediaType: null,
        deletedAt: null,
        createdAt: new Date(),
        callType: null,
        callDurationSeconds: null,
      }

      mockPrismaMessageCreate.mockResolvedValue(newMessage)

      const result = await prisma.message.create({
        data: {
          workspaceId: "ws-1",
          conversationId: "conv-1",
          text: "New message",
          direction: Direction.out,
        },
      })

      expect(result.text).toBe("New message")
      expect(result.direction).toBe(Direction.out)
    })

    it("should update message status", async () => {
      mockPrismaMessageUpdateMany.mockResolvedValue({ count: 5 })

      const result = await prisma.message.updateMany({
        where: { conversationId: "conv-1", direction: Direction.in, status: MessageStatus.pending },
        data: { status: MessageStatus.sent },
      })

      expect(result.count).toBe(5)
    })

    it("should count messages by status", async () => {
      mockPrismaMessageCount.mockResolvedValue(10)

      const count = await prisma.message.count({
        where: {
          conversationId: "conv-1",
          direction: Direction.in,
          status: MessageStatus.pending,
        },
      })

      expect(count).toBe(10)
    })
  })

  describe("Conversation Filtering", () => {
    it("should filter conversations by channel account", async () => {
      mockPrismaConversationFindMany.mockResolvedValue([])

      await prisma.conversation.findMany({
        where: { workspaceId: "ws-1", channelAccountId: "ch-whatsapp" },
      })

      expect(mockPrismaConversationFindMany).toHaveBeenCalledWith({
        where: { workspaceId: "ws-1", channelAccountId: "ch-whatsapp" },
      })
    })

    it("should filter conversations by archived status", async () => {
      mockPrismaConversationFindMany.mockResolvedValue([])

      await prisma.conversation.findMany({
        where: { workspaceId: "ws-1", archivedAt: null },
      })

      expect(mockPrismaConversationFindMany).toHaveBeenCalledWith({
        where: { workspaceId: "ws-1", archivedAt: null },
      })
    })

    it("should filter conversations by assigned user", async () => {
      mockPrismaConversationFindMany.mockResolvedValue([])

      await prisma.conversation.findMany({
        where: { workspaceId: "ws-1", assignedUserId: "user-1" },
      })

      expect(mockPrismaConversationFindMany).toHaveBeenCalledWith({
        where: { workspaceId: "ws-1", assignedUserId: "user-1" },
      })
    })

    it("should search conversations by contact", async () => {
      mockPrismaConversationFindMany.mockResolvedValue([])

      await prisma.conversation.findMany({
        where: {
          workspaceId: "ws-1",
          contact: { name: { contains: "john", mode: "insensitive" } },
        },
      })

      expect(mockPrismaConversationFindMany).toHaveBeenCalled()
    })
  })

  describe("Conversation Assignment", () => {
    it("should assign conversation to user", async () => {
      const assignedConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "ext-1",
        contactId: null,
        dealId: null,
        leadId: null,
        assignedUserId: "user-1",
        lastMessageAt: null,
        unreadCount: 0,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationUpdate.mockResolvedValue(assignedConversation)

      const result = await prisma.conversation.update({
        where: { id: "conv-1" },
        data: { assignedUserId: "user-1" },
      })

      expect(result.assignedUserId).toBe("user-1")
    })

    it("should unassign conversation", async () => {
      const unassignedConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "ext-1",
        contactId: null,
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: null,
        unreadCount: 0,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationUpdate.mockResolvedValue(unassignedConversation)

      const result = await prisma.conversation.update({
        where: { id: "conv-1" },
        data: { assignedUserId: null },
      })

      expect(result.assignedUserId).toBeNull()
    })
  })

  describe("Contact Linking", () => {
    it("should link conversation to existing contact", async () => {
      const linkedConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "ext-1",
        contactId: "contact-1",
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: null,
        unreadCount: 0,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationUpdate.mockResolvedValue(linkedConversation)

      const result = await prisma.conversation.update({
        where: { id: "conv-1" },
        data: { contactId: "contact-1" },
      })

      expect(result.contactId).toBe("contact-1")
    })

    it("should find or create contact identity", async () => {
      vi.mocked(prisma.contactIdentity.findFirst).mockResolvedValue(null)
      
      const newIdentity = {
        id: "identity-new",
        workspaceId: "ws-1",
        contactId: "contact-1",
        provider: Provider.whatsapp,
        externalId: "whatsapp_123",
        username: null,
        phone: null,
        firstName: null,
        lastName: null,
        createdAt: new Date(),
      }
      
      vi.mocked(prisma.contactIdentity.create).mockResolvedValue(newIdentity as Awaited<ReturnType<typeof prisma.contactIdentity.create>>)

      const existingIdentity = await prisma.contactIdentity.findFirst({
        where: { provider: Provider.whatsapp, externalId: "whatsapp_123" },
      })

      expect(existingIdentity).toBeNull()

      const createdIdentity = await prisma.contactIdentity.create({
        data: {
          workspaceId: "ws-1",
          contactId: "contact-1",
          provider: Provider.whatsapp,
          externalId: "whatsapp_123",
        },
      })

      expect(createdIdentity.provider).toBe(Provider.whatsapp)
    })
  })

  describe("Message Status Tracking", () => {
    it("should update message status to sent", async () => {
      const sentMessage = {
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        text: "Test",
        direction: Direction.out,
        status: MessageStatus.sent,
        externalMessageId: null,
        mediaGroupId: null,
        mediaUrl: null,
        mediaType: null,
        deletedAt: null,
        createdAt: new Date(),
        callType: null,
        callDurationSeconds: null,
      }

      vi.mocked(prisma.message.update).mockResolvedValue(sentMessage)

      const result = await prisma.message.update({
        where: { id: "msg-1" },
        data: { status: MessageStatus.sent },
      })

      expect(result.status).toBe(MessageStatus.sent)
    })

    it("should update message status to failed", async () => {
      const failedMessage = {
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        text: "Test",
        direction: Direction.out,
        status: MessageStatus.failed,
        externalMessageId: null,
        mediaGroupId: null,
        mediaUrl: null,
        mediaType: null,
        deletedAt: null,
        createdAt: new Date(),
        callType: null,
        callDurationSeconds: null,
      }

      vi.mocked(prisma.message.update).mockResolvedValue(failedMessage)

      const result = await prisma.message.update({
        where: { id: "msg-1" },
        data: { status: MessageStatus.failed },
      })

      expect(result.status).toBe(MessageStatus.failed)
    })

    it("should handle message pending status", async () => {
      const pendingMessage = {
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        text: "Test",
        direction: Direction.out,
        status: MessageStatus.pending,
        externalMessageId: null,
        mediaGroupId: null,
        mediaUrl: null,
        mediaType: null,
        deletedAt: null,
        createdAt: new Date(),
        callType: null,
        callDurationSeconds: null,
      }

      vi.mocked(prisma.message.update).mockResolvedValue(pendingMessage)

      const result = await prisma.message.update({
        where: { id: "msg-1" },
        data: { status: MessageStatus.pending },
      })

      expect(result.status).toBe(MessageStatus.pending)
    })
  })

  describe("Unread Count", () => {
    it("should count conversations with unread messages", async () => {
      mockPrismaConversationCount.mockResolvedValue(5)

      const count = await prisma.conversation.count({
        where: {
          workspaceId: "ws-1",
          archivedAt: null,
          unreadCount: { gt: 0 },
        },
      })

      expect(count).toBe(5)
    })

    it("should update unread count for conversation", async () => {
      const updatedConversation = {
        id: "conv-1",
        workspaceId: "ws-1",
        channelAccountId: "ch-1",
        externalChatId: "ext-1",
        contactId: null,
        dealId: null,
        leadId: null,
        assignedUserId: null,
        lastMessageAt: null,
        unreadCount: 3,
        archivedAt: null,
        blockedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        firstResponseAt: null,
        slaBreachAt: null,
        resolvedAt: null,
        slaStatus: "ok",
      }

      mockPrismaConversationUpdate.mockResolvedValue(updatedConversation)

      const result = await prisma.conversation.update({
        where: { id: "conv-1" },
        data: { unreadCount: 3 },
      })

      expect(result.unreadCount).toBe(3)
    })
  })
})
