'use client'

import { useState } from 'react'
import { 
  Search, Plus, Phone, Mail, User, MoreHorizontal,
  Trash2, Filter, Download, UserPlus
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from '@/lib/utils'
import type { Contact } from '@/lib/types/contact'
import { ContactModal } from './ContactModal'
import { ContactDetailModal } from './ContactDetailModal'
import { useContacts, useContactActions, getContactDisplayName, getContactInitials, formatDate } from './hooks/useContacts'

import type { RowComponentProps } from 'react-window'
import { List } from 'react-window'
import { AutoSizer } from 'react-virtualized-auto-sizer'

export function ContactsList() {
  const contactsData = useContacts()
  const actions = useContactActions()

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [editingContact, setEditingContact] = useState<Contact | null>(null)
  const [viewingContact, setViewingContact] = useState<Contact | null>(null)
  const [actionMenuId, setActionMenuId] = useState<string | null>(null)

  const handleContactSaved = () => {
    setShowCreateModal(false)
    setEditingContact(null)
    actions.clearSelection()
    contactsData.fetchContacts(true)
  }

  const handleContactUpdated = (updated: Contact) => {
    contactsData.updateContact(updated)
    setViewingContact(updated)
  }

  const RowComponent = ({ index, style, selectedIds = [] }: RowComponentProps<{ selectedIds: string[] }>) => {
    const contact = contactsData.contacts[index]
    if (!contact) return <div style={style} />

    const isSelected = selectedIds.includes(contact.id)
    return (
      <div 
        style={style}
        className={cn(
          "flex items-center hover:bg-accent cursor-pointer transition-colors border-b border-border",
          contact.archivedAt && "opacity-60",
          isSelected && "bg-blue-50/50 dark:bg-blue-900/20"
        )}
        onClick={() => setViewingContact(contact)}
      >
        <div className="w-10 py-3 px-4 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => actions.toggleSelect(contact.id)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            aria-label={`${getContactDisplayName(contact)}ni tanlash`}
          />
        </div>
        <div className="flex-1 min-w-[200px] py-3 px-4 overflow-hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-medium text-sm shrink-0">
              {getContactInitials(contact)}
            </div>
            <div className="truncate">
              <div className="font-medium text-foreground truncate">{getContactDisplayName(contact)}</div>
              {contact.identities.length > 0 && (
                <div className="text-xs text-muted-foreground truncate">
                  {contact.identities[0].provider}: {contact.identities[0].username || contact.identities[0].externalId}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="flex-1 min-w-[200px] py-3 px-4 truncate">
          <div className="space-y-1">
            {contact.email && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground truncate">
                <Mail size={14} className="shrink-0" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
            {contact.phone && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground truncate">
                <Phone size={14} className="shrink-0" />
                <span className="truncate">{contact.phone}</span>
              </div>
            )}
          </div>
        </div>
        <div className="w-40 py-3 px-4 truncate">
          {contact.owner ? (
            <span className="text-sm text-muted-foreground truncate">{contact.owner.name || contact.owner.email}</span>
          ) : (
            <span className="text-sm text-muted-foreground/60">Biriktirilmagan</span>
          )}
        </div>
        <div className="w-32 py-3 px-4 truncate">
          {contact.leadSource ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-medium uppercase tracking-wider">
              {contact.leadSource.name}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground/60">-</span>
          )}
        </div>
        <div className="w-32 py-3 px-4 text-sm text-muted-foreground">{formatDate(contact.createdAt)}</div>
        <div className="w-24 py-3 px-4">
          {contact.archivedAt ? (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-muted text-muted-foreground">Arxivlangan</span>
          ) : (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">Faol</span>
          )}
        </div>
        <div className="w-12 py-3 px-4">
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8"
            onClick={(e) => {
              e.stopPropagation()
              setActionMenuId(actionMenuId === contact.id ? null : contact.id)
            }}
          >
            <MoreHorizontal size={16} />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-background">
        <div className="flex items-center gap-4">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">
            Kontaktlar
            <span className="ml-2 text-sm font-normal text-muted-foreground">({contactsData.total})</span>
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={actions.handleExport}>
            <Download size={16} />
            Eksport qilish
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white gap-2" onClick={() => setShowCreateModal(true)}>
            <Plus size={16} />
            Kontakt qo'shish
          </Button>
        </div>
      </div>

      <div className="p-4 border-b border-border flex flex-wrap gap-3 items-center bg-muted/50">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
          <Input
            type="text"
            placeholder="Kontaktlarni qidirish..."
            value={contactsData.search}
            onChange={(e) => contactsData.setSearch(e.target.value)}
            className="pl-10 bg-background border-border"
          />
        </div>
        
        <Button
          variant={contactsData.includeArchived ? "default" : "outline"}
          size="sm"
          className="gap-2"
          onClick={() => contactsData.setIncludeArchived(!contactsData.includeArchived)}
        >
          <Filter size={16} />
          {contactsData.includeArchived ? 'Barcha kontaktlar' : 'Faqat faollar'}
        </Button>

        <Select value={contactsData.selectedLeadSource} onValueChange={contactsData.setSelectedLeadSource}>
          <SelectTrigger className="w-[180px] bg-background border-border">
            <SelectValue placeholder="Barcha manbalar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha manbalar</SelectItem>
            {contactsData.leadSources.map(source => (
              <SelectItem key={source.id} value={source.id}>{source.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {actions.selectedIds.length > 0 && (
        <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950 border-b border-blue-100 dark:border-blue-900 flex items-center justify-between animate-in slide-in-from-top duration-200">
          <div className="flex items-center gap-4">
            <span className="text-sm font-medium text-blue-700 dark:text-blue-300">
              {actions.selectedIds.length} ta kontakt tanlandi
            </span>
            <div className="h-4 w-px bg-blue-200 dark:bg-blue-800" />
            <div className="flex items-center gap-2">
              <Select onValueChange={(ownerId) => actions.handleBulkChangeOwner(ownerId, () => contactsData.fetchContacts(true))}>
                <SelectTrigger className="h-8 bg-transparent border-none text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900 focus:ring-0 gap-1">
                  <UserPlus size={14} />
                  <SelectValue placeholder="Mas'ulni o'zgartirish" />
                </SelectTrigger>
                <SelectContent>
                  {contactsData.users.map(u => (
                    <SelectItem key={u.user.id} value={u.user.id}>{u.user.name || u.user.email}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button 
                variant="ghost" 
                size="sm" 
                className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-700 dark:hover:text-red-400 gap-1"
                onClick={() => actions.handleBulkDelete(() => contactsData.fetchContacts(true))}
                disabled={actions.isBulkActionLoading}
              >
                <Trash2 size={14} />
                O'chirish
              </Button>
            </div>
          </div>
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={actions.clearSelection}
            className="text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900"
          >
            Tanlovni bekor qilish
          </Button>
        </div>
      )}

      <div className="flex-1 min-h-0 bg-muted/30">
        {contactsData.loading && contactsData.contacts.length === 0 ? (
          <div className="flex items-center justify-center h-64">
            <div className="animate-pulse text-muted-foreground">Kontaktlar yuklanmoqda...</div>
          </div>
        ) : contactsData.contacts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
            <User size={48} className="mb-4 opacity-50" />
            <p>Kontaktlar topilmadi</p>
            {contactsData.search && (
              <Button variant="link" onClick={() => contactsData.setSearch('')}>Qidiruvni tozalash</Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col h-full">
            <div className="flex items-center bg-muted/50 border-b border-border sticky top-0 z-10 font-semibold text-xs text-muted-foreground uppercase tracking-wider">
              <div className="w-10 py-3 px-4 flex items-center justify-center">
                <Checkbox
                  checked={
                    contactsData.contacts.length > 0 &&
                    actions.selectedIds.length === contactsData.contacts.length
                  }
                  onCheckedChange={() => actions.toggleSelectAll(contactsData.contacts)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Barchasini tanlash"
                />
              </div>
              <div className="flex-1 min-w-[200px] py-3 px-4">Ism</div>
              <div className="flex-1 min-w-[200px] py-3 px-4">Kontakt ma'lumotlari</div>
              <div className="w-40 py-3 px-4">Mas'ul</div>
              <div className="w-32 py-3 px-4">Manba</div>
              <div className="w-32 py-3 px-4">Yaratilgan</div>
              <div className="w-24 py-3 px-4">Holat</div>
              <div className="w-12 py-3 px-4"></div>
            </div>

              <div className="flex-1">
                    <AutoSizer
                      renderProp={({ height, width }) => (
                        height && width ? (
                          <List<{ selectedIds: string[] }>
                            rowCount={contactsData.contacts.length} 
                            rowHeight={64} 
                            style={{ height, width }} 
                            className="custom-scrollbar"
                            rowComponent={RowComponent}
                            rowProps={{ selectedIds: actions.selectedIds }}
                          />
                        ) : null
                      )}
                    />
                  </div>
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-between bg-background">
        <div className="text-sm text-muted-foreground">
          Jami {contactsData.total} tadan {Math.min((contactsData.page - 1) * 25 + 1, contactsData.total)}-{Math.min(contactsData.page * 25, contactsData.total)} ko'rsatilmoqda
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => contactsData.setPage(Math.max(1, contactsData.page - 1))}
            disabled={contactsData.page === 1 || contactsData.loading}
          >
            Oldingi
          </Button>
          <div className="flex items-center gap-1">
            {Array.from({ length: Math.min(5, contactsData.totalPages) }, (_, i) => {
              let pageNum = i + 1
              if (contactsData.totalPages > 5 && contactsData.page > 3) {
                pageNum = contactsData.page - 3 + i + 1
                if (pageNum > contactsData.totalPages) pageNum = contactsData.totalPages - (4 - i)
              }
              if (pageNum <= 0 || pageNum > contactsData.totalPages) return null

              return (
                <Button
                  key={pageNum}
                  variant={contactsData.page === pageNum ? "default" : "outline"}
                  size="sm"
                  className="w-8 h-8 p-0"
                  onClick={() => contactsData.setPage(pageNum)}
                  disabled={contactsData.loading}
                >
                  {pageNum}
                </Button>
              )
            })}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => contactsData.setPage(Math.min(contactsData.totalPages, contactsData.page + 1))}
            disabled={contactsData.page === contactsData.totalPages || contactsData.loading || contactsData.totalPages === 0}
          >
            Keyingi
          </Button>
        </div>
      </div>

      {(showCreateModal || editingContact) && (
        <ContactModal
          contact={editingContact}
          customFields={contactsData.customFields}
          onClose={() => {
            setShowCreateModal(false)
            setEditingContact(null)
          }}
          onSaved={handleContactSaved}
        />
      )}

      {viewingContact && (
        <ContactDetailModal
          contact={viewingContact}
          customFields={contactsData.customFields}
          onClose={() => setViewingContact(null)}
          onEdit={() => {
            setEditingContact(viewingContact)
            setViewingContact(null)
          }}
          onArchive={() => {
            actions.handleArchive(viewingContact, () => contactsData.fetchContacts(true))
            setViewingContact(null)
          }}
          onUpdated={handleContactUpdated}
        />
      )}
    </div>
  )
}
