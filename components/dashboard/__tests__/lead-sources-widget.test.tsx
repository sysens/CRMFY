import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { LeadSourcesWidget } from "../widgets/LeadSourcesWidget"

describe("LeadSourcesWidget", () => {
  afterEach(cleanup)

  it("lists sources under their own names with the real counts", () => {
    render(
      <LeadSourcesWidget
        data={[
          { name: "Tavsiya", value: 1, fill: "#111" },
          { name: "Telegram", value: 3, fill: "#222" },
          { name: "Google", value: 0, fill: "#333" },
        ]}
      />
    )

    expect(screen.getByText("Tavsiya")).toBeInTheDocument()
    expect(screen.getByText("3")).toBeInTheDocument()
    expect(screen.queryByText("Sayt formasi")).not.toBeInTheDocument()
    expect(screen.queryByText("Google")).not.toBeInTheDocument()
  })
})
