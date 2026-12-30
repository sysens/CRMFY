import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import { StudentDetailModal } from "@/components/universities/StudentDetailModal"
import { StudentsTable } from "@/components/universities/StudentsTable"
import type { ApplicationTableRow } from "@/components/universities/table-types"
import { getApplicationWorkflowStageDefinition } from "@/lib/shared/application-workflow"

const application: ApplicationTableRow = {
  id: "app-1",
  contactId: "c-1",
  contact: { id: "c-1", name: "Ali Valiyev", email: null, phone: null },
  university: { id: "u-1", name: "Ankara", city: "Ankara" },
  program: { id: "p-1", name: "Tibbiyot", degree: "Bakalavr" },
  status: "DOCUMENTS_COLLECTING",
  deal: null,
}

describe("application status of university students", () => {
  afterEach(cleanup)

  it.each([
    ["list", <StudentsTable key="list" applications={[application]} onStudentClick={vi.fn()} />],
    ["detail window", <StudentDetailModal key="detail" application={application} open onOpenChange={vi.fn()} />],
  ])("shows the stage name in the %s", (_name, element) => {
    render(element)

    expect(
      screen.getByText(getApplicationWorkflowStageDefinition("DOCUMENTS_COLLECTING").name)
    ).toBeInTheDocument()
    expect(screen.queryByText("DOCUMENTS_COLLECTING")).not.toBeInTheDocument()
  })
})
