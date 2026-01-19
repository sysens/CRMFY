'use client'

import { useState, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import { Plus, Trash2, FileText, Edit, Loader2 } from 'lucide-react'
import { DocumentCategory } from '@prisma/client'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'

const fetcher = (url: string) => fetch(url).then(res => res.json())

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  GENERAL: 'Umumiy',
  EDUCATION: 'Ta\'lim',
  IDENTITY: 'Shaxsiy hujjatlar',
  FINANCIAL: 'Moliyaviy',
  VISA: 'Viza',
  OTHER: 'Boshqa',
}

const CATEGORY_COLORS: Record<DocumentCategory, string> = {
  GENERAL: 'bg-gray-500',
  EDUCATION: 'bg-blue-500',
  IDENTITY: 'bg-green-500',
  FINANCIAL: 'bg-yellow-500',
  VISA: 'bg-purple-500',
  OTHER: 'bg-gray-400',
}

interface DocumentTemplate {
  id: string
  name: string
  description: string | null
  isRequired: boolean
  category: DocumentCategory
  order: number
  isActive: boolean
}

export default function DocumentTemplatesSettings() {
  const { data, isLoading } = useSWR('/api/document-templates', fetcher)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplate | null>(null)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    name: '',
    description: '',
    isRequired: true,
    category: 'GENERAL' as DocumentCategory,
  })

  useEffect(() => {
    if (editingTemplate) {
      setForm({
        name: editingTemplate.name,
        description: editingTemplate.description || '',
        isRequired: editingTemplate.isRequired,
        category: editingTemplate.category,
      })
    } else {
      setForm({ name: '', description: '', isRequired: true, category: 'GENERAL' })
    }
  }, [editingTemplate])

  const handleSave = async () => {
    setSaving(true)
    try {
      const url = editingTemplate 
        ? `/api/document-templates/${editingTemplate.id}`
        : '/api/document-templates'
      
      await fetch(url, {
        method: editingTemplate ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      
      mutate('/api/document-templates')
      setIsDialogOpen(false)
      setEditingTemplate(null)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Hujjat shablonini o\'chirishni xohlaysizmi?')) return
    
    await fetch(`/api/document-templates/${id}`, { method: 'DELETE' })
    mutate('/api/document-templates')
  }

  const templates: DocumentTemplate[] = data?.templates || []
  const groupedTemplates = templates.reduce((acc, t) => {
    if (!acc[t.category]) acc[t.category] = []
    acc[t.category].push(t)
    return acc
  }, {} as Record<DocumentCategory, DocumentTemplate[]>)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Hujjat shablonlari
          </CardTitle>
          <CardDescription>
            Talabalardan talab qilinadigan hujjatlar ro'yxati
          </CardDescription>
        </div>
        <Button onClick={() => { setEditingTemplate(null); setIsDialogOpen(true) }}>
          <Plus className="w-4 h-4 mr-2" />
          Shablon qo'shish
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : templates.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            Hujjat shablonlari topilmadi
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedTemplates).map(([category, items]) => (
              <div key={category}>
                <div className="flex items-center gap-2 mb-3">
                  <div className={`w-3 h-3 rounded-full ${CATEGORY_COLORS[category as DocumentCategory]}`} />
                  <h4 className="font-medium">{CATEGORY_LABELS[category as DocumentCategory]}</h4>
                  <span className="text-sm text-muted-foreground">({items.length})</span>
                </div>
                <div className="grid gap-2">
                  {items.map((template) => (
                    <div
                      key={template.id}
                      className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-3">
                        <FileText className="w-4 h-4 text-muted-foreground" />
                        <div>
                          <p className="font-medium">{template.name}</p>
                          {template.description && (
                            <p className="text-sm text-muted-foreground">{template.description}</p>
                          )}
                        </div>
                        {template.isRequired && (
                          <Badge variant="destructive" className="text-xs">Majburiy</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => { setEditingTemplate(template); setIsDialogOpen(true) }}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(template.id)}
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? 'Shablonni tahrirlash' : 'Yangi shablon'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Hujjat nomi</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Pasport nusxasi"
              />
            </div>
            <div className="space-y-2">
              <Label>Tavsif</Label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Qo'shimcha ma'lumot"
              />
            </div>
            <div className="space-y-2">
              <Label>Kategoriya</Label>
              <Select
                value={form.category}
                onValueChange={(v) => setForm({ ...form, category: v as DocumentCategory })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <Label>Majburiy hujjat</Label>
              <Switch
                checked={form.isRequired}
                onCheckedChange={(c) => setForm({ ...form, isRequired: c })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleSave} disabled={!form.name || saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
