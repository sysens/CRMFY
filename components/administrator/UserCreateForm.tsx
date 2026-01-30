'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { useCreateUser } from './hooks/useCreateUser'

interface UserCreateFormProps {
  smtpConfigured: boolean
  onSuccess: () => void
}

export function UserCreateForm({ smtpConfigured, onSuccess }: UserCreateFormProps) {
  const [newUserEmail, setNewUserEmail] = useState('')
  const [newUserName, setNewUserName] = useState('')
  const [hasBranches, setHasBranches] = useState(false)
  
  const { createUser, isCreating, creationResult } = useCreateUser(onSuccess)

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    return emailRegex.test(email)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!newUserName.trim() || newUserName.length < 2) {
      toast.error('Kompaniya nomi kamida 2 ta belgidan iborat bo\'lishi kerak')
      return
    }
    
    if (!validateEmail(newUserEmail)) {
      toast.error('Noto\'g\'ri email formati')
      return
    }

    try {
      await createUser({ 
        email: newUserEmail, 
        name: newUserName, 
        hasBranches 
      })
      
      // Reset form on success
      setNewUserEmail('')
      setNewUserName('')
      setHasBranches(false)
    } catch {
      // Error already handled in hook
    }
  }

  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
      <h2 className="text-lg font-semibold text-card-foreground mb-4">Yangi kompaniya qo'shish</h2>
      
      {!smtpConfigured && (
        <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl flex items-start gap-3 mb-4">
          <svg className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div>
            <p className="text-amber-500 font-semibold text-sm">Email sozlamalari aniqlanmadi</p>
            <p className="text-amber-500/80 text-xs mt-1">Magic link yuborish uchun SMTP sozlamalarini .env faylida sozlang.</p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
        <div>
          <label className="block text-sm font-medium text-muted-foreground mb-1">Kompaniya nomi</label>
          <input
            type="text"
            placeholder="Kompaniya nomi"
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
              <p className="font-semibold text-emerald-500">Kompaniya muvaffaqiyatli yaratildi!</p>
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
  )
}
