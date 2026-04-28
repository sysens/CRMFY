import { describe, expect, it } from "vitest"

import { shouldRunAutomationForDeal } from "@/lib/server/automations/conditions"
import { renderAutomationTemplate } from "@/lib/server/automations/templates"
import type { DealContext } from "@/lib/server/automations/types"

const deal: DealContext = {
  id: "deal-1",
  workspaceId: "workspace-1",
  pipelineId: "pipeline-1",
  stageId: "stage-1",
  contactId: "contact-1",
  ownerId: "user-1",
  tags: [],
}

describe("automation v1 conditions", () => {
  it("supports all/any matching against deal scope fields", () => {
    expect(
      shouldRunAutomationForDeal(
        {
          all: [{ field: "stageId", operator: "equals", value: "stage-1" }],
          any: [{ field: "ownerId", operator: "equals", value: "user-1" }],
        },
        deal
      )
    ).toBe(true)

    expect(
      shouldRunAutomationForDeal(
        {
          all: [{ field: "pipelineId", operator: "equals", value: "pipeline-2" }],
        },
        deal
      )
    ).toBe(false)
  })

  it("renders supported deal tokens for safe dry-run previews", () => {
    expect(renderAutomationTemplate("Bitim: {{deal.id}}, stage: {{ deal.stageId }}", deal)).toBe(
      "Bitim: deal-1, stage: stage-1"
    )
  })
})
