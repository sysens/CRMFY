"use client"

import {
  CheckCircle2,
  ChevronLeft,
  Circle,
  CircleDot,
  GripVertical,
  MoreVertical,
  PauseCircle,
  PlayCircle,
  Plus,
  XCircle,
  type LucideIcon,
} from "lucide-react"
import type { HTMLAttributes, ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import {
  getWorkflowKanbanAccentStyle,
  WORKFLOW_KANBAN_ACCENT_GLASS_CLASS,
  WORKFLOW_KANBAN_ACCENT_TEXT_CLASS,
} from "./workflow-kanban-utils"

export type WorkflowKanbanTone = "neutral" | "active" | "success" | "warning" | "danger"

export interface WorkflowKanbanColumnShellProps {
  actions?: ReactNode
  accentColor?: string
  children: ReactNode
  className?: string
  collapsed?: boolean
  count: number
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
  emptyLabel?: string
  icon?: LucideIcon
  isOver?: boolean
  menuItems?: WorkflowKanbanColumnMenuItem[]
  onAdd?: () => void
  onCollapse?: () => void
  onMore?: () => void
  onTitleClick?: () => void
  title: string
  tone?: WorkflowKanbanTone
}

export interface WorkflowKanbanColumnMenuItem {
  destructive?: boolean
  disabled?: boolean
  icon?: ReactNode
  label: string
  onSelect: () => void
}

interface WorkflowKanbanToneClasses {
  chip: string
  count: string
  dot: string
  icon: string
  text: string
}

// Yorug' mavzuda matn -800: fon shu rangning o'zi bilan bo'yalgani uchun -600/-700 da 4.5:1 ga yetmaydi
const TONE_CLASSES: Record<WorkflowKanbanTone, WorkflowKanbanToneClasses> = {
  neutral: {
    chip: "border-neutral-200/70 bg-neutral-100/60 dark:border-neutral-800/80 dark:bg-neutral-900/60", count: "border-neutral-200/70 bg-neutral-100/80 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-800/80 dark:text-neutral-300", dot: "bg-neutral-500", icon: "text-neutral-500 dark:text-neutral-400", text: "text-neutral-700 dark:text-neutral-300",
  },
  active: {
    chip: "border-orange-400/30 bg-orange-400/12 dark:border-orange-400/30 dark:bg-orange-400/12", count: "border-orange-400/30 bg-orange-400/12 text-orange-800 dark:text-orange-300", dot: "bg-orange-500", icon: "text-orange-600 dark:text-orange-300", text: "text-orange-800 dark:text-orange-300",
  },
  success: {
    chip: "border-emerald-500/25 bg-emerald-500/10 dark:border-emerald-400/30 dark:bg-emerald-400/12", count: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-400/12 dark:text-emerald-300", dot: "bg-emerald-500", icon: "text-emerald-600 dark:text-emerald-400", text: "text-emerald-800 dark:text-emerald-400",
  },
  warning: {
    chip: "border-amber-500/25 bg-amber-500/10 dark:border-amber-400/30 dark:bg-amber-400/12", count: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/12 dark:text-amber-300", dot: "bg-amber-500", icon: "text-amber-600 dark:text-amber-400", text: "text-amber-800 dark:text-amber-400",
  },
  danger: {
    chip: "border-red-500/25 bg-red-500/10 dark:border-red-400/30 dark:bg-red-400/12", count: "border-red-500/25 bg-red-500/10 text-red-800 dark:text-red-300", dot: "bg-red-500", icon: "text-red-600 dark:text-red-400", text: "text-red-800 dark:text-red-400",
  },
}

const CONTROL_BUTTON_CLASS =
  "inline-flex h-7 w-7 items-center justify-center rounded-xl border border-neutral-200/65 bg-neutral-100/60 text-neutral-500 shadow-sm backdrop-blur-md transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary-strong dark:border-neutral-800/80 dark:bg-neutral-900/65 dark:text-neutral-400 dark:hover:bg-primary/12 dark:hover:text-primary-strong"

const DEFAULT_ICONS: Record<WorkflowKanbanTone, LucideIcon> = {
  neutral: Circle,
  active: PlayCircle,
  success: CheckCircle2,
  warning: PauseCircle,
  danger: XCircle,
}

export function resolveKanbanTone(input?: string | null): WorkflowKanbanTone {
  const value = input?.toLowerCase() ?? ""
  if (value.includes("won") || value.includes("done") || value.includes("complete") || value.includes("green") || value.includes("accepted")) {
    return "success"
  }
  if (value.includes("lost") || value.includes("cancel") || value.includes("reject") || value.includes("red")) {
    return "danger"
  }
  if (value.includes("pause") || value.includes("wait") || value.includes("amber") || value.includes("yellow")) {
    return "warning"
  }
  if (value.includes("progress") || value.includes("today") || value.includes("orange")) {
    return "active"
  }
  return "neutral"
}

export function WorkflowKanbanColumnShell({
  actions,
  accentColor,
  children,
  className,
  collapsed = false,
  count,
  dragHandleProps,
  emptyLabel,
  icon,
  isOver = false,
  menuItems,
  onAdd,
  onCollapse,
  onMore,
  onTitleClick,
  title,
  tone = "neutral",
}: WorkflowKanbanColumnShellProps) {
  const toneClass = TONE_CLASSES[tone]
  const Icon = icon ?? (tone === "neutral" ? CircleDot : DEFAULT_ICONS[tone])
  const accentStyle = getWorkflowKanbanAccentStyle(accentColor)
  const accentClassName = accentStyle ? WORKFLOW_KANBAN_ACCENT_GLASS_CLASS : undefined
  const accentTextClassName = accentStyle ? WORKFLOW_KANBAN_ACCENT_TEXT_CLASS : undefined

  if (collapsed) {
    return (
      <div className="flex h-full flex-col items-center pt-2 transition-all duration-300">
        <button
          type="button"
          onClick={onCollapse}
          className={cn(
            "flex min-h-64 w-12 flex-col items-center justify-between rounded-2xl border px-2 py-3 text-neutral-500 shadow-sm backdrop-blur-2xl transition-all hover:border-primary/30 hover:bg-primary/10 hover:text-primary-strong hover:shadow-md dark:border-neutral-800/80 dark:bg-neutral-900/62 dark:text-neutral-400",
            toneClass.chip,
            accentClassName
          )}
          style={accentStyle}
          title={`${title} ustunini yoyish`}
        >
          <Icon className={cn("mb-3 h-4 w-4", toneClass.icon, accentTextClassName)} />
          <span
            className={cn("text-[11px] font-semibold uppercase tracking-[0.12em]", toneClass.text, accentTextClassName)}
            style={{
              writingMode: "vertical-rl",
              transform: "rotate(180deg)",
            }}
          >
            {title}
          </span>
          <span className={cn("mt-3 flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 text-[10px] font-bold", toneClass.count, accentClassName)}>
            {count}
          </span>
        </button>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "flex h-full w-[320px] shrink-0 flex-col overflow-hidden rounded-2xl border border-neutral-200/70 bg-neutral-100/42 shadow-[0_18px_44px_rgba(15,23,42,0.08)] backdrop-blur-2xl transition-all duration-300 dark:border-neutral-800/80 dark:bg-neutral-900/45 dark:shadow-black/30",
        isOver && "border-primary/45 bg-primary/10 shadow-[0_18px_48px] shadow-primary/16 dark:bg-primary/12",
        className
      )}
    >
      <div
        className={cn(
          "group/header flex items-center justify-between gap-2 border-b border-neutral-200/55 p-3 pb-2.5 backdrop-blur-2xl dark:border-neutral-800/80",
          // Stage rangini faqat nuqta emas, header fonida ham ko‘rsatamiz.
          toneClass.chip,
          accentClassName
        )}
        style={accentStyle}
      >
        <div
          className={cn("flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-2.5 py-2 shadow-inner backdrop-blur-md", toneClass.chip, accentClassName)}
          style={accentStyle}
        >
          <span className={cn("h-2 w-2 shrink-0 rounded-full", toneClass.dot, accentTextClassName ? "bg-(--workflow-kanban-accent)" : undefined)} />
          <Icon className={cn("h-3.5 w-3.5 shrink-0", toneClass.icon, accentTextClassName)} />
          <button
            type="button"
            onClick={onTitleClick}
            disabled={!onTitleClick}
            title={title}
            className={cn("min-w-0 truncate text-left text-[13px] font-semibold leading-snug disabled:cursor-default", toneClass.text, accentTextClassName)}
          >
            {title}
          </button>
          <span className={cn("ml-auto flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-1.5 text-[11px] font-bold leading-none", toneClass.count, accentClassName)}>
            {count}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onCollapse ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onCollapse()
              }}
              className={CONTROL_BUTTON_CLASS}
              title="Ustunni yig'ish"
              aria-label="Ustunni yig'ish"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          ) : null}
          {dragHandleProps ? (
            <div
              {...dragHandleProps}
              className={cn(
                CONTROL_BUTTON_CLASS,
                "cursor-grab active:cursor-grabbing",
                dragHandleProps.className
              )}
              title="Ustunni ko'chirish"
              aria-label="Ustunni ko'chirish"
            >
              <GripVertical className="h-4 w-4" />
            </div>
          ) : null}
          {menuItems && menuItems.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={CONTROL_BUTTON_CLASS}
                  title="Qo'shimcha amallar"
                  aria-label="Qo'shimcha amallar"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 rounded-xl border-neutral-200/70 bg-neutral-50/95 shadow-xl backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-950/95">
                {menuItems.map((item) => (
                  <DropdownMenuItem
                    key={item.label}
                    disabled={item.disabled}
                    variant={item.destructive ? "destructive" : undefined}
                    onClick={(event) => {
                      event.stopPropagation()
                      item.onSelect()
                    }}
                  >
                    {item.icon}
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : actions ?? (onMore ? (
            <button
              type="button"
              onClick={onMore}
              className={CONTROL_BUTTON_CLASS}
              title="Qo'shimcha amallar"
              aria-label="Qo'shimcha amallar"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          ) : null)}
        </div>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {count === 0 && emptyLabel ? (
          <div className="rounded-2xl border border-dashed border-neutral-300/70 bg-neutral-50/45 px-4 py-4 text-left text-xs font-medium text-neutral-500 backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-950/35 dark:text-neutral-400">
            {emptyLabel}
          </div>
        ) : null}
        {count === 0 && onAdd ? (
          <Button
            type="button"
            variant="ghost"
            className="h-10 w-full rounded-xl border border-neutral-200/60 bg-neutral-50/35 text-[12px] font-semibold text-neutral-500 shadow-sm backdrop-blur-md hover:border-primary/25 hover:bg-primary/10 hover:text-primary-strong dark:border-neutral-800/80 dark:bg-neutral-900/45 dark:text-neutral-400 dark:hover:bg-primary/12 dark:hover:text-primary-strong"
            onClick={onAdd}
          >
            <Plus className="h-3.5 w-3.5" />
            Qo'shish
          </Button>
        ) : null}
        {children}
        {count !== 0 && onAdd ? (
          <Button
            type="button"
            variant="ghost"
            className="h-10 w-full rounded-xl border border-neutral-200/60 bg-neutral-50/35 text-[12px] font-semibold text-neutral-500 shadow-sm backdrop-blur-md hover:border-primary/25 hover:bg-primary/10 hover:text-primary-strong dark:border-neutral-800/80 dark:bg-neutral-900/45 dark:text-neutral-400 dark:hover:bg-primary/12 dark:hover:text-primary-strong"
            onClick={onAdd}
          >
            <Plus className="h-3.5 w-3.5" />
            Qo'shish
          </Button>
        ) : null}
      </div>
    </div>
  )
}
