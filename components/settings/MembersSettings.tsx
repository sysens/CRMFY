'use client'

import { useEffect, useState, useRef } from 'react'
import { Loader2, UserPlus, Trash, Shield, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Role } from '@prisma/client'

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

interface Member {
  id: string
  role: Role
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

const MembersSettings = () => {
  const [members, setMembers] = useState<Member[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<Role | null>(null)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>(Role.agent)
  const [inviteBranchId, setInviteBranchId] = useState<string | 'none'>('none')
  const [inviteDeptId, setInviteDeptId] = useState<string | 'none'>('none')
  const [inviting, setInviting] = useState(false)
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null)

  const inviteBranchIdRef = useRef(inviteBranchId)
  useEffect(() => {
    inviteBranchIdRef.current = inviteBranchId
  }, [inviteBranchId])

  useEffect(() => {
    void loadMembers()
    void loadBranchesAndDepts()
    void loadCurrentUser()

    const handleUpdate = () => {
      void loadBranchesAndDepts()
      if (inviteBranchIdRef.current !== 'none') {
        void fetchDeptsForBranch(inviteBranchIdRef.current)
      }
    }

    window.addEventListener('crm:branches-updated', handleUpdate)
    window.addEventListener('crm:profile-updated', loadMembers)
    return () => {
      window.removeEventListener('crm:branches-updated', handleUpdate)
      window.removeEventListener('crm:profile-updated', loadMembers)
    }
  }, [])

  const loadCurrentUser = async () => {
    try {
      const res = await fetch('/api/me')
      const data = await res.json()
      if (data.membership) {
        setCurrentUserRole(data.membership.role)
      }
    } catch (err) {}
  }

  const loadBranchesAndDepts = async () => {
    try {
      const bRes = await fetch('/api/branches')
      const bData = await bRes.json()
      if (bData.branches) setBranches(bData.branches)

      // Fetch all departments for all branches to have them ready
      // For simplicity, we can fetch on demand or fetch all if count is small
      // Let's just fetch all for now or fetch based on selected branch
    } catch (err) {}
  }

  const fetchDeptsForBranch = async (branchId: string) => {
    if (branchId === 'none') {
      setDepartments([])
      return
    }
    try {
      const res = await fetch(`/api/departments?branchId=${branchId}`)
      const data = await res.json()
      if (data.departments) setDepartments(data.departments)
    } catch (err) {}
  }

  const loadMembers = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/workspace/members')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load members')
      setMembers(data.members)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    } finally {
      setLoading(false)
    }
  }

    const handleInvite = async () => {
      if (!inviteEmail.trim()) return
      setInviting(true)
      setError(null)
      setLastInviteLink(null)
      try {
        const res = await fetch('/api/settings/workspace/members', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            email: inviteEmail.trim(), 
            role: inviteRole,
            branchId: inviteBranchId === 'none' ? null : inviteBranchId,
            departmentId: inviteDeptId === 'none' ? null : inviteDeptId,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to invite member')
        
        if (data.setupLink) {
          setLastInviteLink(data.setupLink)
        }

        setInviteEmail('')
        await loadMembers()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to invite member')
      } finally {
        setInviting(false)
      }
    }

    const handleUpdateMember = async (memberId: string, updates: { role?: Role, branchId?: string | null, departmentId?: string | null }) => {
      setError(null)
      try {
        const res = await fetch('/api/settings/workspace/members', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberId, ...updates }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to update member')
        await loadMembers()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update member')
      }
    }


  const handleRemove = async (memberId: string) => {
    if (!confirm('Ushbu xodimni olib tashlamoqchimisiz?')) return
    setError(null)
    try {
      const res = await fetch(`/api/settings/workspace/members?id=${memberId}`, {
        method: 'DELETE',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to remove member')
      await loadMembers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    }
  }

  const getRoleIcon = (role: Role) => {
    switch (role) {
      case Role.admin:
        return <ShieldAlert className="h-4 w-4 text-red-500" />
      case Role.manager:
        return <ShieldCheck className="h-4 w-4 text-blue-500" />
      case Role.agent:
        return <Shield className="h-4 w-4 text-emerald-500" />
      default:
        return null
    }
  }

    return (
      <Card>
        <CardHeader>
        <CardTitle>Jamoa a'zolari</CardTitle>
            <CardDescription>Jamoangizni boshqaring, yangi a'zolarni taklif qiling va kirish huquqlarini nazorat qiling.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {currentUserRole === Role.admin && (
            <div className="rounded-lg border border-border bg-muted p-4 space-y-4">
              <div className="text-sm font-medium text-foreground">Yangi a'zo taklif qilish</div>
              <div className="flex flex-wrap gap-3 items-end">
                <div className="space-y-1 flex-1 min-w-[200px]">
                    <Label htmlFor="invite-email">Email manzili</Label>
                    <Input
                      id="invite-email"
                      type="email"
                      placeholder="foydalanuvchi@misol.uz"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1 w-32">
                    <Label htmlFor="invite-role">Rol</Label>
                  <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as Role)}>
                      <SelectTrigger id="invite-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={Role.admin}>Admin</SelectItem>
                      <SelectItem value={Role.manager}>Manager</SelectItem>
                      <SelectItem value={Role.agent}>Agent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 w-44">
                  <Label>Filial</Label>
                  <Select value={inviteBranchId} onValueChange={(v) => { setInviteBranchId(v); fetchDeptsForBranch(v); setInviteDeptId('none'); }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filialni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {branches.map(b => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 w-44">
                  <Label>Bo'lim</Label>
                  <Select value={inviteDeptId} onValueChange={setInviteDeptId} disabled={inviteBranchId === 'none'}>
                    <SelectTrigger>
                      <SelectValue placeholder="Bo'limni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {departments.map(d => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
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
            <div className="text-sm font-medium text-foreground">Ish maydoni a'zolari</div>
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> A'zolar yuklanmoqda...
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
                {members.map((member) => (
                  <div key={member.id} className="flex items-center justify-between p-4 bg-card first:rounded-t-lg last:rounded-b-lg">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                         <span className="font-medium text-foreground">{member.user.name || 'Nomsiz foydalanuvchi'}</span>
                         {getRoleIcon(member.role)}
                      </div>
                      <div className="text-sm text-muted-foreground">{member.user.email}</div>
                        <div className="flex gap-2 mt-1">
                          <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground">
                            {member.branch?.name || 'Filial tanlanmagan'}
                          </span>
                          <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground">
                            {member.department?.name || 'Bo\'lim tanlanmagan'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Select 
                          value={member.role} 
                          onValueChange={(v) => handleUpdateMember(member.id, { role: v as Role })}
                          disabled={currentUserRole !== Role.admin}
                        >
                          <SelectTrigger className="w-28 h-8">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={Role.admin}>Admin</SelectItem>
                            <SelectItem value={Role.manager}>Manager</SelectItem>
                            <SelectItem value={Role.agent}>Agent</SelectItem>
                          </SelectContent>
                        </Select>

                        <Select 
                          value={member.branchId || 'none'} 
                          onValueChange={(v) => handleUpdateMember(member.id, { branchId: v === 'none' ? null : v, departmentId: null })}
                          disabled={currentUserRole !== Role.admin}
                        >
                          <SelectTrigger className="w-36 h-8">
                            <SelectValue placeholder="Filial" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Filial yo'q</SelectItem>
                            {branches.map(b => (
                              <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {currentUserRole === Role.admin && (
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-600" onClick={() => void handleRemove(member.id)}>
                            <Trash className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                ))}

              {members.length === 0 && (
                <div className="p-8 text-center text-sm text-muted-foreground italic">A'zolar topilmadi.</div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default MembersSettings
