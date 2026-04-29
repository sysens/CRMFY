"use client"

import { useEffect, useMemo, useState } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import type { AutomationConfigRecord, AutomationConfigValue } from "./types"

type MemberOption = {
  userId: string
  user: { id: string; name: string | null; email: string }
  customRole: { id: string; name: string } | null
}

type OrgUnitOption = {
  id: string
  name: string
  type: string
  parentId: string | null
}

type MembersResponse = { members?: MemberOption[] }
type OrgStructureResponse = { nodes?: OrgUnitOption[]; orgUnits?: OrgUnitOption[]; tree?: OrgUnitOption[] }

type Props = {
  config: AutomationConfigRecord
  setActionConfig: (key: string, value: AutomationConfigValue) => void
}

function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

function readStringArray(config: AutomationConfigRecord, key: string): string[] {
  const value = config[key]
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}

function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function EmployeeAlertRecipientFields({ config, setActionConfig }: Props) {
  const [members, setMembers] = useState<MemberOption[]>([])
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([])

  useEffect(() => {
    let isMounted = true

    async function loadOptions() {
      const [membersResponse, orgStructureResponse] = await Promise.allSettled([
        fetch("/api/settings/workspace/members", { cache: "no-store" }),
        fetch("/api/org-structure", { cache: "no-store" }),
      ])
      if (!isMounted) return

      if (membersResponse.status === "fulfilled" && membersResponse.value.ok) {
        const body = (await membersResponse.value.json()) as MembersResponse
        setMembers(body.members ?? [])
      }
      if (orgStructureResponse.status === "fulfilled" && orgStructureResponse.value.ok) {
        const body = (await orgStructureResponse.value.json()) as OrgStructureResponse
        setOrgUnits(body.nodes ?? body.orgUnits ?? body.tree ?? [])
      }
    }

    void loadOptions()
    return () => {
      isMounted = false
    }
  }, [])

  const roleNames = useMemo(() => {
    const names = members.map((member) => member.customRole?.name).filter((name): name is string => Boolean(name))
    return [...new Set(names)].sort((a, b) => a.localeCompare(b))
  }, [members])
  const recipientType = readString(config, "recipientType") || "responsible"

  return (
    <>
      <div className="space-y-2">
        <Label>Qabul qiluvchilar</Label>
        <Select value={recipientType} onValueChange={(value) => setActionConfig("recipientType", value)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="responsible">Mas’ul xodim</SelectItem>
            <SelectItem value="responsible_manager">Mas’ul xodim rahbari</SelectItem>
            <SelectItem value="specific_users">Tanlangan xodimlar</SelectItem>
            <SelectItem value="role">Rol bo‘yicha</SelectItem>
            <SelectItem value="org_unit">Bo‘lim bo‘yicha</SelectItem>
            <SelectItem value="org_manager">Bo‘lim rahbari</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {recipientType === "specific_users" ? (
        <div className="space-y-2">
          <Label>Xodimlar</Label>
          {members.length > 0 ? (
            <Select
              value={readStringArray(config, "recipientUserIds")[0] ?? ""}
              onValueChange={(value) => setActionConfig("recipientUserIds", [value])}
            >
              <SelectTrigger>
                <SelectValue placeholder="Xodim tanlang" />
              </SelectTrigger>
              <SelectContent>
                {members.map((member) => (
                  <SelectItem key={member.userId} value={member.userId}>
                    {member.user.name || member.user.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              value={readStringArray(config, "recipientUserIds").join(", ")}
              onChange={(event) => setActionConfig("recipientUserIds", parseCommaSeparatedList(event.target.value))}
              placeholder="userId, userId"
            />
          )}
        </div>
      ) : null}

      {recipientType === "role" ? (
        <div className="space-y-2">
          <Label>Rol</Label>
          {roleNames.length > 0 ? (
            <Select value={readString(config, "roleName")} onValueChange={(value) => setActionConfig("roleName", value)}>
              <SelectTrigger>
                <SelectValue placeholder="Rol tanlang" />
              </SelectTrigger>
              <SelectContent>
                {roleNames.map((roleName) => (
                  <SelectItem key={roleName} value={roleName}>
                    {roleName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input value={readString(config, "roleName")} onChange={(event) => setActionConfig("roleName", event.target.value)} />
          )}
        </div>
      ) : null}

      {recipientType === "org_unit" || recipientType === "org_manager" ? (
        <div className="space-y-2">
          <Label>Bo‘lim</Label>
          {orgUnits.length > 0 ? (
            <Select value={readString(config, "orgUnitId")} onValueChange={(value) => setActionConfig("orgUnitId", value)}>
              <SelectTrigger>
                <SelectValue placeholder="Bo‘lim tanlang" />
              </SelectTrigger>
              <SelectContent>
                {orgUnits.map((orgUnit) => (
                  <SelectItem key={orgUnit.id} value={orgUnit.id}>
                    {orgUnit.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input value={readString(config, "orgUnitId")} onChange={(event) => setActionConfig("orgUnitId", event.target.value)} />
          )}
        </div>
      ) : null}
    </>
  )
}
