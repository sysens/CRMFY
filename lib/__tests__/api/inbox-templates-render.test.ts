import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  contactFindFirst: vi.fn(),
  conversationFindFirst: vi.fn(),
  canAccessEntity: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "op-1" }, workspace: { id: "ws-1" }, membership: { role: "member" } })),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    inboxTemplate: { findFirst: vi.fn(async () => ({ id: "t-1", body: "Salom {{contact.name}}, {{contact.phone}}" })) },
    contact: { findFirst: mocks.contactFindFirst },
    deal: { findFirst: vi.fn() },
    conversation: { findFirst: mocks.conversationFindFirst },
  },
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(async () => true),
  canAccessEntity: mocks.canAccessEntity,
}))
vi.mock("@/lib/server/services/conversation-access", () => ({
  resolveConversationListScope: vi.fn(async () => ({ where: { assignedUserId: "op-1" } })),
}))

import { POST } from "@/app/api/inbox-templates/render/route"
import { renderInboxTemplate } from "@/lib/server/templates"

it("bitim summasini tiyinda emas, valyutasi bilan yozadi", () => {
  const deal = { title: "Kurs", valueCents: 125050, currency: "USD", status: "open", leadSource: null }

  expect(renderInboxTemplate("{{deal.value}} / {{deal.valueCents}}", { deal })).toBe("1 250.50 USD / 1 250.50 USD")
  expect(renderInboxTemplate("[{{deal.value}}]", {})).toBe("[]")
})

async function render() {
  const response = await POST(
    new NextRequest("http://localhost/api/inbox-templates/render", {
      method: "POST",
      body: JSON.stringify({ templateId: "t-1", contactId: "c-1" }),
    })
  )
  return (await response.json()).rendered as string
}

describe("POST /api/inbox-templates/render", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.contactFindFirst.mockResolvedValue({ id: "c-1", ownerId: "op-2", name: "Ali", phone: "+998901112233", email: null })
    mocks.canAccessEntity.mockResolvedValue(false)
    mocks.conversationFindFirst.mockResolvedValue(null)
  })

  it("ko'rish huquqi yo'q kontaktning ismi va telefonini bermaydi", async () => {
    const rendered = await render()

    expect(rendered).not.toContain("Ali")
    expect(rendered).not.toContain("+998901112233")
    // O'chirilgan kontakt ham qidirilmaydi
    expect(mocks.contactFindFirst).toHaveBeenCalledWith({ where: { id: "c-1", workspaceId: "ws-1", deletedAt: null } })
  })

  it("operator o'zi ko'ra oladigan suhbatning mijozi bilan shablonni to'ldiradi", async () => {
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1" })

    expect(await render()).toBe("Salom Ali, +998901112233")
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", deletedAt: null, contactId: "c-1", assignedUserId: "op-1" },
      select: { id: true },
    })
  })
})
