import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ fetchWithCsrf: vi.fn(), toastError: vi.fn() }))

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }))

import { CustomFieldsSection } from "../components/CustomFieldsSection"
import { useCustomFields } from "../hooks/useCustomFields"
import { useDealData } from "../hooks/useDealData"
import { useDealEdit } from "../hooks/useDealEdit"
import { useFileUpload } from "../hooks/useFileUpload"
import { api, ApiError } from "@/lib/client/api"
import { ERROR_TIMEOUT, ERROR_UPLOAD_FILE, FETCH_TIMEOUT_MS } from "../constants"
import type { CustomFieldDefinition, CustomFieldValue, Deal } from "../types"

const fields: CustomFieldDefinition[] = [
  { id: "agree", label: "Rozilik", type: "boolean" },
  { id: "date", label: "Sana", type: "date" },
  { id: "tags", label: "Teglar", type: "multi_select", optionsJson: ["A", "B"] },
  { id: "city", label: "Shahar", type: "text" },
  { id: "note", label: "Izoh", type: "text" },
  { id: "budget", label: "Byudjet", type: "number" },
]

const textValue = (fieldId: string, valueString: string): CustomFieldValue => ({
  id: `value-${fieldId}`,
  fieldId,
  valueString,
  valueNumber: null,
  valueBool: null,
  valueDate: null,
  valueJson: null,
})

const makeDeal = (overrides: Partial<Deal> = {}): Deal => ({
  id: "deal-1",
  title: "Bitim",
  pipelineId: "p1",
  stageId: "s1",
  valueCents: 150000,
  currency: "UZS",
  createdAt: "2026-01-01T00:00:00.000Z",
  status: "open",
  value: 1500,
  date: "",
  customFields: [],
  version: 1,
  ...overrides,
})

const onRefetch = vi.fn(async () => {})

function CustomFieldsHarness({ deal }: { deal: Deal }) {
  const custom = useCustomFields({ deal, onRefetch })
  return (
    <CustomFieldsSection
      customFields={fields}
      customFieldValues={custom.customFieldValues}
      savingFields={custom.savingFields}
      onValueChange={custom.changeCustomFieldValue}
      onSave={custom.saveCustomFieldValue}
    />
  )
}

const sentBodies = () =>
  mocks.fetchWithCsrf.mock.calls.map(([, init]) => JSON.parse((init as { body: string }).body) as Record<string, unknown>)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchWithCsrf.mockImplementation(async () => Response.json({ success: true }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("deal custom fields", () => {
  it("yangi tanlangan qiymatni yuboradi (oldingi renderdagi qiymatni emas)", async () => {
    render(<CustomFieldsHarness deal={makeDeal()} />)

    fireEvent.click(screen.getByRole("checkbox", { name: "Rozilik" }))
    fireEvent.click(screen.getByRole("button", { name: "A tanlanmagan" }))
    fireEvent.change(screen.getByLabelText("Sana"), { target: { value: "2026-05-05" } })
    fireEvent.blur(screen.getByLabelText("Sana"))

    await waitFor(() => expect(onRefetch).toHaveBeenCalledTimes(3))
    expect(sentBodies()).toEqual([
      expect.objectContaining({ fieldId: "agree", entityId: "deal-1", valueBool: true }),
      expect.objectContaining({ fieldId: "tags", valueJson: ["A"] }),
      expect.objectContaining({ fieldId: "date", valueDate: "2026-05-05" }),
    ])
  })

  it("o'zgarmagan maydondan chiqilganda so'rov yubormaydi", () => {
    render(<CustomFieldsHarness deal={makeDeal()} />)
    fireEvent.blur(screen.getByLabelText("Shahar"))
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()
  })

  it("oyna yopilganda saqlanmagan matnni yuboradi va ketayotgan so'rovni bekor qilmaydi", () => {
    const { unmount } = render(<CustomFieldsHarness deal={makeDeal()} />)
    fireEvent.change(screen.getByLabelText("Shahar"), { target: { value: "Buxoro" } })
    fireEvent.blur(screen.getByLabelText("Shahar"))
    fireEvent.change(screen.getByLabelText("Izoh"), { target: { value: "Shoshilinch" } })
    unmount()

    expect(sentBodies().map((body) => body.valueString)).toEqual(["Buxoro", "Shoshilinch"])
    for (const [, init] of mocks.fetchWithCsrf.mock.calls) {
      expect((init as RequestInit).signal?.aborted).toBe(false)
    }
  })

  it("raqam bo'lmagan matn yopilganda saqlangan raqamni o'chirmaydi, tozalangan maydon esa o'chiradi", () => {
    const deal = makeDeal({ customFields: [{ ...textValue("budget", ""), valueString: null, valueNumber: 5000 }] })
    const typeBudget = (value: string) => {
      const { unmount } = render(<CustomFieldsHarness deal={deal} />)
      fireEvent.change(screen.getByLabelText("Byudjet"), { target: { value } })
      unmount()
    }

    // Matn boricha ketadi: vergul yo'qolmaydi, raqam bo'lmaganini esa server rad etadi
    typeBudget("12,5")
    typeBudget("5000-6000")
    typeBudget("")
    expect(sentBodies().map((body) => body.valueString)).toEqual(["12,5", "5000-6000", null])
  })

  it("bitim qayta yuklanganda boshqa maydondagi saqlanmagan matn o'chmaydi", async () => {
    const { rerender } = render(<CustomFieldsHarness deal={makeDeal()} />)
    fireEvent.change(screen.getByLabelText("Shahar"), { target: { value: "Buxoro" } })
    fireEvent.blur(screen.getByLabelText("Shahar"))
    fireEvent.change(screen.getByLabelText("Izoh"), { target: { value: "yozilmoqda" } })
    await waitFor(() => expect(onRefetch).toHaveBeenCalledOnce())

    rerender(<CustomFieldsHarness deal={makeDeal({ customFields: [textValue("city", "Buxoro")] })} />)
    expect(screen.getByLabelText<HTMLInputElement>("Shahar").value).toBe("Buxoro")
    expect(screen.getByLabelText<HTMLInputElement>("Izoh").value).toBe("yozilmoqda")
  })

  it("saqlangan qiymat o'rniga keyingi server qiymati chiqadi, saqlanmagani boshqa bitimga o'tmaydi", async () => {
    const { rerender } = render(<CustomFieldsHarness deal={makeDeal()} />)
    const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
    fireEvent.change(screen.getByLabelText("Shahar"), { target: { value: "Buxoro" } })
    fireEvent.blur(screen.getByLabelText("Shahar"))
    await waitFor(() => expect(onRefetch).toHaveBeenCalledOnce())
    expect(value("Shahar")).toBe("Buxoro")
    rerender(<CustomFieldsHarness deal={makeDeal({ customFields: [textValue("city", "Xiva")] })} />)
    expect(value("Shahar")).toBe("Xiva")

    fireEvent.change(screen.getByLabelText("Izoh"), { target: { value: "yozilmoqda" } })
    rerender(<CustomFieldsHarness deal={makeDeal({ id: "deal-2" })} />)
    expect([value("Shahar"), value("Izoh")]).toEqual(["", ""])
    expect(sentBodies()[1]).toMatchObject({ entityId: "deal-1", fieldId: "note", valueString: "yozilmoqda" })
  })

  it("server rad etgan qiymat sababini ko'rsatadi va yopilganda qayta yubormaydi", async () => {
    mocks.fetchWithCsrf.mockImplementation(async () =>
      Response.json({ error: "\"Shahar\" maydoni majburiy" }, { status: 400 })
    )
    const { unmount } = render(<CustomFieldsHarness deal={makeDeal({ customFields: [textValue("city", "Buxoro")] })} />)
    fireEvent.change(screen.getByLabelText("Shahar"), { target: { value: "" } })
    fireEvent.blur(screen.getByLabelText("Shahar"))

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("\"Shahar\" maydoni majburiy"))
    expect(screen.getByLabelText<HTMLInputElement>("Shahar").value).toBe("Buxoro")
    unmount()
    expect(mocks.fetchWithCsrf).toHaveBeenCalledOnce()
  })

  it("huquq bo'lmasa sababini o'zbekcha ko'rsatadi va saqlangan qiymatni qaytaradi", async () => {
    mocks.fetchWithCsrf.mockImplementation(async () =>
      Response.json({ error: "No permission to edit this deal" }, { status: 403 })
    )
    render(<CustomFieldsHarness deal={makeDeal({ customFields: [textValue("city", "Buxoro")] })} />)
    fireEvent.change(screen.getByLabelText("Shahar"), { target: { value: "Xiva" } })
    fireEvent.blur(screen.getByLabelText("Shahar"))

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Sizda bitimni tahrirlash huquqi yo'q."))
    expect(screen.getByLabelText<HTMLInputElement>("Shahar").value).toBe("Buxoro")
  })
})

describe("deal edit form", () => {
  const renderEdit = (deal: Deal) =>
    renderHook((props: { deal: Deal }) => useDealEdit({ deal: props.deal, onRefetch }), { initialProps: { deal } })

  it("minglik ajratgichli summani to'liq saqlaydi, noaniq qiymatni rad etadi", async () => {
    const { result } = renderEdit(makeDeal())
    act(() => result.current.setIsEditing(true))
    act(() => result.current.setEditForm((prev) => ({ ...prev, value: "1500abc" })))
    await act(() => result.current.handleSave())
    act(() => result.current.setEditForm((prev) => ({ ...prev, value: "" })))
    await act(() => result.current.handleSave())
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

    act(() => result.current.setEditForm((prev) => ({ ...prev, value: "1 500 000" })))
    await act(() => result.current.handleSave())
    expect(sentBodies()[0]).toMatchObject({ valueCents: 150000000 })
    expect(sentBodies()[0]).not.toHaveProperty("currency")
  })

  it("o'zgartirilgan valyutani saqlaydi", async () => {
    const { result } = renderEdit(makeDeal())
    act(() => result.current.setIsEditing(true))
    act(() => result.current.setEditForm((prev) => ({ ...prev, currency: "USD" })))
    await act(() => result.current.handleSave())
    expect(sentBodies()[0]).toMatchObject({ currency: "USD" })
  })

  it("tahrirlash paytida qayta yuklash faqat tegilmagan maydonlarni yangilaydi", () => {
    const { result, rerender } = renderEdit(makeDeal())
    act(() => result.current.setIsEditing(true))
    act(() => result.current.setEditForm((prev) => ({ ...prev, title: "Yangi nom" })))

    rerender({ deal: makeDeal({ version: 2, stageId: "s2" }) })
    expect(result.current.editForm).toEqual({ title: "Yangi nom", value: "1500", currency: "UZS", stageId: "s2" })

    act(() => result.current.setIsEditing(false))
    expect(result.current.editForm).toEqual({ title: "Bitim", value: "1500", currency: "UZS", stageId: "s2" })
  })

  it.each([
    [400, "\"Pasport\" maydoni majburiy", "\"Pasport\" maydoni majburiy"],
    [403, "Forbidden: No edit access", "Sizda bitimni tahrirlash huquqi yo'q."],
    [500, "Internal server error", "Bitimni yangilashda xatolik"],
  ])("%i javobida foydalanuvchiga tushunarli sababni ko'rsatadi", async (status, error, shown) => {
    mocks.fetchWithCsrf.mockImplementation(async () => Response.json({ error }, { status }))
    const { result } = renderEdit(makeDeal())
    act(() => result.current.setIsEditing(true))
    await act(() => result.current.handleSave())
    expect(mocks.toastError.mock.calls).toEqual([[shown]])
    expect(result.current.isEditing).toBe(true)
  })

  it("vaqt tugab bekor qilingan saqlash haqida xabar beradi", async () => {
    vi.useFakeTimers()
    try {
      mocks.fetchWithCsrf.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
          })
      )
      const { result } = renderEdit(makeDeal())
      await act(async () => {
        const saved = result.current.handleSave()
        await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS)
        await saved
      })
      expect(mocks.toastError.mock.calls).toEqual([[ERROR_TIMEOUT]])
      expect(result.current.saving).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

it("vaqt tugab bekor qilingan fayl yuklash haqida xabar beradi", async () => {
  vi.useFakeTimers()
  const request = vi.spyOn(api, "request").mockImplementation(
    (_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      })
  )
  try {
    const { result } = renderHook(() => useFileUpload())
    await act(async () => {
      const uploaded = result.current.uploadFile(new File(["pdf"], "a.pdf", { type: "application/pdf" }))
      await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS)
      expect(await uploaded).toBeNull()
    })
    expect(mocks.toastError.mock.calls).toEqual([[ERROR_TIMEOUT]])
    expect(result.current.uploading).toBe(false)
  } finally {
    request.mockRestore()
    vi.useRealTimers()
  }
})

it("server faylni rad etsa sababini ko'rsatadi, ichki xatoni esa ko'rsatmaydi", async () => {
  const request = vi.spyOn(api, "request")
  try {
    const { result } = renderHook(() => useFileUpload())
    const upload = () => act(async () => void (await result.current.uploadFile(new File(["x"], "a.pdf", { type: "application/pdf" }))))
    mocks.toastError.mockClear()
    request.mockRejectedValueOnce(new ApiError("Fayl formati noto'g'ri", 400))
    await upload()
    request.mockRejectedValueOnce(new ApiError("Internal server error", 500))
    await upload()
    expect(mocks.toastError.mock.calls).toEqual([["Fayl formati noto'g'ri"], [ERROR_UPLOAD_FILE]])
  } finally {
    request.mockRestore()
  }
})

describe("useDealData", () => {
  it("ustma-ust so'ralgan yuklashlardan oxirgisining natijasini ko'rsatadi", async () => {
    const pendingDeals: Array<(deal: Deal) => void> = []
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.startsWith("/api/deals/")
          ? new Promise<Response>((resolve) => {
              pendingDeals.push((deal) => resolve(Response.json({ deal })))
            })
          : Promise.resolve(Response.json({}))
      )
    )
    const { result } = renderHook(() => useDealData({ dealId: "deal-1" }))
    act(() => void result.current.fetchDeal())
    expect(pendingDeals).toHaveLength(2)

    await act(async () => {
      pendingDeals[1](makeDeal({ title: "Yangi" }))
      pendingDeals[0](makeDeal({ title: "Eski" }))
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.deal?.title).toBe("Yangi")
  })
})
