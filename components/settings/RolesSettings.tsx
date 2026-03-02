'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import useSWR from 'swr'
import useSWRMutation from 'swr/mutation'
import { Plus, Trash2, Shield, Edit, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api } from '@/lib/client/api'
import { Input } from '@/components/ui/input'

const ROLES_KEY = '/api/roles?includePermissions=true'
const NEW_ROLE_VALUE = '__new_role__'
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

interface RolesResponse {
  roles: CustomRole[]
  resources: string[]
  actions: string[]
}

const fetcher = (url: string) => api.request<RolesResponse>(url)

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

type PermissionMatrix = Record<string, Record<string, boolean>>

const RESOURCE_LABELS: Record<string, string> = {
  deals: 'Bitimlar',
  deal_stages: 'Bitim bosqichlari',
  leads: 'Lidlar',
  lead_stages: 'Lid bosqichlari',
  applications: 'Arizalar',
  contacts: 'Kontaktlar',
  stages: 'Bosqichlar (eski)',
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
  const { data, isLoading, mutate: mutateRoles } = useSWR<RolesResponse>(ROLES_KEY, fetcher)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingRole, setEditingRole] = useState<CustomRole | null>(null)
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState('details')
  const [selectedRoleIdForCreate, setSelectedRoleIdForCreate] = useState<string>(NEW_ROLE_VALUE)

  const [form, setForm] = useState({
    name: '',
    description: '',
  })

  const [permissions, setPermissions] = useState<PermissionMatrix>({})

  const buildEmptyPermissions = useCallback((): PermissionMatrix => {
    const resources = data?.resources || []
    const actions = data?.actions || []
    const matrix: PermissionMatrix = {}

    for (const resource of resources) {
      matrix[resource] = {}
      for (const action of actions) {
        matrix[resource][action] = false
      }
    }

    return matrix
  }, [data?.actions, data?.resources])

  const buildDefaultPermissions = useCallback((): PermissionMatrix => {
    const matrix = buildEmptyPermissions()
    for (const resource of Object.keys(matrix)) {
      matrix[resource].view = true
    }
    return matrix
  }, [buildEmptyPermissions])

  const { trigger: createRoleTrigger } = useSWRMutation(
    '/api/roles',
    async (
      _key: string,
      { arg }: { arg: { name: string; description: string | null; permissions: Array<{ resource: string; action: string; allowed: boolean }> } }
    ) => {
      return api.request<{ role: CustomRole }>('/api/roles', {
        method: 'POST',
        body: JSON.stringify(arg),
      })
    }
  )

  const { trigger: updateRoleTrigger } = useSWRMutation(
    '/api/roles/update',
    async (
      _key: string,
      { arg }: { arg: { id: string; name: string; description: string | null } }
    ) => {
      return api.request<{ role: CustomRole }>(`/api/roles?id=${arg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: arg.name,
          description: arg.description,
        }),
      })
    }
  )

  const { trigger: updateRolePermissionsTrigger } = useSWRMutation(
    '/api/roles/permissions',
    async (
      _key: string,
      { arg }: { arg: { id: string; permissions: Array<{ resource: string; action: string; allowed: boolean }> } }
    ) => {
      return api.request<{ role: CustomRole }>(`/api/roles?id=${arg.id}&action=permissions`, {
        method: 'PATCH',
        body: JSON.stringify({
          permissions: arg.permissions,
        }),
      })
    }
  )

  const { trigger: deleteRoleTrigger } = useSWRMutation(
    '/api/roles/delete',
    async (_key: string, { arg }: { arg: { id: string } }) => {
      return api.request<{ success: boolean }>(`/api/roles?id=${arg.id}`, {
        method: 'DELETE',
      })
    }
  )

  const existingRoleOptions = useMemo(() => {
    const roles: CustomRole[] = [...(data?.roles || [])].filter((role) => {
      const normalizedName = role.name.trim().toLowerCase()
      return !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
    })
    return roles
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((role) => ({ value: role.id, label: role.name }))
  }, [data?.roles])

  const buildPermissionPayload = useCallback(() => {
    return Object.entries(permissions).flatMap(([resource, actions]) =>
      Object.entries(actions).map(([action, allowed]) => ({
        resource,
        action,
        allowed,
      }))
    )
  }, [permissions])

  const getErrorMessage = (error: unknown, fallback: string) => {
    if (error instanceof Error && error.message) return error.message
    return fallback
  }

  useEffect(() => {
    if (editingRole) {
      setForm({
        name: editingRole.name,
        description: editingRole.description || '',
      })

      const permMap = buildEmptyPermissions()
      for (const perm of editingRole.permissions) {
        const targets = perm.resource === 'stages'
          ? (['deal_stages', 'lead_stages'] as const)
          : ([perm.resource] as const)

        for (const targetResource of targets) {
          if (permMap[targetResource]?.[perm.action] !== undefined) {
            permMap[targetResource][perm.action] = perm.allowed
          }
        }
      }
      setPermissions(permMap)
    } else {
      setForm({ name: '', description: '' })
      setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
      setPermissions(buildDefaultPermissions())
    }
  }, [buildDefaultPermissions, buildEmptyPermissions, editingRole])

  const hydratePermissionsFromRole = (role: CustomRole) => {
    const permMap = buildEmptyPermissions()
    for (const perm of role.permissions) {
      const targets = perm.resource === 'stages'
        ? (['deal_stages', 'lead_stages'] as const)
        : ([perm.resource] as const)

      for (const targetResource of targets) {
        if (permMap[targetResource]?.[perm.action] !== undefined) {
          permMap[targetResource][perm.action] = perm.allowed
        }
      }
    }
    setPermissions(permMap)
  }

  const handleRolePickerChange = (value: string) => {
    setSelectedRoleIdForCreate(value)

    if (value === NEW_ROLE_VALUE) {
      setForm({ name: '', description: '' })
      setPermissions(buildDefaultPermissions())
      return
    }

    const roles: CustomRole[] = data?.roles || []
    const selected = roles.find((role) => role.id === value)
    if (!selected) return

    setForm({
      name: selected.name,
      description: selected.description || '',
    })
    hydratePermissionsFromRole(selected)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Rol nomini tanlang')
      return
    }

    setSaving(true)
    try {
      const permArray = buildPermissionPayload()
      if (editingRole) {
        await updateRoleTrigger({
          id: editingRole.id,
          name: form.name,
          description: form.description || null,
        })
        await updateRolePermissionsTrigger({
          id: editingRole.id,
          permissions: permArray,
        })
        toast.success('Rol va ruxsatlar saqlandi')
      } else if (selectedRoleIdForCreate !== NEW_ROLE_VALUE) {
        await updateRoleTrigger({
          id: selectedRoleIdForCreate,
          name: form.name,
          description: form.description || null,
        })
        await updateRolePermissionsTrigger({
          id: selectedRoleIdForCreate,
          permissions: permArray,
        })
        toast.success('Tanlangan rol uchun ruxsatlar saqlandi')
      } else {
        await createRoleTrigger({
          name: form.name,
          description: form.description || null,
          permissions: permArray,
        })
        toast.success('Yangi rol yaratildi')
      }

      await mutateRoles()
      setIsDialogOpen(false)
      setEditingRole(null)
      setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
      setActiveTab('details')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Rolni saqlashda xatolik'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Rolni o\'chirishni xohlaysizmi?')) return

    try {
      await deleteRoleTrigger({ id })
      await mutateRoles()
      toast.success('Rol o\'chirildi')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Rolni o\'chirishda xatolik'))
    }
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

  const roles: CustomRole[] = (data?.roles || []).filter((role) => {
    const normalizedName = role.name.trim().toLowerCase()
    return !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
  })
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
        <Button
          onClick={() => {
            setEditingRole(null)
            setForm({ name: '', description: '' })
            setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
            setPermissions(buildDefaultPermissions())
            setActiveTab('details')
            setIsDialogOpen(true)
          }}
        >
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
                    disabled={role.name.trim().toLowerCase() === 'admin'}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open)
          if (!open) {
            setEditingRole(null)
            setForm({ name: '', description: '' })
            setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
            setPermissions(buildDefaultPermissions())
            setActiveTab('details')
          }
        }}
      >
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
                  {editingRole ? (
                    <Input value={form.name} disabled />
                  ) : (
                    <div className="space-y-2">
                      <Select
                        value={selectedRoleIdForCreate}
                        onValueChange={handleRolePickerChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Rolni tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol</SelectItem>
                          {existingRoleOptions.map((roleOption) => (
                            <SelectItem key={roleOption.value} value={roleOption.value}>
                              {roleOption.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {selectedRoleIdForCreate === NEW_ROLE_VALUE && (
                        <Input
                          value={form.name}
                          onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                          placeholder="Yangi rol nomi"
                        />
                      )}
                    </div>
                  )}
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
              </TabsContent>
            </Tabs>
          </div>

          <DialogFooter className="shrink-0 pt-4 border-t border-border mt-2">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleSave} disabled={!form.name || saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {activeTab === 'permissions' ? 'Ruxsatlar bilan saqlash' : 'Saqlash'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
