'use client'

import { useState, useEffect } from 'react'
import { Plus, Search, Building2, MapPin, Globe, GraduationCap, Pencil, Trash2, MoreVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

interface Program {
  id: string
  name: string
  degree: string
  language: string
  durationYears: number
  tuitionFee: number | null
  currency: string
}

interface University {
  id: string
  name: string
  country: string
  city: string
  website: string | null
  logoUrl: string | null
  description: string | null
  isActive: boolean
  programs: Program[]
  _count?: { applications: number }
}

export default function UniversitiesSettings() {
  const [universities, setUniversities] = useState<University[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingUniversity, setEditingUniversity] = useState<University | null>(null)

  const fetchUniversities = async () => {
    try {
      const res = await fetch('/api/universities?includeInactive=true')
      const data = await res.json()
      setUniversities(data.universities || [])
    } catch {
      toast.error('Universitetlarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchUniversities()
  }, [])

  const handleCreate = async (formData: FormData) => {
    const body = {
      name: formData.get('name'),
      country: formData.get('country') || 'Turkey',
      city: formData.get('city'),
      website: formData.get('website') || null,
      description: formData.get('description') || null,
    }

    const res = await fetch('/api/universities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (res.ok) {
      toast.success('Universitet qo\'shildi')
      setIsCreateOpen(false)
      fetchUniversities()
    } else {
      const err = await res.json()
      toast.error(err.error || 'Xatolik yuz berdi')
    }
  }

  const handleUpdate = async (id: string, formData: FormData) => {
    const body = {
      name: formData.get('name'),
      country: formData.get('country'),
      city: formData.get('city'),
      website: formData.get('website') || null,
      description: formData.get('description') || null,
    }

    const res = await fetch(`/api/universities/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (res.ok) {
      toast.success('Universitet yangilandi')
      setEditingUniversity(null)
      fetchUniversities()
    } else {
      const err = await res.json()
      toast.error(err.error || 'Xatolik yuz berdi')
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Universitetni o\'chirishni xohlaysizmi?')) return

    const res = await fetch(`/api/universities/${id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Universitet o\'chirildi')
      fetchUniversities()
    } else {
      const err = await res.json()
      toast.error(err.error || 'Xatolik yuz berdi')
    }
  }

  const filteredUniversities = universities.filter(u =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.city.toLowerCase().includes(search.toLowerCase())
  )

  if (loading) {
    return <div className="flex items-center justify-center h-64">Yuklanmoqda...</div>
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Universitetlar</h2>
          <p className="text-sm text-muted-foreground">Hamkor universitetlar va dasturlar</p>
        </div>
        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-2" />Universitet qo'shish</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Yangi universitet</DialogTitle>
            </DialogHeader>
            <form action={handleCreate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Nomi *</Label>
                <Input id="name" name="name" required />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="country">Davlat</Label>
                  <Input id="country" name="country" defaultValue="Turkey" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="city">Shahar *</Label>
                  <Input id="city" name="city" required />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="website">Veb-sayt</Label>
                <Input id="website" name="website" type="url" placeholder="https://" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Tavsif</Label>
                <Textarea id="description" name="description" />
              </div>
              <Button type="submit" className="w-full">Saqlash</Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Qidirish..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredUniversities.map((uni) => (
          <Card key={uni.id} className={!uni.isActive ? 'opacity-60' : ''}>
            <CardHeader className="flex flex-row items-start justify-between pb-2">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-primary/10 rounded-lg">
                  <Building2 className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-lg">{uni.name}</CardTitle>
                  <div className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="w-3 h-3" />
                    {uni.city}, {uni.country}
                  </div>
                </div>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setEditingUniversity(uni)}>
                    <Pencil className="w-4 h-4 mr-2" />Tahrirlash
                  </DropdownMenuItem>
                  <DropdownMenuItem 
                    onClick={() => handleDelete(uni.id)}
                    className="text-destructive"
                  >
                    <Trash2 className="w-4 h-4 mr-2" />O'chirish
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </CardHeader>
            <CardContent>
              {uni.website && (
                <a 
                  href={uni.website} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-sm text-blue-600 hover:underline mb-3"
                >
                  <Globe className="w-3 h-3" />{uni.website}
                </a>
              )}
              <div className="flex items-center gap-2 mb-3">
                <GraduationCap className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">{uni.programs.length} dastur</span>
                {uni._count && (
                  <Badge variant="secondary">{uni._count.applications} ariza</Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {uni.programs.slice(0, 3).map(p => (
                  <Badge key={p.id} variant="outline" className="text-xs">
                    {p.name}
                  </Badge>
                ))}
                {uni.programs.length > 3 && (
                  <Badge variant="outline" className="text-xs">
                    +{uni.programs.length - 3}
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {filteredUniversities.length === 0 && (
        <div className="text-center py-12 text-muted-foreground">
          Universitetlar topilmadi
        </div>
      )}

      <Dialog open={!!editingUniversity} onOpenChange={() => setEditingUniversity(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Universitetni tahrirlash</DialogTitle>
          </DialogHeader>
          {editingUniversity && (
            <form action={(fd) => handleUpdate(editingUniversity.id, fd)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Nomi *</Label>
                <Input id="edit-name" name="name" defaultValue={editingUniversity.name} required />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="edit-country">Davlat</Label>
                  <Input id="edit-country" name="country" defaultValue={editingUniversity.country} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-city">Shahar *</Label>
                  <Input id="edit-city" name="city" defaultValue={editingUniversity.city} required />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-website">Veb-sayt</Label>
                <Input id="edit-website" name="website" type="url" defaultValue={editingUniversity.website || ''} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-description">Tavsif</Label>
                <Textarea id="edit-description" name="description" defaultValue={editingUniversity.description || ''} />
              </div>
              <Button type="submit" className="w-full">Saqlash</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
