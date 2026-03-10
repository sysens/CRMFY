'use client'

import React, { useCallback, useEffect, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2, Plus, Trash2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  TEXT_STAGE_AUTOMATION_TITLE,
  TEXT_NO_AUTOMATION,
  TEXT_AUTOMATION_DESC,
  TEXT_ADD_RULE,
  TEXT_RULE_DELETED,
  TEXT_RULE_DELETE_ERROR,
  ARIA_DELETE,
} from './constants'

interface AutomationRule {
  id: string
  name: string
  trigger: string
  action: string
  active: boolean
}

interface AutomationRuleApiResponse {
  id: string
  triggerType?: string
  enabled?: boolean
  pipeline?: { name?: string | null } | null
  actions?: Array<{ type?: string }>
}

interface StageAutomationModalProps {
  stageId: string
  stageName: string
  isOpen: boolean
  onClose: () => void
}

export function StageAutomationModal({ stageId, stageName, isOpen, onClose }: StageAutomationModalProps) {
  const [rules, setRules] = useState<AutomationRule[]>([])
  const [loading, setLoading] = useState(true)

  const fetchRules = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/automations/rules?stageId=${stageId}`)
      if (res.ok) {
        const data = (await res.json()) as AutomationRuleApiResponse[] | { rules?: AutomationRuleApiResponse[] }
        const rawRules = Array.isArray(data) ? data : (data.rules ?? [])
        const normalizedRules: AutomationRule[] = rawRules.map((rule) => ({
          id: rule.id,
          name: rule.pipeline?.name || "Avtomat qoida",
          trigger: rule.triggerType || "trigger",
          action: rule.actions?.[0]?.type || "action",
          active: Boolean(rule.enabled),
        }))
        setRules(normalizedRules)
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'StageAutomationModal', action: 'fetch-rules' },
        extra: { stageId },
      })
    } finally {
      setLoading(false)
    }
  }, [stageId])

  useEffect(() => {
    if (isOpen) {
      void fetchRules()
    }
  }, [fetchRules, isOpen])

  const handleDelete = async (id: string) => {
      try {
        const res = await fetchWithCsrf(`/api/automations/rules/${id}`, { method: 'DELETE' })
        if (res.ok) {
          toast.success(TEXT_RULE_DELETED)
          setRules(prev => prev.filter(r => r.id !== id))
        }
      } catch {
        toast.error(TEXT_RULE_DELETE_ERROR)
      }
    }

  return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="w-5 h-5 text-blue-600" />
              {TEXT_STAGE_AUTOMATION_TITLE} {stageName}
            </DialogTitle>
          </DialogHeader>

          <div className="py-4">
            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="space-y-3">
                {rules.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-border rounded-xl bg-muted/30">
                    <Zap className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">{TEXT_NO_AUTOMATION}</p>
                  </div>
                ) : (
                  rules.map(rule => (
                    <div key={rule.id} className="flex items-center justify-between p-3 bg-card border border-border rounded-lg shadow-sm">
                      <div>
                        <p className="text-sm font-bold text-foreground">{rule.name}</p>
                        <p className="text-xs text-muted-foreground">{rule.trigger} → {rule.action}</p>
                      </div>
                      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" onClick={() => handleDelete(rule.id)} aria-label={ARIA_DELETE}>
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <DialogFooter className="flex sm:justify-between items-center gap-4 border-t border-border pt-4">
            <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">
              {TEXT_AUTOMATION_DESC}
            </p>
            <Button size="sm" className="font-bold uppercase tracking-wide">
              <Plus size={16} className="mr-1" /> {TEXT_ADD_RULE}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
}
