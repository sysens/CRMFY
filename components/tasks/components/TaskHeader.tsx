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
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
    <div className="shrink-0 border-b border-border/60 bg-card/95 px-4 py-4 md:px-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Vazifalar boshqaruvi
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">Vazifalar</h2>
              <Badge variant="secondary" className="rounded-full px-3 py-1">
                {loading ? "Yuklanmoqda..." : `${totalTasks} vazifa`}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="inline-flex rounded-2xl border border-border/60 bg-muted/30 p-1" role="tablist" aria-label="Ko'rinish tanlash">
              {(["day", "week", "month"] as TaskView[]).map((nextView) => (
                <button
                  key={nextView}
                  onClick={() => setView(nextView)}
                  role="tab"
                  aria-selected={view === nextView}
                  aria-label={`${nextView} ko'rinishga o'tish`}
                  aria-controls="tasks-content"
                  className={cn(
                    "rounded-xl px-4 py-2 text-sm font-medium transition-all",
                    view === nextView
                      ? "bg-background text-foreground shadow-sm ring-1 ring-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {nextView === "day" ? "Kunlik" : nextView === "week" ? "Haftalik" : "Oylik"}
                </button>
              ))}
            </div>

            <div className="relative min-w-[240px] max-w-sm flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                size={16}
                aria-hidden="true"
              />
              <Input
                type="text"
                placeholder="Vazifalarni qidirish..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                aria-label="Vazifalarni qidirish"
                className="h-11 rounded-2xl border-border/70 bg-background pl-9 shadow-none"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:justify-end">
          <Button
            variant={showDone ? "secondary" : "outline"}
            size="sm"
            className="h-10 rounded-xl px-4 text-sm"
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
              className="h-10 rounded-xl gap-2 px-4 text-sm"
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
            className="h-10 w-10 rounded-full text-muted-foreground"
            aria-label="Qo'shimcha amallar"
          >
            <MoreHorizontal size={18} />
          </Button>
          <Button
            size="sm"
            className="h-10 rounded-xl gap-2 px-4 text-sm font-medium"
            onClick={onShowCreate}
            aria-label="Yangi vazifa qo'shish"
          >
            <Plus size={16} aria-hidden="true" />
            Vazifa qo'shish
          </Button>
        </div>
      </div>

      {canManageCustomStages && sortedCustomStages.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {sortedCustomStages.map((stage) => (
            <div
              key={stage.id}
              className="inline-flex items-center gap-2 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700 dark:text-cyan-300"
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
        <DialogContent className="rounded-[28px] border-border/70 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Custom bosqich qo'shish</DialogTitle>
          </DialogHeader>

          <Card className="gap-0 rounded-2xl border-border/70 shadow-none">
            <CardHeader className="border-b border-border/60">
              <CardTitle className="text-base">Bosqich ma&apos;lumotlari</CardTitle>
              <CardDescription>Nom va sana asosida vaqtinchalik custom kolonkani yarating.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-6">
              <div className="space-y-1.5">
                <div className="text-sm font-medium">Bosqich nomi</div>
                <Input
                  value={stageTitle}
                  onChange={(e) => setStageTitle(e.target.value)}
                  placeholder="Masalan: Shu oy ichida"
                  className="h-11 rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <div className="text-sm font-medium">Sana</div>
                <Input type="date" value={stageDate} onChange={(e) => setStageDate(e.target.value)} className="h-11 rounded-xl" />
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
