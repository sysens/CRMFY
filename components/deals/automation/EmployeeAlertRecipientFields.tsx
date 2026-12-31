"use client"

import { useMemo } from "react"

import { SelectField, readString, type SetConfig } from "./advancedAutomationFieldUtils"
import { MultiMemberField, OptionSelect, useAutomationMembers, useAutomationOrgUnits } from "./automationPickers"
import type { AutomationConfigRecord } from "./types"

type Props = {
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}

export function EmployeeAlertRecipientFields({ config, setActionConfig }: Props) {
  const { members } = useAutomationMembers()
  const { orgUnits, failed: orgUnitsFailed } = useAutomationOrgUnits()

  const roleNames = useMemo(() => {
    const names = members.map((member) => member.customRole?.name).filter((name): name is string => Boolean(name))
    return [...new Set(names)].sort((a, b) => a.localeCompare(b))
  }, [members])
  const recipientType = readString(config, "recipientType") || "responsible"

  return (
    <>
      <SelectField
        label="Qabul qiluvchilar"
        field="recipientType"
        config={config}
        setConfig={setActionConfig}
        options={[
          ["responsible", "Mas’ul xodim"],
          ["responsible_manager", "Mas’ul xodim rahbari"],
          ["specific_users", "Tanlangan xodimlar"],
          ["role", "Rol bo‘yicha"],
          ["org_unit", "Bo‘lim bo‘yicha"],
          ["org_manager", "Bo‘lim rahbari"],
          ["workspace_admin", "Kompaniya administratorlari (ROP)"],
          ["original_lead_operator", "Lidni birinchi qabul qilgan operator"],
        ]}
      />

      {recipientType === "specific_users" ? (
        <MultiMemberField label="Xodimlar" field="recipientUserIds" config={config} setConfig={setActionConfig} />
      ) : null}

      {recipientType === "role" ? (
        <OptionSelect
          failed={roleNames.length === 0}
          fallbackPlaceholder="Rol nomi"
          label="Rol"
          onChange={(value) => setActionConfig("roleName", value)}
          options={roleNames.map((roleName) => ({ value: roleName, label: roleName }))}
          placeholder="Rol tanlang"
          value={readString(config, "roleName")}
        />
      ) : null}

      {recipientType === "org_unit" || recipientType === "org_manager" ? (
        <OptionSelect
          failed={orgUnitsFailed}
          label="Bo‘lim"
          onChange={(value) => setActionConfig("orgUnitId", value)}
          options={orgUnits.map((orgUnit) => ({ value: orgUnit.id, label: orgUnit.name }))}
          placeholder="Bo‘lim tanlang"
          value={readString(config, "orgUnitId")}
        />
      ) : null}
    </>
  )
}
