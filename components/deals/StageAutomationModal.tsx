'use client'

import React, { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2, Plus, Trash2, Zap } from 'lucide-react'
import { toast } from 'sonner'

interface AutomationRule {
  id: string
  name: string
  trigger: string
  action: string
  active: boolean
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

  useEffect(() => {
    if (isOpen) {
      fetchRules()
    }
  }, [isOpen, stageId])

  const fetchRules = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/automations/rules?stageId=${stageId}`)
      if (res.ok) {
        const data = await res.json()
        setRules(data.rules || [])
      }
    } catch (err) {
      console.error('Failed to fetch rules:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (id: string) => {
      try {
        const res = await fetch(`/api/automations/rules/${id}`, { method: 'DELETE' })
        if (res.ok) {
          toast.success("Qoida o'chirildi")
          setRules(prev => prev.filter(r => r.id !== id))
        }
      } catch (err) {
        toast.error("Qoidani o'chirishda xatolik")
      }
    }

  return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="w-5 h-5 text-blue-600" />
              Bosqich avtomatizatsiyasi: {stageName}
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
                    <p className="text-sm text-muted-foreground">Bu bosqichda avtomatizatsiya yo'q</p>
                  </div>
                ) : (
                  rules.map(rule => (
                    <div key={rule.id} className="flex items-center justify-between p-3 bg-card border border-border rounded-lg shadow-sm">
                      <div>
                        <p className="text-sm font-bold text-foreground">{rule.name}</p>
                        <p className="text-xs text-muted-foreground">{rule.trigger} → {rule.action}</p>
                      </div>
                      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" onClick={() => handleDelete(rule.id)} aria-label="O'chirish">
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
              Bu bosqichda takroriy vazifalarni avtomatlashtirilng
            </p>
            <Button size="sm" className="font-bold uppercase tracking-wide">
              <Plus size={16} className="mr-1" /> Qoida qo'shish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
}
