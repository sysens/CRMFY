'use client'

import React from 'react'
import { Loader2, Archive, Undo2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from '@/lib/utils'
import {
  Contact,
  CustomFieldDefinition,
  getInitials,
  formatPhoneDisplay,
  formatCustomFieldValue,
} from './hooks/useContactsData'

interface ContactsTableProps {
  contacts: Contact[]
  definitions: CustomFieldDefinition[]
  submitting: boolean
  loading: boolean
  nextOffset: number | null
  onEdit: (contact: Contact) => void
  onArchive: (id: string, archived: boolean) => void
  onDelete: (id: string) => void
  onLoadMore: () => void
}

export function ContactsTable({
  contacts,
  definitions,
  submitting,
  loading,
  nextOffset,
  onEdit,
  onArchive,
  onDelete,
  onLoadMore,
}: ContactsTableProps) {
  const hasCustomFields = definitions.length > 0

  return (
    <div className="flex-1 overflow-auto bg-muted/10 p-4">
      <div className="[&>div]:rounded-sm [&>div]:border bg-card border-border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent border-border">
              <TableHead className="w-12 text-center">
                <Checkbox disabled className="translate-y-[2px]" />
              </TableHead>
              <TableHead>Ism</TableHead>
              <TableHead>Manba</TableHead>
              <TableHead>Mas'ul</TableHead>
              <TableHead>Telefon / Email</TableHead>
              {hasCustomFields ? <TableHead>Qo'shimcha maydonlar</TableHead> : null}
              <TableHead className="w-28 text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contacts.map((contact) => (
              <TableRow
                key={contact.id}
                className={cn('hover:bg-accent/50 cursor-pointer border-border', contact.archivedAt && 'opacity-70')}
                onClick={() => onEdit(contact)}
              >
                <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={false} className="translate-y-[2px]" />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Avatar className="h-8 w-8">
                      <AvatarImage src="" alt={contact.name || ''} />
                      <AvatarFallback className="text-xs bg-muted text-muted-foreground font-medium">
                        {getInitials(contact.name || '')}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground hover:text-blue-600">{contact.name || 'Ismsiz'}</span>
                      {contact.archivedAt ? (
                        <span className="text-[11px] text-orange-500 font-semibold">Arxivlangan</span>
                      ) : null}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  {contact.leadSource ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-medium uppercase tracking-wider">
                      {contact.leadSource.name}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <span className="text-sm text-foreground font-medium">
                    {contact.owner ? contact.owner.name || 'Agent' : <span className="text-muted-foreground">—</span>}
                  </span>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs gap-0.5">
                    {contact.phone ? (
                      <a href={`tel:${contact.phone}`} className="text-foreground hover:text-blue-600 hover:underline">
                        {formatPhoneDisplay(contact.phone)}
                      </a>
                    ) : null}
                    {contact.email ? (
                      <a href={`mailto:${contact.email}`} className="text-foreground hover:text-blue-600 hover:underline">
                        {contact.email}
                      </a>
                    ) : null}
                    {!contact.phone && !contact.email ? <span className="text-muted-foreground">—</span> : null}
                  </div>
                </TableCell>

                {hasCustomFields ? (
                  <TableCell>
                    <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                      {definitions.map((def) => {
                        const cf = contact.customFields?.find((c) => c.fieldId === def.id)
                        if (!cf) return null
                        return (
                          <span key={def.id} className="bg-muted px-2 py-1 rounded">
                            {def.label}: {formatCustomFieldValue(cf)}
                          </span>
                        )
                      })}
                      {!contact.customFields?.length ? <span className="text-muted-foreground">—</span> : null}
                    </div>
                  </TableCell>
                ) : null}

                <TableCell className="text-right">
                  <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="sm" onClick={() => onEdit(contact)}>
                      Tahrirlash
                    </Button>
                    {contact.archivedAt ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1"
                        onClick={() => onArchive(contact.id, false)}
                        disabled={submitting}
                      >
                        <Undo2 size={14} /> Tiklash
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1"
                        onClick={() => onArchive(contact.id, true)}
                        disabled={submitting}
                      >
                        <Archive size={14} /> Arxiv
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => onDelete(contact.id)}
                      disabled={submitting}
                    >
                      <Trash2 size={14} /> O'chirish
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between mt-4 text-xs text-muted-foreground">
        <div>{contacts.length} ta kontakt ko'rsatilmoqda</div>
        <div className="flex items-center gap-2">
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
            </div>
          ) : null}
          {nextOffset !== null ? (
            <Button size="sm" variant="outline" onClick={onLoadMore}>
              Yana yuklash
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
