import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

import AutomationsSettings from "@/components/settings/AutomationsSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn(async () => Response.json({})) }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))
vi.mock("@/components/ui/MemberPicker", () => ({ MemberPicker: () => null }))
// Radix Select jsdom'da ochilmaydi - native select bilan almashtiriladi.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}><option value="" />{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

/** Berilgan variantni o'z ichiga olgan select'da shu variantni tanlaydi. */
function choose(value: string) {
  const select = screen.getAllByRole("combobox").find((node) => node.querySelector(`option[value="${value}"]`))
  if (!select) throw new Error(`Variant topilmadi: ${value}`)
  fireEvent.change(select, { target: { value } })
}

describe("AutomationsSettings", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("saves the typed deal price in cents", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(
        url === "/api/pipelines"
          ? { pipelines: [{ id: "pipe-1", name: "Savdo", stages: [{ id: "stage-1", name: "Yangi", pipelineId: "pipe-1" }] }] }
          : url === "/api/org-structure" ? { flatUnits: [] } : []
      )
    ))
    render(<AutomationsSettings />)

    await screen.findByText("Qoida yaratish")
    choose("stage-1")
    choose("change_field")
    choose("valueCents")
    fireEvent.change(screen.getByPlaceholderText("Qiymat"), { target: { value: "19.99" } })
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0]?.[1]?.body))
    expect(body.actions[0].configJson).toEqual({ field: "valueCents", value: 1999 })
  })

  const rule = {
    id: "rule-1",
    triggerType: "message_received",
    triggerConfigJson: {},
    enabled: true,
    actions: [{ id: "action-1", type: "add_tag", configJson: { tag: "vip" } }],
  }

  it("lists the rules when pipelines are forbidden and hides controls the user has no permission for", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/automations/rules"
        ? Response.json([rule])
        : Response.json({ error: "Missing permission: deals:view" }, { status: 403 })
    ))
    render(<AutomationsSettings canCreate={false} canEdit={false} canDelete={false} />)

    expect(await screen.findByText("Xabar qabul qilinganda")).toBeTruthy()
    expect(screen.queryByText(/Missing permission/)).toBeNull()
    expect(screen.queryByText("Qoida yaratish")).toBeNull()
    expect(screen.queryByRole("button", { name: "To'xtatish" })).toBeNull()
    expect(screen.queryByRole("button", { name: "O'chirish" })).toBeNull()
  })

  it("offers only stages where the trigger works and sends the pipeline of the chosen stage", async () => {
    vi.mocked(fetchWithCsrf).mockClear()
    const pipeline = (id: string, entityType: string) => ({
      id: `pipe-${id}`, name: id, entityType, stages: [{ id: `stage-${id}`, name: id, pipelineId: `pipe-${id}` }],
    })
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(
        url === "/api/pipelines"
          ? { pipelines: [pipeline("bitim", "deals"), pipeline("lid", "leads"), pipeline("ariza", "applications")] }
          : url === "/api/org-structure" ? { flatUnits: [] } : [rule]
      )
    ))
    const { container } = render(<AutomationsSettings />)
    const stageValues = () => ["bitim", "lid", "ariza"].filter((id) => container.querySelector(`option[value="stage-${id}"]`))

    expect(await screen.findByRole("button", { name: "To'xtatish" })).toBeTruthy()
    expect(stageValues()).toEqual(["bitim", "lid"])
    choose("time_based")
    expect(stageValues()).toEqual(["bitim"])

    choose("stage_entry")
    choose("stage-lid")
    choose("send_sms")
    fireEvent.change(screen.getByPlaceholderText("Xabar matni"), { target: { value: "Salom" } })
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0]?.[1]?.body))
    expect(body).toMatchObject({ pipelineId: "pipe-lid", stageId: "stage-lid" })
    expect(body.actions[0].configJson).toEqual({ body: "Salom" })
  })

  it("offers only the stages of the pipeline chosen for a new lead and forgets the old stage", async () => {
    vi.mocked(fetchWithCsrf).mockClear()
    const pipeline = (id: string) => ({
      id: `pipe-${id}`, name: id, entityType: "leads", stages: [{ id: `stage-${id}`, name: id, pipelineId: `pipe-${id}` }],
    })
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(
        url === "/api/pipelines" ? { pipelines: [pipeline("a"), pipeline("b")] } : url === "/api/org-structure" ? { flatUnits: [] } : []
      )
    ))
    const { container } = render(<AutomationsSettings />)

    await waitFor(() => expect(container.querySelector('option[value="stage-a"]')).toBeTruthy())
    choose("lead_created")
    choose("stage-a")
    choose("pipe-b")
    expect(container.querySelector('option[value="stage-a"]')).toBeNull()

    choose("send_sms")
    fireEvent.change(screen.getByPlaceholderText("Xabar matni"), { target: { value: "Salom" } })
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0]?.[1]?.body))
    expect(body.pipelineId).toBe("pipe-b")
    expect(body.stageId).toBeUndefined()
  })

  it("starts the change-field action with the employee picker it shows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])))
    render(<AutomationsSettings />)

    await screen.findByText("Qoida yaratish")
    choose("change_field")
    expect(screen.queryByPlaceholderText("Qiymat")).toBeNull()
  })
})
