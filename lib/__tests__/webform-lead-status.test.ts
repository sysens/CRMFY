import { describe, expect, it, vi } from "vitest"

import { StageType } from "@/lib/shared/prisma-enums"
import { deriveLeadStatusFromStage } from "@/lib/server/webforms/lead-status"

vi.mock("@/lib/server/db", () => ({
  prisma: {},
}))

describe("deriveLeadStatusFromStage", () => {
  it("custom pipeline stage id ni lead board status sifatida saqlaydi", () => {
    expect(
      deriveLeadStatusFromStage({
        id: "stage_call_center_new",
        name: "Yangi lid",
        stageType: StageType.normal,
      })
    ).toBe("stage_call_center_new")
  })

  it("workspace-scoped default lead stage id ni semantic statusga tushiradi", () => {
    expect(
      deriveLeadStatusFromStage({
        id: "__lead_stage__:ws_1:NEW",
        name: "Yangi lid",
        stageType: StageType.normal,
      })
    ).toBe("NEW")
  })

  it("yopuvchi stage typelarini legacy lead statuslariga moslaydi", () => {
    expect(
      deriveLeadStatusFromStage({
        id: "stage_won",
        name: "Bitimga o'tdi",
        stageType: StageType.won,
      })
    ).toBe("CONVERTED")

    expect(
      deriveLeadStatusFromStage({
        id: "stage_lost",
        name: "Keraksiz",
        stageType: StageType.lost,
      })
    ).toBe("JUNK")
  })
})
