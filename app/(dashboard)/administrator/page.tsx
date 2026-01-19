'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'

interface User {
  id: string
  email: string
  name: string | null
  isAdmin: boolean
  createdAt: string
  memberships: {
    workspace: {
      id: string
      name: string
      isPaid: boolean
      trialEndsAt: string | null
    }
  }[]
}

interface CreationResult {
  success: boolean
  magicLink?: string
  warning?: string
}

export default function AdministratorPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)
  const [smtpConfigured, setSmtpConfigured] = useState(true)
  
  const [newUserEmail, setNewUserEmail] = useState('')
  const [newUserName, setNewUserName] = useState('')
  const [hasBranches, setHasBranches] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [creationResult, setCreationResult] = useState<CreationResult | null>(null)

  const [deleteModal, setDeleteModal] = useState<{ open: boolean; user: User | null }>({ open: false, user: null })
  const [isDeleting, setIsDeleting] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/workspaces')
      if (res.status === 401) {
        setIsAdmin(false)
        setLoading(false)
        return
      }
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setUsers(data.users || [])
      setSmtpConfigured(data.smtpConfigured)
      setIsAdmin(true)
    } catch {
      toast.error('Ma\'lumotlarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    return emailRegex.test(email)
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!newUserName.trim() || newUserName.length < 2) {
      toast.error('Ism kamida 2 ta belgidan iborat bo\'lishi kerak')
      return
    }
    
    if (!validateEmail(newUserEmail)) {
      toast.error('Noto\'g\'ri email formati')
      return
    }

    setIsCreating(true)
    setCreationResult(null)
    
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newUserEmail, name: newUserName, hasBranches })
      })
      
      const contentType = res.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        throw new Error(`Server xatosi (status: ${res.status})`)
      }

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create user')
      
      setCreationResult({ success: true, magicLink: data.magicLink, warning: data.warning })
      setNewUserEmail('')
      setNewUserName('')
      setHasBranches(false)
      toast.success('Foydalanuvchi muvaffaqiyatli yaratildi!')
      fetchData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setIsCreating(false)
    }
  }

  const togglePayment = async (workspaceId: string, currentStatus: boolean) => {
    try {
      const res = await fetch(`/api/admin/workspaces/${workspaceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaid: !currentStatus })
      })
      if (res.ok) {
        toast.success(currentStatus ? 'Trial holatiga o\'tkazildi' : 'Pro holatiga o\'tkazildi')
        fetchData()
      }
    } catch {
      toast.error('Yangilashda xatolik')
    }
  }

  const handleDeleteUser = async () => {
    if (!deleteModal.user) return
    
    setIsDeleting(true)
    try {
      const res = await fetch(`/api/admin/workspaces/${deleteModal.user.id}?type=user`, {
        method: 'DELETE'
      })
      if (res.ok) {
        setUsers(users.filter(u => u.id !== deleteModal.user?.id))
        toast.success('Foydalanuvchi o\'chirildi')
        setDeleteModal({ open: false, user: null })
      } else {
        const data = await res.json()
        toast.error(data.error || 'O\'chirishda xatolik')
      }
    } catch {
      toast.error('O\'chirishda xatolik')
    } finally {
      setIsDeleting(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 bg-muted rounded animate-pulse" />
        <div className="bg-card rounded-2xl border border-border p-6 space-y-4">
          <div className="h-6 w-48 bg-muted rounded animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-10 bg-muted rounded animate-pulse" />
            ))}
          </div>
        </div>
        <div className="bg-card rounded-2xl border border-border p-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-16 bg-muted rounded animate-pulse mb-4" />
          ))}
        </div>
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-destructive/10 flex items-center justify-center">
            <svg className="w-8 h-8 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Ruxsat yo'q</h2>
          <p className="text-muted-foreground">Bu sahifaga faqat administratorlar kira oladi</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">System Control Panel</h1>
          <p className="text-muted-foreground text-sm mt-1">Foydalanuvchilarni va workspace'larni boshqarish</p>
        </div>
        <button 
          onClick={fetchData}
          className="inline-flex items-center gap-2 px-4 py-2 border border-input text-sm font-medium rounded-lg text-foreground bg-background hover:bg-accent hover:text-accent-foreground transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Yangilash
        </button>
      </div>

      {!smtpConfigured && (
        <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl flex items-start gap-3">
          <svg className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div>
            <p className="text-amber-500 font-semibold text-sm">Email sozlamalari aniqlanmadi</p>
            <p className="text-amber-500/80 text-xs mt-1">Magic link yuborish uchun SMTP sozlamalarini .env faylida sozlang.</p>
          </div>
        </div>
      )}

      <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <h2 className="text-lg font-semibold text-card-foreground mb-4">Yangi foydalanuvchi qo'shish</h2>
        <form onSubmit={handleCreateUser} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-1">Ism</label>
            <input
              type="text"
              placeholder="Foydalanuvchi ismi"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="w-full px-4 py-2.5 bg-background border border-input rounded-lg outline-none focus:ring-2 focus:ring-primary focus:border-primary text-foreground placeholder:text-muted-foreground/50"
              required
              minLength={2}
              maxLength={100}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-1">Email</label>
            <input
              type="email"
              placeholder="email@example.com"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              className="w-full px-4 py-2.5 bg-background border border-input rounded-lg outline-none focus:ring-2 focus:ring-primary focus:border-primary text-foreground placeholder:text-muted-foreground/50"
              required
            />
          </div>
          <div className="flex items-center h-[42px]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hasBranches}
                onChange={(e) => setHasBranches(e.target.checked)}
                className="w-4 h-4 text-primary border-input bg-background rounded focus:ring-primary"
              />
              <span className="text-sm font-medium text-muted-foreground">Filiallar bor</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={isCreating}
            className="h-[42px] bg-primary text-primary-foreground font-medium py-2.5 px-4 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCreating ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Yaratilmoqda...
              </span>
            ) : 'Yaratish'}
          </button>
        </form>

        {creationResult?.success && (
          <div className="mt-4 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
            <div className="flex items-start gap-3">
              <svg className="w-5 h-5 text-emerald-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-emerald-500">Muvaffaqiyatli yaratildi!</p>
                {creationResult.warning && (
                  <p className="text-sm text-amber-500 mt-1">{creationResult.warning}</p>
                )}
                {creationResult.magicLink && (
                  <div className="mt-2">
                    <p className="text-xs text-emerald-500/70 mb-1">Magic Link:</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-xs bg-muted px-3 py-2 rounded border border-emerald-500/20 text-emerald-500 break-all">
                        {creationResult.magicLink}
                      </code>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(creationResult.magicLink || '')
                          toast.success('Havolа nusxalandi!')
                        }}
                        className="flex-shrink-0 p-2 text-emerald-500 hover:bg-emerald-500/10 rounded-lg transition-colors"
                        title="Nusxalash"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-border">
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Foydalanuvchi</th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Workspace</th>
                <th scope="col" className="px-6 py-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Amallar</th>
              </tr>
            </thead>
            <tbody className="bg-card divide-y divide-border">
              {users.map(u => (
                <tr key={u.id} className="hover:bg-muted/50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
                        <span className="text-sm font-semibold text-primary">
                          {(u.name || u.email)[0].toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <div className="text-sm font-medium text-foreground">{u.name || 'Ismsiz'}</div>
                        <div className="text-xs text-muted-foreground/60">ID: {u.id.substring(0, 8)}...</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-muted-foreground">
                    {u.email}
                  </td>
                  <td className="px-6 py-4">
                    <div className="space-y-1.5">
                      {u.memberships.length > 0 ? (
                        u.memberships.map(m => (
                          <div key={m.workspace.id} className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm text-foreground/80">{m.workspace.name}</span>
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                              m.workspace.isPaid 
                                ? 'bg-emerald-500/10 text-emerald-500' 
                                : 'bg-amber-500/10 text-amber-500'
                            }`}>
                              {m.workspace.isPaid ? 'Pro' : 'Trial'}
                            </span>
                            <button
                              onClick={() => togglePayment(m.workspace.id, m.workspace.isPaid)}
                              className="text-xs text-primary hover:text-primary/80 hover:underline"
                            >
                              {m.workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}
                            </button>
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground italic">Workspace yo'q</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right">
                    <button
                      onClick={() => setDeleteModal({ open: true, user: u })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                      O'chirish
                    </button>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center">
                    <div className="text-muted-foreground">Hech qanday foydalanuvchi topilmadi</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {deleteModal.open && deleteModal.user && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity" onClick={() => !isDeleting && setDeleteModal({ open: false, user: null })} />
            <div className="relative bg-card rounded-2xl shadow-xl max-w-md w-full p-6 border border-border">
              <div className="flex items-center gap-4 mb-4">
                <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-foreground">Foydalanuvchini o'chirish</h3>
                  <p className="text-sm text-muted-foreground">Bu amalni ortga qaytarib bo'lmaydi</p>
                </div>
              </div>
              
              <div className="bg-muted/50 rounded-lg p-4 mb-6">
                <p className="text-sm text-muted-foreground">
                  <strong className="text-foreground">{deleteModal.user.name || deleteModal.user.email}</strong> foydalanuvchisi va uning barcha ma'lumotlari o'chiriladi.
                </p>
              </div>

              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setDeleteModal({ open: false, user: null })}
                  disabled={isDeleting}
                  className="px-4 py-2 text-sm font-medium text-foreground bg-background border border-input rounded-lg hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-50"
                >
                  Bekor qilish
                </button>
                <button
                  onClick={handleDeleteUser}
                  disabled={isDeleting}
                  className="px-4 py-2 text-sm font-medium text-white bg-destructive rounded-lg hover:bg-destructive/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isDeleting ? (
                    <span className="flex items-center gap-2">
                      <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      O'chirilmoqda...
                    </span>
                  ) : 'O\'chirish'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
