'use client'

import React, { useEffect, useRef, useState } from 'react'
import { X, Check, Users } from 'lucide-react'
import { Badge } from './badge'
import { useDropdownDismiss } from './use-dropdown-dismiss'

interface Member {
  id: string
  name: string | null
  email: string | null
}

interface WorkspaceMemberResponse {
  user: Member
}

interface MultiMemberPickerProps {
  id?: string
  value: { id: string; name: string | null }[]
  onChange: (members: { id: string; name: string | null }[]) => void
  placeholder?: string
  className?: string
  /** `mentions` — members:view huquqisiz ham ishlaydi, lekin emaillar qaytmaydi */
  purpose?: 'mentions'
}

export function MultiMemberPicker({
  id,
  value,
  onChange,
  placeholder = 'Ijrochilarni tanlang',
  className,
  purpose,
}: MultiMemberPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const request =
    isOpen && members.length === 0 ? `/api/settings/workspace/members${purpose ? `?purpose=${purpose}` : ''}` : null
  const [prevRequest, setPrevRequest] = useState(request)
  if (request !== prevRequest) {
    setPrevRequest(request)
    if (request) {
      setLoading(true)
      setLoadFailed(false)
    }
  }

  useEffect(() => {
    if (!request) return
    const fetchMembers = async () => {
      try {
        const res = await fetch(request)
        if (!res.ok) throw new Error(`Members request failed: ${res.status}`)
        const data = await res.json()
        setMembers((data.members as WorkspaceMemberResponse[]).map((m) => m.user) || [])
      } catch (err) {
        console.error(err)
        setLoadFailed(true)
      } finally {
        setLoading(false)
      }
    }
    void fetchMembers()
  }, [request])

  useDropdownDismiss(containerRef, isOpen, setIsOpen, setSearchText)

  const handleToggle = (m: Member) => {
    const isSelected = value.some(v => v.id === m.id)
    if (isSelected) {
      onChange(value.filter(v => v.id !== m.id))
    } else {
      onChange([...value, { id: m.id, name: m.name }])
    }
  }

  const handleRemove = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(value.filter(v => v.id !== id))
  }

  const displayName = (m: { name: string | null } | Member) => m.name || 'Nomsiz'

  const filteredMembers = members.filter(m => 
    !searchText || 
    m.name?.toLowerCase().includes(searchText.toLowerCase()) || 
    m.email?.toLowerCase().includes(searchText.toLowerCase())
  )

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div 
        className="min-h-[40px] w-full rounded-md border border-input bg-neutral-50 dark:bg-neutral-950 px-3 py-2 text-sm ring-offset-background flex flex-wrap gap-1 cursor-text"
        onClick={() => setIsOpen(true)}
      >
        {value.map(m => (
          <Badge key={m.id} variant="secondary" className="gap-1 pr-1">
            {displayName(m)}
            <button
              type="button"
              onClick={(e) => handleRemove(m.id, e)}
              className="hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-full"
              aria-label={`${displayName(m)}ni olib tashlash`}
            >
              <X size={12} />
            </button>
          </Badge>
        ))}
        <input
          id={id}
          aria-label={id ? undefined : placeholder}
          className="flex-1 bg-transparent border-none outline-none min-w-[60px]"
          placeholder={value.length === 0 ? placeholder : ''}
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
        />
        <Users size={16} className="text-neutral-500 dark:text-neutral-400 absolute right-3 top-3" />
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
          ) : filteredMembers.length > 0 ? (
            <div>
              {filteredMembers.map((m) => {
                const isSelected = value.some(v => v.id === m.id)
                return (
                  <button
                    key={m.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800 flex items-center justify-between"
                    onClick={() => handleToggle(m)}
                  >
                    <div>
                      <div className="font-medium text-neutral-950 dark:text-neutral-50">{displayName(m)}</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">{m.email}</div>
                    </div>
                    {isSelected ? <Check size={16} className="text-primary" /> : null}
                  </button>
                )
              })}
            </div>
          ) : loadFailed ? (
            <div role="alert" className="px-3 py-2 text-xs text-red-600 dark:text-red-400">Xodimlarni yuklab bo&apos;lmadi. Qayta urinib ko&apos;ring.</div>
          ) : (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Xodim topilmadi</div>
          )}
        </div>
      )}
    </div>
  )
}
