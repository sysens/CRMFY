import type { CSSProperties } from "react"
import type { WorkflowKanbanBadge, WorkflowKanbanPerson } from "./WorkflowKanbanCard"

export interface WorkflowAssigneeLike {
  email?: string | null
  name?: string | null
  roleLabel?: string | null
  avatarUrl?: string | null
}

export interface WorkflowCustomerLike {
  avatarUrl?: string | null
  email?: string | null
  name?: string | null
  phone?: string | null
}

export interface WorkflowPreferenceLike {
  faculty?: { name: string } | null
  program?: { degree?: string | null; name: string } | null
  serviceType?: { key?: string | null; name: string } | null
  university?: { name: string } | null
}

export interface WorkflowKanbanAccentStyle extends CSSProperties {
  "--workflow-kanban-accent": string
}

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

// Fon ham shu rangda, shuning uchun toza accent matn o'qilmaydi (masalan, kulrang ustun): yorug'da to'qroq, qorong'ida ochroq
export const WORKFLOW_KANBAN_ACCENT_TEXT_CLASS =
  "text-[color-mix(in_oklab,var(--workflow-kanban-accent)_55%,black)] dark:text-[color-mix(in_oklab,var(--workflow-kanban-accent)_60%,white)]"

export const WORKFLOW_KANBAN_ACCENT_GLASS_CLASS = `border-[color-mix(in_oklab,var(--workflow-kanban-accent)_58%,transparent)] bg-[color-mix(in_oklab,var(--workflow-kanban-accent)_24%,transparent)] ${WORKFLOW_KANBAN_ACCENT_TEXT_CLASS}`

export function getWorkflowKanbanAccentStyle(accentColor?: string): WorkflowKanbanAccentStyle | undefined {
  const normalizedColor = accentColor?.trim()

  if (!normalizedColor || !HEX_COLOR_PATTERN.test(normalizedColor)) {
    return undefined
  }

  return {
    "--workflow-kanban-accent": normalizedColor,
  }
}

export function getInitials(label: string): string {
  const parts = label
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (parts.length === 0) return "--"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function toWorkflowPerson(
  person: WorkflowAssigneeLike,
  fallbackName: string,
  fallbackRole: string
): WorkflowKanbanPerson {
  const name = person.name?.trim() || person.email?.trim() || fallbackName
  return {
    avatarUrl: person.avatarUrl ?? null,
    initials: getInitials(name),
    name,
    role: person.roleLabel?.trim() || fallbackRole,
  }
}

export function toWorkflowCustomer(
  customer: WorkflowCustomerLike | null | undefined,
  fallbackName: string
): WorkflowKanbanPerson {
  const name = customer?.name?.trim() || customer?.email?.trim() || customer?.phone?.trim() || fallbackName
  return {
    avatarUrl: customer?.avatarUrl ?? null,
    initials: getInitials(name),
    name,
    role: customer?.phone?.trim() || customer?.email?.trim() || "Mijoz",
  }
}

export function buildPreferenceBadges(preference: WorkflowPreferenceLike): WorkflowKanbanBadge[] {
  const badges: WorkflowKanbanBadge[] = []
  const serviceKey = preference.serviceType?.key?.toLowerCase()
  const serviceName = preference.serviceType?.name?.trim()

  if (serviceName) {
    badges.push({
      label: serviceName,
      toneClassName:
        serviceKey === "university"
          ? "bg-orange-700"
          : serviceKey === "visa"
            ? "bg-emerald-700"
            : "bg-neutral-500",
    })
  }

  if (preference.university?.name) {
    badges.push({ label: preference.university.name, toneClassName: "bg-orange-700" })
  }

  if (preference.program?.name) {
    badges.push({ label: preference.program.name, toneClassName: "bg-amber-700" })
  } else if (preference.faculty?.name) {
    badges.push({ label: preference.faculty.name, toneClassName: "bg-amber-700" })
  }

  return badges.length > 0 ? badges : [{ label: "Umumiy", toneClassName: "bg-neutral-500" }]
}

export function formatTaskRatio(done: number, total: number): string {
  return total > 0 ? `${done}/${total}` : "0/0"
}
