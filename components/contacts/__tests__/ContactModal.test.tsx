import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import { ContactModal } from "@/components/contacts/ContactModal"
import { api } from "@/lib/client/api"
import type { Contact, CustomFieldDefinition, CustomFieldValue } from "@/lib/types/contact"

const { modules, fetchWithCsrf, confirmAsync } = vi.hoisted(() => ({
  modules: { enabled: [] as string[] },
  fetchWithCsrf: vi.fn(),
  confirmAsync: vi.fn(),
}))

vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: (key: string) => modules.enabled.includes(key) }),
}))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))
vi.mock("@/components/shared/RandevuPdfUpload", () => ({
  RandevuPdfUpload: ({ onDataExtracted }: { onDataExtracted: (data: Record<string, string>) => void }) => (
    <button
      type="button"
      onClick={() => onDataExtracted({ registrationNumber: "1", documentNumber: "2", phone: "5321234567" })}
    >
      pdf
    </button>
  ),
}))

afterEach(() => {
  modules.enabled = []
})

const numberField = { id: "num", label: "Yosh", type: "number", required: false } as CustomFieldDefinition
const requiredField = { id: "req", label: "Pasport", type: "text", required: true } as CustomFieldDefinition

function numberValue(value: number) {
  return {
    fieldId: "num",
    valueString: null,
    valueNumber: value,
    valueBool: null,
    valueDate: null,
    valueJson: null,
  } as unknown as CustomFieldValue
}

const contact: Contact = {
  id: "contact-1",
  workspaceId: "ws-1",
  ownerId: "left-user",
  serviceTypeId: null,
  universityId: null,
  facultyId: null,
  programId: null,
  name: "Ali Valiyev",
  phone: "+998901234567",
  email: "old@test.com",
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  identities: [],
  owner: { id: "left-user", name: "Olim", email: "olim@test.com" },
  leadSource: null,
  customFields: [],
}

function setup() {
  const onSaved = vi.fn()
  render(<ContactModal contact={contact} customFields={[]} onClose={vi.fn()} onSaved={onSaved} />)
  return { onSaved, submit: () => fireEvent.click(screen.getByRole("button", { name: "Yangilash" })) }
}

describe("ContactModal edit", () => {
  const update = vi.spyOn(api.contacts, "update")

  beforeEach(() => {
    update.mockReset().mockResolvedValue({} as never)
    confirmAsync.mockReset()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(url.includes("/members") ? { members: [{ user: { id: "user-1", name: "Test", email: "t@test.com" } }] } : {})
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("sends null for a cleared email and leaves the untouched phone out", async () => {
    const { onSaved, submit } = setup()
    fireEvent.change(screen.getByDisplayValue("old@test.com"), { target: { value: "" } })
    submit()

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const payload = update.mock.calls[0][1]
    expect(payload).toEqual({ email: null })
  })

  it("asks before closing only when something was changed", async () => {
    const onClose = vi.fn()
    modules.enabled = ["education"]
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      Response.json(url.startsWith("/api/service-types") ? { serviceTypes: [{ id: "st-2", key: "general", name: "Umumiy" }] } : {})
    ))
    render(<ContactModal contact={contact} customFields={[]} onClose={onClose} onSaved={vi.fn()} />)
    // Yo'nalishsiz mijozga "general" o'zi qo'yiladi: bu tahrir emas
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Xizmat yo'nalishi" })).toHaveTextContent("Umumiy"))
    fireEvent.click(screen.getByRole("button", { name: "Yopish" }))
    expect(confirmAsync).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByDisplayValue("Ali"), { target: { value: "Vali" } })
    confirmAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
  })

  it("shows an error instead of silently keeping an emptied name", async () => {
    const { onSaved, submit } = setup()
    fireEvent.change(screen.getByDisplayValue("Ali"), { target: { value: "" } })
    fireEvent.change(screen.getByDisplayValue("Valiyev"), { target: { value: "" } })
    submit()

    // Xato aylanadigan qismdan tashqarida turadi: pastga aylantirilganda ham ko'rinadi
    expect((await screen.findByText("Ism bo'sh bo'lishi mumkin emas")).closest(".overflow-y-auto")).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("shows the current owner who is no longer a member", async () => {
    setup()
    expect(await screen.findAllByText("Olim (sobiq xodim)")).not.toHaveLength(0)
  })

  it("does not offer to drop the owner when the employee list is not available", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Forbidden" }, { status: 403 })))
    setup()

    expect(await screen.findAllByText("Olim")).not.toHaveLength(0)
    expect(screen.queryByText("Biriktirilmagan")).not.toBeInTheDocument()
  })

  it("keeps an inactive lead source visible", async () => {
    render(
      <ContactModal
        contact={{ ...contact, leadSource: { id: "src-1", name: "Eski manba", slug: "eski" } }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    expect(await screen.findAllByText("Eski manba")).not.toHaveLength(0)
  })

  it("does not block on a required field that was already empty and never sends it", async () => {
    const onSaved = vi.fn()
    render(
      <ContactModal
        contact={{ ...contact, customFields: [numberValue(5)] }}
        customFields={[numberField, requiredField]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    )
    const required = screen.getByLabelText("Pasport")
    fireEvent.change(required, { target: { value: "AA" } })
    fireEvent.change(required, { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toEqual({})
  })

  it("shows a stored 0 and sends an empty value when the number is cleared", async () => {
    const onSaved = vi.fn()
    render(
      <ContactModal
        contact={{ ...contact, customFields: [numberValue(0)] }}
        customFields={[numberField]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    )
    fireEvent.change(screen.getByDisplayValue("0"), { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toMatchObject({ customFields: [{ fieldId: "num", value: "" }] })
  })

  it("shows the saved university and program after they were made inactive", async () => {
    modules.enabled = ["education"]
    const university = { id: "u-1", key: "university", name: "Universitet" }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).startsWith("/api/service-types")) return Response.json({ serviceTypes: [{ ...university, id: "st-1" }] })
        if (String(url).startsWith("/api/universities/")) {
          return Response.json({ university: { id: "u-1", name: "Eski universitet", faculties: [], programs: [] } })
        }
        return Response.json({ universities: [] })
      })
    )
    render(
      <ContactModal
        contact={{
          ...contact,
          serviceTypeId: "st-1",
          universityId: "u-1",
          university: { id: "u-1", name: "Eski universitet" },
          programId: "p-1",
          program: { id: "p-1", name: "Eski dastur", degree: "Magistr" },
        }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )

    expect(await screen.findByRole("combobox", { name: "Universitet" })).toHaveTextContent("Eski universitet")
    expect(screen.getByRole("combobox", { name: "Dastur" })).toHaveTextContent("Eski dastur")
  })

  it("shows and keeps the saved service type after its module was switched off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(String(url).startsWith("/api/service-types") ? { serviceTypes: [{ id: "st-2", key: "general", name: "Umumiy" }] } : {})
      )
    )
    render(
      <ContactModal
        contact={{ ...contact, serviceTypeId: "st-1", serviceType: { id: "st-1", key: "visa", name: "Viza" } }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    await waitFor(() => expect(document.querySelector('option[value="st-2"]')).not.toBeNull())
    expect(screen.getByRole("combobox", { name: "Xizmat yo'nalishi" })).toHaveTextContent("Viza")
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0][1]).toEqual({})
  })

  it("keeps the saved faculty and program, fills the missing degree and clears them with the service type", async () => {
    modules.enabled = ["education"]
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/service-types")) {
        return Response.json({ serviceTypes: [{ id: "st-1", key: "university", name: "O'qish" }, { id: "st-2", key: "general", name: "Umumiy" }] })
      }
      if (url.startsWith("/api/universities/")) {
        return Response.json({
          university: {
            id: "u-1",
            name: "TDTU",
            faculties: [{ id: "f-1", name: "Mexanika" }],
            programs: [{ id: "p-1", name: "Avtomobil", facultyId: "f-1", degree: "Magistr" }],
          },
        })
      }
      return Response.json({ universities: [{ id: "u-1", name: "TDTU" }] })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <ContactModal
        contact={{ ...contact, serviceTypeId: "st-1", universityId: "u-1", facultyId: "f-1", programId: "p-1" }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Daraja" })).toHaveTextContent("Magistr"))
    expect(screen.getByRole("combobox", { name: "Fakultet" })).toHaveTextContent("Mexanika")
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0][1]).toEqual({})
    expect(fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/universities"))).toHaveLength(2)

    await waitFor(() => expect(screen.getByRole("button", { name: "Yangilash" })).toBeEnabled())
    // Radix Select forma ichida yashirin <select> chizadi
    for (const value of ["st-2", "st-1"]) {
      fireEvent.change(document.querySelector(`option[value="${value}"]`)!.closest("select")!, { target: { value } })
    }
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(update.mock.calls[1][1]).toEqual({ universityId: null, facultyId: null, programId: null })
  })

  it("ignores the faculties of a university that is no longer chosen when they arrive late", async () => {
    modules.enabled = ["education"]
    let answer = () => {}
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/service-types")) {
        return Response.json({ serviceTypes: [{ id: "st-1", key: "university", name: "O'qish" }, { id: "st-2", key: "general", name: "Umumiy" }] })
      }
      if (url.startsWith("/api/universities/u-1")) {
        await new Promise<void>((resolve) => (answer = resolve))
        return Response.json({ university: { id: "u-1", name: "TDTU", faculties: [{ id: "f-1", name: "Mexanika" }], programs: [] } })
      }
      if (url.startsWith("/api/universities/")) return new Promise<Response>(() => {})
      return Response.json({ universities: [{ id: "u-1", name: "TDTU" }, { id: "u-2", name: "SamDU" }] })
    }))
    render(
      <ContactModal
        contact={{ ...contact, serviceTypeId: "st-1", universityId: "u-1" }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )
    const pick = async (value: string) => {
      const option = await waitFor(() => document.querySelector(`option[value="${value}"]`) ?? Promise.reject(new Error(value)))
      fireEvent.change(option.closest("select")!, { target: { value } })
    }
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/api/universities/u-1"), expect.anything()))
    await pick("st-2")
    await act(async () => answer())
    await pick("st-1")
    await pick("u-2")
    expect(document.querySelector('option[value="f-1"]')).toBeNull()
  })

  it("keeps the saved university when service types fail to load", async () => {
    modules.enabled = ["education"]
    const fetchMock = vi.fn(async (_url: string) => Response.json({ error: "x" }, { status: 500 }))
    vi.stubGlobal("fetch", fetchMock)
    const onSaved = vi.fn()
    render(
      <ContactModal
        contact={{
          ...contact,
          serviceTypeId: "st-1",
          serviceType: { id: "st-1", key: "university", name: "Universitet" },
          universityId: "u-1",
          programId: "p-1",
        }}
        customFields={[]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    )
    expect(await screen.findByText(/Xizmat yo'nalishlari yuklanmadi/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toEqual({})
    // Custom fieldlar "general" emas, kontaktning saqlangan turi bo'yicha so'raladi — aks holda server ularni rad etadi
    const definitionUrls = fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("definitions"))
    expect(definitionUrls.length).toBeGreaterThan(0)
    expect(definitionUrls.every((url) => url.includes("serviceTypeKey=university"))).toBe(true)
  })
})

describe("ContactModal create", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    fetchWithCsrf.mockReset()
  })

  function setupCreate() {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})))
    const onSaved = vi.fn()
    render(<ContactModal contact={null} customFields={[]} onClose={vi.fn()} onSaved={onSaved} />)
    return { onSaved, submit: () => fireEvent.click(screen.getByRole("button", { name: "Yaratish" })) }
  }

  it("asks for a name, phone or email before sending", async () => {
    const { submit } = setupCreate()
    submit()

    expect(await screen.findByRole("alert")).toHaveTextContent("Ism, telefon yoki email kiriting")
    expect(fetchWithCsrf).not.toHaveBeenCalled()
  })

  it("links to the existing contact inside the form", async () => {
    fetchWithCsrf.mockResolvedValue(
      Response.json({ error: "Mijoz mavjud", code: "CONTACT_EXISTS", existingId: "c-9" }, { status: 409 })
    )
    const { onSaved, submit } = setupCreate()
    fireEvent.change(screen.getByLabelText("Ism"), { target: { value: "Ali" } })
    submit()

    expect(await screen.findByRole("link", { name: "Mavjud mijozni ochish" })).toHaveAttribute("href", "/contacts/c-9")
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("adds the Turkish code to a local number read from the randevu PDF", async () => {
    modules.enabled = ["tr_residence"]
    setupCreate()
    fireEvent.click(screen.getByRole("button", { name: "pdf" }))

    expect(await screen.findByDisplayValue("+905321234567")).toBeInTheDocument()
  })

  it("saves the numbers read from the randevu PDF with the contact", async () => {
    modules.enabled = ["tr_residence"]
    fetchWithCsrf.mockResolvedValue(Response.json({ contact: {} }))
    const { onSaved, submit } = setupCreate()
    fireEvent.click(screen.getByRole("button", { name: "pdf" }))
    await screen.findByDisplayValue("+905321234567")
    submit()

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(JSON.parse(fetchWithCsrf.mock.calls[0][1].body)).toMatchObject({
      randevuRegistrationNumber: "1",
      randevuDocumentNumber: "2",
      randevuPhone: "5321234567",
    })
  })
})
