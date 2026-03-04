'use client'

import React, { useState, useEffect } from 'react'
import { X, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { api, ApiError } from '@/lib/client/api'
import type { CustomFieldDefinition } from '@/lib/types/inbox'
import type { CustomFieldFormValue } from '@/lib/client/custom-fields'
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
} from '@/lib/client/custom-fields'

interface CreateLeadModalProps {
  onClose: () => void
  onCreated: () => void
}

interface LeadSource {
  id: string
  name: string
}

interface LeadStage {
  id: string
  name: string
  color: string
  isCustom?: boolean
}

export const CreateLeadModal = ({ onClose, onCreated }: CreateLeadModalProps) => {
  const [formData, setFormData] = useState({
    title: '',
    name: '',
    phone: '',
    email: '',
    leadSourceId: '',
    status: 'NEW',
  })
  const [isSaving, setIsSaving] = useState(false)
  const [leadSources, setLeadSources] = useState<LeadSource[]>([])
  const [leadStages, setLeadStages] = useState<LeadStage[]>([])
  const [newStageName, setNewStageName] = useState('')
  const [isCreatingStage, setIsCreatingStage] = useState(false)
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>({})

  useEffect(() => {
    fetch('/api/lead-sources', { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data.sources && Array.isArray(data.sources)) {
          setLeadSources(data.sources)
        } else {
          setLeadSources([])
        }
      })
      .catch(() => setLeadSources([]))
  }, [])

  useEffect(() => {
    void api.request<{ definitions?: CustomFieldDefinition[] }>(
      '/api/custom-fields/definitions?entityType=lead&serviceTypeKey=general'
    )
      .then((data) => setCustomFields(data.definitions || []))
      .catch(() => setCustomFields([]))
  }, [])

  const loadLeadStages = async () => {
    try {
      const data = await api.request<{ stages?: LeadStage[] }>('/api/leads/stages')
      const stages: LeadStage[] = Array.isArray(data.stages) ? data.stages : []
      setLeadStages(stages)
      if (stages.length > 0 && !stages.some((stage) => stage.id === formData.status)) {
        setFormData((prev) => ({ ...prev, status: stages[0].id }))
      }
    } catch (error) {
      if (!(error instanceof ApiError)) {
        toast.error("Bosqichlar ro'yxatini yuklashda xatolik")
      }
      setLeadStages([])
    }
  }

  useEffect(() => {
    void loadLeadStages()
  }, [])

  const handleCreateStage = async () => {
    const stageName = newStageName.trim()
    if (!stageName) {
      toast.error("Bosqich nomini kiriting")
      return
    }

    setIsCreatingStage(true)
    try {
      const data = await api.request<{ stage?: LeadStage }>('/api/leads/stages', {
        method: 'POST',
        body: JSON.stringify({ name: stageName }),
      })
      const createdStage = data.stage
      if (createdStage) {
        setLeadStages((prev) => [...prev, createdStage])
        setFormData((prev) => ({ ...prev, status: createdStage.id }))
      } else {
        await loadLeadStages()
      }
      setNewStageName('')
      toast.success("Yangi bosqich yaratildi")
    } catch (error) {
      if (!(error instanceof ApiError)) {
        toast.error("Bosqich yaratishda xatolik")
      }
    } finally {
      setIsCreatingStage(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.title && !formData.name) {
      toast.error('Sarlavha yoki ismni kiriting')
      return
    }

    const missingRequiredFields = getMissingRequiredCustomFields(customFields, customFieldValues)
    if (missingRequiredFields.length > 0) {
      toast.error(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`)
      return
    }

    setIsSaving(true)
    try {
      const payload = {
        title: formData.title || null,
        name: formData.name || null,
        phone: formData.phone || null,
        email: formData.email || null,
        leadSourceId: formData.leadSourceId.trim() ? formData.leadSourceId : (null as string | null),
        status: formData.status,
        customFields: buildCustomFieldPayload(customFieldValues),
      }
      const res = await fetchWithCsrf('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) throw new Error()
      toast.success('Yangi lid yaratildi')
      onCreated()
      onClose()
    } catch (err) {
      toast.error('Xatolik yuz berdi')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-border">
        <div className="p-6 border-b border-border flex items-center justify-between bg-muted/50">
          <h2 className="font-bold text-foreground uppercase tracking-tight">Yangi lid qo'shish</h2>
          <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full hover:bg-muted">
            <X size={20} />
          </Button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-bold text-muted-foreground uppercase">Sarlavha (Zarur)</label>
            <Input 
              placeholder="Masalan: Yangi mijoz so'rovi" 
              value={formData.title} 
              onChange={e => setFormData({...formData, title: e.target.value})}
              autoFocus
              className="bg-background border-border"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-muted-foreground uppercase">Mijoz ismi</label>
            <Input 
              placeholder="F.I.O" 
              value={formData.name} 
              onChange={e => setFormData({...formData, name: e.target.value})}
              className="bg-background border-border"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-muted-foreground uppercase">Telefon</label>
              <Input 
                placeholder="+998..." 
                value={formData.phone} 
                onChange={e => setFormData({...formData, phone: e.target.value})}
                className="bg-background border-border"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-muted-foreground uppercase">Email</label>
              <Input 
                placeholder="example@mail.com" 
                value={formData.email} 
                onChange={e => setFormData({...formData, email: e.target.value})}
                className="bg-background border-border"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-muted-foreground uppercase">Manba</label>
            <Select
              value={formData.leadSourceId || undefined}
              onValueChange={val => setFormData({ ...formData, leadSourceId: val })}
            >
              <SelectTrigger className="bg-background border-border w-full">
                <SelectValue placeholder="Manbani tanlang" />
              </SelectTrigger>
              <SelectContent className="z-[70]">
                {leadSources.map(s => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-muted-foreground uppercase">Bosqich</label>
            <Select
              value={formData.status}
              onValueChange={val => setFormData({ ...formData, status: val })}
            >
              <SelectTrigger className="bg-background border-border w-full">
                <SelectValue placeholder="Bosqichni tanlang" />
              </SelectTrigger>
              <SelectContent className="z-[70]">
                {leadStages.map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>
                    {stage.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-md border border-border p-3 space-y-2 bg-muted/20">
            <label className="text-xs font-bold text-muted-foreground uppercase">Yangi bosqich qo'shish</label>
            <div className="flex gap-2">
              <Input
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                placeholder="Masalan: Qiziqmoqda"
                className="bg-background border-border"
              />
              <Button type="button" variant="outline" onClick={handleCreateStage} disabled={isCreatingStage}>
                {isCreatingStage ? <Loader2 className="w-4 h-4 animate-spin" /> : "Qo'shish"}
              </Button>
            </div>
          </div>

          {customFields.length > 0 && (
            <div className="space-y-3 rounded-md border border-border p-4">
              <label className="text-xs font-bold text-muted-foreground uppercase">Qo'shimcha maydonlar</label>
              <div className="space-y-3">
                {customFields.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label className="text-xs text-muted-foreground">
                      {field.label}
                      {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </label>
                    <CustomFieldValueInput
                      field={field}
                      value={customFieldValues[field.id]}
                      disabled={isSaving}
                      onChange={(value) =>
                        setCustomFieldValues((prev) => ({
                          ...prev,
                          [field.id]: value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-4 flex gap-3">
            <Button variant="outline" type="button" className="flex-1 border-border hover:bg-muted" onClick={onClose}>Bekor qilish</Button>
            <Button className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90" type="submit" disabled={isSaving}>
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Saqlash
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
