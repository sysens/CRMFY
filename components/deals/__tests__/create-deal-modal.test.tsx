import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  create: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ settings: { defaultCurrency: "USD" }, isEnabled: () => false }),
}))
vi.mock("@/lib/client/entity-preferences", () => ({
  fetchServiceTypes: vi.fn(async () => []),
  fetchUniversitiesForPreference: vi.fn(async () => []),
  fetchUniversityDetails: vi.fn(async () => null),
}))

import { api, ApiError } from "@/lib/client/api"
import { fetchServiceTypes, fetchUniversityDetails } from "@/lib/client/entity-preferences"
import { VALIDATION_TITLE_REQUIRED } from "../constants"
import { CreateDealModal } from "../CreateDealModal"
import { useCreateDealForm } from "../hooks/useCreateDealForm"

function renderModal(canAssignOwner = true) {
  render(
    <CreateDealModal
      pipelineId="p-1"
      stages={[{ id: "s-1", name: "Yangi" }]}
      canAssignOwner={canAssignOwner}
      onClose={vi.fn()}
      onCreated={vi.fn()}
    />
  )
}

async function submitWithError(error: unknown) {
  mocks.create.mockRejectedValue(error)
  renderModal()
  const [title] = screen.getAllByRole("textbox")
  fireEvent.change(title, { target: { value: "Yangi bitim" } })
  fireEvent.submit(title.closest("form") as HTMLFormElement)
  await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
}

describe("CreateDealModal", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(api.deals, "create").mockImplementation(mocks.create)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("server aytgan sababni ko'rsatadi", async () => {
    const reason = "Tanlangan xodimning roli bitimlar bilan ishlashga ruxsat bermaydi"
    await submitWithError(new ApiError(reason, 400))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(reason))
  })

  it("inglizcha sababni tarjima qiladi", async () => {
    await submitWithError(new ApiError("Owner not in workspace", 400))
    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("Tanlangan mas'ul endi xodimlar ro'yxatida yo'q.")
    )
  })

  it("403 sababini bitta xabar bilan ko'rsatadi", async () => {
    const reason = "Sizda bu amalni bajarish huquqi yo'q."
    await submitWithError(new ApiError(reason, 403))
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Yaratish" }) as HTMLButtonElement).disabled).toBe(false)
    )
    expect(mocks.toast.error.mock.calls).toEqual([[reason]])
  })

  it("deals:edit_all bo'lmasa mas'ul tanlatmaydi", () => {
    renderModal(false)
    expect(screen.getByText("Bitim sizga biriktiriladi.")).toBeTruthy()
    expect(screen.queryByPlaceholderText(/joriy foydalanuvchi/)).toBeNull()
  })

  it("fayl yuklanib bo'lmaguncha bitim yaratmaydi", async () => {
    let finishUpload = (_file: { url: string }) => {}
    vi.mocked(fetchServiceTypes).mockResolvedValueOnce([{ id: "st-1", key: "general", name: "Umumiy" }])
    vi.spyOn(api, "request").mockImplementation((async (url: string) => {
      if (url === "/api/upload") return new Promise((resolve) => (finishUpload = resolve))
      return { definitions: [{ id: "f-1", label: "Shartnoma", type: "file" }] }
    }) as never)
    renderModal()
    await screen.findByText("Shartnoma")
    const [title] = screen.getAllByRole("textbox")
    fireEvent.change(title, { target: { value: "Yangi bitim" } })
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Yaratish" })

    fireEvent.change(screen.getByLabelText(/Fayl yuklash/), {
      target: { files: [new File(["pdf"], "a.pdf", { type: "application/pdf" })] },
    })
    await waitFor(() => expect(submit.disabled).toBe(true))
    fireEvent.submit(title.closest("form") as HTMLFormElement)
    expect(mocks.create).not.toHaveBeenCalled()

    finishUpload({ url: "/uploads/a.pdf" })
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.submit(title.closest("form") as HTMLFormElement)
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    expect(mocks.create.mock.calls[0][0].customFields).toEqual([
      { fieldId: "f-1", value: { url: "/uploads/a.pdf", text: "a.pdf" } },
    ])
  })

  it("vergulli kasrni to'g'ri summaga aylantiradi", async () => {
    mocks.create.mockResolvedValue({ deal: { id: "d-1" } })
    renderModal()
    const [title] = screen.getAllByRole("textbox")
    fireEvent.change(title, { target: { value: "Yangi bitim" } })
    const value = screen.getByRole<HTMLInputElement>("textbox", { name: /qiymat/i })
    expect(value.inputMode).toBe("decimal")
    fireEvent.change(value, { target: { value: "1000,50" } })
    fireEvent.submit(title.closest("form") as HTMLFormElement)
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    expect(mocks.create.mock.calls[0][0].valueCents).toBe(100050)
  })

  it("tanlangan mijozni bog'laydi, bazada yo'q ismdan esa yangi mijoz yaratadi", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ contacts: [{ id: "c-1", name: "Olim Karimov" }] })))
    mocks.create.mockResolvedValue({ deal: { id: "d-1" } })
    renderModal()
    const [title] = screen.getAllByRole("textbox")
    fireEvent.change(title, { target: { value: "Yangi bitim" } })
    const contact = screen.getByLabelText<HTMLInputElement>(/mijoz/i)
    const submit = () => fireEvent.submit(title.closest("form") as HTMLFormElement)

    fireEvent.focus(contact)
    fireEvent.change(contact, { target: { value: " Olim " } })
    expect(screen.getByText(/Yangi mijoz yaratiladi/)).toBeTruthy()
    submit()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ contactName: "Olim" })
    expect(mocks.create.mock.calls[0][0].contactId).toBeUndefined()

    fireEvent.click(await screen.findByRole("button", { name: "Olim Karimov" }))
    expect(screen.getByText("Bazadagi mijoz tanlandi.")).toBeTruthy()
    submit()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(mocks.create.mock.calls[1][0]).toMatchObject({ contactId: "c-1" })
    expect(mocks.create.mock.calls[1][0].contactName).toBeUndefined()
    vi.unstubAllGlobals()
  })

  it("faqat bo'sh joydan iborat nomni rad etadi", async () => {
    renderModal()
    const [title] = screen.getAllByRole("textbox")
    fireEvent.change(title, { target: { value: "   " } })
    fireEvent.submit(title.closest("form") as HTMLFormElement)
    await waitFor(() => expect(mocks.toast.error.mock.calls).toEqual([[VALIDATION_TITLE_REQUIRED]]))
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe("useCreateDealForm", () => {
  beforeEach(() => vi.clearAllMocks())

  it("kech kelgan workspace valyutasini foydalanuvchi tanlamaguncha qo'llaydi", async () => {
    const { result, rerender } = renderHook((props: { defaultCurrency?: string }) => useCreateDealForm(props), {
      initialProps: {},
    })
    await waitFor(() => expect(fetchServiceTypes).toHaveBeenCalled())
    rerender({ defaultCurrency: "UZS" })
    expect(result.current.currency).toBe("UZS")

    act(() => result.current.setCurrency("EUR"))
    rerender({ defaultCurrency: "USD" })
    expect(result.current.currency).toBe("EUR")
  })

  it("universitet tez almashtirilsa oldingisining kechikkan javobini qo'llamaydi", async () => {
    vi.spyOn(api, "request").mockResolvedValue({ definitions: [] } as never)
    vi.mocked(fetchServiceTypes).mockResolvedValueOnce([{ id: "st-1", key: "university", name: "Universitet" }])
    const pending: Record<string, () => void> = {}
    vi.mocked(fetchUniversityDetails).mockImplementation(
      (id) =>
        new Promise((resolve) => {
          pending[id] = () => resolve({ id, name: id, faculties: [{ id: `fac-${id}`, name: id }], programs: [] })
        })
    )
    const { result } = renderHook(() => useCreateDealForm({ educationEnabled: true }))
    await waitFor(() => expect(result.current.isUniversityServiceType).toBe(true))

    act(() => result.current.setUniversityId("A"))
    act(() => result.current.setUniversityId("B"))
    await act(async () => pending.B())
    await act(async () => pending.A())
    expect(result.current.faculties.map((faculty) => faculty.id)).toEqual(["fac-B"])
  })

  it("daraja, universitet yoki yo'nalish almashsa unga bog'liq tanlovni tozalaydi", async () => {
    vi.spyOn(api, "request").mockResolvedValue({ definitions: [] } as never)
    vi.mocked(fetchServiceTypes).mockResolvedValueOnce([
      { id: "st-1", key: "university", name: "Universitet" },
      { id: "st-2", key: "general", name: "Umumiy" },
    ])
    vi.mocked(fetchUniversityDetails).mockResolvedValue(null)
    const { result } = renderHook(() => useCreateDealForm({ educationEnabled: true }))
    await waitFor(() => expect(result.current.serviceTypes).toHaveLength(2))
    const chosen = () => [
      result.current.universityId,
      result.current.facultyId,
      result.current.programDegree,
      result.current.programId,
    ]

    act(() => result.current.setServiceTypeId("st-1"))
    act(() => result.current.setUniversityId("A"))
    act(() => result.current.setFacultyId("f"))
    act(() => result.current.setProgramId("p"))
    act(() => result.current.setProgramDegree("bachelor"))
    expect(chosen()).toEqual(["A", "f", "bachelor", ""])

    act(() => result.current.setProgramId("p"))
    act(() => result.current.setUniversityId("B"))
    expect(chosen()).toEqual(["B", "", "", ""])

    act(() => result.current.setServiceTypeId("st-2"))
    expect(chosen()).toEqual(["", "", "", ""])
  })

  it("xizmat yo'nalishlari yuklanmasa xabar beradi", async () => {
    vi.mocked(fetchServiceTypes).mockRejectedValueOnce(new Error("network"))
    renderHook(() => useCreateDealForm())
    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("Xizmat yo'nalishlarini yuklashda xatolik"))
    )
  })

  it("maydonlar ro'yxati vaqtida kelmasa xabar beradi, oyna yopilganda esa jim turadi", async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(fetchServiceTypes).mockResolvedValue([{ id: "st-1", key: "general", name: "Umumiy" }])
      vi.spyOn(api, "request").mockImplementation(
        (_url, init) =>
          new Promise<never>((_resolve, reject) => {
            // Brauzerda DOMException — Error vorisi, jsdom'da esa unday emas
            init?.signal?.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: (init.signal?.reason as DOMException).name }))
            )
          })
      )

      const closed = renderHook(() => useCreateDealForm())
      await act(async () => {})
      closed.unmount()
      await act(async () => {})
      expect(mocks.toast.error).not.toHaveBeenCalled()

      renderHook(() => useCreateDealForm())
      await act(async () => {})
      await act(async () => void vi.advanceTimersByTime(15_000))
      expect(mocks.toast.error).toHaveBeenCalledWith("Maxsus maydonlarni yuklashda xatolik")
    } finally {
      vi.useRealTimers()
    }
  })
})
