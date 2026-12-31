import type { ReactNode } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import AutomationsSettings from "@/components/settings/AutomationsSettings"
import CustomFieldsSettings from "@/components/settings/CustomFieldsSettings"
import GeneralSettings from "@/components/settings/GeneralSettings"
import InboxRoutingSettings from "@/components/settings/InboxRoutingSettings"
import LeadSourcesSettings from "@/components/settings/LeadSourcesSettings"
import MembersSettings from "@/components/settings/MembersSettings"
import ModulesLocalizationSettings from "@/components/settings/ModulesLocalizationSettings"
import PenaltyRulesSettings from "@/components/settings/PenaltyRulesSettings"
import PipelinesSettings from "@/components/settings/PipelinesSettings"
import SalaryConfigSettings from "@/components/settings/SalaryConfigSettings"
import SalesScriptsSettings from "@/components/settings/SalesScriptsSettings"
import SalesTargetSettings from "@/components/settings/SalesTargetSettings"
import SavedRepliesSettings from "@/components/settings/SavedRepliesSettings"
import TelegramSettings from "@/components/settings/TelegramSettings"
import WebformsSettings from "@/components/settings/WebformsSettings"
import WebhookSubscriptionsSettings from "@/components/settings/WebhookSubscriptionsSettings"
import { hasUnsavedChanges } from "@/components/settings/unsaved-changes"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock("@/lib/client/use-pusher", () => ({ usePusher: vi.fn() }))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => true, isLoading: false, refresh: vi.fn() }),
}))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))
vi.mock("@/components/dashboard/dashboard-currency", () => ({
  useDashboardCurrency: () => "UZS",
  formatMoneyFromCents: (cents: number) => String(cents / 100),
}))
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuTrigger: () => null,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}))

/** GET javoblari; saqlash so'rovi (`save`) shu ma'lumotni haqiqiy server kabi yangilaydi */
let server: Record<string, unknown>

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const click = (name: string | RegExp, scope: HTMLElement = document.body) =>
  fireEvent.click(within(scope).getByRole("button", { name }))
const rowOf = (value: string) => screen.getByDisplayValue(value).closest("tr") as HTMLElement

const me = { name: "Ali", email: "ali@test.uz", telegramChatId: null, phone: null, dashboardConfig: {} }
const penalty = { id: "r30", code: "LATE_30MIN", label: "Kechikish", amountCents: 100_000, thresholdMinutes: 30, enabled: true }
const workspaceSettings = { industry: "other", enabledModules: [], defaultCurrency: "UZS", timezone: "Asia/Tashkent", locale: "uz", country: null }
const stage = { id: "s-1", name: "Yangi", color: "#000000", order: 0, stageType: "normal" }
const pipeline = { id: "p-1", name: "Savdo", entityType: "deals", orgUnitId: "ou-1", departmentId: null, stages: [stage] }
const orgUnit = { id: "ou-1", name: "Asosiy", type: "ROOT", parentId: null, isActive: true }
const target = { id: "t-1", userId: null, period: "monthly", targetCents: 500_000, targetAmount: 5000, startDate: "2026-06-01", endDate: "2026-06-30" }
const serviceType = { id: "st-1", key: "general", name: "Umumiy", isSystem: true }
const customField = { id: "f-1", key: "f", label: "Pasport", order: 0, entityType: "contact", type: "text", optionsJson: null, required: false, createdAt: "2026-01-01", serviceType }
const source = { id: "src-1", name: "Sayt", slug: "sayt", active: true }
const script = { id: "sc-1", name: "Skript", description: null, isActive: false, nodes: [] }
const webform = { id: "wf-1", name: "Sayt formasi", enabled: true, pipelineId: "p-1", stageId: "s-1", fieldsJson: [{ key: "phone", label: "Telefon", type: "phone", required: true }] }
const reply = { id: "tpl-1", name: "Salom", body: "Assalomu alaykum", shortcut: null }
const webhook = { id: "wh-1", url: "https://example.com/hook", events: ["*"], enabled: true, createdAt: "2026-01-01T00:00:00.000Z" }

interface Section {
  name: string
  ui: ReactNode
  data: Record<string, unknown>
  /** Forma yuklangach biror maydonni o'zgartiradi */
  edit: (field: HTMLElement) => void
  ready: () => Promise<HTMLElement>
  submit: () => void
  save: (body: Record<string, unknown>) => unknown
}

const sections: Section[] = [
  {
    name: "profil",
    ui: <GeneralSettings userRole="admin" canEditSettings />,
    data: { "/api/settings/workspace": { workspace: { name: "Markaz" } }, "/api/me": { user: me } },
    ready: () => screen.findByLabelText("Ish maydoni nomi"),
    edit: (field) => type(field, "Yangi markaz "),
    submit: () => click(/saqlash/i),
    save: () => ({ user: me }),
  },
  {
    name: "chat taqsimoti",
    ui: <InboxRoutingSettings />,
    data: {
      "/api/roles": { roles: [{ name: "Operator" }] },
      "/api/settings/inbox-routing": { mode: "centralized", distribution: { roleName: "Operator", requireOnline: true } },
    },
    ready: () => screen.findByRole("switch"),
    edit: (field) => fireEvent.click(field),
    submit: () => click("Saqlash"),
    save: ({ mode, distribution }) => ({ mode, distribution }),
  },
  {
    name: "yangi savdo rejasi",
    ui: <SalesTargetSettings />,
    data: { "/api/settings/sales-target": { targets: [], members: [] } },
    ready: () => screen.findByLabelText("Reja summasi (UZS)"),
    edit: (field) => type(field, "7500"),
    submit: () => click("Saqlash"),
    save: () => ({}),
  },
  {
    name: "savdo rejasini tahrirlash",
    ui: <SalesTargetSettings />,
    data: { "/api/settings/sales-target": { targets: [target], members: [] } },
    ready: async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Butun kompaniya rejasini tahrirlash" }))
      return screen.getByLabelText("Reja summasi (UZS)")
    },
    edit: (field) => type(field, "7500"),
    submit: () => click("Saqlash"),
    save: () => ({}),
  },
  {
    name: "xodim oyligi",
    ui: <SalaryConfigSettings />,
    data: {
      "/api/salary/configs": {
        members: [{ userId: "u-1", name: "Aziza", config: { baseMonthlyCents: 100_000_000, workStartTime: "09:00", workEndTime: "18:00", workDays: [1, 2] } }],
      },
    },
    ready: () => screen.findByLabelText("Oylik maosh (so'm)"),
    edit: (field) => type(field, "5 000 000"),
    submit: () => click("Saqlash"),
    save: ({ userId, ...config }) => {
      server["/api/salary/configs"] = { members: [{ userId, name: "Aziza", config }] }
      return {}
    },
  },
  {
    name: "shtraflar",
    ui: <PenaltyRulesSettings />,
    data: { "/api/salary/penalty-rules": { rules: [penalty] } },
    ready: () => screen.findByLabelText(/Shtraf summasi/),
    edit: (field) => type(field, "2000"),
    submit: () => click("Saqlash"),
    save: () => ({ rule: penalty }),
  },
  {
    name: "modullar",
    ui: <ModulesLocalizationSettings canEdit />,
    data: { "/api/settings/workspace": { settings: workspaceSettings }, "/api/settings/automation": { error: "yo'q" } },
    ready: () => screen.findByLabelText(/mamlakat/i),
    edit: (field) => type(field, "UZ"),
    submit: () => fireEvent.click(screen.getAllByRole("button", { name: /saqlash/i }).find((button) => !(button as HTMLButtonElement).disabled)!),
    save: () => ({ settings: { ...workspaceSettings, country: "UZ" } }),
  },
  {
    name: "yangi voronka",
    ui: <PipelinesSettings />,
    data: { "/api/pipelines": { pipelines: [pipeline] }, "/api/org-structure": { flatUnits: [orgUnit] } },
    ready: () => screen.findByLabelText("Yangi voronka"),
    edit: (field) => type(field, "Ikkinchi"),
    submit: () => fireEvent.submit(screen.getByLabelText("Yangi voronka").closest("form")!),
    save: () => ({ pipeline: { ...pipeline, id: "p-2", name: "Ikkinchi" } }),
  },
  {
    name: "voronkani tahrirlash",
    ui: <PipelinesSettings />,
    data: { "/api/pipelines": { pipelines: [pipeline] }, "/api/org-structure": { flatUnits: [orgUnit] } },
    ready: async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Nomini o'zgartirish" }))
      return screen.findByLabelText("Voronka nomi")
    },
    edit: (field) => type(field, "Sotuv"),
    submit: () => click("Voronkani saqlash"),
    save: ({ name }) => {
      server["/api/pipelines"] = { pipelines: [{ ...pipeline, name }] }
      return {}
    },
  },
  {
    name: "avtomatlashtirish qoidasi",
    ui: <AutomationsSettings />,
    data: { "/api/pipelines": { pipelines: [pipeline] }, "/api/automations/rules": [], "/api/org-structure": { flatUnits: [] }, "/api/settings/workspace/members": { members: [] } },
    ready: async () => {
      await screen.findByText("Qoida yaratish")
      return screen.getAllByRole("checkbox")[0]
    },
    edit: (field) => fireEvent.click(field),
    submit: () => fireEvent.click(screen.getAllByRole("checkbox")[0]),
    save: () => ({}),
  },
  {
    name: "xodim taklifi",
    ui: <MembersSettings />,
    data: {
      "/api/settings/workspace/members": { members: [], currentUserRole: "admin", currentUserId: "u-1" },
      "/api/me/permissions": { permissions: { members: { view: true, create: true, edit: true, delete: true } }, role: "admin" },
      "/api/me": { user: { id: "u-1" }, membership: { role: "admin" } },
      "/api/roles": { roles: [{ id: "r-1", name: "Operator" }] },
      "/api/org-structure": { flatUnits: [orgUnit] },
    },
    ready: () => screen.findByPlaceholderText("foydalanuvchi@misol.uz"),
    edit: (field) => type(field, "yangi@test.uz"),
    submit: () => click(/Taklif qilish/),
    save: () => ({ invitation: { emailSent: true } }),
  },
  {
    name: "qo'shimcha maydon",
    ui: <CustomFieldsSettings canEdit />,
    data: { "/api/custom-fields/definitions": { definitions: [customField] }, "/api/service-types": { serviceTypes: [serviceType] } },
    ready: () => screen.findByDisplayValue("Pasport"),
    edit: (field) => type(field, "Pasport raqami"),
    submit: () => click("Saqlash", rowOf("Pasport raqami")),
    save: ({ label }) => {
      server["/api/custom-fields/definitions"] = { definitions: [{ ...customField, label }] }
      return {}
    },
  },
  {
    name: "yangi xizmat yo'nalishi",
    ui: <CustomFieldsSettings canEdit />,
    data: { "/api/custom-fields/definitions": { definitions: [] }, "/api/service-types": { serviceTypes: [serviceType] } },
    ready: () => screen.findByLabelText("Yangi yo'nalish nomi"),
    edit: (field) => type(field, "Viza"),
    submit: () => fireEvent.click(screen.getByLabelText("Yangi yo'nalish nomi").parentElement!.querySelector("button")!),
    save: () => ({ serviceType: { ...serviceType, id: "st-2", name: "Viza" } }),
  },
  {
    name: "lid manbasi",
    ui: <LeadSourcesSettings />,
    data: { "/api/lead-sources": { sources: [source] } },
    ready: () => screen.findByDisplayValue("Sayt"),
    edit: (field) => type(field, "Veb-sayt"),
    submit: () => click("Saqlash", rowOf("Veb-sayt")),
    save: ({ name }) => {
      server["/api/lead-sources"] = { sources: [{ ...source, name }] }
      return {}
    },
  },
  {
    name: "yangi lid manbasi",
    ui: <LeadSourcesSettings />,
    data: { "/api/lead-sources": { sources: [] } },
    ready: () => screen.findByLabelText("Nomi"),
    edit: (field) => type(field, "Reklama"),
    submit: () => click("Manba qo'shish"),
    save: () => ({}),
  },
  {
    name: "savdo skripti",
    ui: <SalesScriptsSettings />,
    data: { "/api/sales-scripts": { scripts: [script] } },
    ready: () => screen.findByDisplayValue("Skript"),
    edit: (field) => type(field, "Yangi nom"),
    submit: () => click("Saqlash"),
    save: ({ name }) => ({ script: { ...script, name } }),
  },
  {
    name: "yangi veb-forma",
    ui: <WebformsSettings />,
    data: { "/api/pipelines": { pipelines: [pipeline] }, "/api/webforms": { webforms: [], permissions: { canEdit: true } } },
    ready: () => screen.findByLabelText("Nomi"),
    edit: (field) => type(field, "Yangi forma"),
    submit: () => click(/Saqlash|Yaratish/),
    save: () => ({ webform: { id: "wf-2" } }),
  },
  {
    name: "veb-formani tahrirlash",
    ui: <WebformsSettings />,
    data: {
      "/api/pipelines": { pipelines: [pipeline] },
      "/api/webforms": { webforms: [webform], permissions: { canEdit: true } },
      "/api/webforms/wf-1": { webform },
    },
    ready: async () => {
      fireEvent.click(await screen.findByRole("button", { name: /Tahrirlash/ }))
      return screen.findByDisplayValue("Sayt formasi")
    },
    edit: (field) => type(field, "Boshqa nom"),
    submit: () => click(/Saqlash/),
    save: ({ name }) => {
      server["/api/webforms/wf-1"] = { webform: { ...webform, name } }
      return { webform: { id: "wf-1" } }
    },
  },
  {
    name: "tayyor javobni tahrirlash",
    ui: <SavedRepliesSettings />,
    data: { "/api/inbox-templates": { templates: [reply] } },
    ready: async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
      return screen.getByDisplayValue("Assalomu alaykum")
    },
    edit: (field) => type(field, "Salom!"),
    submit: () => click("Saqlash"),
    save: (body) => {
      server["/api/inbox-templates"] = { templates: [{ ...reply, ...body }] }
      return {}
    },
  },
  {
    name: "yangi webhook",
    ui: <WebhookSubscriptionsSettings />,
    data: { "/api/webhook-subscriptions": { webhookSubscriptions: [], availableEvents: ["*"] } },
    ready: async () => {
      await screen.findByLabelText("*")
      return document.getElementById("webhook-new-url")!
    },
    edit: (field) => type(field, webhook.url),
    submit: () => click(/yaratish/i),
    save: () => {
      server["/api/webhook-subscriptions"] = { webhookSubscriptions: [webhook], availableEvents: ["*"] }
      return { webhookSubscription: webhook }
    },
  },
  {
    name: "telegram raqami",
    ui: <TelegramSettings workspaceId="ws-1" />,
    data: { "/api/integrations/telegram/status": { account: null } },
    ready: () => screen.findByPlaceholderText("+998901234567"),
    edit: (field) => type(field, "+998901234567"),
    submit: () => click("Ulash"),
    save: () => ({ success: true, channelAccountId: "tg-1", requiresCode: true, step: "enter_code" }),
  },
]

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = input.split("?")[0]
      if (url === "/api/auth/csrf") return Response.json({ csrfToken: "t", token: "t" })
      if (init?.method && init.method !== "GET") {
        return Response.json(current.save(JSON.parse(String(init.body ?? "{}"))))
      }
      if (!(url in server)) throw new Error(`Kutilmagan so'rov: ${input}`)
      return Response.json(server[url])
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

let current: Section

it.each(sections)("$name: faqat saqlanmagan o'zgarish belgilanadi", async (section) => {
  current = section
  server = { ...section.data }
  const { unmount } = render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{section.ui}</SWRConfig>)
  const field = await section.ready()
  expect(hasUnsavedChanges()).toBe(false)

  section.edit(field)
  expect(hasUnsavedChanges()).toBe(true)

  section.submit()
  await waitFor(() => expect(hasUnsavedChanges()).toBe(false))

  unmount()
  expect(hasUnsavedChanges()).toBe(false)
})
