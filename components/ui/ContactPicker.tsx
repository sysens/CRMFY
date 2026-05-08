'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Search, X, Check } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'

interface Contact {
  id: string
  name: string | null
  phone?: string | null
  email?: string | null
}

interface ContactPickerProps {
  value: Contact | null
  onChange: (contact: Contact | null) => void
  placeholder?: string
  className?: string
}

export function ContactPicker({ value, onChange, placeholder = 'Contact tanlash', className }: ContactPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText])

  const fetchContacts = useCallback(async (query: string) => {
    if (!query.trim()) {
      setContacts([])
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`/api/contacts/search?q=${encodeURIComponent(query)}`)
      if (res.ok) {
        const data = await res.json()
        setContacts(data.contacts || [])
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (debouncedSearch) {
      fetchContacts(debouncedSearch)
    } else {
      setContacts([])
    }
  }, [debouncedSearch, fetchContacts])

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

  const handleSelect = (contact: Contact) => {
    onChange(contact)
    setIsOpen(false)
    setSearchText('')
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(null)
    setSearchText('')
  }

  const displayName = (c: Contact) => c.name || c.phone || c.email || 'Nomsiz'

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <Input
          type="text"
          placeholder={value ? displayName(value) : placeholder}
          value={value ? displayName(value) : searchText}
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

      {isOpen && (searchText || value) ? (
        <div className="absolute z-50 mt-1 w-full bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Qidirilmoqda...</div>
          ) : contacts.length > 0 ? (
            <div>
              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(contact)}
                >
                  <div>
                    <div className="font-medium text-neutral-950 dark:text-neutral-50">{displayName(contact)}</div>
                    {contact.phone || contact.email ? (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">{contact.phone || contact.email}</div>
                    ) : null}
                  </div>
                  {value?.id === contact.id ? <Check size={16} className="text-orange-500" /> : null}
                </button>
              ))}
            </div>
          ) : searchText.trim() ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Natija topilmadi</div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
