'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { toast } from 'sonner'
import {
  Search,
  Plus,
  Phone,
  Mail,
  User,
  MoreVertical,
  Trash2,
  Filter,
  Download,
  UserPlus,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Calendar,
  MessageCircle,
  Send,
  AlertCircle,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { api, ApiError } from '@/lib/client/api'
import type { Contact } from '@/lib/types/contact'
import AnimatedList from '@/components/AnimatedList'
import { ContactModal } from './ContactModal'
import { ContactDetailModal } from './ContactDetailModal'
import { useContacts, useContactActions, getContactDisplayName, getContactIdentityDisplayValue, getContactInitials, formatDate } from './hooks/useContacts'

const OWNER_AVATAR_COLORS = [
  'bg-orange-500',
  'bg-emerald-600',
  'bg-pink-600',
  'bg-violet-600',
  'bg-amber-600',
  'bg-orange-500',
  'bg-rose-600',
  'bg-indigo-600',
  'bg-teal-600',
  'bg-orange-600',
] as const

function getAvatarColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) {
    hash = (hash << 5) - hash + id.charCodeAt(i)
    hash |= 0
  }
  const index = Math.abs(hash) % OWNER_AVATAR_COLORS.length
  return OWNER_AVATAR_COLORS[index]
}

const SOURCE_STYLES: Record<string, { bg: string; text: string; icon?: typeof MessageCircle }> = {
  telegram: { bg: 'bg-[#0088cc]/20', text: 'text-[#0088cc] border-[#0088cc]/40', icon: Send },
  instagram: { bg: 'bg-pink-500/20', text: 'text-pink-600 border-pink-500/40', icon: MessageCircle },
  tiktok: { bg: 'bg-orange-500/20', text: 'text-orange-500 border-orange-500/40', icon: MessageCircle },
  facebook: { bg: 'bg-orange-500/20', text: 'text-orange-500 border-orange-500/40', icon: MessageCircle },
  whatsapp: { bg: 'bg-emerald-500/20', text: 'text-emerald-600 border-emerald-500/40', icon: MessageCircle },
}

function getSourceStyle(nameOrSlug: string): { bg: string; text: string; icon?: typeof MessageCircle } {
  const key = nameOrSlug.toLowerCase().replace(/\s+/g, '')
  if (SOURCE_STYLES[key]) return SOURCE_STYLES[key]
  if (key.includes('telegram')) return SOURCE_STYLES.telegram
  if (key.includes('instagram')) return SOURCE_STYLES.instagram
  if (key.includes('tiktok')) return SOURCE_STYLES.tiktok
  if (key.includes('facebook')) return SOURCE_STYLES.facebook
  if (key.includes('whatsapp')) return SOURCE_STYLES.whatsapp
  return { bg: 'bg-neutral-200 dark:bg-neutral-800', text: 'text-neutral-500 dark:text-neutral-400 border-border' }
}

function ContactStatusBadge({ archivedAt }: { archivedAt: string | null }) {
  if (archivedAt) {
    return (
      <Badge variant="outline" className="bg-neutral-200/80 dark:bg-neutral-800/80 text-neutral-500 dark:text-neutral-400 border-muted-foreground/30 text-xs font-medium">
        Arxivlangan
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/40 text-xs font-medium">
      Faol
    </Badge>
  )
}

export function ContactsList() {
  const contactsData = useContacts()
  const actions = useContactActions()
  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    // Kesh menyu bilan umumiy: xatoni bo'sh huquqlar deb yozish butun menyuni yashirardi
    (url: string) => fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok')))),
    { revalidateOnFocus: false }
  )
  const { data: meData } = useSWR<{ user?: { id: string } }>(
    '/api/me',
    (url: string) => api.request<{ user?: { id: string } }>(url),
    { revalidateOnFocus: false }
  )
  const permissions: Record<string, boolean> = permissionData?.permissions?.contacts ?? {}
  const canBulkEdit = !!permissions.edit_all
  const canBulkDelete = !!permissions.delete_all
  const canSelect = canBulkEdit || canBulkDelete
  // Serverdagi canAccessEntity bilan bir xil: *_all bo'lmasa faqat o'z mijozlari
  const canModify = (contact: Contact, action: 'edit' | 'delete') =>
    !!permissions[action] &&
    (!!permissions[`${action}_all`] || (!!contact.ownerId && contact.ownerId === meData?.user?.id))

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [editingContact, setEditingContact] = useState<Contact | null>(null)
  const [viewingContact, setViewingContact] = useState<Contact | null>(null)

  const { activeFilters } = contactsData
  const { clearSelection } = actions
  // Filtr almashganda oldingi natijadan tanlanganlar ko'rinmay qoladi, ommaviy amal ularga tegmasin
  useEffect(() => {
    clearSelection()
  }, [activeFilters, clearSelection])

  /** Ro'yxat jonli yangilanmaydi: forma eski qatordan emas, serverdagi hozirgi qiymatlardan to'ladi */
  const openEdit = async (contactId: string) => {
    try {
      const { contact } = await api.request<{ contact: Contact }>(`/api/contacts/${contactId}`)
      setViewingContact(null)
      setEditingContact(contact)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Mijozni yuklashda xatolik yuz berdi')
    }
  }

  const handleContactSaved = () => {
    setShowCreateModal(false)
    setEditingContact(null)
    actions.clearSelection()
    contactsData.fetchContacts(true)
  }

  const hasContacts = contactsData.contacts.length > 0
  const allSelected = hasContacts && contactsData.contacts.every((c) => actions.selectedIds.includes(c.id))
  const showPagination = contactsData.totalPages > 1
  const hasFilter = !!activeFilters.q || !!activeFilters.leadSourceId
  const selectedOnOtherPages = actions.selectedIds.filter((id) => !contactsData.contacts.some((c) => c.id === id)).length
  return (
    <Card className="flex h-full flex-col overflow-hidden rounded-xl border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm gap-0">
      <CardHeader className="gap-4 border-b border-border/60">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-lg">Mijozlar</CardTitle>
              <Badge variant="secondary">
                {contactsData.total} ta mijoz
              </Badge>
            </div>
          </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" size={18} />
            <Input
              type="text"
              placeholder="Mijozlarni qidirish..."
              aria-label="Mijozlarni qidirish"
              value={contactsData.search}
              onChange={(e) => contactsData.setSearch(e.target.value)}
              className="h-8 rounded-md bg-neutral-50 dark:bg-neutral-950 pl-9"
            />
          </div>

          <Button
            variant={contactsData.includeArchived ? 'default' : 'outline'}
            className="h-8 gap-2"
            onClick={() => contactsData.setIncludeArchived(!contactsData.includeArchived)}
          >
            <Filter size={16} />
            {contactsData.includeArchived ? 'Barcha mijozlar' : 'Faqat faollar'}
          </Button>

          <Select value={contactsData.selectedLeadSource} onValueChange={contactsData.setSelectedLeadSource}>
            <SelectTrigger className="h-8 w-full min-w-47.5 rounded-md bg-neutral-50 dark:bg-neutral-950">
              <SelectValue placeholder="Barcha manbalar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha manbalar</SelectItem>
              {contactsData.leadSources.map((source) => (
                <SelectItem key={source.id} value={source.id}>
                  {source.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
          <div className="flex flex-wrap items-center gap-2">
            {permissions.export && (
              <Button variant="outline" className="gap-2" onClick={() => actions.handleExport(contactsData.activeFilters)}>
                <Download size={16} />
                Eksport qilish
              </Button>
            )}
            {permissions.create && (
              <Button className="gap-2" onClick={() => setShowCreateModal(true)}>
                <Plus size={16} />
                Mijoz qo&apos;shish
              </Button>
            )}
          </div>
        </div>

      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col p-0">
        {actions.selectedIds.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-primary">
                {actions.selectedIds.length} ta mijoz tanlandi
                {selectedOnOtherPages > 0 && ` (${selectedOnOtherPages} tasi boshqa sahifada)`}
              </span>
              {canBulkEdit && (
                <Select
                  value=""
                  disabled={actions.isBulkActionLoading}
                  onValueChange={(ownerId) =>
                    actions.handleBulkChangeOwner(ownerId, () => contactsData.fetchContacts(true))
                  }
                >
                  <SelectTrigger
                    aria-label="Mas'ulni o'zgartirish"
                    className="h-9 w-auto min-w-52.5 rounded-xl border-primary/20 bg-neutral-50 dark:bg-neutral-950"
                  >
                    <div className="flex items-center gap-2">
                      <UserPlus size={14} />
                      <SelectValue placeholder="Mas'ulni o'zgartirish" />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    {contactsData.users.map((u) => (
                      <SelectItem key={u.user.id} value={u.user.id}>
                        {u.user.name || u.user.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {canBulkDelete && (
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-xl border-destructive/20 text-destructive hover:text-destructive"
                  onClick={() => actions.handleBulkDelete(() => contactsData.fetchContacts(true))}
                  disabled={actions.isBulkActionLoading}
                >
                  <Trash2 size={14} />
                  O&apos;chirish
                </Button>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={actions.clearSelection}
              className="justify-start rounded-xl text-primary hover:text-primary"
            >
              Tanlovni bekor qilish
            </Button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-hidden bg-neutral-200/15 dark:bg-neutral-800/15">
        {contactsData.loading && contactsData.contacts.length === 0 ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="grid grid-cols-[24px_1.5fr_1.2fr_1fr_1fr_1fr_0.8fr_24px] gap-3 items-center">
                <Skeleton className="h-4 w-4" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-6 w-6" />
              </div>
            ))}
          </div>
        ) : contactsData.error && contactsData.contacts.length === 0 ? (
          <div
            role="alert"
            className="flex h-64 flex-col items-center justify-center px-6 text-center text-neutral-500 dark:text-neutral-400"
          >
            <AlertCircle size={48} className="mb-4 text-destructive opacity-70" />
            <p className="text-base font-medium text-neutral-950 dark:text-neutral-50">Mijozlarni yuklab bo&apos;lmadi</p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{contactsData.error}</p>
            <Button variant="outline" className="mt-4 gap-2" onClick={() => contactsData.fetchContacts()}>
              <RefreshCw size={16} />
              Qayta urinish
            </Button>
          </div>
        ) : contactsData.contacts.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center px-6 text-center text-neutral-500 dark:text-neutral-400">
            <User size={48} className="mb-4 opacity-50" />
            <p className="text-base font-medium text-neutral-950 dark:text-neutral-50">
              {hasFilter ? 'Mijozlar topilmadi' : contactsData.includeArchived ? "Hali mijozlar yo'q" : "Faol mijozlar yo'q"}
            </p>
            {hasFilter && (
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                Filter yoki qidiruv natijasi bo&apos;yicha yozuv topilmadi.
              </p>
            )}
            {contactsData.search && (
              <Button variant="link" onClick={() => contactsData.setSearch('')}>
                Qidiruvni tozalash
              </Button>
            )}
            {!contactsData.includeArchived && (
              <Button variant="link" onClick={() => contactsData.setIncludeArchived(true)}>
                Arxivlanganlarni ham ko&apos;rsatish
              </Button>
            )}
          </div>
        ) : (
          <ScrollArea className="h-full ">
            <div className="">
              <div className=" shadow-sm">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border/70 hover:bg-transparent">
                      {canSelect && (
                        <TableHead className="w-10">
                          <Checkbox
                            checked={allSelected}
                            onCheckedChange={() => actions.toggleSelectAll(contactsData.contacts)}
                            aria-label="Barchasini tanlash"
                          />
                        </TableHead>
                      )}
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Ism</TableHead>
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Mijoz ma'lumotlari</TableHead>
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Mas'ul</TableHead>
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Manba</TableHead>
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Yaratilgan</TableHead>
                      <TableHead className="text-neutral-500 dark:text-neutral-400">Holat</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <AnimatedList<Contact>
                      items={contactsData.contacts}
                      wrapperElement="tr"
                      enableArrowNavigation={false}
                      showGradients={false}
                      onItemSelect={(contact) => setViewingContact(contact)}
                      getRowClassName={(contact) =>
                        cn(
                          'transition-colors hover:bg-neutral-200/30 dark:hover:bg-neutral-800/30',
                          contact.archivedAt ? 'opacity-60' : undefined
                        )
                      }
                      renderItem={(contact) => {
                        const identities = contact.identities ?? []
                        const sourceStyle = contact.leadSource ? getSourceStyle(contact.leadSource.slug || contact.leadSource.name) : null
                        const SourceIcon = sourceStyle?.icon
                        return (
                          <>
                            {canSelect && (
                              <TableCell onClick={(e) => e.stopPropagation()}>
                                <Checkbox
                                  checked={actions.selectedIds.includes(contact.id)}
                                  onCheckedChange={() => actions.toggleSelect(contact.id)}
                                  aria-label={`${getContactDisplayName(contact)}ni tanlash`}
                                />
                              </TableCell>
                            )}
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <Avatar className="h-9 w-9 shrink-0 ring-1 ring-border/70">
                                  {contact.avatarUrl && (
                                    <AvatarImage src={contact.avatarUrl} alt={getContactDisplayName(contact)} className="object-cover" />
                                  )}
                                  <AvatarFallback className={cn(getAvatarColor(contact.id), 'text-xs font-medium text-white')}>
                                    {getContactInitials(contact)}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <Link
                                    href={`/contacts/${contact.id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="block truncate font-medium text-neutral-950 transition-colors hover:text-primary dark:text-neutral-50"
                                  >
                                    {getContactDisplayName(contact)}
                                  </Link>
                                  {identities.length > 0 && (
                                    <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                      {identities[0].provider}: {getContactIdentityDisplayValue(identities[0])}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-neutral-500 dark:text-neutral-400">
                              <div className="space-y-0.5">
                                {contact.email && (
                                  <div className="flex items-center gap-2 truncate">
                                    <Mail size={12} className="shrink-0" />
                                    <span className="truncate">{contact.email}</span>
                                  </div>
                                )}
                                {contact.phone && (
                                  <div className="flex items-center gap-2 truncate">
                                    <Phone size={12} className="shrink-0" />
                                    <span className="truncate">{contact.phone}</span>
                                  </div>
                                )}
                                {!contact.email && !contact.phone && '—'}
                              </div>
                            </TableCell>
                            <TableCell>
                              {contact.owner ? (
                                <div className="flex items-center gap-2">
                                  <Avatar className="h-7 w-7 shrink-0">
                                    {contact.owner.avatarUrl && (
                                      <AvatarImage src={contact.owner.avatarUrl} alt={contact.owner.name || contact.owner.email || ''} className="object-cover" />
                                    )}
                                    <AvatarFallback className={cn(getAvatarColor(contact.owner.id), 'text-xs text-white font-medium')}>
                                      {(contact.owner.name || contact.owner.email || '?').slice(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-sm text-neutral-950 dark:text-neutral-50 truncate max-w-30">{contact.owner.name || contact.owner.email}</span>
                                </div>
                              ) : (
                                <span className="text-neutral-500/60 dark:text-neutral-400/60">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {contact.leadSource ? (
                                <Badge variant="outline" className={cn('border text-xs font-medium', sourceStyle?.bg, sourceStyle?.text)}>
                                  {SourceIcon && <SourceIcon className="h-3 w-3 mr-1" />}
                                  {contact.leadSource.name}
                                </Badge>
                              ) : (
                                <span className="text-neutral-500/60 dark:text-neutral-400/60">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400 text-xs">
                                <Calendar className="h-3.5 w-3.5 shrink-0" />
                                {formatDate(contact.createdAt)}
                              </div>
                            </TableCell>
                            <TableCell>
                              <ContactStatusBadge archivedAt={contact.archivedAt} />
                            </TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-xl"
                                    aria-label={`${getContactDisplayName(contact)} bilan amallar`}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => setViewingContact(contact)}>Ko'rish</DropdownMenuItem>
                                  {canModify(contact, 'edit') && (
                                    <>
                                      <DropdownMenuItem onClick={() => void openEdit(contact.id)}>Tahrirlash</DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => {
                                          actions.handleArchive(contact, () => contactsData.fetchContacts(true))
                                        }}
                                      >
                                        {contact.archivedAt ? "Tiklash" : "Arxivlash"}
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                  {canModify(contact, 'delete') && (
                                    <DropdownMenuItem
                                      className="text-destructive"
                                      onClick={() => actions.handleDelete(contact, () => contactsData.fetchContacts(true))}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                      <span className="ml-2">O'chirish</span>
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </>
                        )
                      }}
                    />
                  </TableBody>
                </Table>
              </div>

              {(showPagination || hasContacts) && (
                <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-neutral-50 dark:bg-neutral-900 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <span className="text-sm text-neutral-500 dark:text-neutral-400">
                    {canSelect
                      ? `${contactsData.total} tadan ${actions.selectedIds.length} tasi tanlangan`
                      : `Jami: ${contactsData.total} ta`}
                  </span>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">Sahifa</span>
                    <span className="text-sm text-neutral-950 dark:text-neutral-50">
                      {contactsData.page} / {contactsData.totalPages || 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Birinchi sahifa"
                        onClick={() => contactsData.setPage(1)}
                        disabled={contactsData.page === 1 || contactsData.loading}
                      >
                        <ChevronsLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Oldingi sahifa"
                        onClick={() => contactsData.setPage(Math.max(1, contactsData.page - 1))}
                        disabled={contactsData.page === 1 || contactsData.loading}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Keyingi sahifa"
                        onClick={() => contactsData.setPage(Math.min(contactsData.totalPages, contactsData.page + 1))}
                        disabled={contactsData.page >= contactsData.totalPages || contactsData.loading || contactsData.totalPages === 0}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Oxirgi sahifa"
                        onClick={() => contactsData.setPage(contactsData.totalPages || 1)}
                        disabled={contactsData.page >= contactsData.totalPages || contactsData.loading || contactsData.totalPages === 0}
                      >
                        <ChevronsRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
        )}
        </div>
      </CardContent>

      {(showCreateModal || editingContact) && (
        <ContactModal
          key={editingContact?.id ?? 'new'}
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
          canEdit={canModify(viewingContact, 'edit')}
          onEdit={() => void openEdit(viewingContact.id)}
          onArchive={() => {
            actions.handleArchive(viewingContact, () => contactsData.fetchContacts(true))
            setViewingContact(null)
          }}
        />
      )}
    </Card>
  )
}
