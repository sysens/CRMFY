import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))

import { SmsBroadcastModal } from "@/components/inbox/SmsBroadcastModal"

const row = (id: string) => ({ id, name: `Mijoz ${id}`, phone: "+998901234567" })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("shows the real total, loads more pages and keeps contacts picked in an earlier search", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams
    if (params.get("q") === "vali") return Response.json({ contacts: [row("v1")], total: 1 })
    return Response.json({ contacts: [row(params.get("page") === "2" ? "p2" : "p1")], total: 60 })
  })
  vi.stubGlobal("fetch", fetchMock)
  render(<SmsBroadcastModal open onOpenChange={vi.fn()} templates={[]} isAdmin />)

  expect(await screen.findByText("Jami: 60")).toBeInTheDocument()
  expect(fetchMock.mock.calls[0][0]).toContain("hasPhone=true")

  fireEvent.click(screen.getByRole("button", { name: "Yana yuklash" }))
  expect(await screen.findByText("Mijoz p2")).toBeInTheDocument()
  expect(screen.getByText("Mijoz p1")).toBeInTheDocument()

  fireEvent.click(screen.getByRole("button", { name: "Ko'ringanlarni tanlash" }))
  expect(screen.getByText("2 tanlandi")).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText("Kontakt qidirish..."), { target: { value: "vali" } })
  await screen.findByText("Mijoz v1")
  fireEvent.click(screen.getByRole("button", { name: "Ko'ringanlarni tanlash" }))
  await waitFor(() => expect(screen.getByText("3 tanlandi")).toBeInTheDocument())
})

it("counts the text and blocks sending when it is over the limit", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ contacts: [], total: 0 })))
  render(<SmsBroadcastModal open onOpenChange={vi.fn()} templates={[]} isAdmin />)

  fireEvent.change(screen.getByLabelText("SMS matni"), { target: { value: "a".repeat(1005) } })
  expect(screen.getByText(/1005\/1000/)).toHaveTextContent("matnni 5 belgiga qisqartiring")
  expect(screen.getByRole("button", { name: "SMS yuborish" })).toBeDisabled()

  fireEvent.change(screen.getByLabelText("SMS matni"), { target: { value: "Aksiya" } })
  expect(screen.getByText("6/1000")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "SMS yuborish" })).toBeEnabled()
})
