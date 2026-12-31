import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

const { fetchWithCsrf, toastError } = vi.hoisted(() => ({ fetchWithCsrf: vi.fn(), toastError: vi.fn() }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))
vi.mock("sonner", () => ({ toast: { error: toastError } }))

import { Notes } from "@/components/Notes"
import { Timeline } from "@/components/Timeline"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("tells the user when a note was not saved and keeps the text", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ notes: [] })))
  fetchWithCsrf.mockResolvedValue(Response.json({ error: "x" }, { status: 500 }))
  render(<Notes entityType="contact" entityId="c1" />)
  await screen.findByText("Hali eslatmalar yo'q")

  const input = screen.getByPlaceholderText(/Eslatma yozing/)
  fireEvent.change(input, { target: { value: "Muhim gap" } })
  fireEvent.click(screen.getByRole("button", { name: "Eslatmani saqlash" }))

  await waitFor(() => expect(toastError).toHaveBeenCalledWith("Eslatma saqlanmadi"))
  expect(input).toHaveValue("Muhim gap")
})

it("shows a chosen employee by name and saves the mention with the id", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(url.includes("members") ? { members: [{ user: { id: "u-1", name: "Vali Karimov", email: null } }] } : { notes: [] })
    )
  )
  fetchWithCsrf.mockClear().mockResolvedValue(Response.json({ error: "x" }, { status: 500 }))
  render(<Notes entityType="contact" entityId="c1" />)
  await screen.findByText("Hali eslatmalar yo'q")

  fireEvent.focus(screen.getByPlaceholderText("@ xodimni belgilang"))
  fireEvent.click(await screen.findByText("Vali Karimov"))
  expect(screen.getByPlaceholderText("Eslatma yozing...")).toHaveValue("@Vali Karimov ")

  fireEvent.click(screen.getByRole("button", { name: "Eslatmani saqlash" }))
  await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalledOnce())
  expect(JSON.parse(fetchWithCsrf.mock.calls[0]![1].body)).toEqual({ body: "@[Vali Karimov](u-1)" })
})

it("reports a saved note so the caller can refresh its counters", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ notes: [] })))
  fetchWithCsrf.mockResolvedValue(Response.json({ note: { id: "n-1", body: "Muhim gap", createdAt: "2026-01-01T00:00:00.000Z", author: { name: "Vali", email: null } } }))
  const onAdded = vi.fn()
  render(<Notes entityType="deal" entityId="d1" onAdded={onAdded} />)
  await screen.findByText("Hali eslatmalar yo'q")

  fireEvent.change(screen.getByRole("textbox", { name: "Eslatma matni" }), { target: { value: "Muhim gap" } })
  fireEvent.click(screen.getByRole("button", { name: "Eslatmani saqlash" }))
  await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
})

it("hides the note form from users who may only view the record", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ notes: [] })))
  render(<Notes entityType="contact" entityId="c1" canAdd={false} />)
  await screen.findByText("Hali eslatmalar yo'q")

  expect(screen.queryByPlaceholderText(/Eslatma yozing/)).not.toBeInTheDocument()
  expect(screen.queryByPlaceholderText("@ xodimni belgilang")).not.toBeInTheDocument()
})

it("describes history events in Uzbek without technical ids", async () => {
  const createdAt = "2026-01-01T00:00:00.000Z"
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        events: [
          { id: "e1", type: "deal.created", createdAt, payloadJson: { pipelineId: "pipe-1", stageId: "stage-1" } },
          { id: "e2", type: "deleted", createdAt, payloadJson: { deletedAt: createdAt, soft: true, via: "bulk" } },
        ],
      })
    )
  )
  const { container } = render(<Timeline entityType="contact" entityId="c1" />)

  expect(await screen.findByText("Bitim yaratildi")).toBeInTheDocument()
  expect(screen.getByText("Savatchaga o'tkazildi")).toBeInTheDocument()
  expect(container).not.toHaveTextContent(/stage-1|bulk|soft/)
})

it.each([
  ["Notes", <Notes key="n" entityType="contact" entityId="c1" />, "Eslatmalarni yuklab bo'lmadi", "Hali eslatmalar yo'q"],
  ["Timeline", <Timeline key="t" entityType="contact" entityId="c1" />, "Tarixni yuklab bo'lmadi", "Tarix hali bo'sh"],
])("%s does not present a failed load as an empty list", async (_name, element, failed, empty) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined)
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}, { status: 500 }))
    .mockResolvedValue(Response.json({ notes: [], events: [] }))
  vi.stubGlobal("fetch", fetchMock)
  render(element)

  expect(await screen.findByText(failed)).toBeInTheDocument()
  expect(screen.queryByText(empty)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
  expect(await screen.findByText(empty)).toBeInTheDocument()
})
