import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/customer-profile-record", () => ({
  buildEntityRefs: vi.fn(),
  readCustomFieldValues: vi.fn(),
  readCustomerProfileRecord: vi.fn(),
}))

import { toCustomerPortalProfile } from "@/lib/server/customer-profile"
import type { CustomerProfile } from "@/lib/types/customer-profile"

const owner = { id: "u1", name: "Operator Ali", email: "ali@company.internal", avatarUrl: null }

function profile(): CustomerProfile {
  return {
    id: "c1",
    crmfyId: "c1",
    name: "Mijoz",
    phone: "+998900000000",
    email: "client@example.com",
    avatarUrl: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    primaryStage: "Yangi",
    owner,
    leadSource: null,
    serviceType: null,
    university: null,
    faculty: null,
    program: null,
    identities: [],
    customFields: [
      { id: "cf1", entityId: "c1", entityType: "contact", label: "Ichki izoh", type: "text", value: "VIP, chegirma 30%" },
    ],
    files: [
      { id: "f1", label: "Passport", fileName: "p.pdf", url: "https://files/p.pdf", sourceType: "contact", sourceLabel: "Kontakt", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "d1", label: "Shartnoma", fileName: "s.pdf", url: "https://files/s.pdf", sourceType: "document", sourceLabel: "CRM hujjati", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
    documents: [],
    calls: [
      {
        id: "call1",
        direction: "out",
        status: "answered",
        callerNumber: "101",
        calledNumber: "+998900000000",
        externalNumber: "+998900000000",
        extension: "101",
        owner,
        startedAt: "2026-01-01T00:00:00.000Z",
        answeredAt: null,
        endedAt: null,
        durationSeconds: 10,
        conversationSeconds: 8,
        recordingUrl: "https://pbx/rec.mp3",
        recordingUtelUrl: "https://utel/rec.mp3",
        transferredFrom: "102",
        transferredTo: "103",
        transferType: "blind",
      },
    ],
    leads: [],
    deals: [],
    applications: [
      {
        id: "a1",
        status: "SUBMITTED",
        statusLabel: "Topshirildi",
        visaStatus: null,
        notes: "@Ali mijoz to'lovni kechiktiryapti",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        statusChangedAt: "2026-01-01T00:00:00.000Z",
        submittedAt: null,
        acceptedAt: null,
        university: { id: "un1", name: "Universitet" },
        program: { id: "p1", name: "Dastur", degree: "bachelor" },
        deal: null,
        paymentCount: 0,
        deadlineCount: 0,
      },
    ],
    stats: { leads: 0, deals: 0, applications: 1, documents: 0, files: 2, calls: 1 },
  }
}

describe("toCustomerPortalProfile", () => {
  it("strips custom fields, call recordings, extensions, staff emails and application notes", () => {
    const staff = profile()
    const portal = toCustomerPortalProfile(staff)

    expect(portal.applications[0]).toMatchObject({ id: "a1", status: "SUBMITTED", notes: null })
    expect(portal.customFields).toEqual([])
    expect(portal.files.map((file) => file.id)).toEqual(["d1"])
    expect(portal.stats.files).toBe(1)
    expect(portal.owner).toEqual({ ...owner, email: null })
    expect(portal.calls[0]).toMatchObject({
      extension: null,
      recordingUrl: null,
      recordingUtelUrl: null,
      transferredFrom: null,
      transferredTo: null,
      owner: { name: "Operator Ali", email: null },
    })
    expect(JSON.stringify(portal)).not.toContain("ali@company.internal")
    expect(JSON.stringify(portal)).not.toContain("rec.mp3")
  })

  it("does not mutate the staff profile", () => {
    const staff = profile()
    toCustomerPortalProfile(staff)
    expect(staff.customFields).toHaveLength(1)
    expect(staff.calls[0].recordingUrl).toBe("https://pbx/rec.mp3")
    expect(staff.owner?.email).toBe("ali@company.internal")
  })
})
