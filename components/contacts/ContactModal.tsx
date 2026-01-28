'use client';

import React, { useState } from 'react';
import { X, Plus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { RandevuPdfUpload } from '@/components/shared/RandevuPdfUpload';
import type { Contact, CustomFieldDefinition, CreateContactPayload, UpdateContactPayload } from '@/lib/types/contact';

interface ContactModalProps {
  contact: Contact | null;
  customFields: CustomFieldDefinition[];
  onClose: () => void;
  onSaved: () => void;
}

type CustomFieldInputValue = string | number | boolean | string[] | { url: string; text: string } | null;

interface WorkspaceMember {
  user: {
    id: string
    name: string | null
    email: string
  }
}

interface LeadSource {
  id: string
  name: string
}

export function ContactModal({ contact, customFields, onClose, onSaved }: ContactModalProps) {
  const isEditing = !!contact;
  
  const [name, setName] = useState(contact?.name || '');
  const [email, setEmail] = useState(contact?.email || '');
  const [phone, setPhone] = useState(contact?.phone || '');
  const [ownerId, setOwnerId] = useState(contact?.ownerId || '');
  const [leadSourceId, setLeadSourceId] = useState(contact?.leadSource?.id || '');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [leadSources, setLeadSources] = useState<LeadSource[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, CustomFieldInputValue>>(() => {
    const values: Record<string, CustomFieldInputValue> = {};
    if (contact?.customFields) {
      for (const cf of contact.customFields) {
        if (cf.valueString !== null) values[cf.fieldId] = cf.valueString;
        else if (cf.valueNumber !== null) values[cf.fieldId] = parseFloat(cf.valueNumber);
        else if (cf.valueBool !== null) values[cf.fieldId] = cf.valueBool;
        else if (cf.valueJson !== null) values[cf.fieldId] = cf.valueJson;
        else if (cf.valueDate !== null) values[cf.fieldId] = cf.valueDate;
      }
    }
    return values;
  });
  
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Randevu PDF'dan olingan ma'lumotlarni handle qilish
  const handleRandevuDataExtracted = (data: {
    registrationNumber: string;
    documentNumber: string;
    phone?: string;
    email?: string;
  }) => {
    // Phone va email'ni form'ga to'ldirish
    if (data.phone && !phone) {
      setPhone(data.phone);
    }
    if (data.email && !email) {
      setEmail(data.email);
    }
  };

  React.useEffect(() => {
    fetch('/api/settings/workspace/members')
      .then(res => res.json())
      .then(data => setMembers(data.members || []))
      .catch(err => console.error('Failed to load members:', err));

    fetch('/api/lead-sources?active=true')
      .then(res => res.json())
      .then(data => setLeadSources(data.sources || []))
      .catch(err => console.error('Failed to load lead sources:', err));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      const cfValues: { fieldId: string; value: string | number | boolean | string[] }[] = [];
      for (const [fieldId, value] of Object.entries(customValues)) {
        if (value !== '' && value !== undefined && value !== null) {
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || Array.isArray(value)) {
            cfValues.push({ fieldId, value });
          }
        }
      }

        if (isEditing) {
          const payload: UpdateContactPayload = {
            ...(name && { name }),
            ...(email && { email }),
            ...(phone && { phone }),
            ownerId: ownerId || null,
            leadSourceId: leadSourceId || null,
            ...(cfValues.length > 0 && { customFields: cfValues }),
          };


        const res = await fetch(`/api/contacts/${contact.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to update contact');
        }
        } else {
          const payload: CreateContactPayload = {
            ...(name && { name }),
            ...(email && { email }),
            ...(phone && { phone }),
            ownerId: ownerId || undefined,
            leadSourceId: leadSourceId || undefined,
            ...(cfValues.length > 0 && { customFields: cfValues }),
          };


        const res = await fetch('/api/contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to create contact');
        }
      }

      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  const renderCustomField = (field: CustomFieldDefinition) => {
    const value = customValues[field.id];

    switch (field.type) {
      case 'text':
      case 'email':
      case 'phone':
        return (
          <Input
            type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
            value={(value as string) || ''}
            onChange={(e) => setCustomValues(prev => ({ ...prev, [field.id]: e.target.value }))}
            placeholder={field.label}
          />
        );
      case 'number':
        return (
          <Input
            type="number"
            value={(value as number) || ''}
            onChange={(e) => setCustomValues(prev => ({ ...prev, [field.id]: parseFloat(e.target.value) || 0 }))}
            placeholder={field.label}
          />
        );
      case 'date':
        return (
          <Input
            type="date"
            value={(value as string) || ''}
            onChange={(e) => setCustomValues(prev => ({ ...prev, [field.id]: e.target.value }))}
          />
        );
      case 'boolean':
        return (
          <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!!value}
                onChange={(e) => setCustomValues(prev => ({ ...prev, [field.id]: e.target.checked }))}
                className="w-4 h-4 rounded border-input"
              />
              <span className="text-sm text-muted-foreground">{field.label}</span>
            </label>
          );
        case 'single_select':
          return (
            <select
              value={(value as string) || ''}
              onChange={(e) => setCustomValues(prev => ({ ...prev, [field.id]: e.target.value }))}
              className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
            >
              <option value="">Tanlang: {field.label}</option>
              {(field.optionsJson || []).map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          );
          case 'multi_select':
            const selectedValues = (value as string[]) || [];
            return (
              <div className="space-y-2">
                {(field.optionsJson || []).map((opt) => (
                  <label key={opt} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedValues.includes(opt)}
                      onChange={(e) => {
                        const newValues = e.target.checked
                          ? [...selectedValues, opt]
                          : selectedValues.filter(v => v !== opt);
                        setCustomValues(prev => ({ ...prev, [field.id]: newValues }));
                      }}
                      className="w-4 h-4 rounded border-input"
                    />
                    <span className="text-sm text-muted-foreground">{opt}</span>
                  </label>
                ))}
              </div>
            );
          case 'file':
            const fileValue = value as { url: string; text: string } | null;
            const isUploading = uploadingFieldId === field.id;
            return (
              <div className="space-y-2">
                {fileValue?.url ? (
                  <div className="flex items-center justify-between p-2 bg-muted rounded-lg border border-border group">
                    <a href={fileValue.url} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline truncate max-w-[200px]">
                      {fileValue.url.split('/').pop()}
                    </a>
                    <button 
                      type="button"
                      onClick={() => setCustomValues(prev => ({ ...prev, [field.id]: null }))}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const formData = new FormData();
                        formData.append('file', file);
                        try {
                          setUploadingFieldId(field.id);
                          const res = await fetch('/api/upload', {
                            method: 'POST',
                            body: formData
                          });
                          if (res.ok) {
                            const data = await res.json();
                            setCustomValues(prev => ({ ...prev, [field.id]: { url: data.url, text: data.text } }));
                          }
                        } catch (err) {
                          console.error('Upload failed:', err);
                        } finally {
                          setUploadingFieldId(null);
                        }
                      }}
                      className="hidden"
                      id={`file-${field.id}`}
                      disabled={isUploading}
                    />
                    <label 
                      htmlFor={`file-${field.id}`} 
                      className={cn(
                        "flex items-center justify-center w-full px-4 py-2 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-primary hover:bg-primary/5 transition-all text-sm text-muted-foreground font-medium",
                        isUploading && "opacity-50 cursor-not-allowed"
                      )}
                    >
                      {isUploading ? (
                        <Loader2 size={16} className="animate-spin mr-2" />
                      ) : (
                        <Plus size={16} className="mr-2" />
                      )}
                      {isUploading ? 'Yuklanmoqda...' : 'Fayl yuklash (PDF/Rasm)'}
                    </label>
                  </div>
                )}
              </div>
            );

      default:
        return null;
    }
  };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="fixed inset-0 bg-black/50" onClick={onClose} />
        <div className="relative bg-background rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-border">
            <h2 className="text-lg font-semibold text-foreground">
              {isEditing ? 'Kontaktni tahrirlash' : 'Yangi kontakt'}
            </h2>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <X size={20} />
            </button>
          </div>
  
          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto max-h-[calc(90vh-140px)]">
            {error && (
              <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-sm">
                {error}
              </div>
            )}
  
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">Ism</label>
                <Input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="John Doe"
                />
              </div>

              {/* Randevu PDF Upload */}
              <RandevuPdfUpload 
                variant="compact" 
                onDataExtracted={handleRandevuDataExtracted} 
              />
  
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">Elektron pochta</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="john@example.com"
                />
              </div>
  
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">Telefon</label>
                <Input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1234567890"
                  />
                </div>
  
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Mas'ul</label>
                  <select
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
                  >
                    <option value="">Biriktirilmagan</option>
                    {members.map((member) => (
                      <option key={member.user.id} value={member.user.id}>
                        {member.user.name || member.user.email}
                      </option>
                    ))}
                  </select>
                </div>
  
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Lead manbasi</label>
                  <select
                    value={leadSourceId}
                    onChange={(e) => setLeadSourceId(e.target.value)}
                    className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
                  >
                    <option value="">Tanlanmagan</option>
                    {leadSources.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.name}
                      </option>
                    ))}
                  </select>
                </div>
  
                {customFields.length > 0 && (
  
                <>
                  <div className="pt-4 border-t border-border">
                    <h3 className="text-sm font-semibold text-foreground mb-3">Maxsus maydonlar</h3>
                  </div>
                  {customFields.map((field) => (
                    <div key={field.id}>
                      {field.type !== 'boolean' && (
                        <label className="block text-sm font-medium text-foreground mb-1">
                          {field.label}
                          {field.required && <span className="text-destructive ml-1">*</span>}
                        </label>
                      )}
                      {renderCustomField(field)}
                    </div>
                  ))}
                </>
              )}
            </div>
  
            <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-border">
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                  Bekor qilish
                </Button>
                <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                  {saving ? 'Saqlanmoqda...' : isEditing ? 'Yangilash' : 'Yaratish'}
                </Button>
            </div>
          </form>
        </div>
      </div>
    );
}
