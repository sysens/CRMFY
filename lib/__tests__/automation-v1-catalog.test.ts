import { describe, expect, it } from "vitest"

import { automationCatalogGroups, automationCatalogItems } from "@/lib/server/automations/catalog"
import { actionConfigSchemas, triggerConfigSchemas } from "@/lib/server/automations/schemas"
import { createAutomationRulePayloadSchema } from "@/lib/server/services/automation-rule/automation-rule.schemas"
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

  it("lets the rule API accept every catalog group", () => {
    for (const item of automationCatalogItems) {
      const result = createAutomationRulePayloadSchema.safeParse({
        groupKey: item.groupKey,
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "stage-1" },
      })
      expect(result.success, `${item.id} (${item.groupKey})`).toBe(true)
    }
  })

  it("does not offer robots that can never start or that have nowhere to deliver", () => {
    const withoutEmitter = [
      "incoming_email",
      "document_sender_signed",
      "document_all_signed",
      "order_delivery_delivered",
      "crm_form_submitted",
      "customer_meeting_recorded",
      "returning_customer",
      "invoice_payment_paid",
      "order_payment_paid",
      "payment_link_paid",
    ]
    const withoutScreen = [
      "process_auto_payment",
      "create_internal_chat",
      "add_internal_chat_members",
      "send_internal_chat_message",
    ]
    const offered = automationCatalogItems.flatMap((item) => [item.triggerType, item.actionType])

    expect([...withoutEmitter, ...withoutScreen].filter((type) => offered.some((value) => value === type))).toEqual([])
  })

  it("keeps defaults free of unknown placeholders, an assumed currency and a pause with nothing after it", () => {
    for (const item of automationCatalogItems) {
      expect(JSON.stringify(item.defaultActionConfig ?? {}), item.id).not.toMatch(/[^{]\{[A-Za-z]+\}[^}]|"currency"/)
      expect(item.actionType, item.id).not.toBe("wait_delay")
    }
  })

  it("has no empty group and puts no internal ID into a name the customer or an employee reads", () => {
    for (const group of automationCatalogGroups) {
      expect(automationCatalogItems.some((item) => item.groupKey === group.key), group.key).toBe(true)
    }
    for (const { id, defaultActionConfig = {} } of automationCatalogItems) {
      expect(`${defaultActionConfig.titleTemplate} ${defaultActionConfig.labelTemplate}`, id).not.toContain("{{deal.id}}")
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
