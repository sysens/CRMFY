import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import CustomerPortalAccessSettings from "@/components/settings/CustomerPortalAccessSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))

const portalRequest = (id: string) => ({
  id,
  contactId: `contact-${id}`,
  externalApp: "bitrx",
  externalUserId: `user-${id}`,
  externalUserEmail: null,
  status: "pending",
  requestedAt: "2026-05-01T10:00:00.000Z",
  decidedAt: null,
  decidedByUserId: null,
  contact: { id: `contact-${id}`, name: `Mijoz ${id}`, email: null, phone: null, avatarUrl: null },
})
const pages: Record<string, ReturnType<typeof portalRequest>[]> = {
  "1": [portalRequest("A"), portalRequest("B")],
  "2": [portalRequest("C")],
}

describe("CustomerPortalAccessSettings", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset().mockImplementation(async (url: string) => {
      const page = new URL(url, "http://localhost").searchParams.get("page") ?? "1"
      return Response.json({ requests: pages[page], total: 3, pendingCount: 3 })
    })
    vi.mocked(fetchWithCsrf).mockReset()
    vi.stubGlobal("fetch", fetchMock)
    render(<CustomerPortalAccessSettings />)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("shows the real total and keeps loaded pages after a decision", async () => {
    expect(await screen.findByText("Mijoz A")).toBeTruthy()
    expect(screen.getByText("3 ta so'rov")).toBeTruthy()
    expect(screen.queryByText("Mijoz C")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Yana yuklash" }))
    expect(await screen.findByText("Mijoz C")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Yana yuklash" })).toBeNull()

    vi.mocked(fetchWithCsrf).mockResolvedValue(Response.json({ request: {} }))
    fetchMock.mockClear()
    fireEvent.click(screen.getAllByRole("button", { name: "Rad etish" })[0]!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(screen.getByText("Mijoz C")).toBeTruthy()
  })

  it("does not call the list empty when it failed to load", async () => {
    cleanup()
    fetchMock.mockResolvedValue(Response.json({ error: "Yuklab bo'lmadi" }, { status: 500 }))
    render(<CustomerPortalAccessSettings />)

    expect(await screen.findByText("Yuklab bo'lmadi")).toBeTruthy()
    expect(screen.queryByText("Ruxsat so'rovlari yo'q")).toBeNull()
    expect(screen.queryByText(/^0 ta/)).toBeNull()

    cleanup()
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<CustomerPortalAccessSettings />)

    expect(await screen.findByText(/Internet aloqasi yo'q/)).toBeTruthy()
  })

  it("unlocks the buttons and explains the failure when the network drops", async () => {
    await screen.findByText("Mijoz A")
    vi.mocked(fetchWithCsrf).mockRejectedValue(new TypeError("Failed to fetch"))
    const approve = screen.getAllByRole<HTMLButtonElement>("button", { name: "Ruxsat berish" })[0]!

    fireEvent.click(approve)

    expect(await screen.findByText(/Internet aloqasini tekshirib/)).toBeTruthy()
    await waitFor(() => expect(approve.disabled).toBe(false))
    expect(screen.getByText("Mijoz A")).toBeTruthy()
  })
})
