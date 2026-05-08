'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Search, X, Check } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'

interface Deal {
  id: string
  title: string
}

interface DealPickerProps {
  value: Deal | null
  onChange: (deal: Deal | null) => void
  placeholder?: string
  className?: string
}

export function DealPicker({ value, onChange, placeholder = 'Deal tanlash', className }: DealPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [deals, setDeals] = useState<Deal[]>([])
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText])

  const fetchDeals = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/deals?limit=50')
      if (res.ok) {
        const data = await res.json()
        const allDeals = (data.deals || []) as Array<{ id: string; title: string }>
        const filter = debouncedSearch.toLowerCase().trim()
        setDeals(filter ? allDeals.filter((d) => d.title.toLowerCase().includes(filter)) : allDeals)
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [debouncedSearch])

  useEffect(() => {
    if (isOpen) {
      fetchDeals()
    }
  }, [isOpen, debouncedSearch, fetchDeals])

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
          placeholder={value ? value.title : placeholder}
          value={value ? value.title : searchText}
          onChange={(e) => {
            setSearchText(e.target.value)
            if (!isOpen) setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          className="pr-20"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {value ? (
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={handleClear}>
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
          ) : deals.length > 0 ? (
            <div>
              {deals.map((deal) => (
                <button
                  key={deal.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(deal)}
                >
                  <div className="font-medium text-neutral-950 dark:text-neutral-50">{deal.title}</div>
                  {value?.id === deal.id ? <Check size={16} className="text-orange-500" /> : null}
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
