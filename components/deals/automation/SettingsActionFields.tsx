"use client"

import { DEAL_STATUS_LABELS } from "@/lib/constants"
import type { ActionType } from "@/lib/types/automation"
import { MoneyField, SelectField, TextField, readString, type SetConfig } from "./advancedAutomationFieldUtils"
import { CHANGE_FIELDS } from "./automationLabels"
import { MemberField, OptionSelect, StageField } from "./automationPickers"
import type { AutomationConfigRecord } from "./types"

interface Props {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}

/** Robotlar katalogida yo‘q, faqat Sozlamalarda yaratiladigan amallar: qoida shu oynada ham ochiladi */
export function SettingsActionFields({ actionType, config, setActionConfig }: Props) {
  if (actionType === "add_tag" || actionType === "remove_tag") {
    return <TextField label="Teg" field="tag" config={config} setConfig={setActionConfig} placeholder="vip" />
  }

  if (actionType === "assign_user") {
    return <MemberField label="Xodim" field="userId" config={config} setConfig={setActionConfig} />
  }

  if (actionType === "complete_task") {
    return <TextField label="Vazifa ID" field="taskId" config={config} setConfig={setActionConfig} />
  }

  if (actionType === "change_field") {
    return (
      <>
        <SelectField
          label="Maydon"
          field="field"
          config={config}
          setConfig={(key, value) => {
            setActionConfig(key, value)
            setActionConfig("value", "")
          }}
          options={CHANGE_FIELDS}
        />
        <NewValueField config={config} setConfig={setActionConfig} />
      </>
    )
  }

  return null
}

function NewValueField({ config, setConfig }: { config: AutomationConfigRecord; setConfig: SetConfig }) {
  const props = { label: "Yangi qiymat", field: "value", config, setConfig }
  switch (readString(config, "field")) {
    case "ownerId":
      return <MemberField {...props} />
    case "stageId":
      return <StageField {...props} />
    case "valueCents":
      return <MoneyField {...props} />
    case "status":
      return (
        <OptionSelect
          failed={false}
          label={props.label}
          onChange={(value) => setConfig("value", value)}
          options={Object.entries(DEAL_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          placeholder="Holatni tanlang"
          value={readString(config, "value")}
        />
      )
    default:
      return <TextField {...props} />
  }
}
