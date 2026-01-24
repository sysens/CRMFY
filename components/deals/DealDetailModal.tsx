'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  X, 
  Edit2, 
  User,
  Calendar,
  History,
  FileText,
  DollarSign,
  Tag,
  ArrowRight,
  Loader2,
  Plus
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Notes } from '@/components/Notes';
import { Timeline } from '@/components/Timeline';
import { cn } from '@/lib/utils';

interface CustomFieldValue {
  fieldId: string;
  valueString: string | null;
  valueNumber: string | null;
  valueBool: boolean | null;
  valueDate: string | null;
  valueJson: string[] | { url: string; text?: string } | null;
}

interface CustomFieldDefinition {
  id: string;
  label: string;
  type: string;
  optionsJson?: string[];
}

interface Stage {
  id: string;
  name: string;
  color?: string;
}

interface Deal {
  id: string;
  title: string;
  valueCents: number;
  currency: string;
  status: string;
  createdAt: string;
  pipelineId: string;
  stageId: string;
  pipeline?: { id: string; name: string };
  stage?: { id: string; name: string; color: string };
  contact?: { id: string; name: string | null; email: string | null; phone: string | null };
  owner?: { name: string | null; email: string };
  customFields: CustomFieldValue[];
}

interface DealDetailModalProps {
  dealId: string;
  onClose: () => void;
  onUpdated?: () => void;
}

type EditableCustomFieldValue = string | number | boolean | string[] | { url: string; text?: string } | null;

export function DealDetailModal({ 
  dealId, 
  onClose,
  onUpdated
}: DealDetailModalProps) {
  const [deal, setDeal] = useState<Deal | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'info' | 'notes' | 'timeline'>('info');
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: '', value: '', stageId: '' });
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({});
  const [savingCustomFields, setSavingCustomFields] = useState(false);

  const fetchDeal = useCallback(async () => {
    setLoading(true);
    try {
        const dealRes = await fetch(`/api/deals/${dealId}`);
        if (dealRes.ok) {
          const data = await dealRes.json();
          setDeal(data.deal);
          setEditForm({
            title: data.deal.title,
            value: (data.deal.valueCents / 100).toString(),
            stageId: data.deal.stageId
          });
          
          const cfValues: Record<string, EditableCustomFieldValue> = {};
          data.deal.customFields?.forEach((cf: CustomFieldValue) => {
            if (cf.valueString !== null) cfValues[cf.fieldId] = cf.valueString;
            else if (cf.valueNumber !== null) cfValues[cf.fieldId] = parseFloat(cf.valueNumber);
            else if (cf.valueBool !== null) cfValues[cf.fieldId] = cf.valueBool;
              else if (cf.valueDate !== null) cfValues[cf.fieldId] = cf.valueDate.split('T')[0];
              else if (cf.valueJson !== null) {
                cfValues[cf.fieldId] = cf.valueJson;
              }
            });

          setCustomFieldValues(cfValues);

        // Fetch stages for this pipeline
        const stagesRes = await fetch(`/api/pipelines/${data.deal.pipelineId}/stages`);
        if (stagesRes.ok) {
          const stagesData = await stagesRes.json();
          setStages(stagesData.stages || []);
        }
      }
      
      const cfRes = await fetch('/api/custom-fields/definitions?entityType=deal');
      if (cfRes.ok) {
        const data = await cfRes.json();
        setCustomFields(data.definitions || []);
      }
    } catch (err) {
      console.error('Failed to load deal:', err);
    } finally {
      setLoading(false);
    }
  }, [dealId]);

  const handleSave = async () => {
    if (!deal) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/deals/${dealId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editForm.title,
          valueCents: Math.round(parseFloat(editForm.value || '0') * 100),
          stageId: editForm.stageId,
        }),
      });
      if (res.ok) {
        setIsEditing(false);
        fetchDeal();
        onUpdated?.();
      }
    } catch (err) {
      console.error('Failed to update deal:', err);
      } finally {
        setLoading(false);
      }
    };

  const saveCustomFieldValue = async (fieldId: string, fieldType: string, value: EditableCustomFieldValue) => {
    if (!deal) return;
    setSavingCustomFields(true);
    try {
      const payload: {
        fieldId: string;
        entityType: string;
        entityId: string;
        valueString?: string | null;
        valueNumber?: number | null;
        valueBool?: boolean;
        valueDate?: string | null;
        valueJson?: string[] | { url: string; text?: string } | null;
      } = { fieldId, entityType: 'deal', entityId: deal.id };
      if (fieldType === 'text' || fieldType === 'phone' || fieldType === 'email') {
        payload.valueString = (value as string) || null;
      } else if (fieldType === 'number') {
        payload.valueNumber = value !== '' ? parseFloat(String(value)) : null;
      } else if (fieldType === 'boolean') {
        payload.valueBool = value as boolean;
      } else if (fieldType === 'date') {
        payload.valueDate = (value as string) || null;
      } else if (fieldType === 'single_select') {
        payload.valueString = (value as string) || null;
      } else if (fieldType === 'multi_select') {
        payload.valueJson = value as string[];
      } else if (fieldType === 'file') {
        payload.valueJson = value as { url: string; text?: string } | null;
        if (value && typeof value === 'object' && 'text' in value && value.text) {
          payload.valueString = value.text;
        }
      }
      
      await fetch('/api/custom-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      fetchDeal();
    } catch (err) {
      console.error('Failed to save custom field:', err);
    } finally {
      setSavingCustomFields(false);
    }
  };

  useEffect(() => {
    if (dealId) {
      fetchDeal();
    }
  }, [dealId, fetchDeal]);

    const formatDate = (dateStr: string) => {
      return new Date(dateStr).toLocaleDateString('uz-UZ', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    };
  
    const formatCurrency = (cents: number, currency: string) => {
      return new Intl.NumberFormat('uz-UZ', {
        style: 'currency',
        currency: currency || 'USD',
      }).format(cents / 100);
    };

  if (loading && !deal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="fixed inset-0 bg-black/50" onClick={onClose} />
          <div className="relative bg-background rounded-xl shadow-xl w-full max-w-2xl p-12 flex flex-col items-center justify-center border border-border">
            <Loader2 className="animate-spin text-primary mb-4" size={32} />
            <p className="text-muted-foreground font-medium">Bitim ma'lumotlari yuklanmoqda...</p>
          </div>
      </div>
    );
  }

  if (!deal) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="deal-detail-title">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col border border-border">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <DollarSign size={24} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                {isEditing ? (
                  <Input
                    value={editForm.title}
                    onChange={(e) => setEditForm(prev => ({ ...prev, title: e.target.value }))}
                    className="h-8 py-0 font-bold"
                  />
                ) : (
                  <h2 id="deal-detail-title" className="text-lg font-bold text-foreground">{deal.title}</h2>
                )}
                <button
                  onClick={() => isEditing ? handleSave() : setIsEditing(true)}
                  className="text-muted-foreground hover:text-primary transition-colors p-1"
                >
                  {isEditing ? <Loader2 size={16} className={cn(loading && "animate-spin")} /> : <Edit2 size={16} />}
                </button>
              </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <Badge variant="outline" className="text-[10px] uppercase font-bold">
                    {deal.pipeline?.name}
                  </Badge>
                  <ArrowRight size={12} className="text-muted-foreground" />
                  {isEditing ? (
                    <select
                      value={editForm.stageId}
                      onChange={(e) => setEditForm(prev => ({ ...prev, stageId: e.target.value }))}
                      className="text-[10px] uppercase font-bold border border-input rounded px-1 py-0.5 bg-background outline-none"
                    >
                      {stages.map(s => (
                        <option key={s.id} value={s.id} className="bg-background">{s.name}</option>
                      ))}
                    </select>
                  ) : (
                    <Badge 
                      className={cn("text-[10px] uppercase font-bold", deal.stage?.color || "bg-muted text-muted-foreground")}
                    >
                      {deal.stage?.name}
                    </Badge>
                  )}
                </div>

            </div>
          </div>
            <div className="flex items-center gap-2">
              <button onClick={onClose} className="text-muted-foreground hover:text-foreground ml-2" aria-label="Yopish">
                <X size={20} />
              </button>
            </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center px-6 border-b border-border">
            <button
              onClick={() => setActiveTab('info')}
              className={cn(
                "px-4 py-3 text-sm font-medium border-b-2 transition-colors",
                activeTab === 'info' ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              Ma'lumotlar
            </button>
            <button
              onClick={() => setActiveTab('notes')}
              className={cn(
                "px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2",
                activeTab === 'notes' ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <FileText size={14} />
              Eslatmalar
            </button>
            <button
              onClick={() => setActiveTab('timeline')}
              className={cn(
                "px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2",
                activeTab === 'timeline' ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <History size={14} />
              Tarix
            </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 min-h-0">
          {activeTab === 'info' && (
            <div className="space-y-8 animate-in fade-in duration-300">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Deal Info */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Bitim ma'lumotlari</h3>
                      <div className="space-y-3">
                          <div className="p-3 bg-muted/30 rounded-lg border border-border">
                            <p className="text-[10px] text-muted-foreground uppercase font-bold mb-1">Qiymat</p>
                          {isEditing ? (
                            <div className="relative">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">{deal.currency}</span>
                              <Input
                                type="number"
                                step="0.01"
                                value={editForm.value}
                                onChange={(e) => setEditForm(prev => ({ ...prev, value: e.target.value }))}
                                className="h-8 pl-12 font-bold"
                              />
                            </div>
                          ) : (
                          <p className="text-xl font-black text-foreground">
                            {formatCurrency(deal.valueCents, deal.currency)}
                          </p>
                        )}
                      </div>
                    <div className="flex items-start gap-3">
                        <Calendar size={18} className="text-muted-foreground mt-0.5" />
                        <div>
                          <p className="text-xs text-muted-foreground">Yaratilgan sana</p>
                          <p className="text-sm font-medium text-foreground">{formatDate(deal.createdAt)}</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <Tag size={18} className="text-muted-foreground mt-0.5" />
                        <div>
                          <p className="text-xs text-muted-foreground">Holat</p>
                          <Badge variant="outline" className="capitalize mt-1">{deal.status}</Badge>
                        </div>
                      </div>
                  </div>
                </div>

                {/* People Info */}
                <div className="space-y-4">
                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Shaxslar</h3>
                    <div className="space-y-3">
                      {deal.contact && (
                        <div className="p-3 bg-primary/5 border border-primary/10 rounded-lg">
                          <p className="text-[10px] text-primary uppercase font-bold mb-2">Kontakt</p>
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-xs font-bold">
                              {(deal.contact.name || 'C').substring(0, 1).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-sm font-bold text-foreground">{deal.contact.name || 'Nomsiz'}</p>
                              {deal.contact.email && <p className="text-xs text-muted-foreground">{deal.contact.email}</p>}
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="flex items-start gap-3">
                        <User size={18} className="text-muted-foreground mt-0.5" />
                        <div>
                          <p className="text-xs text-muted-foreground">Mas'ul</p>
                          <p className="text-sm font-medium text-foreground">
                            {deal.owner?.name || deal.owner?.email || 'Belgilanmagan'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              {/* Custom Fields */}
                  <div className="space-y-4 pt-4 border-t border-border">
                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Maxsus maydonlar</h3>
                    {customFields.length === 0 ? (
                        <p className="text-sm text-muted-foreground italic">Bitimlar uchun maxsus maydonlar aniqlanmagan</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {customFields.map((field) => {
                          const currentValue = customFieldValues[field.id];
                          const stringValue = typeof currentValue === 'string' ? currentValue : typeof currentValue === 'number' ? String(currentValue) : '';
                          const boolValue = typeof currentValue === 'boolean' ? currentValue : false;
                          const arrayValue = Array.isArray(currentValue) ? currentValue : [];
                          const fileValue = typeof currentValue === 'object' && currentValue !== null && !Array.isArray(currentValue) && 'url' in currentValue ? currentValue : null;
                          return (
                            <div key={field.id} className="p-3 bg-muted/30 rounded-lg border border-border">
                              <p className="text-[10px] text-muted-foreground uppercase font-bold mb-2">{field.label}</p>
                              {field.type === 'text' || field.type === 'phone' || field.type === 'email' ? (
                                <Input
                                  type={field.type === 'email' ? 'email' : 'text'}
                                  value={stringValue}
                                  onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
                                  onBlur={() => saveCustomFieldValue(field.id, field.type, currentValue)}
                                  placeholder={`${field.label} kiriting`}
                                  className="h-8 text-sm"
                                  disabled={savingCustomFields}
                                />
                              ) : field.type === 'number' ? (
                                <Input
                                  type="number"
                                  value={stringValue}
                                  onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
                                  onBlur={() => saveCustomFieldValue(field.id, field.type, currentValue)}
                                  placeholder={`${field.label} kiriting`}
                                  className="h-8 text-sm"
                                  disabled={savingCustomFields}
                                />
                              ) : field.type === 'date' ? (
                                <Input
                                  type="date"
                                  value={stringValue}
                                  onChange={(e) => {
                                    setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }));
                                    saveCustomFieldValue(field.id, field.type, e.target.value);
                                  }}
                                  className="h-8 text-sm"
                                  disabled={savingCustomFields}
                                />
                                ) : field.type === 'boolean' ? (
                                  <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={boolValue}
                                      onChange={(e) => {
                                        setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.checked }));
                                        saveCustomFieldValue(field.id, field.type, e.target.checked);
                                      }}
                                      className="w-4 h-4 rounded border-border"
                                      disabled={savingCustomFields}
                                    />
                                    <span className="text-sm">{boolValue ? 'Ha' : 'Yo\'q'}</span>
                                  </label>
                                ) : field.type === 'single_select' ? (
                                  <select
                                    value={stringValue}
                                    onChange={(e) => {
                                      setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }));
                                      saveCustomFieldValue(field.id, field.type, e.target.value);
                                    }}
                                    className="w-full h-8 text-sm rounded-md border border-input bg-background px-3"
                                    disabled={savingCustomFields}
                                  >
                                    <option value="">Tanlang...</option>
                                    {field.optionsJson?.map((opt: string) => (
                                      <option key={opt} value={opt}>{opt}</option>
                                    ))}
                                  </select>
                               ) : field.type === 'multi_select' ? (
                                <div className="flex flex-wrap gap-1">
                                  {field.optionsJson?.map((opt: string, idx: number) => {
                                    const isSelected = arrayValue.includes(opt);
                                    return (
                                      <button
                                        key={`${field.id}-${idx}`}
                                        type="button"
                                        onClick={() => {
                                          const newValue = isSelected
                                            ? arrayValue.filter((v: string) => v !== opt)
                                            : [...arrayValue, opt];
                                          setCustomFieldValues(prev => ({ ...prev, [field.id]: newValue }));
                                          saveCustomFieldValue(field.id, field.type, newValue);
                                        }}
                                        className={cn(
                                          "px-2 py-1 text-xs rounded-full border transition-colors",
                                          isSelected ? "bg-primary text-primary-foreground border-primary" : "bg-muted border-border hover:bg-muted/80"
                                        )}
                                        disabled={savingCustomFields}
                                      >
                                       {opt}
                                     </button>
                                   );
                                 })}
                               </div>
                              ) : field.type === 'file' ? (
                                  <div className="space-y-2">
                                    {fileValue?.url ? (
                                      <div className="flex items-center justify-between p-2 bg-muted rounded border border-border group">
                                        <a href={fileValue.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline truncate max-w-[180px] font-medium">
                                          {fileValue.url.split('/').pop()}
                                        </a>
                                      <button 
                                        type="button"
                                        onClick={() => {
                                          setCustomFieldValues(prev => ({ ...prev, [field.id]: null }));
                                          saveCustomFieldValue(field.id, field.type, null);
                                        }}
                                        className="text-muted-foreground hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                      >
                                        <X size={14} />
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
                                            setSavingCustomFields(true);
                                            const res = await fetch('/api/upload', {
                                              method: 'POST',
                                              body: formData
                                            });
                                            if (res.ok) {
                                              const data = await res.json();
                                              const newValue = { url: data.url, text: data.text };
                                              setCustomFieldValues(prev => ({ ...prev, [field.id]: newValue }));
                                              await saveCustomFieldValue(field.id, field.type, newValue);
                                            }
                                          } catch (err) {
                                            console.error('Upload failed:', err);
                                          } finally {
                                            setSavingCustomFields(false);
                                          }
                                        }}
                                        className="hidden"
                                        id={`file-${field.id}`}
                                        disabled={savingCustomFields}
                                      />
                                        <label 
                                          htmlFor={`file-${field.id}`} 
                                          className={cn(
                                            "flex items-center justify-center w-full h-8 border border-dashed border-border rounded-md cursor-pointer hover:bg-muted/50 transition-colors text-xs text-muted-foreground font-medium",
                                            savingCustomFields && "opacity-50 cursor-not-allowed"
                                          )}
                                        >
                                          {savingCustomFields ? (
                                            <Loader2 size={14} className="animate-spin mr-1" />
                                          ) : (
                                            <Plus size={14} className="mr-1" />
                                          )}
                                          Fayl yuklash (PDF/Rasm)
                                        </label>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-sm text-muted-foreground italic">Qo'llab-quvvatlanmaydigan maydon turi</p>
                                )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
              <Notes entityType="deal" entityId={deal.id} />
            </div>
          )}

          {activeTab === 'timeline' && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
              <Timeline entityType="deal" entityId={deal.id} />
            </div>
          )}
        </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-border bg-muted/30 flex justify-end">
            <Button variant="outline" onClick={onClose}>Yopish</Button>
          </div>
      </div>
    </div>
  );
}
