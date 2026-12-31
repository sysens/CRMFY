import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import PenaltyRulesSettings from "@/components/settings/PenaltyRulesSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))

const rule = { id: "r30", code: "LATE_30MIN", label: "30+ daqiqa kech kelish", amountCents: 10_000_000, thresholdMinutes: 30, enabled: true }
const save = () => fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const sent = () => vi.mocked(fetchWithCsrf).mock.calls.map(([, init]) => JSON.parse(String(init?.body)))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchWithCsrf).mockImplementation(async () => Response.json({ rule }))
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rules: [rule] })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("saves nothing while the amount or the minutes of a rule that is on are empty", async () => {
  render(<PenaltyRulesSettings />)
  await screen.findByLabelText(/Shtraf summasi/)

  type(/Shtraf summasi/, " ")
  save()
  expect(toast.error).toHaveBeenLastCalledWith("Shtraf summasini kiriting")

  type(/Shtraf summasi/, "0")
  type(/Kechikish chegarasi/, "")
  save()
  expect(toast.error).toHaveBeenLastCalledWith(expect.stringContaining("Kechikish chegarasini daqiqada kiriting"))
  expect(fetchWithCsrf).not.toHaveBeenCalled()

  // O'chirilgan qoidaga daqiqa shart emas, ataylab yozilgan 0 esa saqlanadi
  fireEvent.click(screen.getByRole("switch"))
  save()
  await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ amountCents: 0, thresholdMinutes: null, enabled: false })]))
})

it("explains a failed load and loads again on request", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Server xatosi" }, { status: 500 }))
  render(<PenaltyRulesSettings />)
  expect((await screen.findByRole("alert")).textContent).toBe("Server xatosi")

  fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
  expect(await screen.findByDisplayValue("30+ daqiqa kech kelish")).toBeTruthy()
  expect(screen.queryByText(/LATE_30MIN/)).toBeNull()
})
