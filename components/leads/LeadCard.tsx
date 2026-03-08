'use client'

import React from 'react'
import { Calendar, Phone, Mail, User, Clock, BadgeCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'

interface LeadCardProps {
  lead: {
    id: string
    title: string
    name?: string
    phone?: string
    email?: string
    status: string
    createdAt: string
    overdueTaskCount: number
    owner?: {
      id: string
      name: string | null
      email: string | null
    } | null
  }
}

export const LeadCard = ({ lead }: LeadCardProps) => {
  const ownerLabel = lead.owner?.name || lead.owner?.email || null

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-background/95 p-4 text-card-foreground shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-md">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/70 via-primary/20 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />

      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h4 className="line-clamp-2 text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
            {lead.title || lead.name || 'Nomsiz lid'}
          </h4>
          {lead.overdueTaskCount > 0 ? (
            <Badge variant="destructive" className="rounded-full px-2 py-0.5 text-[10px] font-semibold">
              {lead.overdueTaskCount} ta kechikkan
            </Badge>
          ) : null}
        </div>

        {lead.name ? (
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <User size={12} className="text-muted-foreground/70" />
            <span className="truncate">{lead.name}</span>
          </div>
        ) : null}

        {(lead.phone || lead.email) ? (
          <div className="grid gap-2">
            {lead.phone ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-border/70 bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                <Phone size={11} className="text-muted-foreground/70" />
                <span className="truncate">{lead.phone}</span>
              </div>
            ) : null}
            {lead.email ? (
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Mail size={11} className="text-muted-foreground/70" />
                <span className="truncate">{lead.email}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {ownerLabel ? (
          <div
            className={cn(
              'flex items-center gap-1.5 rounded-xl border border-primary/15 bg-primary/5 px-2.5 py-1.5 text-[11px] text-muted-foreground'
            )}
          >
            <BadgeCheck size={12} className="text-primary/80" />
            <span className="truncate">Mas&apos;ul: {ownerLabel}</span>
          </div>
        ) : null}

        <div className="mt-1 flex items-center justify-between border-t border-border/60 pt-3">
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground/80">
            <Calendar size={10} />
            <span>{new Date(lead.createdAt).toLocaleDateString()}</span>
          </div>
          {lead.overdueTaskCount > 0 ? (
            <div className="flex items-center gap-1 text-[10px] font-medium text-destructive">
              <Clock size={10} />
              <span>Vazifa nazorati kerak</span>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
              <BadgeCheck size={10} />
              <span>Faol</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
