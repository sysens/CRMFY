/**
 * Task Header Component
 *
 * Vazifalar sahifasining header qismi
 */

"use client"

import { useMemo, useState } from "react"
import { Search, Plus, MoreHorizontal, CalendarPlus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { CustomTaskStage, TaskView } from "../types"

interface TaskHeaderProps {
  view: TaskView
  setView: (view: TaskView) => void
  filterText: string
  setFilterText: (text: string) => void
  totalTasks: number
  loading: boolean
  showDone: boolean
  setShowDone: (show: boolean) => void
  onShowCreate: () => void
  onLoadDoneTasks: () => void
  customStages: CustomTaskStage[]
  onAddCustomStage: (input: { title: string; date: string }) => void
  onRemoveCustomStage: (stageId: string) => void
}

function formatStageDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    return date
  }

  return parsed.toLocaleDateString("uz-UZ", {
    day: "numeric",
    month: "short",
  })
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
}: TaskHeaderProps) {
  const [stageDialogOpen, setStageDialogOpen] = useState(false)
  const [stageTitle, setStageTitle] = useState("")
  const [stageDate, setStageDate] = useState("")

  const canManageCustomStages = view === "day"

  const sortedCustomStages = useMemo(() => {
    return [...customStages].sort((a, b) => a.date.localeCompare(b.date))
  }, [customStages])

  const handleCreateCustomStage = () => {
    onAddCustomStage({ title: stageTitle, date: stageDate })

    if (stageTitle.trim() && stageDate) {
      setStageTitle("")
      setStageDate("")
      setStageDialogOpen(false)
    }
  }

  return (
    <div className="border-b border-border bg-card px-4 py-2 shrink-0">
      <div className="flex items-center justify-between gap-4 min-h-10">
        <div className="flex items-center gap-6 h-full">
          <div className="flex items-center h-full gap-4" role="tablist" aria-label="Ko'rinish tanlash">
            <button
              onClick={() => setView("day")}
              role="tab"
              aria-selected={view === "day"}
              aria-label="Kunlik ko'rinishga o'tish"
              aria-controls="tasks-content"
              className={cn(
                "h-full px-1 text-sm uppercase transition-all",
                view === "day"
                  ? "text-foreground font-bold border-b-2 border-blue-600"
                  : "text-muted-foreground font-medium hover:text-foreground",
              )}
            >
              Kunlik
            </button>
            <button
              onClick={() => setView("week")}
              role="tab"
              aria-selected={view === "week"}
              aria-label="Haftalik ko'rinishga o'tish"
              aria-controls="tasks-content"
              className={cn(
                "h-full px-1 text-sm uppercase transition-all",
                view === "week"
                  ? "text-foreground font-bold border-b-2 border-blue-600"
                  : "text-muted-foreground font-medium hover:text-foreground",
              )}
            >
              Haftalik
            </button>
            <button
              onClick={() => setView("month")}
              role="tab"
              aria-selected={view === "month"}
              aria-label="Oylik ko'rinishga o'tish"
              aria-controls="tasks-content"
              className={cn(
                "h-full px-1 text-sm uppercase transition-all",
                view === "month"
                  ? "text-foreground font-bold border-b-2 border-blue-600"
                  : "text-muted-foreground font-medium hover:text-foreground",
              )}
            >
              Oylik
            </button>
          </div>

          <Separator orientation="vertical" className="h-6" />

          <div className="relative group">
            <Search
              className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors"
              size={18}
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Filtr"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              aria-label="Vazifalarni qidirish"
              className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-xs text-muted-foreground font-medium mr-2" aria-live="polite" aria-atomic="true">
            {loading ? "Yuklanmoqda..." : `${totalTasks} vazifa`}
          </div>
          <Button
            variant={showDone ? "secondary" : "ghost"}
            size="sm"
            className="text-xs"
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
              className="text-xs gap-1"
              onClick={() => setStageDialogOpen(true)}
              aria-label="Custom bosqich qo'shish"
            >
              <CalendarPlus size={14} />
              Bosqich qo'shish
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label="Qo'shimcha amallar"
          >
            <MoreHorizontal size={20} />
          </Button>
          <Button
            size="sm"
            className="font-bold uppercase tracking-wide gap-2 bg-blue-600 hover:bg-blue-700 text-white"
            onClick={onShowCreate}
            aria-label="Yangi vazifa qo'shish"
          >
            <Plus size={16} aria-hidden="true" />
            VAZIFA QO'SHISH
          </Button>
        </div>
      </div>

      {canManageCustomStages && sortedCustomStages.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {sortedCustomStages.map((stage) => (
            <div
              key={stage.id}
              className="inline-flex items-center gap-2 rounded-full border border-cyan-500/50 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-700 dark:text-cyan-300"
            >
              <span className="font-semibold">{stage.title}</span>
              <span className="opacity-80">{formatStageDate(stage.date)}</span>
              <button
                onClick={() => onRemoveCustomStage(stage.id)}
                className="rounded-full p-0.5 hover:bg-cyan-500/20"
                aria-label={`${stage.title} bosqichini o'chirish`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Custom bosqich qo'shish</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1">
              <div className="text-sm font-medium">Bosqich nomi</div>
              <Input
                value={stageTitle}
                onChange={(e) => setStageTitle(e.target.value)}
                placeholder="Masalan: Shu oy ichida"
              />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-medium">Sana</div>
              <Input type="date" value={stageDate} onChange={(e) => setStageDate(e.target.value)} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setStageDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleCreateCustomStage}>Saqlash</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
