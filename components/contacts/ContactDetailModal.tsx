'use client';

import React, { useMemo, useState } from 'react';
import {
  X,
  Edit2,
  Archive,
  ArchiveRestore,
  Phone,
  Mail,
  User,
  Calendar,
  MessageSquare,
  History,
  FileText,
  ArrowRight,
  Download,
  Printer,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { Contact, CustomFieldDefinition } from '@/lib/types/contact';
import { Notes } from '@/components/Notes';
import { cn } from '@/lib/utils';
import { Timeline } from '@/components/Timeline';
import { downloadFile, printFile } from '@/lib/client/file-actions';
import { siteFileUrl } from '@/lib/client/file-url';
import { formatUzDate } from '@/lib/shared/uz-date';
import { SipCallButton } from '@/components/telephony/SipCallButton';
import { getContactIdentityDisplayValue } from '@/components/contacts/hooks/useContacts';
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings';

interface ContactDetailModalProps {
  contact: Contact;
  customFields: CustomFieldDefinition[];
  canEdit: boolean;
  onClose: () => void;
  onEdit: () => void;
  onArchive: () => void;
}

export function ContactDetailModal({
  contact,
  customFields,
  canEdit,
  onClose,
  onEdit,
  onArchive,
}: ContactDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'info' | 'notes' | 'timeline'>('info');
  const { isEnabled } = useWorkspaceSettings();
  const educationEnabled = isEnabled('education');
  const isArchived = !!contact.archivedAt;
  const visibleFieldDefinitions = useMemo(() => {
    const merged = new Map<string, CustomFieldDefinition>();
    for (const field of customFields) {
      merged.set(field.id, field);
    }
    for (const value of contact.customFields) {
      if (value.field) {
        merged.set(value.field.id, value.field);
      }
    }
    return Array.from(merged.values());
  }, [contact.customFields, customFields]);

  const getContactDisplayName = () => {
    if (contact.name) return contact.name;
    if (contact.email) return contact.email;
    if (contact.phone) return contact.phone;
    if (contact.identities.length > 0) {
      const ident = contact.identities[0];
      return getContactIdentityDisplayValue(ident) || ident.externalId;
    }
    return 'Noma\'lum';
  };

  const displayName = getContactDisplayName();

  const getInitials = () => displayName.slice(0, 2).toUpperCase();

  const formatDate = (dateStr: string) => formatUzDate(dateStr, { month: 'long', time: true, year: true });

  const getCustomFieldValue = (field: CustomFieldDefinition) => {
    const cf = contact.customFields.find((current) => current.fieldId === field.id);
    if (!cf) return null;

    if (
      field.type === 'file' &&
      cf.valueJson !== null &&
      typeof cf.valueJson === 'object' &&
      !Array.isArray(cf.valueJson) &&
      'url' in cf.valueJson
    ) {
      return cf.valueJson as { url: string; text?: string };
    }

    if (cf.valueString !== null) return cf.valueString;
    if (cf.valueNumber !== null) return cf.valueNumber;
    if (cf.valueBool !== null) return cf.valueBool ? 'Ha' : 'Yo\'q';
    if (cf.valueDate !== null) return formatUzDate(cf.valueDate, { month: 'long', year: true });
    if (cf.valueJson !== null) {
      if (
        typeof cf.valueJson === 'object' &&
        cf.valueJson !== null &&
        !Array.isArray(cf.valueJson) &&
        'url' in cf.valueJson
      ) {
        return cf.valueJson as { url: string };
      }
      return (cf.valueJson as string[]).join(', ');
    }
    return null;
  };

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[90vh] max-h-[90vh] max-w-6xl flex-col overflow-hidden rounded-xl border-border/70 p-0 shadow-xl"
      >
        <DialogHeader className="border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-center gap-4">
              <Avatar className="h-14 w-14 border border-border/60 ring-4 ring-background">
                <AvatarImage src={contact.avatarUrl ?? undefined} alt={displayName} className="object-cover" />
                <AvatarFallback className="text-base font-semibold">{getInitials()}</AvatarFallback>
              </Avatar>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-xl tracking-tight">{displayName}</DialogTitle>
                  <Badge variant={isArchived ? 'outline' : 'secondary'} className="rounded-full px-3 py-1">
                    {isArchived ? 'Arxivlangan' : 'Faol'}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400">
                  {contact.owner ? <span>Mas&apos;ul: {contact.owner.name || contact.owner.email}</span> : null}
                  {contact.leadSource ? <span>Manba: {contact.leadSource.name}</span> : null}
                  <span>Yaratilgan: {formatDate(contact.createdAt)}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <Button variant="outline" size="sm" onClick={onEdit} className="rounded-xl gap-2">
                    <Edit2 size={14} />
                    Tahrirlash
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onArchive}
                    aria-label={isArchived ? 'Tiklash' : 'Arxivlash'}
                    className={cn(
                      'rounded-xl',
                      isArchived
                        ? 'text-emerald-600 hover:text-emerald-700'
                        : 'text-amber-600 hover:text-amber-700'
                    )}
                  >
                    {isArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                  </Button>
                </>
              )}
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Yopish" className="rounded-full">
                <X size={20} />
              </Button>
            </div>
          </div>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as typeof activeTab)} className="min-h-0 flex-1">
          <div className="border-b border-border/60 px-6 py-4">
            <TabsList className="h-11 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/60 p-1">
              <TabsTrigger value="info" className="rounded-lg px-4">Ma&apos;lumot</TabsTrigger>
              <TabsTrigger value="notes" className="rounded-lg px-4 gap-2">
                <FileText size={14} />
                Eslatmalar
              </TabsTrigger>
              <TabsTrigger value="timeline" className="rounded-lg px-4 gap-2">
                <History size={14} />
                Tarix
              </TabsTrigger>
            </TabsList>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="min-w-0 space-y-6 p-6">
              {isArchived ? (
                <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
                  Bu mijoz arxivlangan
                </div>
              ) : null}

              <TabsContent value="info" className="mt-0">
                <div className="space-y-6">
                  <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                    <CardHeader className="border-b border-border/60">
                      <CardTitle className="text-base">Mijoz ma&apos;lumotlari</CardTitle>
                      <CardDescription>Asosiy aloqa kanallari va bog&apos;liq kontekst.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-5 pt-6">
                      <div className="grid gap-4 md:grid-cols-2">
                  {contact.email ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <Mail size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Elektron pochta</p>
                        <a href={`mailto:${contact.email}`} className="text-primary hover:underline">
                          {contact.email}
                        </a>
                      </div>
                    </div>
                  ) : null}

                  {contact.phone ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <Phone size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Telefon</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.phone}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.identities.length > 0 ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <MessageSquare size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Kanallar</p>
                        <div className="space-y-1">
                          {contact.identities.map((ident) => (
                            <div key={ident.id} className="text-sm">
                              <span className="capitalize font-medium text-neutral-950 dark:text-neutral-50">{ident.provider}</span>
                              <span className="text-neutral-500 dark:text-neutral-400">: {getContactIdentityDisplayValue(ident)}</span>
                              {ident.phone ? (
                                <span className="text-neutral-500/60 dark:text-neutral-400/60 ml-2">({ident.phone})</span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                    <Calendar size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                    <div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Yaratilgan</p>
                      <p className="text-sm text-neutral-950 dark:text-neutral-50">{formatDate(contact.createdAt)}</p>
                    </div>
                  </div>

                  {contact.owner ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <User size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Mas'ul</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.owner.name || contact.owner.email}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.leadSource ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <ArrowRight size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Lid manbasi</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.leadSource.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.serviceType ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <ArrowRight size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Xizmat yo'nalishi</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.serviceType.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {educationEnabled && contact.university ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <ArrowRight size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Universitet</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.university.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {educationEnabled && contact.faculty ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <ArrowRight size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Fakultet</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.faculty.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {educationEnabled && contact.program ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <ArrowRight size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Dastur</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">{contact.program.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {isEnabled('tr_residence') && (contact.randevuRegistrationNumber || contact.randevuDocumentNumber) ? (
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                      <FileText size={18} className="text-neutral-500 dark:text-neutral-400 mt-0.5" />
                      <div>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Randevu</p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">
                          Ro&apos;yxat raqami: {contact.randevuRegistrationNumber || '—'}
                        </p>
                        <p className="text-sm text-neutral-950 dark:text-neutral-50">
                          Hujjat raqami: {contact.randevuDocumentNumber || '—'}
                        </p>
                      </div>
                    </div>
                  ) : null}
                      </div>

                      <Separator />

                      <div className="space-y-3">
                        <h4 className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                          Tezkor amallar
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {contact.email ? (
                            <Button variant="outline" size="sm" className="rounded-xl gap-2" asChild>
                              <a href={`mailto:${contact.email}`}>
                                <Mail size={14} />
                                Xat yuborish
                              </a>
                            </Button>
                          ) : null}
                          {contact.phone ? (
                            <SipCallButton contactId={contact.id} phone={contact.phone} className="rounded-xl">
                              SIP orqali qo&apos;ng&apos;iroq
                            </SipCallButton>
                          ) : null}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                    <CardHeader className="border-b border-border/60">
                      <CardTitle className="text-base">Maxsus maydonlar</CardTitle>
                      <CardDescription>Mijozga biriktirilgan qo&apos;shimcha qiymatlar.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 pt-6">
                      {visibleFieldDefinitions.length === 0 ? (
                        <p className="text-sm text-neutral-500 dark:text-neutral-400">Maxsus maydonlar aniqlanmagan</p>
                      ) : (
                        visibleFieldDefinitions.map((field) => {
                          const value = getCustomFieldValue(field);
                          return (
                            <div key={field.id} className="rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3">
                              <p className="mb-1 text-xs text-neutral-500 dark:text-neutral-400">{field.label}</p>
                              <div className="min-w-0 text-sm text-neutral-950 dark:text-neutral-50">
                                {value !== null ? (
                                  typeof value === 'object' && value !== null && 'url' in value ? (
                                    <div className="space-y-2">
                                      <a
                                        href={siteFileUrl((value as { url: string }).url)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex min-w-0 items-center gap-2 text-primary hover:underline"
                                      >
                                        <FileText size={14} className="shrink-0" />
                                        <span className="truncate">
                                          {(value as { url: string; text?: string }).text || (value as { url: string }).url.split('/').pop()}
                                        </span>
                                      </a>
                                      <div className="flex flex-wrap gap-2">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          className="h-8 rounded-lg gap-1"
                                          onClick={() =>
                                            downloadFile(
                                              (value as { url: string }).url,
                                              (value as { url: string; text?: string }).text
                                            )
                                          }
                                        >
                                          <Download size={12} />
                                          Yuklab olish
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          className="h-8 rounded-lg gap-1"
                                          onClick={() =>
                                            printFile(
                                              (value as { url: string }).url,
                                              (value as { url: string; text?: string }).text
                                            )
                                          }
                                        >
                                          <Printer size={12} />
                                          Chop etish
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    String(value)
                                  )
                                ) : (
                                  <span className="italic text-neutral-500/50 dark:text-neutral-400/50">Belgilanmagan</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="notes" className="mt-0 animate-in fade-in slide-in-from-bottom-4 duration-300">
                <Card className="rounded-2xl border-border/70 shadow-sm">
                  <CardContent className="pt-6">
                    <Notes entityType="contact" entityId={contact.id} canAdd={canEdit} />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="timeline" className="mt-0 min-w-0 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
                <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
                  <CardContent className="min-w-0 pt-6">
                    <Timeline entityType="contact" entityId={contact.id} />
                  </CardContent>
                </Card>
              </TabsContent>
            </div>
          </ScrollArea>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
