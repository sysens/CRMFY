'use client'

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ChevronDown, ChevronRight, Pencil, Trash2, UserRound } from "lucide-react"
import { useState } from "react"

import type { OrgUnitTreeData } from "./types"

interface OrgUnitTreeProps {
  units: OrgUnitTreeData[]
  canEdit: boolean
  onEdit: (unit: OrgUnitTreeData) => void
  onDelete: (unit: OrgUnitTreeData) => void
}

function typeColor(type: OrgUnitTreeData["type"]): string {
  switch (type) {
    case "ROOT":
      return "bg-slate-500/10 text-slate-700 dark:text-slate-300"
    case "BRANCH":
      return "bg-orange-500/10 text-orange-500"
    case "DEPARTMENT":
      return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    case "TEAM":
      return "bg-amber-500/10 text-amber-700 dark:text-amber-300"
    case "POSITION":
      return "bg-violet-500/10 text-violet-700 dark:text-violet-300"
    default:
      return "bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400"
  }
}

function typeLabel(type: OrgUnitTreeData["type"]): string {
  switch (type) {
    case "ROOT":
      return "Asosiy"
    case "BRANCH":
      return "Filial"
    case "DEPARTMENT":
      return "Bo'lim"
    case "TEAM":
      return "Jamoa"
    case "POSITION":
      return "Lavozim"
    case "CUSTOM":
      return "Boshqa"
  }
}

function OrgUnitTreeNode({
  unit,
  level,
  canEdit,
  onEdit,
  onDelete,
}: {
  unit: OrgUnitTreeData
  level: number
  canEdit: boolean
  onEdit: (unit: OrgUnitTreeData) => void
  onDelete: (unit: OrgUnitTreeData) => void
}) {
  const [expanded, setExpanded] = useState(true)
  const hasChildren = unit.children.length > 0
  const isRoot = unit.type === "ROOT"

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex items-center justify-between rounded-xl border border-border/60 bg-neutral-50 dark:bg-neutral-900 px-3 py-3",
          !unit.isActive && "opacity-60"
        )}
        style={{ marginLeft: `${level * 20}px` }}
      >
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={`${unit.name}: ichki bo'limlar`}
            aria-expanded={hasChildren ? expanded : undefined}
            onClick={() => setExpanded((current) => !current)}
            disabled={!hasChildren}
          >
            {hasChildren ? (
              expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4 opacity-30" />
            )}
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{unit.name}</p>
              <Badge className={cn("border-0", typeColor(unit.type))}>{typeLabel(unit.type)}</Badge>
              {!unit.isActive ? <Badge variant="outline">Faol emas</Badge> : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400">
              <span>Tartib: {unit.sortOrder}</span>
              {unit.manager ? (
                <span className="inline-flex items-center gap-1">
                  <UserRound className="h-3.5 w-3.5" />
                  {unit.manager.name || unit.manager.email}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {isRoot || !canEdit ? null : (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" aria-label={`${unit.name}: tahrirlash`} onClick={() => onEdit(unit)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`${unit.name}: o'chirish`} onClick={() => onDelete(unit)}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      {expanded
        ? unit.children.map((child) => (
            <OrgUnitTreeNode
              key={child.id}
              unit={child}
              level={level + 1}
              canEdit={canEdit}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))
        : null}
    </div>
  )
}

export function OrgUnitTree({ units, canEdit, onEdit, onDelete }: OrgUnitTreeProps) {
  if (units.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/70 px-4 py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
        Hozircha bo'lim yoki filial mavjud emas.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {units.map((unit) => (
        <OrgUnitTreeNode
          key={unit.id}
          unit={unit}
          level={0}
          canEdit={canEdit}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </div>
  )
}
