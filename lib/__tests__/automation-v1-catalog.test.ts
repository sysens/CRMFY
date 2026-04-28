import { describe, expect, it } from "vitest"

import { automationCatalogGroups, automationCatalogItems } from "@/lib/server/automations/catalog"
import { actionConfigSchemas, triggerConfigSchemas } from "@/lib/server/automations/schemas"
import type { JsonObject } from "@/lib/shared/json"

describe("automation v1 catalog", () => {
  it("exposes only implemented action and trigger contracts", () => {
    const groupKeys = new Set(automationCatalogGroups.map((group) => group.key))
    const itemIds = new Set<string>()

    for (const item of automationCatalogItems) {
      expect(itemIds.has(item.id)).toBe(false)
      itemIds.add(item.id)
      expect(groupKeys.has(item.groupKey)).toBe(true)
      expect(triggerConfigSchemas[item.triggerType]).toBeDefined()
      if (item.actionType) {
        expect(actionConfigSchemas[item.actionType]).toBeDefined()
      }
    }
  })

  it("validates stage-entry notification defaults after stage injection", () => {
    const item = automationCatalogItems.find((candidate) => candidate.id === "notify_owner_on_stage_entry")
    expect(item).toBeDefined()
    if (!item?.actionType) throw new Error("catalog item not found")

    const triggerConfig: JsonObject = { ...item.defaultTriggerConfig, stageId: "stage-1" }
    const parsedTrigger = triggerConfigSchemas[item.triggerType].safeParse(triggerConfig)
    const parsedAction = actionConfigSchemas[item.actionType].safeParse(item.defaultActionConfig ?? {})

    expect(parsedTrigger.success).toBe(true)
    expect(parsedAction.success).toBe(true)
  })
})
