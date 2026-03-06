'use client'

import React from 'react'
import { Calendar, Phone, Mail, User, Clock, BadgeCheck } from 'lucide-react'
import { cn } from '@/lib/utils'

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
    <div className="bg-card text-card-foreground rounded-lg border border-border shadow-sm p-3 hover:shadow-md hover:border-primary/50 transition-all cursor-pointer group relative overflow-hidden">
      {lead.overdueTaskCount > 0 && (
        <div className="absolute top-0 right-0 p-1">
          <div className="w-2 h-2 bg-destructive rounded-full animate-pulse" />
        </div>
      )}
      
      <div className="flex flex-col gap-2">
        <h4 className="font-bold text-foreground text-sm group-hover:text-primary transition-colors line-clamp-2">
          {lead.title || lead.name || 'Nomsiz lid'}
        </h4>

        {lead.name && (
          <div className="flex items-center text-[11px] text-muted-foreground gap-1.5">
            <User size={12} className="text-muted-foreground/70" />
            <span className="truncate">{lead.name}</span>
          </div>
        )}

        {(lead.phone || lead.email) && (
          <div className="flex flex-col gap-1 mt-1">
            {lead.phone && (
              <div className="flex items-center text-[10px] text-muted-foreground gap-1.5 bg-muted/50 px-1.5 py-0.5 rounded border border-border">
                <Phone size={10} className="text-muted-foreground/70" />
                <span>{lead.phone}</span>
              </div>
            )}
            {lead.email && (
              <div className="flex items-center text-[10px] text-muted-foreground gap-1.5">
                <Mail size={10} className="text-muted-foreground/70" />
                <span className="truncate">{lead.email}</span>
              </div>
            )}
          </div>
        )}

        {ownerLabel && (
          <div className="flex items-center text-[10px] text-muted-foreground gap-1.5 mt-1">
            <BadgeCheck size={11} className="text-primary/80" />
            <span className="truncate">Mas'ul: {ownerLabel}</span>
          </div>
        )}

        <div className="flex items-center justify-between mt-2 pt-2 border-t border-border/50">
          <div className="flex items-center text-[10px] text-muted-foreground/70 gap-1">
            <Calendar size={10} />
            <span>{new Date(lead.createdAt).toLocaleDateString()}</span>
          </div>
          {lead.overdueTaskCount > 0 && (
            <div className="flex items-center text-[10px] text-destructive font-bold gap-1 bg-destructive/10 px-1.5 py-0.5 rounded border border-destructive/20">
              <Clock size={10} />
              <span>{lead.overdueTaskCount} ta vazifa</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
