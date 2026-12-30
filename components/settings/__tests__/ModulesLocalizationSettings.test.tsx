import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import ModulesLocalizationSettings from "@/components/settings/ModulesLocalizationSettings"

const fetchWithCsrf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("saqlagandan keyin sohaga bog'liq SLA holatini qayta yuklaydi", async () => {
  const settings = {
    industry: "education_consulting",
    enabledModules: ["deals"],
    defaultCurrency: "UZS",
    timezone: "Asia/Tashkent",
    locale: "uz",
    country: null,
  }
  const fetchMock = vi.fn(async (url: string) =>
    Response.json(
      url === "/api/settings/automation"
        ? { settings: { leadSlaEnabled: null, leadSlaEffective: true } }
        : { settings, workspaceSettings: settings, permissions: {} }
    )
  )
  vi.stubGlobal("fetch", fetchMock)
  fetchWithCsrf.mockResolvedValue(Response.json({ settings: { ...settings, country: "UZ" } }))
  const slaLoads = () => fetchMock.mock.calls.filter(([url]) => url === "/api/settings/automation").length

  render(<ModulesLocalizationSettings canEdit />)
  await waitFor(() => expect(slaLoads()).toBe(1))
  // SWR bir xil so'rovni 2 soniya ichida takrorlamaydi, qo'lda yangilash esa bundan mustasno
  fireEvent.change(await screen.findByLabelText(/mamlakat/i), { target: { value: "UZ" } })
  fireEvent.click(screen.getAllByRole("button", { name: /saqlash/i }).find((button) => !(button as HTMLButtonElement).disabled)!)

  await waitFor(() => expect(slaLoads()).toBe(2))
})
