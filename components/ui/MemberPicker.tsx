'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { X, Check, Users } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'

interface Member {
  id: string
  name: string | null
  email: string | null
}

interface MemberPickerProps {
  value: { id: string; name: string | null } | null
  onChange: (member: { id: string; name: string | null } | null) => void
  placeholder?: string
  className?: string
  purpose?: 'mentions'
  roleNames?: string[]
  orgUnitId?: string | null
}

interface WorkspaceMemberResponse {
  user: Member
}

export function MemberPicker({
  value,
  onChange,
  placeholder = 'Select owner',
  className,
  purpose,
  roleNames = [],
  orgUnitId = null,
}: MemberPickerProps) {
  const roleNamesParam = roleNames.join(',')
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const fetchMembers = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (roleNamesParam.length > 0) {
        params.set('roleNames', roleNamesParam)
      }
      if (orgUnitId) {
        params.set('orgUnitId', orgUnitId)
      }
      if (purpose) {
        params.set('purpose', purpose)
      }

      const url = `/api/settings/workspace/members${params.toString() ? `?${params.toString()}` : ''}`
      const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setMembers((data.members as WorkspaceMemberResponse[]).map((m) => m.user) || [])
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [orgUnitId, purpose, roleNamesParam])

  useEffect(() => {
    setMembers([])
    setSearchText('')
  }, [orgUnitId, roleNamesParam])

  useEffect(() => {
    if (isOpen && members.length === 0) {
      fetchMembers()
    }
  }, [isOpen, members.length, fetchMembers])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  const handleSelect = (m: Member) => {
    onChange({ id: m.id, name: m.name })
    setIsOpen(false)
    setSearchText('')
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(null)
    setSearchText('')
  }

  const displayName = (m: { name: string | null } | Member) => m.name || 'Unnamed'
  const selectedMember =
    (value?.id ? members.find((member) => member.id === value.id) : null) ||
    (value ? { id: value.id, name: value.name, email: null } : null)

  const filteredMembers = members.filter(m => 
    !searchText || 
    m.name?.toLowerCase().includes(searchText.toLowerCase()) || 
    m.email?.toLowerCase().includes(searchText.toLowerCase())
  )

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <Input
          type="text"
          placeholder={selectedMember ? displayName(selectedMember) : placeholder}
          value={isOpen ? searchText : (selectedMember ? displayName(selectedMember) : '')}
          onChange={(e) => setSearchText(e.target.value)}
          onFocus={() => setIsOpen(true)}
          className="pr-10"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {value && !isOpen ? (
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={handleClear}>
              <X size={14} className="text-neutral-500 dark:text-neutral-400" />
            </Button>
          ) : null}
          <Users size={16} className="text-neutral-500 dark:text-neutral-400" />
        </div>
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
          ) : filteredMembers.length > 0 ? (
            <div>
              {filteredMembers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(m)}
                >
                  <div>
                    <div className="font-medium text-neutral-950 dark:text-neutral-50">{displayName(m)}</div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">{m.email}</div>
                  </div>
                  {value?.id === m.id ? <Check size={16} className="text-orange-500" /> : null}
                </button>
              ))}
            </div>
          ) : (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">No members found</div>
          )}
        </div>
      )}
    </div>
  )
}
