"use client"

import { CheckSquare, Clock, MessageSquare, Paperclip } from "lucide-react"
import Link from "next/link"
import type { CSSProperties, ReactNode } from "react"

import { cn } from "@/lib/utils"

export interface WorkflowKanbanBadge {
  label: string
  toneClassName?: string
}

export interface WorkflowKanbanPerson {
  avatarUrl?: string | null
  href?: string
  initials: string
  name: string
  role: string
}

export interface WorkflowKanbanMetrics {
  documents: number
  mentions: number
  tasksLabel: string
}

export interface WorkflowKanbanCardProps {
  badges: WorkflowKanbanBadge[]
  badgesPlacement?: "top" | "after-title"
  className?: string
  corner?: ReactNode
  customer?: WorkflowKanbanPerson | null
  metrics: WorkflowKanbanMetrics
  owner: WorkflowKanbanPerson
  showFallbackBadge?: boolean
  stageEnteredLabel?: string | null
  titleBadges?: WorkflowKanbanBadge[]
  titleContent?: ReactNode
  title: string
  valueIcon?: boolean
  valueLabel: string
}

const BADGE_CLASS =
  "inline-flex max-w-full items-center gap-1.5 rounded-full border border-neutral-200/65 bg-neutral-100/62 px-2 py-1 text-[10px] font-semibold leading-none text-neutral-600 shadow-sm backdrop-blur-md dark:border-neutral-800/80 dark:bg-neutral-900/62 dark:text-neutral-300"

function getAvatarStyle(avatarUrl?: string | null): CSSProperties | undefined {
  if (!avatarUrl) return undefined

  return {
    backgroundImage: `url(${JSON.stringify(avatarUrl)})`,
  }
}

function AvatarBubble({
  person,
  reverse = false,
}: {
  person: WorkflowKanbanPerson
  reverse?: boolean
}) {
  const textNode = (
    <div className="min-w-0 leading-none">
      <div className="truncate text-[12px] font-semibold text-neutral-950 dark:text-neutral-50">{person.name}</div>
      <div className="mt-1 truncate text-[10px] font-medium text-neutral-500 dark:text-neutral-400">{person.role}</div>
    </div>
  )

  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", reverse && "flex-row-reverse text-right")}>
      <div
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-neutral-200/70 bg-neutral-100/75 bg-cover bg-center text-[10px] font-bold text-neutral-600 shadow-sm ring-1 ring-neutral-50/80 dark:border-neutral-800/80 dark:bg-neutral-800/80 dark:text-neutral-300 dark:ring-neutral-950/60"
        style={getAvatarStyle(person.avatarUrl)}
        aria-hidden="true"
      >
        {person.avatarUrl ? null : person.initials}
      </div>
      {person.href ? (
        <Link
          href={person.href}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          className="min-w-0 transition-colors hover:[&_div:first-child]:text-orange-500"
        >
          {textNode}
        </Link>
      ) : (
        textNode
      )}
    </div>
  )
}

function MetricItem({
  icon,
  label,
}: {
  icon: "documents" | "mentions" | "tasks"
  label: string
}) {
  const Icon = icon === "documents" ? Paperclip : icon === "mentions" ? MessageSquare : CheckSquare
  const colorClassName =
    icon === "documents"
      ? "text-orange-500"
      : icon === "mentions"
        ? "text-neutral-500 dark:text-neutral-300"
        : "text-emerald-500"

  return (
    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500 transition-colors group-hover:text-neutral-900 dark:text-neutral-400 dark:group-hover:text-neutral-100">
      <Icon className={cn("h-3.5 w-3.5", colorClassName)} />
      <span>{label}</span>
    </div>
  )
}

export function WorkflowKanbanCard({
  badges,
  badgesPlacement = "after-title",
  className,
  corner,
  customer,
  metrics,
  owner,
  showFallbackBadge = true,
  stageEnteredLabel,
  titleBadges,
  titleContent,
  title,
  valueIcon = false,
  valueLabel,
}: WorkflowKanbanCardProps) {
  const renderBadges = (items: WorkflowKanbanBadge[]) => (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {items.length > 0 ? (
        items.slice(0, 3).map((badge, index) => (
          <div
            key={`${badge.label}-${index}`}
            className={cn(
              BADGE_CLASS,
              badge.toneClassName &&
                "border-transparent text-white shadow-none dark:border-transparent dark:text-white",
              badge.toneClassName
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-white/85" />
            <span className="max-w-[9.5rem] truncate">{badge.label}</span>
          </div>
        ))
      ) : showFallbackBadge ? (
        <div className={BADGE_CLASS}>
          <span className="h-1.5 w-1.5 rounded-full bg-neutral-500" />
          <span>Umumiy</span>
        </div>
      ) : null}
    </div>
  )
  const badgesNode = renderBadges(badges)
  const titleBadgesNode = titleBadges?.length ? renderBadges(titleBadges) : null

  return (
    <div
      className={cn(
        "group relative flex flex-col gap-3 rounded-2xl border border-neutral-200/70 bg-neutral-50/78 p-2.5 text-neutral-950 shadow-[0_12px_30px_rgba(15,23,42,0.08)] backdrop-blur-2xl transition-all hover:border-orange-400/25 hover:bg-neutral-50/92 hover:shadow-[0_16px_36px_rgba(15,23,42,0.12)] dark:border-neutral-800/80 dark:bg-neutral-900/62 dark:text-neutral-50 dark:shadow-black/25 dark:hover:bg-neutral-900/75",
        className
      )}
    >
      {corner ? <div className="absolute right-3.5 top-3.5 z-10">{corner}</div> : null}
      {badgesPlacement === "top" ? badgesNode : null}
      <div className={cn("flex min-w-0 items-start justify-between gap-2", corner && "pr-8")}>
        <div className="flex">
          <h4 className="min-w-0 truncate flex-1 pr-2 text-sm font-semibold leading-snug text-neutral-950 dark:text-neutral-50">
          {titleContent ?? title}
          </h4>
          {titleBadgesNode ? <div className="max-w-[45%] shrink-0">{titleBadgesNode}</div> : null}
        </div>
      </div>

      {badgesPlacement === "after-title" ? badgesNode : null}

      <div className={cn("grid gap-3", customer ? "grid-cols-2" : "grid-cols-1")}>
        <AvatarBubble person={owner} />
        {customer ? <AvatarBubble person={customer} reverse /> : null}
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-neutral-200/55 pt-2 dark:border-neutral-800/80">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <MetricItem icon="documents" label={String(metrics.documents)} />
          <MetricItem icon="mentions" label={String(metrics.mentions)} />
          <MetricItem icon="tasks" label={metrics.tasksLabel} />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {stageEnteredLabel ? (
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
              <Clock className="h-3 w-3 text-orange-500" />
              <span className="max-w-20 truncate">{stageEnteredLabel}</span>
            </div>
          ) : null}
          <div className="flex items-center gap-1.5 rounded-full border border-neutral-200/70 bg-neutral-100/80 px-2.5 py-1 text-[11px] font-bold text-neutral-900 shadow-sm backdrop-blur-md dark:border-neutral-800/80 dark:bg-neutral-800/80 dark:text-neutral-100">
            {valueIcon ? <Clock className="h-3.5 w-3.5 text-orange-500" /> : null}
            <span className="max-w-28 truncate">{valueLabel}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
