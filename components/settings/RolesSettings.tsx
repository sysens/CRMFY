'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import useSWR from 'swr'
import useSWRMutation from 'swr/mutation'
import {
  Edit,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'

import { api, ApiError } from '@/lib/client/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

const ROLES_KEY = '/api/roles?includePermissions=true'
const NEW_ROLE_VALUE = '__new_role__'
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

interface RolesResponse {
  roles: CustomRole[]
  resources: string[]
  actions: string[]
  viewer?: {
    isWorkspaceAdmin: boolean
    roleId: string | null
  }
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
  /** Admin tizim roli — hamma uchun qulflangan */
  isSystem?: boolean
  /** So'rov yuboruvchiga biriktirilgan rol */
  isCurrentUserRole?: boolean
  /** Server tomonidan tahrirlash taqiqlangan (admin roli yoki admin bo'lmagan foydalanuvchining o'z roli) */
  isLocked?: boolean
}

function isRoleLocked(role: CustomRole | null | undefined): boolean {
  if (!role) return false
  return Boolean(role.isLocked || role.isSystem || role.name.trim().toLowerCase() === 'admin')
}

function getLockReason(role: CustomRole): string {
  if (role.isSystem || role.name.trim().toLowerCase() === 'admin') {
    return "Admin roli tizim roli: uning ruxsatlarini o'zgartirib yoki o'chirib bo'lmaydi."
  }
  return "Bu rol sizga biriktirilgan — o'z rolingizni tahrirlay olmaysiz."
}

type PermissionMatrix = Record<string, Record<string, boolean>>

const RESOURCE_LABELS: Record<string, string> = {
  deals: 'Bitimlar',
  deal_stages: 'Bitim bosqichlari',
  leads: 'Lidlar',
  lead_stages: 'Lid bosqichlari',
  applications: 'Arizalar',
  contacts: 'Mijozlar',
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
  view: "Ko'rish",
  create: 'Yaratish',
  edit: 'Tahrirlash',
  delete: "O'chirish",
  export: 'Export',
  view_all: "Barchasini ko'rish",
  create_all: 'Barchasida yaratish',
  edit_all: 'Barchasini tahrirlash',
  delete_all: "Barchasini o'chirish",
}

export default function RolesSettings() {
  const { confirmAsync } = useConfirmDialog()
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
      {
        arg,
      }: {
        arg: {
          name: string
          description: string | null
          permissions: Array<{ resource: string; action: string; allowed: boolean }>
        }
      }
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
      {
        arg,
      }: {
        arg: {
          id: string
          permissions: Array<{ resource: string; action: string; allowed: boolean }>
        }
      }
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
      return !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName) && !isRoleLocked(role)
    })

    return roles
      .sort((left, right) => left.name.localeCompare(right.name))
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

  // 403 da api.request ogohlantirish toast'ini o'zi ko'rsatadi — ikkinchi toast chiqarmaymiz.
  const notifyError = (error: unknown, fallback: string) => {
    if (error instanceof ApiError && error.status === 403) return
    toast.error(getErrorMessage(error, fallback))
  }

  const editingRoleLocked = isRoleLocked(editingRole)

  useEffect(() => {
    if (editingRole) {
      setForm({
        name: editingRole.name,
        description: editingRole.description || '',
      })

      const permissionMap = buildEmptyPermissions()
      for (const permission of editingRole.permissions) {
        const targets =
          permission.resource === 'stages'
            ? (['deal_stages', 'lead_stages'] as const)
            : ([permission.resource] as const)

        for (const targetResource of targets) {
          if (permissionMap[targetResource]?.[permission.action] !== undefined) {
            permissionMap[targetResource][permission.action] = permission.allowed
          }
        }
      }
      setPermissions(permissionMap)
    } else {
      setForm({ name: '', description: '' })
      setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
      setPermissions(buildDefaultPermissions())
    }
  }, [buildDefaultPermissions, buildEmptyPermissions, editingRole])

  const hydratePermissionsFromRole = (role: CustomRole) => {
    const permissionMap = buildEmptyPermissions()
    for (const permission of role.permissions) {
      const targets =
        permission.resource === 'stages'
          ? (['deal_stages', 'lead_stages'] as const)
          : ([permission.resource] as const)

      for (const targetResource of targets) {
        if (permissionMap[targetResource]?.[permission.action] !== undefined) {
          permissionMap[targetResource][permission.action] = permission.allowed
        }
      }
    }
    setPermissions(permissionMap)
  }

  const handleRolePickerChange = (value: string) => {
    setSelectedRoleIdForCreate(value)

    if (value === NEW_ROLE_VALUE) {
      setForm({ name: '', description: '' })
      setPermissions(buildDefaultPermissions())
      return
    }

    const roles: CustomRole[] = data?.roles || []
    const selectedRole = roles.find((role) => role.id === value)
    if (!selectedRole) return

    setForm({
      name: selectedRole.name,
      description: selectedRole.description || '',
    })
    hydratePermissionsFromRole(selectedRole)
  }

  const handleSave = async () => {
    if (editingRoleLocked) {
      setIsDialogOpen(false)
      return
    }

    if (!form.name.trim()) {
      toast.error('Rol nomini tanlang')
      return
    }

    setSaving(true)
    try {
      const permissionArray = buildPermissionPayload()

      if (editingRole) {
        await updateRoleTrigger({
          id: editingRole.id,
          name: form.name,
          description: form.description || null,
        })
        await updateRolePermissionsTrigger({
          id: editingRole.id,
          permissions: permissionArray,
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
          permissions: permissionArray,
        })
        toast.success('Tanlangan rol uchun ruxsatlar saqlandi')
      } else {
        await createRoleTrigger({
          name: form.name,
          description: form.description || null,
          permissions: permissionArray,
        })
        toast.success('Yangi rol yaratildi')
      }

      await mutateRoles()
      setIsDialogOpen(false)
      setEditingRole(null)
      setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
      setActiveTab('details')
    } catch (error) {
      notifyError(error, 'Rolni saqlashda xatolik')
      if (error instanceof ApiError && error.status === 403) {
        await mutateRoles()
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Rolni o'chirish",
      message: "Rolni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    try {
      await deleteRoleTrigger({ id })
      await mutateRoles()
      toast.success("Rol o'chirildi")
    } catch (error) {
      notifyError(error, "Rolni o'chirishda xatolik")
    }
  }

  const togglePermission = (resource: string, action: string) => {
    if (editingRoleLocked) return
    setPermissions((current) => ({
      ...current,
      [resource]: {
        ...current[resource],
        [action]: !current[resource]?.[action],
      },
    }))
  }

  const roles: CustomRole[] = (data?.roles || []).filter((role) => {
    const normalizedName = role.name.trim().toLowerCase()
    return !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
  })
  const resources: string[] = data?.resources || []
  const actions: string[] = data?.actions || []

  const totalGrantedPermissions = useMemo(
    () =>
      roles.reduce(
        (count, role) => count + role.permissions.filter((permission) => permission.allowed).length,
        0
      ),
    [roles]
  )
  const defaultRolesCount = useMemo(
    () => roles.filter((role) => role.isDefault).length,
    [roles]
  )
  const selectedTemplateRoleLabel = existingRoleOptions.find(
    (roleOption) => roleOption.value === selectedRoleIdForCreate
  )?.label

  return (
    <Card className="border-border/80 bg-neutral-50/80 dark:bg-neutral-900/60 shadow-sm">
      <CardHeader className="gap-5 border-b border-border/70">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-xl">
              <Shield className="size-5 text-orange-500" />
              Rollar va ruxsatlar
            </CardTitle>
            <CardDescription className="max-w-2xl text-sm leading-6">
              Xodimlar uchun maxsus rollarni va resurslar bo‘yicha kirish huquqlarini boshqaring.
              Mavjud CRUD oqimi saqlanadi, faqat boshqaruv ko‘rinishi tozalandi.
            </CardDescription>
          </div>

          <Button
            className="rounded-2xl"
            onClick={() => {
              setEditingRole(null)
              setForm({ name: '', description: '' })
              setSelectedRoleIdForCreate(NEW_ROLE_VALUE)
              setPermissions(buildDefaultPermissions())
              setActiveTab('details')
              setIsDialogOpen(true)
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            Rol qo'shish
          </Button>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <Card className="rounded-2xl border-border/70 bg-neutral-50/70 dark:bg-neutral-950/70 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-500">
                <Shield className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                  Rollar
                </p>
                <p className="text-2xl font-semibold">{roles.length}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-border/70 bg-neutral-50/70 dark:bg-neutral-950/70 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                <KeyRound className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                  Berilgan ruxsatlar
                </p>
                <p className="text-2xl font-semibold">{totalGrantedPermissions}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-border/70 bg-neutral-50/70 dark:bg-neutral-950/70 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-300">
                <Sparkles className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                  Default rollar
                </p>
                <p className="text-2xl font-semibold">{defaultRolesCount}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </CardHeader>

      <CardContent className="pt-6">
        {isLoading ? (
          <div className="flex items-center justify-center py-14">
            <Loader2 className="size-6 animate-spin" />
          </div>
        ) : roles.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 px-6 py-14 text-center">
            <Lock className="mx-auto mb-3 size-10 text-neutral-500/60 dark:text-neutral-400/60" />
            <p className="text-base font-medium">Maxsus rollar topilmadi</p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Birinchi rolni yaratib, jamoa uchun ruxsat matritsasini boshqarishni boshlang.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {roles.map((role) => {
              const grantedPermissions = role.permissions.filter((permission) => permission.allowed).length

              return (
                <Card
                  key={role.id}
                  className="rounded-3xl border-border/70 bg-neutral-50/70 dark:bg-neutral-950/70 shadow-none transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800/20"
                >
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-4">
                        <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-500">
                          <Shield className="size-5" />
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-base font-semibold">{role.name}</p>
                            {role.isDefault ? (
                              <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-[11px]">
                                Default
                              </Badge>
                            ) : null}
                            {isRoleLocked(role) ? (
                              <Badge variant="outline" className="gap-1 rounded-full px-2.5 py-0.5 text-[11px]" title={getLockReason(role)}>
                                <Lock className="size-3" />
                                {role.isCurrentUserRole && !role.isSystem ? 'Sizning rolingiz' : 'Tizim roli'}
                              </Badge>
                            ) : null}
                          </div>
                          {role.description ? (
                            <p className="text-sm leading-6 text-neutral-500 dark:text-neutral-400">{role.description}</p>
                          ) : (
                            <p className="text-sm text-neutral-500 dark:text-neutral-400">Tavsif kiritilmagan.</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="icon"
                          className="rounded-2xl"
                          title={isRoleLocked(role) ? "Ko'rish (tahrirlash mumkin emas)" : 'Tahrirlash'}
                          onClick={() => {
                            setEditingRole(role)
                            setActiveTab(isRoleLocked(role) ? 'permissions' : 'details')
                            setIsDialogOpen(true)
                          }}
                        >
                          {isRoleLocked(role) ? <Lock className="size-4" /> : <Edit className="size-4" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="rounded-2xl text-destructive hover:text-destructive"
                          onClick={() => handleDelete(role.id)}
                          disabled={isRoleLocked(role)}
                          title={isRoleLocked(role) ? getLockReason(role) : "O'chirish"}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>

                    <Separator className="my-4" />

                    <div className="flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                          Faol ruxsatlar
                        </p>
                        <p className="mt-1 text-lg font-semibold">{grantedPermissions}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                          Resurslar
                        </p>
                        <p className="mt-1 text-lg font-semibold">{resources.length}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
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
        <DialogContent className="!flex max-h-[88vh] max-w-4xl flex-col overflow-hidden rounded-xl border-border/80 p-0">
          <DialogHeader className="shrink-0 border-b border-border/70 px-6 py-5">
            <DialogTitle className="text-xl">
              {editingRole ? (editingRoleLocked ? "Rolni ko'rish" : 'Rolni tahrirlash') : 'Yangi rol'}
            </DialogTitle>
            <DialogDescription className="max-w-2xl text-sm leading-6">
              {editingRole && editingRoleLocked
                ? getLockReason(editingRole)
                : 'Rol ma’lumotlari va permission matritsasini shu oynada boshqaring.'}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
              <TabsList className="grid w-full max-w-md grid-cols-2 rounded-2xl">
                <TabsTrigger value="details">Asosiy</TabsTrigger>
                <TabsTrigger value="permissions">Ruxsatlar</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="m-0">
                <Card className="rounded-3xl border-border/70 shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Rol ma’lumotlari</CardTitle>
                    <CardDescription>
                      Rol nomi, tavsifi va kerak bo‘lsa mavjud roldan nusxa olish shu yerda sozlanadi.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="space-y-2">
                      <Label>Rol nomi</Label>
                      {editingRole ? (
                        <Input value={form.name} disabled />
                      ) : (
                        <div className="space-y-3">
                          <Select
                            value={selectedRoleIdForCreate}
                            onValueChange={handleRolePickerChange}
                          >
                            <SelectTrigger className="rounded-2xl">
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
                          {selectedRoleIdForCreate !== NEW_ROLE_VALUE ? (
                            <div className="rounded-2xl border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 px-4 py-3 text-sm text-neutral-500 dark:text-neutral-400">
                              <span className="font-medium text-neutral-950 dark:text-neutral-50">{selectedTemplateRoleLabel}</span>{' '}
                              rolidan permission va tavsif nusxa olinadi.
                            </div>
                          ) : null}
                          {selectedRoleIdForCreate === NEW_ROLE_VALUE ? (
                            <Input
                              value={form.name}
                              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                              placeholder="Yangi rol nomi"
                              className="rounded-2xl"
                            />
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label>Tavsif</Label>
                      <Textarea
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Rol haqida qisqacha"
                        rows={4}
                        className="min-h-28 rounded-2xl"
                        disabled={editingRoleLocked}
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="permissions" className="m-0">
                <Card className="rounded-3xl border-border/70 shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Permission matrix</CardTitle>
                    <CardDescription>
                      Har bir resurs bo‘yicha amallarni belgilang. Belgilar darhol state’da saqlanadi, yakunda umumiy saqlash tugmasi ishlaydi.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto rounded-2xl border border-border/70">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-neutral-200/30 dark:bg-neutral-800/30">
                            <TableHead className="w-[220px]">Resurs</TableHead>
                            {actions.map((action) => (
                              <TableHead key={action} className="text-center">
                                {ACTION_LABELS[action] || action}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {resources.map((resource) => (
                            <TableRow key={resource}>
                              <TableCell className="font-medium">
                                {RESOURCE_LABELS[resource] || resource}
                              </TableCell>
                              {actions.map((action) => (
                                <TableCell key={action} className="text-center">
                                  <div className="flex justify-center">
                                    <Checkbox
                                      checked={permissions[resource]?.[action] || false}
                                      onCheckedChange={() => togglePermission(resource, action)}
                                      disabled={editingRoleLocked}
                                    />
                                  </div>
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>

          <DialogFooter className="shrink-0 border-t border-border/70 px-6 py-4">
            <Button
              variant="outline"
              className="rounded-2xl"
              onClick={() => setIsDialogOpen(false)}
            >
              {editingRoleLocked ? 'Yopish' : 'Bekor qilish'}
            </Button>
            {editingRoleLocked ? null : (
              <Button className="rounded-2xl" onClick={handleSave} disabled={!form.name || saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {activeTab === 'permissions' ? 'Ruxsatlar bilan saqlash' : 'Saqlash'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
