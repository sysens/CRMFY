import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"

import ReportBuilder, { buildReportCsv, formatReportCell, formatReportTableCell, labelStagesWithPipeline } from "@/components/settings/ReportBuilder"
import { ReportResultSummary } from "@/components/settings/ReportResultSummary"
import { api } from "@/lib/client/api"
import { formatCurrencyValue } from "@/lib/currency"

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  ME_SWR_KEY: "/api/me",
  useWorkspaceSettings: () => ({ isEnabled: () => true }),
}))
vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirmDialog: () => ({ confirmAsync: vi.fn(async () => true) }),
}))

const deal = { title: "Bitim", valueCents: 123_450, currency: "USD", contact: null }
const report = {
  id: "report-1",
  creatorId: "user-1",
  name: "Bitimlar hisoboti",
  description: null,
  type: "TABLE",
  config: { entity: "deals", columns: ["title", "valueCents", "contact.name"] },
  schedule: null,
  isPublic: false,
  lastRunAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
}

async function openResults(reportPermissions: Record<string, boolean>, total = 1) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/reports") return Response.json({ reports: [report] })
      if (url === "/api/me/permissions") return Response.json({ permissions: { reports: reportPermissions } })
      return Response.json({ serviceTypes: [], universities: [], pipelines: [] })
    })
  )
  vi.spyOn(api, "request").mockResolvedValue({ data: [deal], total, report } as never)

  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ReportBuilder />
    </SWRConfig>
  )
  fireEvent.click(await screen.findByRole("button", { name: "Ishga tushirish" }))
  await screen.findByText("Hisobot natijalari")
}

describe("report results", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("shows deal amounts in currency units, not cents", () => {
    expect(formatReportCell(deal, "valueCents")).toBe(formatCurrencyValue(1234.5, "USD"))
    expect(formatReportCell({ ...deal, currency: "UZS" }, "valueCents")).toBe(formatCurrencyValue(1234.5, "UZS"))
  })

  it("formats only real timestamps as dates, not names that contain a dash and a number", () => {
    expect(formatReportCell({ title: "Lid-12" }, "title")).toBe("Lid-12")
    expect(formatReportCell({ createdAt: "2026-01-02T03:04:05.000Z" }, "createdAt")).toBe("2026-01-02 03:04")
  })

  it("builds a CSV with labels, empty cells for missing values and formula protection", () => {
    const csv = buildReportCsv(
      [{ title: '=SUM(1) "x"', contact: null }],
      [{ field: "title", label: "Sarlavha" }, { field: "contact.name", label: "Kontakt" }]
    )
    expect(csv).toBe('"Sarlavha","Kontakt"\n"\'=SUM(1) ""x""",""')
  })

  it("downloads the results when Export is pressed", async () => {
    const createObjectURL = vi.fn((_blob: Blob) => "blob:csv")
    URL.createObjectURL = createObjectURL as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    await openResults({ view: true, export: true })
    fireEvent.click(await screen.findByRole("button", { name: "Eksport qilish" }))

    expect(click).toHaveBeenCalledTimes(1)
    expect(createObjectURL.mock.calls[0][0].size).toBeGreaterThan(0)
  })

  it("shows the real number of matching records and says when only the newest were loaded", async () => {
    await openResults({ view: true })
    expect(screen.getByText("1 ta yozuv topildi.")).toBeInTheDocument()
    cleanup()

    await openResults({ view: true }, 5000)
    expect(screen.getByText("5000 ta yozuv topildi, eng yangi 1 tasi olindi.")).toBeInTheDocument()
  })

  it("hides Export from roles without the reports export permission", async () => {
    await openResults({ view: true, export: false })
    expect(screen.queryByRole("button", { name: "Eksport qilish" })).not.toBeInTheDocument()
  })
})

describe("report cell formatting", () => {
  it("prints timestamps in the workspace time zone and deal statuses in Uzbek", () => {
    const row = { createdAt: "2026-12-29T19:30:00.000Z", status: "won" }
    expect(formatReportCell(row, "createdAt", "Asia/Tashkent")).toBe("2026-12-30 00:30")
    expect(formatReportCell(row, "status")).toBe("Yutilgan")
    expect(buildReportCsv([row], [{ field: "createdAt", label: "Yaratilgan" }], "Asia/Tashkent")).toContain(
      "2026-12-30 00:30"
    )
  })

  it("shows timestamps in the results table with the Uzbek month name", () => {
    const row = { createdAt: "2026-12-29T19:30:00.000Z", status: "won" }
    expect(formatReportTableCell(row, "createdAt", "Asia/Tashkent")).toBe("30-dek, 2026, 00:30")
    expect(formatReportTableCell(row, "status", "Asia/Tashkent")).toBe("Yutilgan")
  })
})

describe("report form and cards", () => {
  const fullAccess = { view: true, create: true, edit: true, delete: true }
  const filteredReport = {
    ...report,
    config: {
      ...report.config,
      filters: [
        { kind: "serviceType", serviceTypeId: "st-1" },
        { kind: "university", universityId: "uni-1" },
        { kind: "stage", stageId: "stage-gone" },
      ],
    },
  }

  function renderBuilder({
    reports = [report],
    permissions = fullAccess,
    entityPermissions = {},
    me = { user: { id: "user-1", isAdmin: false }, membership: { role: "custom" } },
    metadata = { serviceTypes: [], universities: [], pipelines: [] },
  }: {
    reports?: Array<typeof report>
    permissions?: Record<string, boolean>
    entityPermissions?: Record<string, { view: boolean }>
    me?: unknown
    metadata?: unknown
  } = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/reports") return Response.json({ reports })
        if (url === "/api/me/permissions") return Response.json({ permissions: { ...entityPermissions, reports: permissions } })
        if (url === "/api/me") return Response.json(me)
        return metadata ? Response.json(metadata) : new Response("{}", { status: 500 })
      })
    )
    const request = vi.spyOn(api, "request").mockResolvedValue({} as never)
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ReportBuilder />
      </SWRConfig>
    )
    return request
  }

  const nameInput = () => screen.getByLabelText<HTMLInputElement>("Hisobot nomi *")
  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 })
  const sentBody = (request: ReturnType<typeof renderBuilder>) =>
    JSON.parse(String((request.mock.calls[0]?.[1] as RequestInit).body))

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("starts every new report with an empty form and refuses to save without columns", async () => {
    const request = renderBuilder()
    fireEvent.click(await screen.findByRole("button", { name: "Yangi hisobot" }))
    fireEvent.change(nameInput(), { target: { value: "Qoralama" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    expect(request).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    fireEvent.click(await screen.findByRole("button", { name: "Yangi hisobot" }))
    expect(nameInput().value).toBe("")
    expect(nameInput().maxLength).toBe(100)
  })

  it("offers only the sources the user may see", async () => {
    const request = renderBuilder({ entityPermissions: { deals: { view: false }, contacts: { view: true } } })
    fireEvent.click(await screen.findByRole("button", { name: "Yangi hisobot" }))
    expect(screen.getByLabelText("Ma'lumot manbasi")).toHaveTextContent("Mijozlar")
    expect(request).not.toHaveBeenCalled()
    cleanup()

    renderBuilder({ entityPermissions: { deals: { view: false }, contacts: { view: false } } })
    expect(await screen.findByText(/mijozlarni ko'rish huquqi kerak/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Yangi hisobot" })).not.toBeInTheDocument()
  })

  it("keeps the university filter and sends the type when metadata could not be loaded", async () => {
    const request = renderBuilder({ reports: [filteredReport], metadata: null })
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(sentBody(request).type).toBe("TABLE")
    expect(sentBody(request).config.filters).toEqual(filteredReport.config.filters)
  })

  it("names a deleted stage and an inactive university instead of showing that nothing is filtered", async () => {
    renderBuilder({
      reports: [filteredReport],
      metadata: {
        serviceTypes: [{ id: "st-1", key: "university", name: "Universitet" }],
        universities: [],
        pipelines: [],
      },
    })
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    openTab("Filterlar")

    expect((await screen.findAllByText("O'chirilgan bosqich")).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Faol emas").length).toBeGreaterThan(0)
    expect(screen.queryByText("Barchasi")).not.toBeInTheDocument()
  })

  it("does not drop a stored university filter whose service type is unknown", async () => {
    const universityOnly = {
      ...report,
      config: { ...report.config, filters: [{ kind: "university", universityId: "uni-1" }] },
    }
    const request = renderBuilder({
      reports: [universityOnly],
      metadata: { serviceTypes: [], universities: [{ id: "uni-1", name: "TDTU" }], pipelines: [] },
    })
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    openTab("Filterlar")
    expect((await screen.findAllByText("TDTU")).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(sentBody(request).config.filters).toEqual(universityOnly.config.filters)
  })

  it("shows edit and delete only to the creator or an admin with the permission", async () => {
    const foreign = { ...report, creatorId: "user-2", isPublic: true }
    renderBuilder({ reports: [foreign] })
    expect(await screen.findByRole("button", { name: "Yangi hisobot" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Tahrirlash" })).not.toBeInTheDocument()
    cleanup()

    renderBuilder({ reports: [foreign], me: { user: { id: "user-1" }, membership: { role: "admin" } } })
    expect(await screen.findByRole("button", { name: "Tahrirlash" })).toBeInTheDocument()
    cleanup()

    renderBuilder({ permissions: { view: true } })
    await screen.findByText("Bitimlar hisoboti")
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/me/permissions", expect.anything()))
    expect(screen.queryByRole("button", { name: "Yangi hisobot" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "O'chirish" })).not.toBeInTheDocument()
  })
})

describe("chart and summary reports", () => {
  afterEach(cleanup)

  const rows = [
    { status: "won", valueCents: 100_00, currency: "USD", stage: { id: "s-1", name: "Yangi" } },
    { status: "open", valueCents: 50_00, currency: "USD", stage: { id: "s-1", name: "Yangi" } },
    { status: "open", valueCents: 700_00, currency: "UZS", stage: { id: "s-2", name: "Shartnoma" } },
  ]

  it("draws deals per stage for a chart report", () => {
    render(<ReportResultSummary type="CHART" entity="deals" rows={rows} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Yangi2", "Shartnoma1"])
  })

  it("keeps same-named stages of different pipelines apart", () => {
    const dealIn = (pipeline: string, stage: string) => ({
      stage: { id: `${pipeline}-${stage}`, name: stage, pipeline: { id: pipeline, name: pipeline } },
    })
    const deals = [dealIn("Savdo", "Muzokara"), dealIn("Savdo", "Muzokara"), dealIn("Sotuv", "Muzokara")]
    // Bitta voronkada nom o'zgarmaydi
    expect(formatReportCell(labelStagesWithPipeline(deals.slice(0, 2))[0], "stage.name")).toBe("Muzokara")

    render(<ReportResultSummary type="CHART" entity="deals" rows={labelStagesWithPipeline(deals)} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Savdo / Muzokara2", "Sotuv / Muzokara1"])
    cleanup()

    // Bitta voronkadagi ikki nomdosh bosqich ham alohida ustun
    const twins = [{ stage: { id: "s-1", name: "Aloqa" } }, { stage: { id: "s-2", name: "Aloqa" } }]
    render(<ReportResultSummary type="CHART" entity="deals" rows={twins} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })

  it("adds up a summary report per currency and status", () => {
    render(<ReportResultSummary type="SUMMARY" entity="deals" rows={rows} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("definition").map((item) => item.textContent)).toEqual([
      "3",
      formatCurrencyValue(150, "USD"),
      formatCurrencyValue(700, "UZS"),
    ])
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Ochiq2", "Yutilgan1"])
  })

  it("shows the full total and warns that sums cover only the loaded rows", () => {
    render(<ReportResultSummary type="SUMMARY" entity="deals" rows={rows} total={5000} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("definition")[0]).toHaveTextContent("5000")
    expect(
      screen.getByText("Umumiy qiymat va taqsimot faqat eng yangi 3 ta yozuv bo'yicha hisoblandi.")
    ).toBeInTheDocument()
  })

  it("groups contacts by the month they were created in", () => {
    const contacts = [{ createdAt: "2026-02-01T00:00:00.000Z" }, { createdAt: "2026-01-05T00:00:00.000Z" }]
    render(<ReportResultSummary type="CHART" entity="contacts" rows={contacts} formatCell={formatReportCell} />)
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["2026-011", "2026-021"])
  })
})
