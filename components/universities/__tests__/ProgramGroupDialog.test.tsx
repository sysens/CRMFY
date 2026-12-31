import { useState } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import { ProgramGroupDialog } from "@/components/universities/ProgramGroupDialog"
import { createEmptyProgramGroup } from "@/components/universities/program-group-utils"
import type { ProgramDegreeOption, ProgramGroupDraft } from "@/components/universities/types"

const DEGREES: ProgramDegreeOption[] = [
  { id: "d-1", name: "Bakalavr", order: 0 },
  { id: "d-2", name: "Magistr", order: 1 },
]
const draft: ProgramGroupDraft = {
  ...createEmptyProgramGroup("Magistr"),
  id: "p-1",
  name: "Huquq",
  currency: "TRY",
}

function openDialog(initialValue: ProgramGroupDraft | null = draft) {
  const onOpenChange = vi.fn()
  const onSubmit = vi.fn(async (_value: ProgramGroupDraft) => true)
  const onRename = vi.fn()
  const onCreate = vi.fn()

  function Harness() {
    const [degrees, setDegrees] = useState(DEGREES)
    return (
      <ProgramGroupDialog
        open
        title="Dastur"
        description="Dastur maydonlari"
        submitLabel="Yangilash"
        degreeOptions={degrees}
        facultyOptions={[]}
        initialValue={initialValue}
        onCreateProgramDegree={async (name) => {
          onCreate(name)
          const created = { id: "d-3", name, order: 2 }
          setDegrees((current) => [...current, created])
          return created
        }}
        onUpdateProgramDegree={async (id, name) => {
          onRename(id, name)
          setDegrees((current) => current.map((degree) => (degree.id === id ? { ...degree, name } : degree)))
          return { id, name, order: 0 }
        }}
        onDeleteProgramDegree={async (id) => {
          setDegrees((current) => current.filter((degree) => degree.id !== id))
          return true
        }}
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
      />
    )
  }

  render(<Harness />)
  return { onCreate, onOpenChange, onRename, onSubmit }
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
const openDegrees = () => fireEvent.click(screen.getByRole("combobox", { name: "Darajalar" }))

describe("ProgramGroupDialog", () => {
  beforeAll(() => {
    // cmdk belgilangan qatorni ko'rinadigan qiladi, jsdom'da bu funksiya yo'q
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(cleanup)

  it("closes after an existing program is saved", async () => {
    const { onOpenChange, onSubmit } = openDialog()

    submit()

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ id: "p-1", degrees: ["Magistr"], durationYears: 4 })
  })

  it("shows the lira of a stored program in the currency select", () => {
    openDialog()

    expect(screen.getAllByRole("combobox").some((select) => select.textContent === "TRY")).toBe(true)
  })

  it("names the degree and language pickers by their labels", () => {
    openDialog()

    expect(screen.getByRole("combobox", { name: "Darajalar" })).toHaveTextContent("1 ta daraja tanlandi")
    expect(screen.getByRole("combobox", { name: "Til" })).toBeInTheDocument()
  })

  it("asks for a valid duration instead of changing what was typed", async () => {
    const { onSubmit } = openDialog()

    fireEvent.change(screen.getByDisplayValue("4"), { target: { value: "15" } })
    submit()

    expect(await screen.findByRole("alert")).toHaveTextContent("0.5 dan 10 yilgacha")
    expect(screen.getByDisplayValue("15")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it.each(["5.50.25", "5000.50"])("asks again for the fee %s instead of dropping or rounding it", async (typed) => {
    const { onSubmit } = openDialog({ ...draft, tuitionFee: 5000 })

    fireEvent.change(screen.getByDisplayValue("5000"), { target: { value: typed } })
    submit()

    expect(await screen.findByRole("alert")).toHaveTextContent("To'lovni butun son bilan kiriting")
    expect(screen.getByDisplayValue(typed)).toBeInvalid()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("lists languages in Uzbek, finds them by either name and stores the English one", async () => {
    const { onSubmit } = openDialog()
    const picker = screen.getByRole("combobox", { name: "Til" })
    expect(picker).toHaveTextContent("Turkcha")

    fireEvent.click(picker)
    fireEvent.change(await screen.findByPlaceholderText("Til qidiring yoki yangi til yozing..."), {
      target: { value: "inglizcha" },
    })
    expect(screen.queryByText(/ni qo'shish/)).not.toBeInTheDocument()
    fireEvent.click(await screen.findByText("Inglizcha"))
    fireEvent.click(screen.getByText("Yangilash"))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].language).toBe("English, Turkish")
  })

  it("renames a degree with Enter and keeps the rest of the form", async () => {
    const { onRename, onSubmit } = openDialog({ ...draft, degrees: ["Bakalavr"] })
    fireEvent.change(screen.getByDisplayValue("Huquq"), { target: { value: "Xalqaro huquq" } })

    openDegrees()
    fireEvent.click(await screen.findByRole("button", { name: "Bakalavr: nomini o'zgartirish" }))
    const input = screen.getByPlaceholderText("Daraja nomi")
    fireEvent.change(input, { target: { value: "Bakalavriat" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(screen.queryByPlaceholderText("Daraja nomi")).not.toBeInTheDocument())
    expect(onRename.mock.calls).toEqual([["d-1", "Bakalavriat"]])

    fireEvent.click(screen.getByText("Yangilash"))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: "Xalqaro huquq", degrees: ["Bakalavriat"] })
  })

  it("creates a degree once when Enter is pressed twice", async () => {
    const { onCreate } = openDialog()

    openDegrees()
    fireEvent.click(await screen.findByRole("button", { name: "Yangi +" }))
    const input = screen.getByPlaceholderText("Yangi daraja nomi")
    fireEvent.change(input, { target: { value: "Doktorantura" } })
    fireEvent.keyDown(input, { key: "Enter" })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(screen.getByText("2 ta daraja tanlandi")).toBeInTheDocument())
    expect(onCreate.mock.calls).toEqual([["Doktorantura"]])
  })

  it("does not put a deleted degree back", async () => {
    const { onSubmit } = openDialog({ ...draft, degrees: ["Bakalavr"] })

    openDegrees()
    fireEvent.click(await screen.findByRole("button", { name: "Bakalavr: o'chirish" }))
    await waitFor(() => expect(screen.queryByText("Bakalavr")).not.toBeInTheDocument())
    fireEvent.click(screen.getByText("Yangilash"))

    expect(await screen.findByText("Kamida bitta darajani tanlang")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
