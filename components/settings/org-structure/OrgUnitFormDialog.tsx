'use client'

import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { EditableOrgUnitType, OrgStructureMember, OrgUnitData, OrgUnitFormValues } from "./types"

interface OrgUnitFormDialogProps {
  open: boolean
  title: string
  values: OrgUnitFormValues
  members: OrgStructureMember[]
  flatUnits: OrgUnitData[]
  editingType?: OrgUnitData["type"] | null
  fixedType?: EditableOrgUnitType
  onOpenChange: (open: boolean) => void
  onChange: (values: OrgUnitFormValues) => void
  onSubmit: () => void
  submitting: boolean
}

export function OrgUnitFormDialog({
  open,
  title,
  values,
  members,
  flatUnits,
  editingType,
  fixedType,
  onOpenChange,
  onChange,
  onSubmit,
  submitting,
}: OrgUnitFormDialogProps) {
  const effectiveType = editingType ?? fixedType ?? values.type
  const branchOptions = flatUnits.filter((unit) => unit.type === "BRANCH")
  const parentOptions = effectiveType === "BRANCH"
    ? []
    : flatUnits.filter((unit) => unit.id !== values.parentId && unit.type !== "POSITION")
  const showTypeSelect = !editingType && !fixedType
  const showBranchSelector = effectiveType === "DEPARTMENT" && branchOptions.length > 0
  const showParentSelector = showTypeSelect && effectiveType !== "BRANCH"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div className="grid gap-4 py-2 sm:grid-cols-2">
          {showTypeSelect ? (
            <div className="space-y-2">
              <Label htmlFor="org-unit-type">Tuzilma turi</Label>
              <Select
                value={values.type}
                onValueChange={(type: EditableOrgUnitType) => onChange({ ...values, type })}
              >
                <SelectTrigger id="org-unit-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BRANCH">Filial</SelectItem>
                  <SelectItem value="DEPARTMENT">Bo'lim</SelectItem>
                  <SelectItem value="TEAM">Jamoa</SelectItem>
                  <SelectItem value="POSITION">Lavozim</SelectItem>
                  <SelectItem value="CUSTOM">Boshqa tuzilma</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="org-unit-name">Nomi</Label>
            <Input
              id="org-unit-name"
              value={values.name}
              onChange={(event) => onChange({ ...values, name: event.target.value })}
              placeholder="Nom kiriting"
            />
          </div>

          {showBranchSelector ? (
            <div className="space-y-2">
              <Label htmlFor="org-unit-branch">Filial (ixtiyoriy)</Label>
              <Select
                value={values.branchId ?? "__none__"}
                onValueChange={(branchId) =>
                  onChange({ ...values, branchId: branchId === "__none__" ? null : branchId })
                }
              >
                <SelectTrigger id="org-unit-branch">
                  <SelectValue placeholder="Filialni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Filialsiz bo'lim</SelectItem>
                  {branchOptions.map((branch) => (
                    <SelectItem key={branch.id} value={branch.compatibility.branchId ?? branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {effectiveType === "BRANCH" ? (
            <div className="space-y-2">
              <Label htmlFor="org-unit-address">Manzil</Label>
              <Input
                id="org-unit-address"
                value={values.address ?? ""}
                onChange={(event) => onChange({ ...values, address: event.target.value || null })}
                placeholder="Ixtiyoriy manzil"
              />
            </div>
          ) : null}

          {showParentSelector ? (
            <div className="space-y-2">
              <Label htmlFor="org-unit-parent">Qayerga kiradi?</Label>
              <Select
                value={values.parentId ?? "__root__"}
                onValueChange={(parentId) => onChange({ ...values, parentId: parentId === "__root__" ? null : parentId })}
              >
                <SelectTrigger id="org-unit-parent">
                  <SelectValue placeholder="Joylashuvni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__root__">Asosiy tuzilma</SelectItem>
                  {parentOptions.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="org-unit-manager">Rahbar</Label>
            <Select
              value={values.managerUserId ?? "__none__"}
              onValueChange={(managerUserId) =>
                onChange({ ...values, managerUserId: managerUserId === "__none__" ? null : managerUserId })
              }
            >
              <SelectTrigger id="org-unit-manager">
                <SelectValue placeholder="Rahbarni tanlang" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Rahbar biriktirilmagan</SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.userId} value={member.userId}>
                    {member.user.name || member.user.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="org-unit-sort-order">Tartib raqami</Label>
            <Input
              id="org-unit-sort-order"
              type="number"
              min={-100000}
              max={100000}
              value={String(values.sortOrder)}
              onChange={(event) =>
                onChange({ ...values, sortOrder: Number.parseInt(event.target.value || "0", 10) || 0 })
              }
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border px-3 py-2 sm:col-span-2">
            <div className="space-y-0.5">
              <Label htmlFor="org-unit-active">Faol holat</Label>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">O'chirilsa, ro'yxatda ko'rinadi, lekin faol hisoblanmaydi.</p>
            </div>
            <Switch id="org-unit-active" checked={values.isActive} onCheckedChange={(isActive) => onChange({ ...values, isActive })} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Bekor qilish
          </Button>
          <Button onClick={onSubmit} disabled={submitting || values.name.trim().length === 0}>
            {submitting ? "Saqlanmoqda..." : "Saqlash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
