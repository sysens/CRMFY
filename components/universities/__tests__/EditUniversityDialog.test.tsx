import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { Program, ProgramGroupDraft, University } from "@/components/universities/types"

const programDialog = vi.hoisted(() => ({ props: null as unknown }))

vi.mock("@/components/universities/ProgramGroupDialog", () => ({
  ProgramGroupDialog: (props: unknown) => {
    programDialog.props = props
    return null
  },
}))

import { EditUniversityDialog } from "@/components/universities/EditUniversityDialog"

const dialogProps = () =>
  programDialog.props as {
    initialValue: ProgramGroupDraft
    onSubmit: (value: ProgramGroupDraft) => Promise<boolean>
  }

function program(id: string, degree: string): Program {
  return {
    id,
    facultyId: null,
    name: "Huquq",
    degree,
    language: "Turkish",
    hasDiplomaThesis: false,
    durationYears: 4,
    tuitionFee: null,
    currency: "USD",
    description: null,
    requirements: null,
    isActive: true,
  }
}

function university(firstDegree: string): University {
  return {
    id: "u-1",
    name: "Ankara",
    country: "Turkey",
    city: "Ankara",
    website: null,
    logoUrl: null,
    brochurePdfUrl: null,
    brochurePdfFileName: null,
    brochurePdfSizeBytes: null,
    description: null,
    isActive: true,
    faculties: [],
    programs: [program("p-1", firstDegree), program("p-2", "Magistr")],
    customFields: [],
  }
}

describe("EditUniversityDialog", () => {
  afterEach(cleanup)

  it("keeps editing the same program when a degree rename reorders its rows", async () => {
    const onUpdateProgramGroup = vi.fn(async () => true)
    const onCreateProgramGroup = vi.fn(async () => true)
    const element = (firstDegree: string) => (
      <EditUniversityDialog
        university={university(firstDegree)}
        canEdit
        canDelete
        degreeOptions={[]}
        customFieldDefinitions={[]}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn(async () => true)}
        onAddFaculty={vi.fn(async () => true)}
        onUpdateFaculty={vi.fn(async () => true)}
        onDeleteFaculty={vi.fn(async () => true)}
        onCreateProgramGroup={onCreateProgramGroup}
        onUpdateProgramGroup={onUpdateProgramGroup}
        onDeleteProgramGroup={vi.fn(async () => true)}
      />
    )
    const { rerender } = render(element("Bakalavr"))
    fireEvent.click(document.querySelector("svg.lucide-pencil")?.closest("button") as HTMLButtonElement)
    expect(dialogProps().initialValue.id).toBe("p-1")

    rerender(element("Professional"))
    await dialogProps().onSubmit(dialogProps().initialValue)

    expect(onCreateProgramGroup).not.toHaveBeenCalled()
    expect(onUpdateProgramGroup).toHaveBeenCalledWith(
      "u-1",
      "p-2",
      expect.objectContaining({ degrees: ["Magistr", "Professional"], sourceProgramIds: ["p-2", "p-1"] })
    )
  })

  it("says that a faculty or the university cannot be renamed to nothing", async () => {
    const onUpdateFaculty = vi.fn(async () => true)
    const onSubmit = vi.fn(async () => true)
    render(
      <EditUniversityDialog
        university={{ ...university("Bakalavr"), faculties: [{ id: "f-1", name: "Tibbiyot" }] }}
        canEdit
        canDelete
        degreeOptions={[]}
        customFieldDefinitions={[]}
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
        onAddFaculty={vi.fn(async () => true)}
        onUpdateFaculty={onUpdateFaculty}
        onDeleteFaculty={vi.fn(async () => true)}
        onCreateProgramGroup={vi.fn(async () => true)}
        onUpdateProgramGroup={vi.fn(async () => true)}
        onDeleteProgramGroup={vi.fn(async () => true)}
      />
    )
    fireEvent.change(screen.getByDisplayValue("Tibbiyot"), { target: { value: "  " } })
    // Birinchi "Saqlash" fakultet qatorida, oxirgisi oyna pastida
    fireEvent.click(screen.getAllByRole("button", { name: "Saqlash" })[0])

    expect((await screen.findByRole("alert")).textContent).toBe("Fakultet nomini kiriting")
    expect(onUpdateFaculty).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("Nomi"), { target: { value: "" } })
    fireEvent.click(screen.getAllByRole("button", { name: "Saqlash" }).at(-1)!)

    expect((await screen.findByRole("alert")).textContent).toBe("Universitet nomini kiriting")
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
