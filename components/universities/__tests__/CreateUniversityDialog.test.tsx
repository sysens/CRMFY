import { useState } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import type { CreateUniversityPayload, ProgramDegreeOption, ProgramGroupDraft } from "@/components/universities/types"

const programDialog = vi.hoisted(() => ({ props: null as unknown }))

vi.mock("@/components/universities/ProgramGroupDialog", () => ({
  ProgramGroupDialog: (props: unknown) => {
    programDialog.props = props
    return null
  },
}))

import { ConfirmProvider } from "@/components/ui/confirm-dialog"
import { CreateUniversityDialog } from "@/components/universities/CreateUniversityDialog"
import { createEmptyProgramGroup } from "@/components/universities/program-group-utils"

type ProgramDialogProps = {
  facultyOptions: Array<{ value: string; label: string }>
  onUpdateProgramDegree: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree: (id: string) => Promise<boolean>
  onSubmit: (value: ProgramGroupDraft) => Promise<boolean>
}
const dialogProps = () => programDialog.props as ProgramDialogProps

function openDialog() {
  const onSubmit = vi.fn(async (_payload: CreateUniversityPayload) => true)

  function Harness() {
    const [open, setOpen] = useState(true)
    const [degrees, setDegrees] = useState<ProgramDegreeOption[]>([
      { id: "d-1", name: "Bakalavr", order: 0 },
      { id: "d-2", name: "Magistr", order: 1 },
    ])
    return (
      <CreateUniversityDialog
        open={open}
        canCreate
        degreeOptions={degrees}
        customFieldDefinitions={[]}
        onUpdateProgramDegree={async (id, name) => {
          setDegrees((current) => current.map((degree) => (degree.id === id ? { ...degree, name } : degree)))
          return { id, name, order: 0 }
        }}
        onDeleteProgramDegree={async (id) => {
          setDegrees((current) => current.filter((degree) => degree.id !== id))
          return true
        }}
        onOpenChange={setOpen}
        onSubmit={onSubmit}
      />
    )
  }

  render(<Harness />, { wrapper: ConfirmProvider })
  return onSubmit
}

/** "Law" fakultetli bitta dastur qo'shib qo'yadi */
async function addLawProgram() {
  fireEvent.change(screen.getByLabelText("Nomi"), { target: { value: "Ankara" } })
  fireEvent.change(screen.getByPlaceholderText("Fakultet 1 nomi"), { target: { value: "Law" } })
  await dialogProps().onSubmit({
    ...createEmptyProgramGroup("Bakalavr"),
    name: "Huquqshunoslik",
    facultyValue: dialogProps().facultyOptions[0].value,
    facultyLabel: "Law",
  })
  await screen.findByText("Huquqshunoslik")
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

describe("CreateUniversityDialog", () => {
  afterEach(cleanup)

  it("follows a renamed faculty and degree in programs that were already added", async () => {
    const onSubmit = openDialog()
    await addLawProgram()

    fireEvent.change(screen.getByPlaceholderText("Fakultet 1 nomi"), { target: { value: "Huquq" } })
    await dialogProps().onUpdateProgramDegree("d-1", "Bakalavriat")
    await screen.findByText("Bakalavriat")
    save()

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.faculties).toEqual([{ name: "Huquq" }])
    expect(payload.programs).toHaveLength(1)
    expect(payload.programs[0]).toMatchObject({ facultyName: "Huquq", degree: "Bakalavriat" })
  })

  it("does not bring back a removed faculty or a deleted degree", async () => {
    const onSubmit = openDialog()
    await addLawProgram()

    fireEvent.click(screen.getByRole("button", { name: "Fakultet 1: o'chirish" }))
    expect(screen.getByText("Bog'lanmagan")).toBeInTheDocument()

    await dialogProps().onDeleteProgramDegree("d-1")
    await waitFor(() => expect(screen.queryByText("Bakalavr")).not.toBeInTheDocument())
    save()

    expect(await screen.findByText('"Huquqshunoslik" dasturi uchun daraja tanlang')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("shows its own message when the name is empty", async () => {
    const onSubmit = openDialog()
    save()

    expect(await screen.findByRole("alert")).toHaveTextContent("Universitet nomini kiriting")
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("closes an untouched form without a question", async () => {
    openDialog()

    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })

  it("asks before it closes a filled form, and forgets the draft only then", async () => {
    openDialog()
    await addLawProgram()

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(await screen.findByRole("button", { name: "Qolish" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    expect(screen.getByLabelText("Nomi")).toHaveValue("Ankara")

    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    fireEvent.click(await screen.findByRole("button", { name: "Yopish" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Universitet qo'shish" }))

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByLabelText("Nomi")).toHaveValue("")
    expect(within(dialog).queryByText("Huquqshunoslik")).not.toBeInTheDocument()
  })
})
