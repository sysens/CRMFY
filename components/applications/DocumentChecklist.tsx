'use client'

import { useState, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import { 
  FileText, Check, X, Upload, Clock, AlertTriangle, 
  Eye, Trash2, Plus, Loader2 
} from 'lucide-react'
import { DocStatus } from '@prisma/client'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter 
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'

const fetcher = (url: string) => fetch(url).then(res => res.json())

const STATUS_CONFIG: Record<DocStatus, { label: string; color: string; icon: typeof Check }> = {
  MISSING: { label: 'Kerak', color: 'bg-gray-500', icon: AlertTriangle },
  PENDING: { label: 'Kutilmoqda', color: 'bg-yellow-500', icon: Clock },
  UPLOADED: { label: 'Yuklangan', color: 'bg-blue-500', icon: Upload },
  VERIFIED: { label: 'Tasdiqlangan', color: 'bg-green-500', icon: Check },
  REJECTED: { label: 'Rad etilgan', color: 'bg-red-500', icon: X },
  EXPIRED: { label: 'Muddati o\'tgan', color: 'bg-orange-500', icon: AlertTriangle },
}

interface ApplicationDocument {
  id: string
  name: string
  status: DocStatus
  fileUrl: string | null
  notes: string | null
  expiresAt: string | null
  uploadedAt: string | null
  verifiedAt: string | null
  template: { id: string; name: string; category: string } | null
}

interface Props {
  applicationId: string
}

export default function DocumentChecklist({ applicationId }: Props) {
  const { data, isLoading } = useSWR(`/api/applications/${applicationId}/documents`, fetcher)
  const { data: templatesData } = useSWR('/api/document-templates', fetcher)
  
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [selectedDoc, setSelectedDoc] = useState<ApplicationDocument | null>(null)
  const [saving, setSaving] = useState(false)
  
  const [newDoc, setNewDoc] = useState({
    templateId: '',
    name: '',
    status: 'MISSING' as DocStatus,
    notes: '',
  })

  const documents: ApplicationDocument[] = data?.documents || []
  const templates = templatesData?.templates || []

  const progress = documents.length > 0 
    ? Math.round((documents.filter(d => d.status === 'VERIFIED').length / documents.length) * 100)
    : 0

  const handleAddDocument = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/applications/${applicationId}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newDoc),
      })
      
      if (res.ok) {
        mutate(`/api/applications/${applicationId}/documents`)
        setIsAddDialogOpen(false)
        setNewDoc({ templateId: '', name: '', status: 'MISSING', notes: '' })
        toast.success('Hujjat qo\'shildi')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleUpdateStatus = async (docId: string, status: DocStatus) => {
    const res = await fetch(`/api/applications/${applicationId}/documents?documentId=${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    
    if (res.ok) {
      mutate(`/api/applications/${applicationId}/documents`)
      toast.success('Status yangilandi')
    }
  }

  const handleDelete = async (docId: string) => {
    if (!confirm('Hujjatni o\'chirishni xohlaysizmi?')) return
    
    await fetch(`/api/applications/${applicationId}/documents?documentId=${docId}`, {
      method: 'DELETE',
    })
    mutate(`/api/applications/${applicationId}/documents`)
    toast.success('Hujjat o\'chirildi')
  }

  const initFromTemplate = async () => {
    for (const template of templates) {
      await fetch(`/api/applications/${applicationId}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: template.id,
          name: template.name,
          status: 'MISSING',
        }),
      })
    }
    mutate(`/api/applications/${applicationId}/documents`)
    toast.success('Shablonlardan hujjatlar qo\'shildi')
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-lg flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Hujjatlar ro'yxati
          </CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {documents.filter(d => d.status === 'VERIFIED').length} / {documents.length} tasdiqlangan
          </p>
        </div>
        <div className="flex items-center gap-2">
          {documents.length === 0 && templates.length > 0 && (
            <Button variant="outline" size="sm" onClick={initFromTemplate}>
              Shablondan to'ldirish
            </Button>
          )}
          <Button size="sm" onClick={() => setIsAddDialogOpen(true)}>
            <Plus className="w-4 h-4 mr-1" />
            Qo'shish
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm text-muted-foreground">Progress</span>
            <span className="text-sm font-medium">{progress}%</span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        {documents.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            Hujjatlar ro'yxati bo'sh
          </div>
        ) : (
          <div className="space-y-2">
            {documents.map((doc) => {
              const config = STATUS_CONFIG[doc.status]
              const Icon = config.icon
              
              return (
                <div
                  key={doc.id}
                  className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full ${config.color} flex items-center justify-center`}>
                      <Icon className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">{doc.name}</p>
                      {doc.template && (
                        <p className="text-xs text-muted-foreground">{doc.template.category}</p>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <Select
                      value={doc.status}
                      onValueChange={(v) => handleUpdateStatus(doc.id, v as DocStatus)}
                    >
                      <SelectTrigger className="w-[140px] h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(STATUS_CONFIG).map(([key, { label }]) => (
                          <SelectItem key={key} value={key}>{label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    
                    {doc.fileUrl && (
                      <Button variant="ghost" size="icon" className="h-8 w-8" asChild>
                        <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer">
                          <Eye className="w-4 h-4" />
                        </a>
                      </Button>
                    )}
                    
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-8 w-8"
                      onClick={() => handleDelete(doc.id)}
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Yangi hujjat</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {templates.length > 0 && (
              <div className="space-y-2">
                <Label>Shablon (ixtiyoriy)</Label>
                <Select
                  value={newDoc.templateId}
                  onValueChange={(v) => {
                    const template = templates.find((t: { id: string; name: string }) => t.id === v)
                    setNewDoc({ 
                      ...newDoc, 
                      templateId: v,
                      name: template?.name || newDoc.name,
                    })
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Shablondan tanlash" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t: { id: string; name: string }) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            
            <div className="space-y-2">
              <Label>Hujjat nomi</Label>
              <Input
                value={newDoc.name}
                onChange={(e) => setNewDoc({ ...newDoc, name: e.target.value })}
                placeholder="Pasport nusxasi"
              />
            </div>
            
            <div className="space-y-2">
              <Label>Izoh</Label>
              <Textarea
                value={newDoc.notes}
                onChange={(e) => setNewDoc({ ...newDoc, notes: e.target.value })}
                placeholder="Qo'shimcha ma'lumot"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleAddDocument} disabled={!newDoc.name || saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Qo'shish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
