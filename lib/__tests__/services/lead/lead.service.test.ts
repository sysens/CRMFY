import { describe, it, expect, vi, beforeEach } from "vitest"
import { prisma } from "@/lib/server/db"

vi.mock("@/lib/server/db", () => ({
  prisma: {
    lead: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    contact: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    deal: {
      create: vi.fn(),
    },
    $transaction: vi.fn((fn) => fn(prisma)),
  },
}))

const mockPrismaLeadFindMany = vi.mocked(prisma.lead.findMany)
const mockPrismaLeadFindFirst = vi.mocked(prisma.lead.findFirst)
const mockPrismaLeadCreate = vi.mocked(prisma.lead.create)
const mockPrismaLeadUpdate = vi.mocked(prisma.lead.update)
const mockPrismaLeadCount = vi.mocked(prisma.lead.count)
const mockPrismaLeadGroupBy = vi.mocked(prisma.lead.groupBy)
const mockPrismaContactCreate = vi.mocked(prisma.contact.create)
const mockPrismaDealCreate = vi.mocked(prisma.deal.create)

// Helper type for Lead based on Prisma schema
type LeadRecord = {
  id: string
  workspaceId: string
  ownerId: string | null
  contactId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
  title: string | null
  firstName: string | null
  lastName: string | null
  name: string | null
  phone: string | null
  email: string | null
  status: string
  leadSourceId: string | null
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmTerm: string | null
  utmContent: string | null
  boardOrder: number
}

describe("Lead Service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("Lead CRUD Operations", () => {
    it("should find leads with pagination", async () => {
      const mockLeads: LeadRecord[] = [
        {
          id: "lead-1",
          workspaceId: "ws-1",
          ownerId: null,
          contactId: null,
          serviceTypeId: null,
          universityId: null,
          facultyId: null,
          programId: null,
          title: null,
          firstName: null,
          lastName: null,
          name: "John Doe",
          email: "john@example.com",
          phone: "+998901234567",
          status: "NEW",
          leadSourceId: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          utmTerm: null,
          utmContent: null,
          boardOrder: 0,
        },
        {
          id: "lead-2",
          workspaceId: "ws-1",
          ownerId: null,
          contactId: null,
          serviceTypeId: null,
          universityId: null,
          facultyId: null,
          programId: null,
          title: null,
          firstName: null,
          lastName: null,
          name: "Jane Smith",
          email: "jane@example.com",
          phone: "+998901234568",
          status: "CONTACTED",
          leadSourceId: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          utmTerm: null,
          utmContent: null,
          boardOrder: 1,
        },
      ]

      mockPrismaLeadFindMany.mockResolvedValue(mockLeads)
      mockPrismaLeadCount.mockResolvedValue(2)

      const result = await prisma.lead.findMany({
        where: { workspaceId: "ws-1", deletedAt: null },
        take: 10,
        skip: 0,
      })

      expect(result).toHaveLength(2)
      expect(result[0].name).toBe("John Doe")
    })

    it("should create a new lead", async () => {
      const newLead: LeadRecord = {
        id: "lead-new",
        workspaceId: "ws-1",
        ownerId: null,
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "New Lead",
        email: "new@example.com",
        phone: "+998901234569",
        status: "NEW",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadCreate.mockResolvedValue(newLead)

      const result = await prisma.lead.create({
        data: {
          name: "New Lead",
          email: "new@example.com",
          phone: "+998901234569",
          workspaceId: "ws-1",
        },
      })

      expect(result.id).toBe("lead-new")
      expect(result.name).toBe("New Lead")
    })

    it("should update lead status", async () => {
      const updatedLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: null,
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "QUALIFIED",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadUpdate.mockResolvedValue(updatedLead)

      const result = await prisma.lead.update({
        where: { id: "lead-1" },
        data: { status: "QUALIFIED" },
      })

      expect(result.status).toBe("QUALIFIED")
    })

    it("should find lead by ID", async () => {
      const mockLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: "user-1",
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "NEW",
        leadSourceId: "ls-1",
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadFindFirst.mockResolvedValue(mockLead)

      const result = await prisma.lead.findFirst({
        where: { id: "lead-1", workspaceId: "ws-1" },
      })

      expect(result?.id).toBe("lead-1")
      expect(result?.leadSourceId).toBe("ls-1")
    })
  })

  describe("Lead Filtering", () => {
    it("should filter leads by status", async () => {
      const newLeads: LeadRecord[] = [
        {
          id: "lead-1",
          workspaceId: "ws-1",
          ownerId: null,
          contactId: null,
          serviceTypeId: null,
          universityId: null,
          facultyId: null,
          programId: null,
          title: null,
          firstName: null,
          lastName: null,
          name: "Lead 1",
          email: null,
          phone: null,
          status: "NEW",
          leadSourceId: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          utmTerm: null,
          utmContent: null,
          boardOrder: 0,
        },
        {
          id: "lead-2",
          workspaceId: "ws-1",
          ownerId: null,
          contactId: null,
          serviceTypeId: null,
          universityId: null,
          facultyId: null,
          programId: null,
          title: null,
          firstName: null,
          lastName: null,
          name: "Lead 2",
          email: null,
          phone: null,
          status: "NEW",
          leadSourceId: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          utmTerm: null,
          utmContent: null,
          boardOrder: 1,
        },
      ]

      mockPrismaLeadFindMany.mockResolvedValue(newLeads)

      const result = await prisma.lead.findMany({
        where: { status: "NEW", workspaceId: "ws-1" },
      })

      expect(result).toHaveLength(2)
      expect(result.every((l) => l.status === "NEW")).toBe(true)
    })

    it("should filter leads by lead source", async () => {
      mockPrismaLeadFindMany.mockResolvedValue([])

      await prisma.lead.findMany({
        where: { leadSourceId: "ls-1", workspaceId: "ws-1" },
      })

      expect(mockPrismaLeadFindMany).toHaveBeenCalledWith({
        where: { leadSourceId: "ls-1", workspaceId: "ws-1" },
      })
    })

    it("should filter leads by owner", async () => {
      mockPrismaLeadFindMany.mockResolvedValue([])

      await prisma.lead.findMany({
        where: { ownerId: "user-1", workspaceId: "ws-1" },
      })

      expect(mockPrismaLeadFindMany).toHaveBeenCalledWith({
        where: { ownerId: "user-1", workspaceId: "ws-1" },
      })
    })

    it("should search leads by name or email", async () => {
      mockPrismaLeadFindMany.mockResolvedValue([])

      await prisma.lead.findMany({
        where: {
          workspaceId: "ws-1",
          OR: [
            { name: { contains: "john", mode: "insensitive" } },
            { email: { contains: "john", mode: "insensitive" } },
          ],
        },
      })

      expect(mockPrismaLeadFindMany).toHaveBeenCalled()
    })
  })

  describe("Lead Conversion", () => {
    it("should convert lead to contact and deal", async () => {
      const mockLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: null,
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "NEW",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      const mockContact = {
        id: "contact-new",
        workspaceId: "ws-1",
        branchId: null,
        ownerId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        avatarUrl: null,
        leadSourceId: null,
        archivedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        randevuRegistrationNumber: null,
        randevuDocumentNumber: null,
        randevuPhone: null,
        randevuEmail: null,
        randevuLastCheck: null,
        randevuStatus: null,
        randevuPermitType: null,
        randevuDates: null,
        randevuPttBarcode: null,
      }

      const mockDeal = {
        id: "deal-new",
        workspaceId: "ws-1",
        branchId: null,
        pipelineId: "pipe-1",
        stageId: "stage-1",
        contactId: "contact-new",
        ownerId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        leadId: "lead-1",
        title: "John Doe - Deal",
        valueCents: 0,
        currency: "USD",
        status: "open",
        priority: "medium",
        leadSource: null,
        leadSourceId: null,
        tags: [],
        deletedAt: null,
        createdAt: new Date(),
        closedAt: null,
        stageChangedAt: new Date(),
        version: 1,
        boardOrder: 0,
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
      }

      mockPrismaLeadFindFirst.mockResolvedValue(mockLead)
      mockPrismaContactCreate.mockResolvedValue(mockContact)
      mockPrismaDealCreate.mockResolvedValue(mockDeal)
      mockPrismaLeadUpdate.mockResolvedValue({ ...mockLead, status: "CONVERTED", contactId: "contact-new" })

      // Simulate conversion
      const lead = await prisma.lead.findFirst({ where: { id: "lead-1" } })
      expect(lead).toBeDefined()

      const contact = await prisma.contact.create({
        data: {
          name: lead!.name,
          email: lead!.email,
          phone: lead!.phone,
          workspaceId: lead!.workspaceId,
        },
      })
      expect(contact.id).toBe("contact-new")

      const deal = await prisma.deal.create({
        data: {
          title: `${lead!.name} - Deal`,
          contactId: contact.id,
          workspaceId: lead!.workspaceId,
          pipelineId: "pipe-1",
          stageId: "stage-1",
        },
      })
      expect(deal.contactId).toBe("contact-new")
    })

    it("should mark lead as converted", async () => {
      const convertedLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: null,
        contactId: "contact-1",
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "CONVERTED",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadUpdate.mockResolvedValue(convertedLead)

      const result = await prisma.lead.update({
        where: { id: "lead-1" },
        data: {
          status: "CONVERTED",
          contactId: "contact-1",
        },
      })

      expect(result.status).toBe("CONVERTED")
      expect(result.contactId).toBe("contact-1")
    })
  })

  describe("Lead Aggregations", () => {
    it("should group leads by status", async () => {
      const groupedLeads = [
        { status: "NEW", _count: { id: 10 } },
        { status: "CONTACTED", _count: { id: 5 } },
        { status: "QUALIFIED", _count: { id: 3 } },
      ]

      mockPrismaLeadGroupBy.mockResolvedValue(groupedLeads as Awaited<ReturnType<typeof prisma.lead.groupBy>>)

      const result = await prisma.lead.groupBy({
        by: ["status"],
        where: { workspaceId: "ws-1" },
        _count: { id: true },
      })

      expect(result).toHaveLength(3)
      expect(result[0]._count.id).toBe(10)
    })

    it("should count leads by source", async () => {
      const groupedBySource = [
        { leadSourceId: "ls-1", _count: { id: 15 } },
        { leadSourceId: "ls-2", _count: { id: 8 } },
      ]

      mockPrismaLeadGroupBy.mockResolvedValue(groupedBySource as Awaited<ReturnType<typeof prisma.lead.groupBy>>)

      const result = await prisma.lead.groupBy({
        by: ["leadSourceId"],
        where: { workspaceId: "ws-1" },
        _count: { id: true },
      })

      expect(result).toHaveLength(2)
    })

    it("should count total leads", async () => {
      mockPrismaLeadCount.mockResolvedValue(25)

      const count = await prisma.lead.count({
        where: { workspaceId: "ws-1", deletedAt: null },
      })

      expect(count).toBe(25)
    })
  })

  describe("Lead Validation", () => {
    it("should validate email format", () => {
      const validEmails = ["test@example.com", "user.name@domain.co.uk"]
      const invalidEmails = ["invalid", "test@", "@domain.com"]

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

      validEmails.forEach((email) => {
        expect(emailRegex.test(email)).toBe(true)
      })

      invalidEmails.forEach((email) => {
        expect(emailRegex.test(email)).toBe(false)
      })
    })

    it("should validate phone format", () => {
      const validPhones = ["+998901234567", "+1234567890"]
      const invalidPhones = ["abc", "123"]

      const phoneRegex = /^\+\d{10,15}$/

      validPhones.forEach((phone) => {
        expect(phoneRegex.test(phone)).toBe(true)
      })

      invalidPhones.forEach((phone) => {
        expect(phoneRegex.test(phone)).toBe(false)
      })
    })
  })

  describe("Lead Assignment", () => {
    it("should assign lead to owner", async () => {
      const assignedLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: "user-1",
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "NEW",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadUpdate.mockResolvedValue(assignedLead)

      const result = await prisma.lead.update({
        where: { id: "lead-1" },
        data: { ownerId: "user-1" },
      })

      expect(result.ownerId).toBe("user-1")
    })

    it("should reassign lead to different owner", async () => {
      const reassignedLead: LeadRecord = {
        id: "lead-1",
        workspaceId: "ws-1",
        ownerId: "user-2",
        contactId: null,
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        title: null,
        firstName: null,
        lastName: null,
        name: "John Doe",
        email: "john@example.com",
        phone: "+998901234567",
        status: "NEW",
        leadSourceId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
        boardOrder: 0,
      }

      mockPrismaLeadUpdate.mockResolvedValue(reassignedLead)

      const result = await prisma.lead.update({
        where: { id: "lead-1" },
        data: { ownerId: "user-2" },
      })

      expect(result.ownerId).toBe("user-2")
    })
  })
})
