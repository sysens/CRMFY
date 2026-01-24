'use client'

import React, { useEffect, useState } from 'react'
import { 
  X, 
  User, 
  Phone, 
  Mail, 
  Calendar, 
  Trash2, 
  CheckCircle2, 
  Clock, 
  MoreVertical,
  Zap,
  Loader2,
  MessageSquare,
  Plus
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

interface LeadDetailModalProps {
  leadId: string
  onClose: () => void
  onUpdated: () => void
}

interface LeadNote {
  id: string
  body: string
  createdAt: string
  author?: { name: string | null }
}

interface LeadSource {
  name: string
}

interface PipelineStage {
  id: string
  name: string
}

interface Pipeline {
  id: string
  name: string
  stages?: PipelineStage[]
}

interface Lead {
  id: string
  title?: string
  name?: string
  phone?: string
  email?: string
  status: string
  leadSource?: LeadSource
  notes?: LeadNote[]
}

export const LeadDetailModal = ({ leadId, onClose, onUpdated }: LeadDetailModalProps) => {
  const [lead, setLead] = useState<Lead | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [selectedPipelineId, setSelectedPipelineId] = useState('')
  const [selectedStageId, setSelectedStageId] = useState('')
  const [newNote, setNewNote] = useState('')

  useEffect(() => {
    fetchLead()
    fetchPipelines()
  }, [leadId])

  const fetchLead = async () => {
    setIsLoading(true)
    try {
      const res = await fetch(`/api/leads/${leadId}`)
      if (!res.ok) throw new Error('Not found')
      const data = await res.json()
      setLead(data)
    } catch (err) {
      toast.error('Lid maʼlumotlarini yuklab boʻlmadi')
      onClose()
    } finally {
      setIsLoading(false)
    }
  }

  const fetchPipelines = async () => {
    try {
      const res = await fetch('/api/pipelines')
      const data = await res.json()
      setPipelines(data.pipelines || [])
      if (data.pipelines?.length > 0) {
        setSelectedPipelineId(data.pipelines[0].id)
        if (data.pipelines[0].stages?.length > 0) {
          setSelectedStageId(data.pipelines[0].stages[0].id)
        }
      }
    } catch (err) {}
  }

  const handleUpdateLead = async (updates: Partial<Lead>) => {
    setIsSaving(true)
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      })
      if (!res.ok) throw new Error()
      const updated = await res.json()
      setLead(updated)
      onUpdated()
      toast.success('Maʼlumotlar saqlandi')
    } catch (err) {
      toast.error('Xatolik yuz berdi')
    } finally {
      setIsSaving(false)
    }
  }

  const handleConvert = async () => {
    if (!selectedPipelineId || !selectedStageId) return
    setIsConverting(true)
    try {
      const res = await fetch(`/api/leads/${leadId}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipelineId: selectedPipelineId, stageId: selectedStageId })
      })
      if (!res.ok) throw new Error()
      toast.success('Lid muvaffaqiyatli bitimga aylantirildi')
      onUpdated()
      onClose()
    } catch (err) {
      toast.error('Konvertatsiya qilishda xatolik')
    } finally {
      setIsConverting(false)
    }
  }

  const handleAddNote = async () => {
    if (!newNote.trim()) return
    try {
      const res = await fetch(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: newNote })
      })
      if (res.ok) {
        setNewNote('')
        fetchLead()
        toast.success('Eslatma qoʻshildi')
      }
    } catch (err) {
      toast.error('Eslatma qoʻshishda xatolik')
    }
  }

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
        <div className="bg-card p-8 rounded-xl shadow-xl border border-border">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl h-full bg-background shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 border-l border-border">
        <div className="h-16 bg-card border-b border-border flex items-center justify-between px-6 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg text-primary">
              <Zap size={20} />
            </div>
            <div>
              <h2 className="font-bold text-foreground uppercase tracking-tight line-clamp-1">
                {lead?.title || lead?.name || 'Nomsiz lid'}
              </h2>
              <p className="text-[11px] text-muted-foreground font-medium">Lid ID: {lead?.id}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full hover:bg-muted">
              <X size={20} />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-6">
          <div className="grid grid-cols-2 gap-6">
            <div className="bg-card p-5 rounded-xl border border-border shadow-sm space-y-4">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">Asosiy maʼlumotlar</h3>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">F.I.O</label>
                  <Input 
                    value={lead?.name || ''} 
                    onChange={(e) => lead && setLead({...lead, name: e.target.value})}
                    onBlur={() => lead && handleUpdateLead({ name: lead.name })}
                    className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Telefon</label>
                  <Input 
                    value={lead?.phone || ''} 
                    onChange={(e) => lead && setLead({...lead, phone: e.target.value})}
                    onBlur={() => lead && handleUpdateLead({ phone: lead.phone })}
                    className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Email</label>
                  <Input 
                    value={lead?.email || ''} 
                    onChange={(e) => lead && setLead({...lead, email: e.target.value})}
                    onBlur={() => lead && handleUpdateLead({ email: lead.email })}
                    className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                  />
                </div>
              </div>
            </div>

            <div className="bg-card p-5 rounded-xl border border-border shadow-sm space-y-4">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">Holat va Manba</h3>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Holati</label>
                  <Select 
                    value={lead?.status} 
                    onValueChange={(val) => handleUpdateLead({ status: val })}
                  >
                    <SelectTrigger className="h-9 text-sm bg-background border-border">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NEW">Yangi</SelectItem>
                      <SelectItem value="CONTACTED">Bog'lanildi</SelectItem>
                      <SelectItem value="QUALIFIED">Saralandi</SelectItem>
                      <SelectItem value="JUNK">Keraksiz</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Manba</label>
                  <div className="text-sm font-medium text-foreground bg-muted p-2 rounded border border-border italic">
                    {lead?.leadSource?.name || 'Nomaʼlum'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-primary p-6 rounded-xl text-primary-foreground shadow-lg space-y-4">
            <div className="flex items-center gap-2">
              <Zap size={20} className="text-primary-foreground/70" />
              <h3 className="font-bold uppercase tracking-wide">Bitimga aylantirish</h3>
            </div>
            <p className="text-sm text-primary-foreground/90">Lidni saralangan deb hisoblasangiz, uni bitimga aylantiring. Bu avtomatik ravishda kontakt yaratadi va tanlangan voronkaga bitim qo'shadi.</p>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-primary-foreground/70 uppercase">Voronka</label>
                <Select value={selectedPipelineId} onValueChange={(val) => {
                  setSelectedPipelineId(val)
                  const pipe = pipelines.find(p => p.id === val)
                  if (pipe?.stages && pipe.stages.length > 0) setSelectedStageId(pipe.stages[0].id)
                }}>
                  <SelectTrigger className="bg-primary-foreground/10 border-primary-foreground/20 text-primary-foreground h-9 text-xs focus:ring-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-primary-foreground/70 uppercase">Bosqich</label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger className="bg-primary-foreground/10 border-primary-foreground/20 text-primary-foreground h-9 text-xs focus:ring-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.find(p => p.id === selectedPipelineId)?.stages?.map((s: PipelineStage) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button 
              className="w-full bg-background text-foreground hover:bg-muted font-bold uppercase tracking-widest border-none"
              onClick={handleConvert}
              disabled={isConverting || lead?.status === 'QUALIFIED'}
            >
              {isConverting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <CheckCircle2 size={18} className="mr-2" />}
              Aylantirish (Convert)
            </Button>
          </div>

          <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
            <div className="p-4 border-b border-border bg-muted/50 flex items-center gap-2">
              <MessageSquare size={16} className="text-muted-foreground" />
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Eslatmalar</h3>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex gap-2">
                <Textarea 
                  placeholder="Yangi eslatma yozing..." 
                  className="min-h-[80px] text-sm resize-none bg-background border-border"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <Button className="shrink-0 h-auto bg-primary text-primary-foreground" onClick={handleAddNote}>
                  <Plus size={20} />
                </Button>
              </div>
              <div className="space-y-3">
                {lead?.notes?.map((note: LeadNote) => (
                  <div key={note.id} className="p-3 bg-muted/30 rounded-lg border border-border text-sm">
                    <p className="text-foreground whitespace-pre-wrap">{note.body}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground italic">
                      <span>{note.author?.name || 'Tizim'}</span>
                      <span>{new Date(note.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
