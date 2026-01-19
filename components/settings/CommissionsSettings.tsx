'use client'

import { useState, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import { Plus, Trash2, DollarSign, Edit, Loader2, Building2 } from 'lucide-react'
import { CommissionType } from '@prisma/client'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'

const fetcher = (url: string) => fetch(url).then(res => res.json())

interface University {
  id: string
  name: string
}

interface Program {
  id: string
  name: string
}

interface Commission {
  id: string
  universityId: string
  programId: string | null
  commissionType: CommissionType
  commissionValue: number
  currency: string
  validFrom: string | null
  validTo: string | null
  notes: string | null
  isActive: boolean
  university: { id: string; name: string }
  program: { id: string; name: string } | null
}

export default function CommissionsSettings() {
  const { data, isLoading } = useSWR('/api/commissions', fetcher)
  const { data: universitiesData } = useSWR('/api/universities', fetcher)
  const [programs, setPrograms] = useState<Program[]>([])
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingCommission, setEditingCommission] = useState<Commission | null>(null)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    universityId: '',
    programId: '',
    commissionType: 'PERCENTAGE' as CommissionType,
    commissionValue: 0,
    currency: 'USD',
    notes: '',
  })

  useEffect(() => {
    if (editingCommission) {
      setForm({
        universityId: editingCommission.universityId,
        programId: editingCommission.programId || '',
        commissionType: editingCommission.commissionType,
        commissionValue: editingCommission.commissionValue,
        currency: editingCommission.currency,
        notes: editingCommission.notes || '',
      })
    } else {
      setForm({
        universityId: '',
        programId: '',
        commissionType: 'PERCENTAGE',
        commissionValue: 0,
        currency: 'USD',
        notes: '',
      })
    }
  }, [editingCommission])

  useEffect(() => {
    if (form.universityId) {
      fetch(`/api/universities/${form.universityId}`)
        .then(res => res.json())
        .then(data => setPrograms(data.university?.programs || []))
    } else {
      setPrograms([])
    }
  }, [form.universityId])

  const handleSave = async () => {
    setSaving(true)
    try {
      const url = editingCommission 
        ? `/api/commissions?id=${editingCommission.id}`
        : '/api/commissions'
      
      await fetch(url, {
        method: editingCommission ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          programId: form.programId || null,
        }),
      })
      
      mutate('/api/commissions')
      setIsDialogOpen(false)
      setEditingCommission(null)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Komissiyani o\'chirishni xohlaysizmi?')) return
    
    await fetch(`/api/commissions?id=${id}`, { method: 'DELETE' })
    mutate('/api/commissions')
  }

  const commissions: Commission[] = data?.commissions || []
  const universities: University[] = universitiesData?.universities || []

  const groupedCommissions = commissions.reduce((acc, c) => {
    const uniName = c.university.name
    if (!acc[uniName]) acc[uniName] = []
    acc[uniName].push(c)
    return acc
  }, {} as Record<string, Commission[]>)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="w-5 h-5" />
            Universitet komissiyalari
          </CardTitle>
          <CardDescription>
            Universitetlardan olinadigan komissiya stavkalari
          </CardDescription>
        </div>
        <Button onClick={() => { setEditingCommission(null); setIsDialogOpen(true) }}>
          <Plus className="w-4 h-4 mr-2" />
          Komissiya qo'shish
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : commissions.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            Komissiya stavkalari topilmadi
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedCommissions).map(([uniName, items]) => (
              <div key={uniName}>
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="w-4 h-4 text-muted-foreground" />
                  <h4 className="font-medium">{uniName}</h4>
                  <span className="text-sm text-muted-foreground">({items.length} ta stavka)</span>
                </div>
                <div className="grid gap-2">
                  {items.map((commission) => (
                    <div
                      key={commission.id}
                      className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-900 flex items-center justify-center">
                          <DollarSign className="w-5 h-5 text-green-600" />
                        </div>
                        <div>
                          <p className="font-medium">
                            {commission.commissionType === 'PERCENTAGE' 
                              ? `${commission.commissionValue}%`
                              : `${commission.commissionValue} ${commission.currency}`
                            }
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {commission.program?.name || 'Barcha dasturlar'}
                          </p>
                        </div>
                        <Badge variant={commission.commissionType === 'PERCENTAGE' ? 'default' : 'secondary'}>
                          {commission.commissionType === 'PERCENTAGE' ? 'Foiz' : 'Qat\'iy summa'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => { setEditingCommission(commission); setIsDialogOpen(true) }}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(commission.id)}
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
              {editingCommission ? 'Komissiyani tahrirlash' : 'Yangi komissiya'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Universitet</Label>
              <Select
                value={form.universityId}
                onValueChange={(v) => setForm({ ...form, universityId: v, programId: '' })}
                disabled={!!editingCommission}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Universitetni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {universities.map((uni) => (
                    <SelectItem key={uni.id} value={uni.id}>{uni.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            {programs.length > 0 && (
              <div className="space-y-2">
                <Label>Dastur (ixtiyoriy)</Label>
                <Select
                  value={form.programId}
                  onValueChange={(v) => setForm({ ...form, programId: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Barcha dasturlar" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Barcha dasturlar</SelectItem>
                    {programs.map((prog) => (
                      <SelectItem key={prog.id} value={prog.id}>{prog.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Komissiya turi</Label>
                <Select
                  value={form.commissionType}
                  onValueChange={(v) => setForm({ ...form, commissionType: v as CommissionType })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENTAGE">Foiz (%)</SelectItem>
                    <SelectItem value="FIXED">Qat'iy summa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>
                  {form.commissionType === 'PERCENTAGE' ? 'Foiz miqdori' : 'Summa'}
                </Label>
                <Input
                  type="number"
                  value={form.commissionValue}
                  onChange={(e) => setForm({ ...form, commissionValue: parseInt(e.target.value) || 0 })}
                  placeholder={form.commissionType === 'PERCENTAGE' ? '10' : '500'}
                />
              </div>
            </div>

            {form.commissionType === 'FIXED' && (
              <div className="space-y-2">
                <Label>Valyuta</Label>
                <Select
                  value={form.currency}
                  onValueChange={(v) => setForm({ ...form, currency: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="EUR">EUR</SelectItem>
                    <SelectItem value="UZS">UZS</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label>Izoh</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Qo'shimcha ma'lumot"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleSave} disabled={!form.universityId || saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
