'use client'

import React, { useEffect, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { Loader2, Check, X, User, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  TEXT_INCOMING_DEALS_TITLE,
  TEXT_INCOMING_DEALS_DESC,
  TEXT_NO_INCOMING_DEALS,
  TEXT_ALL_REVIEWED,
  TEXT_ACCEPT,
  TEXT_REJECT,
  TEXT_DEAL_ACCEPTED,
  TEXT_DEAL_REJECTED,
  ERROR_GENERAL,
} from './constants'

interface UnsortedLead {
  id: string
  title: string
  source: string
  createdAt: string
}

export function UnsortedLeads({ onAccepted }: { onAccepted: () => void }) {
  const [leads, setLeads] = useState<UnsortedLead[]>([])
  const [loading, setLoading] = useState(true)

  const fetchLeads = async () => {
    try {
      const res = await fetch('/api/deals/unsorted')
      if (res.ok) {
        const data = await res.json()
        setLeads(data.leads || [])
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'UnsortedLeads', action: 'fetch-leads' },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchLeads()
  }, [])

  const handleAction = async (id: string, action: 'accept' | 'dismiss') => {
    try {
      const res = await fetch(`/api/deals/unsorted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action })
      })
      if (res.ok) {
        toast.success(action === 'accept' ? TEXT_DEAL_ACCEPTED : TEXT_DEAL_REJECTED)
        setLeads(prev => prev.filter(l => l.id !== id))
        if (action === 'accept') onAccepted()
      }
    } catch (err) {
      toast.error(ERROR_GENERAL)
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-muted/30">
      <div className="p-6 border-b border-border bg-card sticky top-0 z-10">
        <h3 className="text-sm font-bold text-foreground uppercase tracking-widest flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-primary" />
          {TEXT_INCOMING_DEALS_TITLE}
        </h3>
        <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
          {TEXT_INCOMING_DEALS_DESC}
        </p>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto flex-1 custom-scrollbar">
        {leads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 bg-card rounded-xl border border-dashed border-border text-center animate-in fade-in zoom-in duration-300">
            <div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-3">
              <User className="w-6 h-6 text-muted-foreground/40" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">{TEXT_NO_INCOMING_DEALS}</p>
            <p className="text-[11px] text-muted-foreground/70 mt-1">{TEXT_ALL_REVIEWED}</p>
          </div>
        ) : (
          leads.map((lead, index) => (
            <Card 
              key={lead.id} 
              className="overflow-hidden border-border hover:border-primary/50 transition-all duration-200 shadow-sm hover:shadow-md animate-in slide-in-from-right-4 fade-in"
              style={{ animationDelay: `${index * 50}ms` }}
            >
              <CardContent className="p-4">
                <div className="flex justify-between items-start mb-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-sm font-bold text-foreground leading-tight">
                      {lead.title}
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      {new Date(lead.createdAt).toLocaleString('uz-UZ', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                  <div className={cn(
                    "text-[10px] px-2 py-1 rounded-md font-bold uppercase tracking-wider",
                    "bg-primary/10 text-primary"
                  )}>
                    {lead.source}
                  </div>
                </div>
                
                <div className="flex gap-2 pt-1">
                  <Button 
                    size="sm" 
                    className="flex-1 h-8 text-[11px] font-bold uppercase tracking-wide bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                    onClick={() => handleAction(lead.id, 'accept')}
                  >
                    <Check size={14} className="mr-1.5" /> {TEXT_ACCEPT}
                  </Button>
                  <Button 
                    size="sm" 
                    variant="outline"
                    className="flex-1 h-8 text-[11px] font-bold uppercase tracking-wide text-muted-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/20 transition-colors"
                    onClick={() => handleAction(lead.id, 'dismiss')}
                  >
                    <X size={14} className="mr-1.5" /> {TEXT_REJECT}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  )
}
