import { afterEach, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => true }),
}))

import { CustomerDocumentsTab } from "@/components/customers/CustomerDocumentsTab"
import { CustomerMainTab } from "@/components/customers/CustomerMainTab"
import type { CustomerProfile } from "@/lib/types/customer-profile"

const createdAt = "2026-05-01T00:00:00.000Z"
const profile = {
  name: "Mijoz",
  createdAt,
  primaryStage: "Yangi lid",
  customFields: [{ id: "f1", label: "Pasport muddati", type: "date", value: "2026-05-01" }],
  // Fayli bor CRM hujjati API'da ikkala ro'yxatda ham keladi
  files: [
    { id: "d1", fileName: "shartnoma.pdf", label: "Shartnoma", url: "/d1", sourceType: "document", sourceLabel: "CRM hujjati", createdAt },
    { id: "v1", fileName: "pasport.png", label: "Pasport", url: "/v1", sourceType: "contact", sourceLabel: "Mijoz", createdAt },
  ],
  documents: [{ id: "d1", title: "Shartnoma", status: "sent_for_signature", fileName: "shartnoma.pdf", fileUrl: "/d1", publicUrl: null, createdAt }],
  deals: [],
  applications: [],
  leads: [{ id: "l1", title: "Lid", status: "stage-cuid", statusLabel: "Hujjat kutilmoqda", createdAt }],
  stats: { leads: 1, deals: 0, applications: 0, documents: 1, files: 2, calls: 0 },
} as unknown as CustomerProfile

afterEach(cleanup)

it("counts a CRM document once and shows readable values", () => {
  render(<CustomerMainTab profile={profile} />)

  expect(screen.getByText("Hujjatlar").nextElementSibling).toHaveTextContent(/^2$/)
  expect(screen.getByText("Hujjat kutilmoqda")).toBeInTheDocument()
  expect(screen.queryByText("stage-cuid")).not.toBeInTheDocument()
  expect(screen.getByText("Pasport muddati").nextElementSibling).not.toHaveTextContent("2026-05-01")
})

it("lists a CRM document once with an Uzbek status", () => {
  render(<CustomerDocumentsTab profile={profile} />)

  expect(screen.getAllByText("shartnoma.pdf")).toHaveLength(1)
  expect(screen.getByText("pasport.png")).toBeInTheDocument()
  expect(screen.getByText("Imzolashga yuborilgan")).toBeInTheDocument()
})
