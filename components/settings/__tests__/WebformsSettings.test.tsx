import type { ReactNode } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import WebformsSettings from "@/components/settings/WebformsSettings"
import { api } from "@/lib/client/api"

// Radix Select jsdom'da ochilmaydi - native select bilan almashtiriladi.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const pipeline = { id: "pipe-1", name: "Lidlar", stages: [{ id: "stage-1", name: "Yangi" }] }
const savedForm = {
  id: "wf-1",
  name: "Sayt formasi",
  enabled: true,
  pipelineId: "pipe-1",
  stageId: "stage-1",
  webhookEnabled: true,
  hasWebhookSecret: true,
  fieldsJson: [{ key: "phone", label: "Telefon", type: "phone", required: true }],
}

let pipelines = [pipeline]
let serverForm = savedForm

describe("WebformsSettings", () => {
  beforeEach(() => {
    pipelines = [pipeline]
    serverForm = savedForm
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(
        url.startsWith("/api/pipelines")
          ? { pipelines }
          : url === "/api/webforms"
            ? { webforms: [serverForm], permissions: { canEdit: true } }
            : { webform: serverForm, webhookUrl: "https://crm.example.uz/api/public/webforms/wf-1/webhook" }
      )
    ))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("saves the form with the fields built in the editor", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue({ webform: { id: "wf-2" } } as never)
    render(<WebformsSettings />)
    fireEvent.change(await screen.findByLabelText("Nomi"), { target: { value: "Yangi forma" } })

    fireEvent.click(screen.getByRole("button", { name: "Telefon maydonini o'chirish" }))
    fireEvent.click(screen.getByRole("button", { name: "Maydon qo'shish" }))
    fireEvent.change(screen.getAllByLabelText("Maydon nomi")[1]!, { target: { value: "Shahar" } })
    fireEvent.change(screen.getAllByLabelText("Kalit")[1]!, { target: { value: " shahar " } })
    fireEvent.click(screen.getAllByLabelText("Majburiy")[1]!)
    fireEvent.click(screen.getByRole("button", { name: "Yaratish" }))

    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    const [url, init] = request.mock.calls[0]!
    expect(url).toBe("/api/webforms")
    expect(JSON.parse(String(init?.body))).toMatchObject({
      name: "Yangi forma",
      pipelineId: "pipe-1",
      stageId: "stage-1",
      fieldsJson: [
        { key: "name", label: "Ism", type: "text", required: true },
        { key: "shahar", label: "Shahar", type: "text", required: true },
      ],
    })
    expect(await screen.findByText("Saqlandi")).toBeTruthy()
  })

  it("never shows \"Saqlandi\" when validation or the request fails", async () => {
    const request = vi.spyOn(api, "request").mockRejectedValue(new Error("Server xatosi"))
    render(<WebformsSettings />)
    const name = await screen.findByLabelText("Nomi")

    fireEvent.click(screen.getByRole("button", { name: "Yaratish" }))
    expect(await screen.findByText("Nom kiritilishi shart")).toBeTruthy()

    fireEvent.change(name, { target: { value: "Forma" } })
    fireEvent.change(screen.getAllByLabelText("Kalit")[1]!, { target: { value: "name" } })
    fireEvent.click(await screen.findByRole("button", { name: "Yaratish" }))
    expect(await screen.findByText("Maydon kalitlari takrorlanmasligi kerak")).toBeTruthy()
    expect(request).not.toHaveBeenCalled()

    fireEvent.change(screen.getAllByLabelText("Kalit")[1]!, { target: { value: "phone" } })
    fireEvent.click(await screen.findByRole("button", { name: "Yaratish" }))
    expect(await screen.findByText("Server xatosi")).toBeTruthy()

    // Muvaffaqiyat animatsiyasi 650 ms dan keyin "Saqlandi" matnini ko'rsatadi
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(screen.queryByText("Saqlandi")).toBeNull()
  })

  it("edits the current server version, not the one opened earlier", async () => {
    render(<WebformsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: /Ko'rish/ }))
    await screen.findByText("Ko'rish: Sayt formasi")

    serverForm = { ...savedForm, name: "Boshqa admin o'zgartirdi" }
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
    expect(await screen.findByText("Ko'rish: Boshqa admin o'zgartirdi")).toBeTruthy()

    serverForm = { ...savedForm, name: "Yana o'zgardi" }
    fireEvent.click(screen.getByRole("button", { name: "Tahrirlash" }))
    await waitFor(() => expect((screen.getByLabelText("Nomi") as HTMLInputElement).value).toBe("Yana o'zgardi"))
  })

  it("offers only open stages and flags a form whose stage was deleted", async () => {
    const stages = [
      { id: "won-1", name: "To'ladi", stageType: "won" },
      { id: "__lead_stage__:ws:JUNK", name: "Keraksiz", stageType: "normal" },
      { id: "stage-1", name: "Yangi", stageType: "normal" },
    ]
    pipelines = [{ ...pipeline, stages }]
    serverForm = { ...savedForm, stage: { id: "old", name: "Eski", deletedAt: "2026-12-01T00:00:00.000Z" } } as typeof savedForm
    render(<WebformsSettings />)

    expect(await screen.findByText("Bosqich o'chirilgan, qayta tanlang")).toBeTruthy()
    expect(screen.getByRole("option", { name: "Yangi" })).toBeTruthy()
    expect(screen.queryByRole("option", { name: "To'ladi" })).toBeNull()
    expect(screen.queryByRole("option", { name: "Keraksiz" })).toBeNull()
  })

  it("explains what to create when the workspace has no leads pipeline", async () => {
    pipelines = []
    render(<WebformsSettings />)

    expect(await screen.findByText(/turi "Lidlar" bo'lgan voronka yarating/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText("Nomi"), { target: { value: "Forma" } })
    fireEvent.click(screen.getByRole("button", { name: "Yaratish" }))
    expect(await screen.findByText("Voronka va bosqich kiritilishi shart")).toBeTruthy()
    expect(screen.getByText(/turi "Lidlar" bo'lgan voronka yarating/)).toBeTruthy()
  })
})
