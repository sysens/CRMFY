import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ContactDetailModal } from "@/components/contacts/ContactDetailModal"
import type { Contact } from "@/lib/types/contact"

const modules = vi.hoisted(() => ({ enabled: [] as string[] }))

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: (key: string) => modules.enabled.includes(key) }),
}))
vi.mock("@/components/Notes", () => ({ Notes: () => null }))
vi.mock("@/components/Timeline", () => ({ Timeline: () => null }))
vi.mock("@/components/telephony/SipCallButton", () => ({ SipCallButton: () => null }))

const contact: Contact = {
  id: "contact-1",
  workspaceId: "ws-1",
  ownerId: null,
  serviceTypeId: null,
  universityId: null,
  facultyId: null,
  programId: null,
  name: "Ali Valiyev",
  phone: null,
  email: null,
  randevuRegistrationNumber: "2026-11-0000001",
  randevuDocumentNumber: "AB1234567",
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  identities: [],
  owner: null,
  leadSource: null,
  customFields: [],
}

const open = () =>
  render(
    <ContactDetailModal contact={contact} customFields={[]} canEdit onClose={vi.fn()} onEdit={vi.fn()} onArchive={vi.fn()} />
  )

describe("ContactDetailModal", () => {
  afterEach(() => {
    cleanup()
    modules.enabled = []
  })

  it("shows the saved randevu numbers", () => {
    modules.enabled = ["tr_residence"]
    open()

    expect(screen.getByText(/2026-11-0000001/)).toBeTruthy()
    expect(screen.getByText(/AB1234567/)).toBeTruthy()
  })

  it("hides them when the residence module is off", () => {
    open()

    expect(screen.queryByText(/AB1234567/)).toBeNull()
  })
})
