/**
 * Task Header Component
 *
 * Vazifalar sahifasining header qismi
 */

"use client"

import { useMemo, useState } from "react"
import { Filter, Plus, Search, CalendarPlus, X } from "lucide-react"
import { formatUzDate } from "@/lib/shared/uz-date"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { CustomTaskStage, TaskOwnershipFilter, TaskView } from "../types"

const OWNERSHIP_FILTER_OPTIONS: { value: TaskOwnershipFilter; label: string }[] = [
  { value: "all", label: "Barcha vazifalar" },
  { value: "mine", label: "Men mas'ul bo'lganlar" },
  { value: "assigned_to_me", label: "Menga biriktirilganlar" },
  { value: "delegated", label: "Men topshirganlar" },
]

interface TaskHeaderProps {
  view: TaskView
  setView: (view: TaskView) => void
  filterText: string
  setFilterText: (text: string) => void
  totalTasks: number
  loading: boolean
  showDone: boolean
  setShowDone: (show: boolean) => void
  /** Yaratish huquqi bo'lmasa berilmaydi: tugma ham chiqmaydi */
  onShowCreate?: () => void
  onLoadDoneTasks: () => void
  customStages: CustomTaskStage[]
  onAddCustomStage: (input: { title: string; date: string }) => boolean
  onRemoveCustomStage: (stageId: string) => void
  ownershipFilter: TaskOwnershipFilter
  onOwnershipFilterChange: (filter: TaskOwnershipFilter) => void
}

function formatStageDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    return date
  }

  return formatUzDate(parsed)
}

export function TaskHeader({
  view,
  setView,
  filterText,
  setFilterText,
  totalTasks,
  loading,
  showDone,
  setShowDone,
  onShowCreate,
  onLoadDoneTasks,
  customStages,
  onAddCustomStage,
  onRemoveCustomStage,
  ownershipFilter,
  onOwnershipFilterChange,
}: TaskHeaderProps) {
  const [stageDialogOpen, setStageDialogOpen] = useState(false)
  const [stageTitle, setStageTitle] = useState("")
  const [stageDate, setStageDate] = useState("")

  const canManageCustomStages = view === "day"

  const sortedCustomStages = useMemo(() => {
    return [...customStages].sort((a, b) => a.date.localeCompare(b.date))
  }, [customStages])

  const handleCreateCustomStage = () => {
    if (onAddCustomStage({ title: stageTitle, date: stageDate })) {
      setStageTitle("")
      setStageDate("")
      setStageDialogOpen(false)
    }
  }

  return (
    <div className="shrink-0 border-b border-border/60 bg-neutral-50 dark:bg-neutral-900/78 px-4 py-3 backdrop-blur-xl md:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-lg font-bold tracking-tight text-neutral-950 dark:text-neutral-50">Vazifalar</h2>
          <Badge variant="secondary" className="h-6 rounded-md px-2 text-[11px]">
            {loading ? '...' : `${totalTasks} vazifa`}
          </Badge>
        </div>

        <div
          className="inline-flex rounded-md border border-border/60 bg-neutral-200/30 dark:bg-neutral-800/30 p-1"
          role="tablist"
          aria-label="Ko'rinish tanlash"
        >
          {(["day", "week", "month"] as TaskView[]).map((nextView) => (
            <button
              key={nextView}
              onClick={() => setView(nextView)}
              role="tab"
              aria-selected={view === nextView}
              aria-controls="tasks-content"
            className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                view === nextView
                  ? "bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50 shadow-sm ring-1 ring-border/60"
                  : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50"
              )}
            >
              {nextView === "day" ? "Kunlik" : nextView === "week" ? "Haftalik" : "Oylik"}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] max-w-sm flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
            size={16}
            aria-hidden="true"
          />
          <Input
            type="text"
            placeholder="Vazifalarni qidirish..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            aria-label="Vazifalarni qidirish"
            className="h-8 rounded-md border-border/70 bg-neutral-50 dark:bg-neutral-950 pl-9 shadow-none"
          />
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant={showDone ? "secondary" : "outline"}
            size="sm"
            className="h-8 rounded-lg px-3 text-[13px] font-medium"
            onClick={() => {
              setShowDone(!showDone)
              if (!showDone) {
                onLoadDoneTasks()
              }
            }}
            aria-label={showDone ? "Bajarilgan vazifalarni berkitish" : "Bajarilgan vazifalarni ko'rsatish"}
            aria-pressed={showDone}
          >
            {showDone ? "Bajarilganlarni berkitish" : "Bajarilganlarni ko'rsatish"}
          </Button>

          {canManageCustomStages && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-lg gap-2 px-3 text-[13px] font-medium"
              onClick={() => setStageDialogOpen(true)}
            >
              <CalendarPlus size={14} />
              Bosqich qo'shish
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={ownershipFilter === "all" ? "outline" : "secondary"}
                size="sm"
                className="h-8 rounded-lg gap-2 px-3 text-[13px] font-medium"
                aria-label="Filtrlar"
              >
                <Filter size={14} />
                Filtrlar
                {ownershipFilter !== "all" ? (
                  <span className="ml-0.5 size-1.5 rounded-full bg-primary" aria-hidden="true" />
                ) : null}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs">Egalik bo&apos;yicha</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup
                value={ownershipFilter}
                onValueChange={(value) => onOwnershipFilterChange(value as TaskOwnershipFilter)}
              >
                {OWNERSHIP_FILTER_OPTIONS.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value} className="text-xs">
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {onShowCreate ? (
            <Button
              size="sm"
              className="h-8 rounded-lg gap-2 bg-neutral-950 px-3 text-[13px] font-medium text-neutral-50 hover:bg-neutral-950/90 dark:bg-neutral-50 dark:text-neutral-950 dark:hover:bg-neutral-50/90"
              onClick={onShowCreate}
              aria-label="Vazifa qo'shish"
            >
              <Plus size={16} aria-hidden="true" />
              Vazifa qo'shish
            </Button>
          ) : null}
        </div>
      </div>

      {canManageCustomStages && sortedCustomStages.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {sortedCustomStages.map((stage) => (
            <div
              key={stage.id}
              className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs text-primary-strong"
            >
              <span className="font-semibold">{stage.title}</span>
              <span className="opacity-80">{formatStageDate(stage.date)}</span>
              <button
                onClick={() => onRemoveCustomStage(stage.id)}
                className="rounded-full p-0.5 hover:bg-primary/20"
                aria-label={`${stage.title} bosqichini o'chirish`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
      <DialogContent className="rounded-xl border-border/70 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bosqich qo'shish</DialogTitle>
          </DialogHeader>

          <Card className="gap-0 rounded-2xl border-border/70 shadow-none">
            <CardHeader className="border-b border-border/60">
              <CardTitle className="text-base">Bosqich ma&apos;lumotlari</CardTitle>
              <CardDescription>Tanlangan sanadagi vazifalar uchun alohida ustun ochiladi.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-6">
              <div className="space-y-1.5">
                <label htmlFor="task-stage-title" className="text-sm font-medium">Bosqich nomi</label>
                <Input
                  id="task-stage-title"
                  value={stageTitle}
                  onChange={(e) => setStageTitle(e.target.value)}
                  placeholder="Masalan: Shu oy ichida"
                  className="h-11 rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="task-stage-date" className="text-sm font-medium">Sana</label>
                <Input id="task-stage-date" type="date" value={stageDate} onChange={(e) => setStageDate(e.target.value)} className="h-11 rounded-xl" />
              </div>
            </CardContent>
          </Card>

          <DialogFooter>
            <Button variant="outline" className="rounded-xl" onClick={() => setStageDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button className="rounded-xl" onClick={handleCreateCustomStage}>Saqlash</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
