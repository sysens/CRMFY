'use client'

import React, { useEffect, useRef, useState } from 'react'
import { X, Check, Users } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'
import { useDropdownDismiss } from './use-dropdown-dismiss'

interface Member {
  id: string
  name: string | null
  email: string | null
}

interface MemberPickerProps {
  /** Maydon nomi uchun: `<label htmlFor>` bilan bog'lanadi */
  id?: string
  value: { id: string; name: string | null } | null
  onChange: (member: { id: string; name: string | null } | null) => void
  placeholder?: string
  className?: string
  /** `deal_owner` / `lead_owner` — faqat bitimga / lidga mas'ul bo'la oladigan xodimlar */
  purpose?: 'mentions' | 'deal_owner' | 'lead_owner'
  roleNames?: string[]
  orgUnitId?: string | null
}

interface WorkspaceMemberResponse {
  user: Member
}

/** Ro'yxatning eng katta balandligi (max-h-60) va kichik oraliq */
const LIST_SPACE_PX = 260

export function MemberPicker({
  id,
  value,
  onChange,
  placeholder = 'Xodimni tanlang',
  className,
  purpose,
  roleNames = [],
  orgUnitId = null,
}: MemberPickerProps) {
  const params = new URLSearchParams()
  const roleNamesParam = roleNames.join(',')
  if (roleNamesParam) params.set('roleNames', roleNamesParam)
  if (orgUnitId) params.set('orgUnitId', orgUnitId)
  if (purpose) params.set('purpose', purpose)
  const listUrl = `/api/settings/workspace/members${params.toString() ? `?${params.toString()}` : ''}`

  const [isOpen, setIsOpen] = useState(false)
  const [opensUp, setOpensUp] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const [prevListUrl, setPrevListUrl] = useState(listUrl)
  if (listUrl !== prevListUrl) {
    setPrevListUrl(listUrl)
    setMembers([])
    setSearchText('')
  }

  const request = isOpen && members.length === 0 ? listUrl : null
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
    // Filial yoki rol almashganda oldingi so'rovning kech javobi yangi ro'yxatni almashtirmasin
    const controller = new AbortController()
    const { signal } = controller
    const fetchMembers = async () => {
      try {
        const res = await fetch(request, { credentials: 'include', cache: 'no-store', signal })
        if (!res.ok) throw new Error(`Members request failed: ${res.status}`)
        const data = await res.json()
        if (!signal.aborted) setMembers((data.members as WorkspaceMemberResponse[]).map((m) => m.user) || [])
      } catch (err) {
        if (signal.aborted) return
        console.error(err)
        setLoadFailed(true)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    void fetchMembers()
    return () => controller.abort()
  }, [request])

  useDropdownDismiss(containerRef, isOpen, setIsOpen, setSearchText)

  // Oyna pastidagi maydonda ro'yxat pastga ochilsa, uning oxirgi xodimlari panel chetida kesilib qoladi
  const openList = () => {
    const box = containerRef.current?.getBoundingClientRect()
    setOpensUp(Boolean(box && window.innerHeight - box.bottom < LIST_SPACE_PX && box.top > LIST_SPACE_PX))
    setIsOpen(true)
  }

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

  const displayName = (m: { name: string | null } | Member) => m.name || 'Nomsiz'
  const selectedMember =
    (value?.id ? members.find((member) => member.id === value.id) : null) ||
    (value ? { id: value.id, name: value.name, email: null } : null)

  // Eslatmalardagi maydon "@ xodimni belgilang" deydi: yozilgan "@" ism qidiruviga xalaqit bermasin
  const query = searchText.trim().replace(/^@\s*/, '').toLowerCase()
  const filteredMembers = members.filter(m =>
    !query ||
    m.name?.toLowerCase().includes(query) ||
    m.email?.toLowerCase().includes(query)
  )

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <Input
          id={id}
          type="text"
          placeholder={selectedMember ? displayName(selectedMember) : placeholder}
          value={isOpen ? searchText : (selectedMember ? displayName(selectedMember) : '')}
          onChange={(e) => {
            // Escape'dan keyin fokus qoladi va maydonda tanlangan ism turadi: u qidiruvga qo'shilmasin
            setSearchText(selectedMember && !isOpen ? e.target.value.replace(displayName(selectedMember), '') : e.target.value)
            openList()
          }}
          onFocus={openList}
          onClick={openList}
          className="pr-10"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {value && !isOpen ? (
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={handleClear} aria-label="Tanlangan xodimni olib tashlash">
              <X size={14} className="text-neutral-500 dark:text-neutral-400" />
            </Button>
          ) : null}
          <Users size={16} className="text-neutral-500 dark:text-neutral-400" />
        </div>
      </div>

      {isOpen && (
        <div className={`absolute z-50 ${opensUp ? 'bottom-full mb-1' : 'mt-1'} w-full bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto`}>
          {loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
          ) : filteredMembers.length > 0 ? (
            <div>
              {filteredMembers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(m)}
                >
                  <div>
                    <div className="font-medium text-neutral-950 dark:text-neutral-50">{displayName(m)}</div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">{m.email}</div>
                  </div>
                  {value?.id === m.id ? <Check size={16} className="text-primary" /> : null}
                </button>
              ))}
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
