import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"

import AutomationsSettings from "@/components/settings/AutomationsSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn(async () => Response.json({})) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))
const { confirmAsync } = vi.hoisted(() => ({ confirmAsync: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))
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

  const pipelines = ["deals", "leads"].map((entityType) => ({
    id: `pipe-${entityType}`, name: `Voronka ${entityType}`, entityType,
    stages: [{ id: `stage-${entityType}`, name: `Bosqich ${entityType}`, pipelineId: `pipe-${entityType}` }],
  }))
  const stubRules = (rules: object[]) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(
        url === "/api/pipelines" ? { pipelines }
          : url === "/api/automations/rules" ? rules
            : url.startsWith("/api/settings/workspace/members") ? { members: [{ user: { id: "user-1", name: "Aziza" } }] } : {}
      )
    ))
  const sentBody = () => JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0]?.[1]?.body))

  it("loads a rule into the form and sends only what was changed", async () => {
    vi.mocked(fetchWithCsrf).mockClear()
    stubRules([{
      ...rule, name: "Qo'ng'iroq", triggerType: "stage_entry", pipelineId: "pipe-deals", stageId: "stage-deals",
      triggerConfigJson: { stageId: "stage-deals" },
      actions: [
        { id: "a-1", type: "create_task", configJson: { type: "meet", title: "Uchrashuv", ownerId: "user-1" } },
        { id: "a-2", type: "change_field", configJson: { field: "valueCents", value: 150000000 } },
      ],
    }])
    render(<AutomationsSettings canCreate={false} />)

    expect(await screen.findByText("Vazifa yaratish: Uchrashuv (nomi: Uchrashuv, mas'ul: Aziza)")).toBeTruthy()
    expect(screen.getByText(/^Maydonni o'zgartirish: Narxi \(yangi qiymat: 1.500.000\)$/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Tahrirlash" }))
    expect(document.activeElement?.textContent).toBe("Qoidani tahrirlash")
    fireEvent.change(screen.getByLabelText("Vazifa nomi (ixtiyoriy)"), { target: { value: "Shartnoma" } })
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Qoida o'zgartirildi"))
    expect(vi.mocked(fetchWithCsrf).mock.calls[0]).toMatchObject(["/api/automations/rules/rule-1", { method: "PATCH" }])
    expect(sentBody()).toEqual({
      actions: [
        { type: "create_task", order: 0, configJson: { type: "meet", title: "Shartnoma", ownerId: "user-1" } },
        { type: "change_field", order: 1, configJson: { field: "valueCents", value: 150000000 } },
      ],
    })
    expect(screen.queryByText("Qoidani tahrirlash")).toBeNull()
  })

  it("asks before unsaved changes of a rule are thrown away", async () => {
    stubRules([{ ...rule, triggerConfigJson: { channel: "telegram" } }])
    render(<AutomationsSettings />)
    const edit = await screen.findByRole("button", { name: "Tahrirlash" })
    const cancel = () => fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))

    fireEvent.click(edit)
    cancel()
    await waitFor(() => expect(screen.queryByText("Qoidani tahrirlash")).toBeNull())
    expect(confirmAsync).not.toHaveBeenCalled()

    fireEvent.click(edit)
    choose("whatsapp")
    confirmAsync.mockResolvedValueOnce(false)
    cancel()
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
    expect(screen.getByText("Qoidani tahrirlash")).toBeTruthy()

    confirmAsync.mockResolvedValueOnce(true)
    cancel()
    await waitFor(() => expect(screen.queryByText("Qoidani tahrirlash")).toBeNull())
  })

  it("clears the old pipeline of a rule and keeps a misspelt channel visible", async () => {
    vi.mocked(fetchWithCsrf).mockClear()
    stubRules([
      { ...rule, id: "lead", triggerType: "lead_created", pipelineId: "pipe-leads", stageId: null, triggerConfigJson: { pipelineId: "pipe-leads" }, pipeline: { id: "pipe-leads", name: "Voronka leads" } },
      { ...rule, id: "message", triggerConfigJson: { channel: "telegramm" } },
      { ...rule, id: "board", triggerConfigJson: {}, actions: [{ id: "a-1", type: "send_sms", configJson: { body: "Salom", other: 1 } }] },
    ])
    render(<AutomationsSettings />)

    expect(await screen.findByText("Lid yaratilganda (voronka: Voronka leads)")).toBeTruthy()
    const [editLead, editMessage, ...rest] = screen.getAllByRole("button", { name: "Tahrirlash" })
    expect(rest).toHaveLength(0)
    fireEvent.click(editMessage!)
    expect(screen.getByRole("option", { name: "telegramm (bunday kanal yo'q)" })).toBeTruthy()

    fireEvent.click(editLead!)
    choose("any")
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))
    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
    expect(sentBody()).toEqual({ triggerType: "lead_created", triggerConfigJson: {}, pipelineId: null, stageId: null })
  })

  it("offers only the actions that work for leads and forgets the error once the form changes", async () => {
    vi.mocked(fetchWithCsrf).mockClear()
    stubRules([])
    const { container } = render(<AutomationsSettings />)
    await waitFor(() => expect(container.querySelector('option[value="stage-leads"]')).toBeTruthy())
    expect(container.querySelector('option[value="complete_task"]')).toBeNull()
    expect(container.querySelector('option[value="complete_deal_tasks"]')).toBeTruthy()

    choose("stage-leads")
    expect(container.querySelector('option[value="send_email"]')).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Lid voronkasida bu amal ishlamaydi")

    choose("send_sms")
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.change(screen.getByPlaceholderText("Xabar matni"), { target: { value: "Salom" } })
    fireEvent.change(screen.getByPlaceholderText("+998901234567"), { target: { value: "abc" } })
    fireEvent.click(screen.getByRole("button", { name: "Qoidani saqlash" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Telefon raqamini to'g'ri kiriting")
    expect(fetchWithCsrf).not.toHaveBeenCalled()
  })

  it("explains a lost connection in Uzbek", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))
    render(<AutomationsSettings />)
    expect(await screen.findByText(/Internet aloqasi yo'q/)).toBeTruthy()
  })

  it("starts the change-field action with the employee picker it shows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])))
    render(<AutomationsSettings />)

    await screen.findByText("Qoida yaratish")
    choose("change_field")
    expect(screen.queryByPlaceholderText("Qiymat")).toBeNull()
  })
})
