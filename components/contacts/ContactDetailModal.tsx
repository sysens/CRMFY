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
import { Button } from '@/components/ui/button';
import type { Contact, CustomFieldDefinition } from '@/lib/types/contact';
import { Notes } from '@/components/Notes';
import { Timeline } from '@/components/Timeline';
import { downloadFile, printFile } from '@/lib/client/file-actions';
import { cn } from '@/lib/utils';

interface ContactDetailModalProps {
  contact: Contact;
  customFields: CustomFieldDefinition[];
  onClose: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onUpdated: (contact: Contact) => void;
}

export function ContactDetailModal({
  contact,
  customFields,
  onClose,
  onEdit,
  onArchive,
}: ContactDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'info' | 'notes' | 'timeline'>('info');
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
      return ident.username || ident.externalId;
    }
    return 'Noma\'lum';
  };

  const getInitials = () => {
    const name = getContactDisplayName();
    return name.slice(0, 2).toUpperCase();
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('uz-UZ', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getCustomFieldValue = (fieldId: string) => {
    const cf = contact.customFields.find((current) => current.fieldId === fieldId);
    if (!cf) return null;

    if (cf.valueString !== null) return cf.valueString;
    if (cf.valueNumber !== null) return cf.valueNumber;
    if (cf.valueBool !== null) return cf.valueBool ? 'Ha' : 'Yo\'q';
    if (cf.valueDate !== null) return new Date(cf.valueDate).toLocaleDateString();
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
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-medium text-lg">
              {getInitials()}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-foreground">{getContactDisplayName()}</h2>
              {contact.owner ? (
                <p className="text-sm text-muted-foreground">
                  Mas'ul: {contact.owner.name || contact.owner.email}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onEdit} className="gap-2">
              <Edit2 size={14} />
              Tahrirlash
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onArchive}
              className={isArchived ? 'text-green-500 hover:text-green-600' : 'text-amber-500 hover:text-amber-600'}
            >
              {isArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
            </Button>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground ml-2">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex items-center px-6 border-b border-border">
          <button
            onClick={() => setActiveTab('info')}
            className={cn(
              'px-4 py-3 text-sm font-medium border-b-2 transition-colors',
              activeTab === 'info' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            Ma'lumot
          </button>
          <button
            onClick={() => setActiveTab('notes')}
            className={cn(
              'px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2',
              activeTab === 'notes' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <FileText size={14} />
            Eslatmalar
          </button>
          <button
            onClick={() => setActiveTab('timeline')}
            className={cn(
              'px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2',
              activeTab === 'timeline'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <History size={14} />
            Tarix
          </button>
        </div>

        <div className="p-6 overflow-y-auto max-h-[calc(90vh-160px)]">
          {isArchived ? (
            <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/20 text-amber-600 rounded-lg text-sm">
              Bu kontakt arxivlangan
            </div>
          ) : null}

          {activeTab === 'info' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in duration-300">
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Kontakt ma'lumotlari
                </h3>

                <div className="space-y-3">
                  {contact.email ? (
                    <div className="flex items-start gap-3">
                      <Mail size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Elektron pochta</p>
                        <a href={`mailto:${contact.email}`} className="text-primary hover:underline">
                          {contact.email}
                        </a>
                      </div>
                    </div>
                  ) : null}

                  {contact.phone ? (
                    <div className="flex items-start gap-3">
                      <Phone size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Telefon</p>
                        <a href={`tel:${contact.phone}`} className="text-primary hover:underline">
                          {contact.phone}
                        </a>
                      </div>
                    </div>
                  ) : null}

                  {contact.identities.length > 0 ? (
                    <div className="flex items-start gap-3">
                      <MessageSquare size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Kanallar</p>
                        <div className="space-y-1">
                          {contact.identities.map((ident) => (
                            <div key={ident.id} className="text-sm">
                              <span className="capitalize font-medium text-foreground">{ident.provider}</span>
                              <span className="text-muted-foreground">: {ident.username || ident.externalId}</span>
                              {ident.phone ? (
                                <span className="text-muted-foreground/60 ml-2">({ident.phone})</span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-start gap-3">
                    <Calendar size={18} className="text-muted-foreground mt-0.5" />
                    <div>
                      <p className="text-xs text-muted-foreground">Yaratilgan</p>
                      <p className="text-sm text-foreground">{formatDate(contact.createdAt)}</p>
                    </div>
                  </div>

                  {contact.owner ? (
                    <div className="flex items-start gap-3">
                      <User size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Mas'ul</p>
                        <p className="text-sm text-foreground">{contact.owner.name || contact.owner.email}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.leadSource ? (
                    <div className="flex items-start gap-3">
                      <ArrowRight size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Lead manbasi</p>
                        <p className="text-sm text-foreground">{contact.leadSource.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.serviceType ? (
                    <div className="flex items-start gap-3">
                      <ArrowRight size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Xizmat yo'nalishi</p>
                        <p className="text-sm text-foreground">{contact.serviceType.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.university ? (
                    <div className="flex items-start gap-3">
                      <ArrowRight size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Universitet</p>
                        <p className="text-sm text-foreground">{contact.university.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.faculty ? (
                    <div className="flex items-start gap-3">
                      <ArrowRight size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Fakultet</p>
                        <p className="text-sm text-foreground">{contact.faculty.name}</p>
                      </div>
                    </div>
                  ) : null}

                  {contact.program ? (
                    <div className="flex items-start gap-3">
                      <ArrowRight size={18} className="text-muted-foreground mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Dastur</p>
                        <p className="text-sm text-foreground">{contact.program.name}</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-8 pt-6 border-t border-border">
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
                    Tezkor amallar
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {contact.email ? (
                      <Button variant="outline" size="sm" className="gap-2" asChild>
                        <a href={`mailto:${contact.email}`}>
                          <Mail size={14} />
                          Xat yuborish
                        </a>
                      </Button>
                    ) : null}
                    {contact.phone ? (
                      <Button variant="outline" size="sm" className="gap-2" asChild>
                        <a href={`tel:${contact.phone}`}>
                          <Phone size={14} />
                          Qo'ng'iroq
                        </a>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Maxsus maydonlar
                </h3>

                {visibleFieldDefinitions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Maxsus maydonlar aniqlanmagan</p>
                ) : (
                  <div className="space-y-3">
                    {visibleFieldDefinitions.map((field) => {
                      const value = getCustomFieldValue(field.id);
                      return (
                        <div key={field.id} className="p-3 bg-muted rounded-lg">
                          <p className="text-xs text-muted-foreground mb-1">{field.label}</p>
                          <div className="text-sm text-foreground">
                            {value !== null ? (
                              typeof value === 'object' && value !== null && 'url' in value ? (
                                <div className="space-y-2">
                                  <a
                                    href={(value as { url: string }).url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary hover:underline flex items-center gap-2"
                                  >
                                    <FileText size={14} />
                                    {(value as { url: string; text?: string }).text || (value as { url: string }).url.split('/').pop()}
                                  </a>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-accent"
                                      onClick={() =>
                                        downloadFile(
                                          (value as { url: string }).url,
                                          (value as { url: string; text?: string }).text
                                        )
                                      }
                                    >
                                      <Download size={12} />
                                      Yuklab olish
                                    </button>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-accent"
                                      onClick={() =>
                                        printFile(
                                          (value as { url: string }).url,
                                          (value as { url: string; text?: string }).text
                                        )
                                      }
                                    >
                                      <Printer size={12} />
                                      Chop etish
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                String(value)
                              )
                            ) : (
                              <span className="text-muted-foreground/50 italic">Belgilanmagan</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {activeTab === 'notes' ? (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
              <Notes entityType="contact" entityId={contact.id} />
            </div>
          ) : null}

          {activeTab === 'timeline' ? (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
              <Timeline entityType="contact" entityId={contact.id} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
