'use client'

import { useState, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import { Plus, Trash2, Shield, Edit, Loader2, Check, X } from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'

const fetcher = (url: string) => fetch(url).then(res => res.json())

interface Permission {
  id: string
  resource: string
  action: string
  allowed: boolean
}

interface CustomRole {
  id: string
  name: string
  description: string | null
  isDefault: boolean
  permissions: Permission[]
}

const RESOURCE_LABELS: Record<string, string> = {
  deals: 'Arizalar',
  contacts: 'Kontaktlar',
  leads: 'Talabalar',
  tasks: 'Vazifalar',
  inbox: 'Xabarlar',
  analytics: 'Analitika',
  settings: 'Sozlamalar',
  members: 'Xodimlar',
  pipelines: 'Voronkalar',
  automations: 'Avtomatizatsiya',
  universities: 'Universitetlar',
  reports: 'Hisobotlar',
  workflows: 'Workflow',
}

const ACTION_LABELS: Record<string, string> = {
  view: 'Ko\'rish',
  create: 'Yaratish',
  edit: 'Tahrirlash',
  delete: 'O\'chirish',
  export: 'Export',
}

export default function RolesSettings() {
  const { data, isLoading } = useSWR('/api/roles?includePermissions=true', fetcher)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingRole, setEditingRole] = useState<CustomRole | null>(null)
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState('details')

  const [form, setForm] = useState({
    name: '',
    description: '',
  })

  const [permissions, setPermissions] = useState<Record<string, Record<string, boolean>>>({})

  useEffect(() => {
    if (editingRole) {
      setForm({
        name: editingRole.name,
        description: editingRole.description || '',
      })
      
      const permMap: Record<string, Record<string, boolean>> = {}
      for (const perm of editingRole.permissions) {
        if (!permMap[perm.resource]) permMap[perm.resource] = {}
        permMap[perm.resource][perm.action] = perm.allowed
      }
      setPermissions(permMap)
    } else {
      setForm({ name: '', description: '' })
      setPermissions({})
    }
  }, [editingRole])

  const handleSave = async () => {
    setSaving(true)
    try {
      if (editingRole) {
        await fetch(`/api/roles?id=${editingRole.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
      } else {
        const permArray = Object.entries(permissions).flatMap(([resource, actions]) =>
          Object.entries(actions).map(([action, allowed]) => ({
            resource,
            action,
            allowed,
          }))
        )

        await fetch('/api/roles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, permissions: permArray }),
        })
      }
      
      mutate('/api/roles?includePermissions=true')
      setIsDialogOpen(false)
      setEditingRole(null)
    } finally {
      setSaving(false)
    }
  }

  const handleSavePermissions = async () => {
    if (!editingRole) return
    
    setSaving(true)
    try {
      const permArray = Object.entries(permissions).flatMap(([resource, actions]) =>
        Object.entries(actions).map(([action, allowed]) => ({
          resource,
          action,
          allowed,
        }))
      )

      await fetch(`/api/roles?id=${editingRole.id}&action=permissions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: permArray }),
      })
      
      mutate('/api/roles?includePermissions=true')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Rolni o\'chirishni xohlaysizmi?')) return
    
    await fetch(`/api/roles?id=${id}`, { method: 'DELETE' })
    mutate('/api/roles?includePermissions=true')
  }

  const togglePermission = (resource: string, action: string) => {
    setPermissions(prev => ({
      ...prev,
      [resource]: {
        ...prev[resource],
        [action]: !prev[resource]?.[action],
      },
    }))
  }

  const roles: CustomRole[] = data?.roles || []
  const resources: string[] = data?.resources || []
  const actions: string[] = data?.actions || []

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5" />
            Rollar va ruxsatlar
          </CardTitle>
          <CardDescription>
            Xodimlar uchun maxsus rollar va huquqlarni boshqarish
          </CardDescription>
        </div>
        <Button onClick={() => { setEditingRole(null); setActiveTab('details'); setIsDialogOpen(true) }}>
          <Plus className="w-4 h-4 mr-2" />
          Rol qo'shish
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : roles.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            Maxsus rollar topilmadi
          </div>
        ) : (
          <div className="grid gap-3">
            {roles.map((role) => (
              <div
                key={role.id}
                className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center">
                    <Shield className="w-5 h-5 text-blue-600" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{role.name}</p>
                      {role.isDefault && (
                        <Badge variant="secondary" className="text-xs">Default</Badge>
                      )}
                    </div>
                    {role.description && (
                      <p className="text-sm text-muted-foreground">{role.description}</p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {role.permissions.filter(p => p.allowed).length} ta ruxsat
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => { setEditingRole(role); setActiveTab('details'); setIsDialogOpen(true) }}
                  >
                    <Edit className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(role.id)}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-4 gap-0">
          <DialogHeader className="shrink-0 pb-2">
            <DialogTitle>
              {editingRole ? 'Rolni tahrirlash' : 'Yangi rol'}
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto py-2">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="grid w-full grid-cols-2 shrink-0">
                <TabsTrigger value="details">Asosiy</TabsTrigger>
                <TabsTrigger value="permissions">Ruxsatlar</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label>Rol nomi</Label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Manager"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Tavsif</Label>
                  <Textarea
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Rol haqida qisqacha"
                    rows={2}
                  />
                </div>
              </TabsContent>

              <TabsContent value="permissions" className="mt-4">
                <div className="border rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th className="text-left p-2 font-medium">Resurs</th>
                          {actions.map(action => (
                            <th key={action} className="text-center p-2 font-medium">
                              {ACTION_LABELS[action] || action}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {resources.map(resource => (
                          <tr key={resource} className="border-t">
                            <td className="p-2 font-medium">
                              {RESOURCE_LABELS[resource] || resource}
                            </td>
                            {actions.map(action => (
                              <td key={action} className="text-center p-2">
                                <Checkbox
                                  checked={permissions[resource]?.[action] || false}
                                  onCheckedChange={() => togglePermission(resource, action)}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                {editingRole && (
                  <Button
                    className="mt-4"
                    onClick={handleSavePermissions}
                    disabled={saving}
                  >
                    {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    Ruxsatlarni saqlash
                  </Button>
                )}
              </TabsContent>
            </Tabs>
          </div>

          <DialogFooter className="shrink-0 pt-4 border-t border-border mt-2">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Bekor qilish
            </Button>
            {activeTab === 'details' && (
              <Button onClick={handleSave} disabled={!form.name || saving}>
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Saqlash
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
