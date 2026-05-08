"use client"

import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

export interface WorkflowBoardEditValue {
  color: string
  order: number
  title: string
}

interface WorkflowBoardEditDialogProps {
  initialColor: string
  initialOrder: number
  initialTitle: string
  isSaving?: boolean
  onOpenChange: (open: boolean) => void
  onSave: (value: WorkflowBoardEditValue) => void | Promise<void>
  open: boolean
}

const BASE_COLORS = ["#FF7A3F", "#F97316", "#F59E0B", "#10B981", "#22C55E", "#EF4444", "#737373"]

const SHADE_COLORS = [
  "#FF7A3F", "#F97316", "#EA580C", "#F59E0B", "#D97706", "#EAB308", "#CA8A04", "#A16207",
  "#EF4444", "#DC2626", "#F97316", "#EA580C", "#F59E0B", "#D97706", "#EAB308", "#CA8A04",
  "#84CC16", "#65A30D", "#22C55E", "#16A34A", "#10B981", "#059669", "#14B8A6", "#0D9488",
  "#737373", "#525252", "#78716C", "#57534E", "#71717A", "#52525B", "#64748B", "#475569",
  "#6B7280", "#4B5563", "#8E8C89", "#77736E", "#6F766F", "#59645B", "#8A8580", "#6F6963",
]

const BOARD_COLORS = Array.from(new Set([...BASE_COLORS, ...SHADE_COLORS]))

export function WorkflowBoardEditDialog({
  initialColor,
  initialOrder,
  initialTitle,
  isSaving = false,
  onOpenChange,
  onSave,
  open,
}: WorkflowBoardEditDialogProps) {
  const formKey = `${initialTitle}:${initialColor}:${initialOrder}:${open ? "open" : "closed"}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <WorkflowBoardEditForm
          key={formKey}
          initialColor={initialColor}
          initialOrder={initialOrder}
          initialTitle={initialTitle}
          isSaving={isSaving}
          onOpenChange={onOpenChange}
          onSave={onSave}
        />
      ) : null}
    </Dialog>
  )
}

function WorkflowBoardEditForm({
  initialColor,
  initialOrder,
  initialTitle,
  isSaving = false,
  onOpenChange,
  onSave,
}: Omit<WorkflowBoardEditDialogProps, "open">) {
  const [title, setTitle] = useState(initialTitle)
  const [order, setOrder] = useState(String(initialOrder))
  const [color, setColor] = useState(initialColor || BOARD_COLORS[0])

  const parsedOrder = useMemo(() => {
    const value = Number.parseInt(order, 10)
    return Number.isFinite(value) ? value : initialOrder
  }, [initialOrder, order])

  const handleSave = () => {
    const nextTitle = title.trim()
    if (!nextTitle) return
    void onSave({
      color,
      order: parsedOrder,
      title: nextTitle,
    })
  }

  return (
    <DialogContent className="max-w-xl rounded-2xl border-border/70 bg-neutral-50/80 dark:bg-neutral-900/60 backdrop-blur-xl">
        <DialogHeader>
          <DialogTitle>Boardni tahrirlash</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-2">
            <Label>Nomi</Label>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>

          <div className="grid gap-2">
            <Label>Tartib raqami</Label>
            <Input
              min={0}
              type="number"
              value={order}
              onChange={(event) => setOrder(event.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label>Rangi</Label>
            <div className="grid max-h-52 grid-cols-9 gap-2 overflow-y-auto rounded-2xl border border-border/70 bg-neutral-50/45 dark:bg-neutral-950/45 p-3">
              {BOARD_COLORS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-label={`Rang ${item}`}
                  className={cn(
                    "h-7 w-7 rounded-full border border-white/30 shadow-sm ring-offset-background transition-transform hover:scale-110",
                    color.toLowerCase() === item.toLowerCase() && "ring-2 ring-primary ring-offset-2"
                  )}
                  style={{ backgroundColor: item }}
                  onClick={() => setColor(item)}
                />
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Bekor qilish</Button>
          <Button onClick={handleSave} disabled={isSaving || !title.trim()}>
            {isSaving ? "Saqlanmoqda..." : "Saqlash"}
          </Button>
        </DialogFooter>
    </DialogContent>
  )
}
