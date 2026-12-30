'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Search, X, Check } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'
import { useDropdownDismiss } from './use-dropdown-dismiss'

interface Deal {
  id: string
  title: string
}

/** Server qidiruvi natijalari soni */
const DEAL_PICKER_LIMIT = 20
const SEARCH_DEBOUNCE_MS = 300
const SEARCH_FAILED = "Qidirib bo'lmadi. Qayta urinib ko'ring."

interface DealPickerProps {
  /** Ko'rinadigan yorliq bilan bog'lash uchun; berilmasa placeholder nom bo'ladi */
  id?: string
  value: Deal | null
  onChange: (deal: Deal | null) => void
  placeholder?: string
  className?: string
}

export function DealPicker({ id, value, onChange, placeholder = 'Bitim tanlash', className }: DealPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [result, setResult] = useState<{ query: string; deals: Deal[]; error?: string } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const deals = result?.deals ?? []
  const loading = isOpen && result?.query !== debouncedSearch

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText.trim())
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchText])

  // Qidiruv serverda bajariladi (sarlavha / kontakt ismi bo'yicha, egasi bo'yicha cheklangan).
  useEffect(() => {
    if (!isOpen) return

    const query = debouncedSearch
    const controller = new AbortController()
    const params = new URLSearchParams({ limit: String(DEAL_PICKER_LIMIT) })
    if (query) params.set('q', query)

    fetch(`/api/deals?${params.toString()}`, { credentials: 'include', signal: controller.signal })
      .then(async (res) => {
        if (controller.signal.aborted) return
        if (!res.ok) {
          setResult({ query, deals: [], error: res.status === 403 ? "Bitimlarni ko'rish huquqingiz yo'q" : SEARCH_FAILED })
          return
        }
        const data = (await res.json()) as { deals?: Array<{ id: string; title: string }> }
        if (controller.signal.aborted) return
        setResult({
          query,
          deals: (data.deals || []).map((deal) => ({ id: deal.id, title: deal.title })),
        })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        console.error(err)
        setResult({ query, deals: [], error: SEARCH_FAILED })
      })

    return () => controller.abort()
  }, [isOpen, debouncedSearch])

  useDropdownDismiss(containerRef, isOpen, setIsOpen, setSearchText)

  const handleSelect = (deal: Deal) => {
    onChange(deal)
    setIsOpen(false)
    setSearchText('')
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(null)
    setSearchText('')
  }

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <Input
          type="text"
          id={id}
          aria-label={id ? undefined : placeholder}
          placeholder={value ? value.title : placeholder}
          // Ochiqligida yozilgan matn, yopilganda faqat tanlov ko'rinadi: tanlanmagan matn tanlovga o'xshab qolmasin
          value={isOpen ? searchText : value ? value.title : ''}
          onChange={(e) => {
            // Escape'dan keyin fokus qoladi va maydonda tanlangan nom turadi: u qidiruvga qo'shilmasin
            setSearchText(value && !isOpen ? e.target.value.replace(value.title, '') : e.target.value)
            if (!isOpen) setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          className="pr-20"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {value ? (
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={handleClear} aria-label="Tanlovni bekor qilish">
              <X size={14} className="text-neutral-500 dark:text-neutral-400" />
            </Button>
          ) : null}
          <Search size={16} className="text-neutral-500 dark:text-neutral-400" />
        </div>
      </div>

      {isOpen ? (
        <div className="absolute z-50 mt-1 w-full bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
          ) : result?.error ? (
            <div role="alert" className="px-3 py-2 text-xs text-red-600 dark:text-red-400">{result.error}</div>
          ) : deals.length > 0 ? (
            <div>
              {deals.map((deal) => (
                <button
                  key={deal.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(deal)}
                >
                  <div className="font-medium text-neutral-950 dark:text-neutral-50">{deal.title}</div>
                  {value?.id === deal.id ? <Check size={16} className="text-primary" /> : null}
                </button>
              ))}
            </div>
          ) : (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Natija topilmadi</div>
          )}
        </div>
      ) : null}
    </div>
  )
}
