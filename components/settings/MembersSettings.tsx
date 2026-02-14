'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, UserPlus, Trash, Shield, ShieldAlert } from 'lucide-react'
import { Role } from '@prisma/client'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface CustomRole {
  id: string
  name: string
  description?: string | null
  isDefault?: boolean
}

interface Member {
  id: string
  role: Role
  customRoleId?: string | null
  customRole?: CustomRole | null
  branchId: string | null
  departmentId: string | null
  user: {
    id: string
    email: string
    name: string | null
  }
  branch?: {
    id: string
    name: string
  }
  department?: {
    id: string
    name: string
  }
}

interface Branch {
  id: string
  name: string
}

interface Department {
  id: string
  name: string
  branchId: string
}

const NEW_ROLE_VALUE = '__new_role__'
const UNASSIGNED_ROLE_VALUE = '__unassigned_role__'
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

const MembersSettings = () => {
  const [members, setMembers] = useState<Member[]>([])
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<Role | null>(null)
  const [membersPermissions, setMembersPermissions] = useState<Record<string, boolean>>({})
  const [workspaceHasBranches, setWorkspaceHasBranches] = useState(true)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRoleSelection, setInviteRoleSelection] = useState<string>('admin')
  const [inviteNewRoleName, setInviteNewRoleName] = useState('')
  const [inviteBranchId, setInviteBranchId] = useState<string | 'none'>('none')
  const [inviteDeptId, setInviteDeptId] = useState<string | 'none'>('none')
  const [inviting, setInviting] = useState(false)
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null)

  const inviteBranchIdRef = useRef(inviteBranchId)
  useEffect(() => {
    inviteBranchIdRef.current = inviteBranchId
  }, [inviteBranchId])

  const selectableCustomRoles = useMemo(
    () =>
      customRoles.filter((r) => {
        const normalizedName = r.name.trim().toLowerCase()
        return normalizedName !== 'admin' && !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
      }),
    [customRoles]
  )

  const showForbiddenToast = (message?: string) => {
    toast.warning(message || "Sizda bu amalni bajarish huquqi yo'q")
  }

  const canViewMembers = !!membersPermissions.view || currentUserRole === Role.admin
  const canCreateMembers = !!membersPermissions.create || currentUserRole === Role.admin
  const canEditMembers = !!membersPermissions.edit || currentUserRole === Role.admin
  const canDeleteMembers = !!membersPermissions.delete || currentUserRole === Role.admin

  useEffect(() => {
    void Promise.all([loadMembers(), loadCurrentUser(), loadCustomRoles(), loadPermissions()])

    const handleUpdate = () => {
      void loadCurrentUser()
      void loadPermissions()
      if (workspaceHasBranches) {
        void loadBranches()
      }
      void loadCustomRoles()
      if (inviteBranchIdRef.current !== 'none') {
        void fetchDeptsForBranch(inviteBranchIdRef.current)
      }
    }

    const handleProfileUpdate = () => {
      void loadMembers()
      void loadCurrentUser()
      void loadCustomRoles()
      void loadPermissions()
    }

    window.addEventListener('crm:branches-updated', handleUpdate)
    window.addEventListener('crm:profile-updated', handleProfileUpdate)

    return () => {
      window.removeEventListener('crm:branches-updated', handleUpdate)
      window.removeEventListener('crm:profile-updated', handleProfileUpdate)
    }
  }, [workspaceHasBranches])

  const loadPermissions = async () => {
    try {
      const res = await fetch('/api/me/permissions', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        setMembersPermissions({})
        return
      }
      setMembersPermissions(data.permissions?.members || {})
    } catch {
      setMembersPermissions({})
    }
  }

  useEffect(() => {
    if (workspaceHasBranches) {
      void loadBranches()
      return
    }

    setBranches([])
    setDepartments([])
    setInviteBranchId('none')
    setInviteDeptId('none')
  }, [workspaceHasBranches])

  const loadCurrentUser = async () => {
    try {
      const res = await fetch('/api/me', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        setCurrentUserRole(null)
        return
      }
      if (typeof data.workspace?.hasBranches === 'boolean') {
        setWorkspaceHasBranches(data.workspace.hasBranches)
      }
      if (data.membership?.role) {
        setCurrentUserRole(data.membership.role as Role)
      }
    } catch {
      setCurrentUserRole(null)
    }
  }

  const loadCustomRoles = async () => {
    try {
      const res = await fetch('/api/roles?includePermissions=false', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      setCustomRoles(Array.isArray(data.roles) ? data.roles : [])
    } catch {
      setCustomRoles([])
    }
  }

  const loadBranches = async () => {
    if (!workspaceHasBranches) return
    try {
      const bRes = await fetch('/api/branches', { credentials: 'include', cache: 'no-store' })
      const bData = await bRes.json().catch(() => ({}))
      if (!bRes.ok) {
        if (bRes.status === 401 || bRes.status === 403) {
          showForbiddenToast(typeof bData.error === 'string' ? bData.error : undefined)
        }
        return
      }
      if (bData.branches) setBranches(bData.branches)
    } catch {}
  }

  const fetchDeptsForBranch = async (branchId: string) => {
    if (!workspaceHasBranches || branchId === 'none') {
      setDepartments([])
      return
    }
    try {
      const res = await fetch(`/api/departments?branchId=${branchId}`, { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      if (data.departments) setDepartments(data.departments)
    } catch {}
  }

  const loadMembers = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/workspace/members', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || 'Failed to load members')
      }
      setMembers(data.members)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    } finally {
      setLoading(false)
    }
  }

  const buildRolePayload = (selection: string, newRoleName?: string) => {
    if (selection === 'admin') {
      return { type: 'admin' as const }
    }

    if (selection === UNASSIGNED_ROLE_VALUE) {
      throw new Error('Rolni tanlang')
    }

    if (selection === NEW_ROLE_VALUE) {
      const trimmed = (newRoleName || '').trim()
      if (!trimmed) {
        throw new Error('Yangi rol nomini kiriting')
      }
      return { type: 'custom' as const, customRoleName: trimmed }
    }

    if (selection.startsWith('role:')) {
      const roleId = selection.replace('role:', '')
      if (!roleId) {
        throw new Error('Rolni tanlang')
      }
      return { type: 'custom' as const, customRoleId: roleId }
    }

    throw new Error('Rolni tanlang')
  }

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return
    setInviting(true)
    setError(null)
    setLastInviteLink(null)
    try {
      const rolePayload = buildRolePayload(inviteRoleSelection, inviteNewRoleName)
      const res = await fetch('/api/settings/workspace/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: rolePayload,
          branchId: workspaceHasBranches ? (inviteBranchId === 'none' ? null : inviteBranchId) : null,
          departmentId: workspaceHasBranches ? (inviteDeptId === 'none' ? null : inviteDeptId) : null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || 'Failed to invite member')
      }

      if (data.setupLink) {
        setLastInviteLink(data.setupLink)
      }

      setInviteEmail('')
      setInviteRoleSelection('admin')
      setInviteNewRoleName('')
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite member')
    } finally {
      setInviting(false)
    }
  }

  const handleUpdateMember = async (
    memberId: string,
    updates: {
      role?: { type: 'admin' } | { type: 'custom'; customRoleId?: string; customRoleName?: string }
      branchId?: string | null
      departmentId?: string | null
    }
  ) => {
    setError(null)
    try {
      const res = await fetch('/api/settings/workspace/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ memberId, ...updates }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || 'Failed to update member')
      }
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member')
    }
  }

  const handleRoleChange = async (member: Member, value: string) => {
    if (value === UNASSIGNED_ROLE_VALUE) {
      return
    }

    if (value === NEW_ROLE_VALUE) {
      const roleName = window.prompt("Yangi rol nomini kiriting")
      if (!roleName?.trim()) return
      await handleUpdateMember(member.id, { role: { type: 'custom', customRoleName: roleName.trim() } })
      return
    }

    if (value === 'admin') {
      await handleUpdateMember(member.id, { role: { type: 'admin' } })
      return
    }

    if (value.startsWith('role:')) {
      const roleId = value.replace('role:', '')
      await handleUpdateMember(member.id, { role: { type: 'custom', customRoleId: roleId } })
    }
  }

  const handleRemove = async (memberId: string) => {
    if (!confirm("Ushbu xodimni olib tashlamoqchimisiz?")) return
    setError(null)
    try {
      const res = await fetch(`/api/settings/workspace/members?id=${memberId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || 'Failed to remove member')
      }
      await loadMembers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    }
  }

  const getRoleIcon = (role: Role) => {
    if (role === Role.admin) {
      return <ShieldAlert className="h-4 w-4 text-red-500" />
    }
    return <Shield className="h-4 w-4 text-emerald-500" />
  }

  const getMemberRoleName = (member: Member) => {
    if (member.role === Role.admin) return 'Admin'
    const normalizedCustomRoleName = member.customRole?.name?.trim().toLowerCase() || ''
    if (LEGACY_RESERVED_ROLE_NAMES.has(normalizedCustomRoleName)) return 'Rol biriktirilmagan'
    return member.customRole?.name || 'Rol biriktirilmagan'
  }

  const getMemberRoleSelectValue = (member: Member) => {
    if (member.role === Role.admin) return 'admin'
    const normalizedCustomRoleName = member.customRole?.name?.trim().toLowerCase() || ''
    if (LEGACY_RESERVED_ROLE_NAMES.has(normalizedCustomRoleName)) return UNASSIGNED_ROLE_VALUE
    if (member.customRole?.id) return `role:${member.customRole.id}`
    return UNASSIGNED_ROLE_VALUE
  }

  if (!loading && !canViewMembers) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Jamoa a&apos;zolari</CardTitle>
          <CardDescription>Bu bo&apos;limga kirish huquqingiz yo&apos;q.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Jamoa a&apos;zolari</CardTitle>
        <CardDescription>Jamoangizni boshqaring, yangi a&apos;zolarni taklif qiling va kirish huquqlarini nazorat qiling.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {canCreateMembers && (
          <div className="rounded-lg border border-border bg-muted p-4 space-y-4">
            <div className="text-sm font-medium text-foreground">Yangi a&apos;zo taklif qilish</div>
            <div className="flex flex-wrap gap-3 items-end">
              <div className="space-y-1 flex-1 min-w-[220px]">
                <Label htmlFor="invite-email">Email manzili</Label>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="foydalanuvchi@misol.uz"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1 min-w-[220px]">
                <Label htmlFor="invite-role">Rol</Label>
                <Select value={inviteRoleSelection} onValueChange={setInviteRoleSelection}>
                  <SelectTrigger id="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    {selectableCustomRoles.map((r) => (
                      <SelectItem key={r.id} value={`role:${r.id}`}>
                        {r.name}
                      </SelectItem>
                    ))}
                    <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {inviteRoleSelection === NEW_ROLE_VALUE && (
                <div className="space-y-1 min-w-[220px]">
                  <Label htmlFor="invite-new-role">Yangi rol nomi</Label>
                  <Input
                    id="invite-new-role"
                    value={inviteNewRoleName}
                    onChange={(e) => setInviteNewRoleName(e.target.value)}
                    placeholder="Masalan: operator"
                  />
                </div>
              )}

              {workspaceHasBranches && (
                <div className="space-y-1 w-44">
                  <Label>Filial</Label>
                  <Select value={inviteBranchId} onValueChange={(v) => { setInviteBranchId(v); void fetchDeptsForBranch(v); setInviteDeptId('none') }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filialni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {workspaceHasBranches && (
                <div className="space-y-1 w-44">
                  <Label>Bo&apos;lim</Label>
                  <Select value={inviteDeptId} onValueChange={setInviteDeptId} disabled={inviteBranchId === 'none'}>
                    <SelectTrigger>
                      <SelectValue placeholder="Bo'limni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Button onClick={() => void handleInvite()} disabled={inviting || !inviteEmail.trim()} className="bg-blue-600 hover:bg-blue-700 text-white">
                {inviting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                <span className="ml-2">Taklif qilish</span>
              </Button>
            </div>

            {lastInviteLink && (
              <div className="rounded-md border border-emerald-200 dark:border-emerald-900/30 bg-emerald-50 dark:bg-emerald-900/20 p-4">
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-emerald-800 dark:text-emerald-400 font-medium">Foydalanuvchi muvaffaqiyatli taklif qilindi!</p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-500">Agar email bormasa, ushbu havolani foydalanuvchiga yuboring:</p>
                  <div className="flex gap-2">
                    <Input readOnly value={lastInviteLink} className="h-8 text-xs" />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => {
                        navigator.clipboard.writeText(lastInviteLink)
                        alert('Havola nusxalandi!')
                      }}
                    >
                      Nusxalash
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-200 dark:border-red-900/30 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-400">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div className="text-sm font-medium text-foreground">Ish maydoni a&apos;zolari</div>
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> A&apos;zolar yuklanmoqda...
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {members.map((member) => (
                <div key={member.id} className="flex items-center justify-between p-4 bg-card first:rounded-t-lg last:rounded-b-lg">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{member.user.name || 'Nomsiz foydalanuvchi'}</span>
                      {getRoleIcon(member.role)}
                      <span className="text-xs text-muted-foreground">({getMemberRoleName(member)})</span>
                    </div>
                    <div className="text-sm text-muted-foreground">{member.user.email}</div>
                    {workspaceHasBranches && (
                      <div className="flex gap-2 mt-1">
                        <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground">
                          {member.branch?.name || 'Filial tanlanmagan'}
                        </span>
                        <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground">
                          {member.department?.name || "Bo'lim tanlanmagan"}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <Select
                      value={getMemberRoleSelectValue(member)}
                      onValueChange={(v) => { void handleRoleChange(member, v) }}
                      disabled={!canEditMembers}
                    >
                      <SelectTrigger className="w-48 h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value={UNASSIGNED_ROLE_VALUE}>Rol biriktirilmagan</SelectItem>
                        {selectableCustomRoles.map((r) => (
                          <SelectItem key={r.id} value={`role:${r.id}`}>
                            {r.name}
                          </SelectItem>
                        ))}
                        <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
                      </SelectContent>
                    </Select>

                    {workspaceHasBranches && (
                      <Select
                        value={member.branchId || 'none'}
                        onValueChange={(v) => { void handleUpdateMember(member.id, { branchId: v === 'none' ? null : v, departmentId: null }) }}
                        disabled={!canEditMembers}
                      >
                        <SelectTrigger className="w-36 h-8">
                          <SelectValue placeholder="Filial" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Filial yo&apos;q</SelectItem>
                          {branches.map((b) => (
                            <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    {canDeleteMembers && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-600" onClick={() => void handleRemove(member.id)}>
                        <Trash className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              {members.length === 0 && (
                <div className="p-8 text-center text-sm text-muted-foreground italic">A&apos;zolar topilmadi.</div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default MembersSettings
