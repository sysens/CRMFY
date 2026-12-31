'use client'

import { Badge } from '@/components/ui/badge'
import { WorkflowKanbanCard } from '@/components/kanban/WorkflowKanbanCard'
import {
  buildPreferenceBadges,
  formatTaskRatio,
  toWorkflowCustomer,
  toWorkflowPerson,
} from '@/components/kanban/workflow-kanban-utils'
import { formatStageEnteredTime } from '@/components/kanban/stage-time'
import { formatUzDate } from '@/lib/shared/uz-date'

interface LeadCardLead {
  id: string
  title: string
  name?: string
  phone?: string
  email?: string
  status: string
  createdAt: string
  statusChangedAt?: string | null
  overdueTaskCount: number
  completedTaskCount?: number
  totalTaskCount?: number
  crmDocumentsCount?: number
  mentionCount?: number
  owner?: {
    id: string
    name: string | null
    email: string | null
    avatarUrl?: string | null
    roleLabel?: string | null
  } | null
  contact?: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
    avatarUrl?: string | null
  } | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string | null } | null
}

interface LeadCardProps {
  lead: LeadCardLead
  /** Universitet/fakultet/dastur badge'lari faqat "education" moduli yoqilganda ko'rsatiladi */
  showEducationDetails?: boolean
}

function formatLeadDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Yangi lid'
  return formatUzDate(date)
}

function renderLeadTitle(title: string) {
  const [rawProvider, ...rest] = title.split(':')
  if (rest.length === 0) return title

  const provider = rawProvider.trim()
  const providerKey = provider.toLowerCase()
  const providerClassName =
    providerKey.includes('telegram')
      ? 'text-[#0088cc]'
      : providerKey.includes('instagram')
        ? 'text-pink-500'
        : providerKey.includes('tiktok')
          ? 'text-neutral-950 dark:text-neutral-50'
          : providerKey.includes('facebook')
            ? 'text-orange-500'
            : providerKey.includes('whatsapp')
              ? 'text-emerald-500'
              : 'text-orange-500'

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className={providerClassName}>{provider}</span>
      <span className="shrink-0">:</span>
      <span className="min-w-0 truncate">{rest.join(':').trim()}</span>
    </span>
  )
}

export const LeadCard = ({ lead, showEducationDetails = false }: LeadCardProps) => {
  const title = lead.title || lead.name || 'Nomsiz lid'
  const preferenceBadges = buildPreferenceBadges({
    faculty: showEducationDetails ? lead.faculty : null,
    program: showEducationDetails ? lead.program : null,
    serviceType: lead.serviceType,
    university: showEducationDetails ? lead.university : null,
  })
  // Lid oynasida tuzatilgan ism va telefon bog'langan mijozga yozilmaydi, shuning uchun avval lidniki ko'rsatiladi
  const customer = toWorkflowCustomer(
    {
      avatarUrl: lead.contact?.avatarUrl ?? null,
      email: lead.email || lead.contact?.email || null,
      name: lead.name || lead.contact?.name || null,
      phone: lead.phone || lead.contact?.phone || null,
    },
    'Lid mijozi'
  )
  const customerWithLink = lead.contact?.id ? { ...customer, href: `/contacts/${lead.contact.id}` } : customer

  return (
    <div className="relative cursor-pointer">
      {lead.overdueTaskCount > 0 ? (
        <Badge variant="destructive" className="absolute left-3 top-3 z-10 h-5 px-1.5 text-[9px] shadow-sm">
          {lead.overdueTaskCount} kechikkan
        </Badge>
      ) : null}
      <WorkflowKanbanCard
        badges={[]}
        className={lead.overdueTaskCount > 0 ? 'pt-8' : undefined}
        customer={customerWithLink}
        metrics={{
          documents: lead.crmDocumentsCount ?? 0,
          mentions: lead.mentionCount ?? 0,
          tasksLabel: formatTaskRatio(lead.completedTaskCount ?? 0, lead.totalTaskCount ?? 0),
        }}
        owner={toWorkflowPerson(lead.owner ?? {}, "Mas'ul belgilanmagan", 'Xodim')}
        showFallbackBadge={false}
        titleBadges={preferenceBadges}
        title={title}
        titleContent={renderLeadTitle(title)}
        stageEnteredLabel={formatStageEnteredTime(lead.statusChangedAt ?? lead.createdAt)}
        valueLabel={formatLeadDate(lead.createdAt)}
      />
    </div>
  )
}
