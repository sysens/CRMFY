'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Search, X, Check } from 'lucide-react'
import { Input } from './input'
import { Button } from './button'
import { useDropdownDismiss } from './use-dropdown-dismiss'

interface Contact {
  id: string
  name: string | null
  phone?: string | null
  email?: string | null
}

interface ContactPickerProps {
  /** Maydon nomi uchun: `<label htmlFor>` bilan bog'lanadi */
  id?: string
  value: Contact | null
  onChange: (contact: Contact | null) => void
  placeholder?: string
  className?: string
  /** `?q=` qabul qilib `{ contacts }` qaytaradigan qidiruv manzili */
  searchUrl?: string
  /** Bazada yo'q ismni ham yozish mumkin: u `{ id: '', name }` bo'lib qaytadi */
  allowNew?: boolean
}

export function ContactPicker({
  id,
  value,
  onChange,
  placeholder = 'Kontakt tanlash',
  className,
  searchUrl = '/api/contacts/search',
  allowNew = false,
}: ContactPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText])

  // encodeURIComponent emas: u yarim emojida xato otadi va render paytida butun formani yiqitadi
  const request = debouncedSearch.trim() ? `${searchUrl}?${new URLSearchParams({ q: debouncedSearch })}` : null
  const [prevRequest, setPrevRequest] = useState(request)
  if (request !== prevRequest) {
    setPrevRequest(request)
    setLoading(request !== null)
    if (request) setSearchFailed(false)
    else setContacts([])
  }

  useEffect(() => {
    if (!request) return
    // Sekin kelgan eski javob yangi qidiruv natijasini almashtirib qo'ymasin
    const controller = new AbortController()
    const { signal } = controller
    const fetchContacts = async () => {
      try {
        const res = await fetch(request, { signal })
        if (!res.ok) throw new Error(`Contact search failed: ${res.status}`)
        const data = await res.json()
        if (!signal.aborted) setContacts(data.contacts || [])
      } catch (err) {
        if (signal.aborted) return
        console.error(err)
        setContacts([])
        setSearchFailed(true)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    void fetchContacts()
    return () => controller.abort()
  }, [request])

  useDropdownDismiss(containerRef, isOpen, setIsOpen, setSearchText)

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
  const newName = allowNew && value && !value.id ? value.name ?? '' : null

  const open = () => {
    setIsOpen(true)
    // Yozilgan yangi ism maydonda turibdi: takliflar yana shu ism bo'yicha chiqsin
    if (newName) setSearchText(newName)
  }

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <Input
          id={id}
          type="text"
          aria-label={id ? undefined : placeholder}
          placeholder={value ? displayName(value) : placeholder}
          // Ochiqligida yozilgan matn, yopilganda faqat tanlov ko'rinadi: tanlanmagan matn tanlovga o'xshab qolmasin
          value={newName ?? (isOpen ? searchText : value ? displayName(value) : '')}
          onChange={(e) => {
            // Escape'dan keyin fokus qoladi va maydonda tanlangan nom turadi: u qidiruvga qo'shilmasin
            const text =
              value && !isOpen && newName === null ? e.target.value.replace(displayName(value), '') : e.target.value
            setSearchText(text)
            if (allowNew) onChange(text.trim() ? { id: '', name: text } : null)
            if (!isOpen) setIsOpen(true)
          }}
          onFocus={open}
          onClick={open}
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
          {!searchText.trim() ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Qidirish uchun ism yoki telefon yozing</div>
          ) : loading ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Qidirilmoqda...</div>
          ) : contacts.length > 0 ? (
            <div>
              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800 flex items-center justify-between"
                  onClick={() => handleSelect(contact)}
                >
                  <div>
                    <div className="font-medium text-neutral-950 dark:text-neutral-50">{displayName(contact)}</div>
                    {contact.phone || contact.email ? (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">{contact.phone || contact.email}</div>
                    ) : null}
                  </div>
                  {value?.id === contact.id ? <Check size={16} className="text-primary" /> : null}
                </button>
              ))}
            </div>
          ) : searchFailed ? (
            <div role="alert" className="px-3 py-2 text-xs text-red-600 dark:text-red-400">Qidirib bo&apos;lmadi. Qayta urinib ko&apos;ring.</div>
          ) : (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">Natija topilmadi</div>
          )}
        </div>
      ) : null}
    </div>
  )
}
