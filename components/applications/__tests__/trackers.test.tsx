import type { ReactElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.request }))
vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirmDialog: () => ({ confirmAsync: vi.fn(async () => true) }),
}))

import DeadlineTracker, { formatDeadlineDate } from "@/components/applications/DeadlineTracker"
import VisaTracker from "@/components/applications/VisaTracker"

function open(tracker: ReactElement, data: object) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(data)))
  render(<SWRConfig value={{ provider: () => new Map() }}>{tracker}</SWRConfig>)
}

const deadline = {
  id: "d-1",
  type: "OTHER",
  title: "Diplom",
  dueDate: "2099-01-01T00:00:00.000Z",
  description: null,
  isCompleted: false,
  completedAt: null,
}
const visa = {
  id: "v-1",
  status: "APPROVED",
  appointmentDate: "2026-04-10T12:00:00.000Z",
  appointmentTime: "09:30",
  appointmentLocation: "Toshkent",
  submittedAt: null,
  decisionDate: null,
  visaNumber: null,
  visaValidFrom: null,
  visaValidTo: null,
  rejectionReason: null,
  notes: null,
  events: [],
}

describe("application trackers", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.request.mockImplementation(async () => Response.json({}))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("counts deadline days by the calendar, not by 24-hour blocks", () => {
    const at = (day: number, hour: number) => new Date(2026, 4, day, hour).toISOString()
    const now = new Date(2026, 4, 10, 18)

    expect(formatDeadlineDate(at(10, 23), now)).toBe("Bugun")
    expect(formatDeadlineDate(at(10, 9), now)).toBe("Bugun")
    expect(formatDeadlineDate(at(11, 1), now)).toBe("Ertaga")
    expect(formatDeadlineDate(at(12, 20), now)).toBe("2 kun qoldi")
    expect(formatDeadlineDate(at(30, 9), now)).toBe("20 kun qoldi")
    expect(formatDeadlineDate(at(9, 23), now)).toBe("1 kun o'tgan")
  })

  it("shows the date and time of a deadline next to the days left", async () => {
    const dueDate = new Date(2099, 0, 5, 14, 30).toISOString()
    open(<DeadlineTracker applicationId="app-1" canDelete canEdit />, { deadlines: [{ ...deadline, dueDate }] })

    expect(await screen.findByText("5-yan, 2099, 14:30")).toBeInTheDocument()
    expect(screen.getByText(/^\d+ kun qoldi$/)).toBeInTheDocument()
  })

  it("reports a failed deadline change instead of claiming success", async () => {
    mocks.request.mockImplementation(async () => Response.json({ error: "Forbidden" }, { status: 403 }))
    open(<DeadlineTracker applicationId="app-1" canDelete canEdit />, { deadlines: [deadline] })

    fireEvent.click(await screen.findByRole("checkbox", { name: "Diplom: bajarildi" }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Muddatni yangilab bo'lmadi"))
    fireEvent.click(screen.getByRole("button", { name: "Diplom: o'chirish" }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Muddatni o'chirib bo'lmadi"))
    expect(mocks.toast.success).not.toHaveBeenCalled()
  })

  it("stores the visa number and validity of an approved visa", async () => {
    open(<VisaTracker applicationId="app-1" canEdit />, { visaApplication: visa })

    fireEvent.click(await screen.findByRole("button", { name: "Uchrashuv va viza ma'lumotlari" }))
    expect(screen.getByLabelText("Uchrashuv sanasi")).toHaveValue("2026-04-10")
    fireEvent.change(screen.getByLabelText("Viza raqami"), { target: { value: " AB123 " } })
    fireEvent.change(screen.getByLabelText("Amal qilish boshlanishi"), { target: { value: "2026-05-01" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Viza ma'lumotlari saqlandi"))
    const [url, init] = mocks.request.mock.calls[0]
    expect([url, init.method]).toEqual(["/api/applications/app-1/visa", "PATCH"])
    expect(JSON.parse(init.body)).toEqual({
      appointmentDate: "2026-04-10T12:00:00.000Z",
      appointmentTime: "09:30",
      appointmentLocation: "Toshkent",
      notes: null,
      visaNumber: "AB123",
      visaValidFrom: "2026-05-01T12:00:00.000Z",
      visaValidTo: null,
      rejectionReason: null,
    })
  })

  it("closes the form and reloads when a colleague has just changed the visa dates", async () => {
    open(<VisaTracker applicationId="app-1" canEdit />, { visaApplication: visa })
    mocks.request.mockImplementation(async () => Response.json({ error: "Boshqa xodim o'zgartirdi" }, { status: 409 }))

    fireEvent.click(await screen.findByRole("button", { name: "Uchrashuv va viza ma'lumotlari" }))
    vi.mocked(fetch).mockImplementation(async () =>
      Response.json({ visaApplication: { ...visa, visaValidFrom: "2026-06-01T12:00:00.000Z" } })
    )
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.toast.error.mock.calls).toEqual([["Boshqa xodim o'zgartirdi"]]))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole("button", { name: "Uchrashuv va viza ma'lumotlari" }))
    expect(screen.getByLabelText("Amal qilish boshlanishi")).toHaveValue("2026-06-01")
  })

  it("does not store a visa that ends before it starts", async () => {
    open(<VisaTracker applicationId="app-1" canEdit />, { visaApplication: visa })

    fireEvent.click(await screen.findByRole("button", { name: "Uchrashuv va viza ma'lumotlari" }))
    fireEvent.change(screen.getByLabelText("Amal qilish boshlanishi"), { target: { value: "2026-05-01" } })
    fireEvent.change(screen.getByLabelText("Amal qilish tugashi"), { target: { value: "2025-05-01" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    expect(mocks.toast.error).toHaveBeenCalledWith("Viza tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas")
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it("shows a viewer the visa without any way to change it", async () => {
    open(<VisaTracker applicationId="app-1" canEdit={false} />, { visaApplication: visa })

    expect(await screen.findByText("Tasdiqlandi")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  })
})
