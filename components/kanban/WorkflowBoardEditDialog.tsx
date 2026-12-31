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
import { WORKFLOW_BOARD_COLORS } from "@/lib/theme/accent-colors"

export interface WorkflowBoardEditValue {
  color: string
  order: number
  title: string
}

interface WorkflowBoardEditDialogProps {
  dialogTitle?: string
  initialColor: string
  /** Berilmasa "Tartib raqami" maydoni ko'rsatilmaydi (ustunlar tartibi o'zgarmaydigan doska) */
  initialOrder?: number
  initialTitle: string
  isSaving?: boolean
  onOpenChange: (open: boolean) => void
  onSave: (value: WorkflowBoardEditValue) => void | Promise<void>
  open: boolean
}

export function WorkflowBoardEditDialog({
  dialogTitle,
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
          dialogTitle={dialogTitle}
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
  dialogTitle = "Bosqichni tahrirlash",
  initialColor,
  initialOrder,
  initialTitle,
  isSaving = false,
  onOpenChange,
  onSave,
}: Omit<WorkflowBoardEditDialogProps, "open">) {
  const [title, setTitle] = useState(initialTitle)
  const [order, setOrder] = useState(String(initialOrder ?? 0))
  const [color, setColor] = useState(initialColor || WORKFLOW_BOARD_COLORS[0])

  const parsedOrder = useMemo(() => {
    const value = Number.parseInt(order, 10)
    return Number.isFinite(value) ? value : initialOrder ?? 0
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
    <DialogContent className="max-w-xl rounded-2xl border-border/70 dark:bg-neutral-900/60 backdrop-blur-xl">
        <DialogHeader>
          <DialogTitle>{dialogTitle}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="board-edit-title">Nomi</Label>
            <Input id="board-edit-title" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>

          {initialOrder !== undefined ? (
            <div className="grid gap-2">
              <Label htmlFor="board-edit-order">Tartib raqami</Label>
              <Input
                id="board-edit-order"
                min={0}
                type="number"
                value={order}
                onChange={(event) => setOrder(event.target.value)}
              />
            </div>
          ) : null}

          <div className="grid gap-2">
            <Label>Rangi</Label>
            <div className="grid max-h-52 grid-cols-9 gap-2 overflow-y-auto rounded-2xl border border-border/70 bg-neutral-50/45 dark:bg-neutral-950/45 p-3">
              {WORKFLOW_BOARD_COLORS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-label={`Rang ${item}`}
                  aria-pressed={color.toLowerCase() === item.toLowerCase()}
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
