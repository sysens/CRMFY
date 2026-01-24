'use client';

import React, { useState, useEffect } from 'react';
import { X, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface Stage {
  id: string;
  title?: string;
  name?: string;
}

interface CustomFieldDefinition {
  id: string;
  label: string;
  type: string;
  optionsJson?: string[];
}

interface CreateDealModalProps {
  pipelineId: string;
  stages: Stage[];
  onClose: () => void;
  onCreated: () => void;
}

type CustomFieldValue = string | number | boolean | string[] | { url: string; text: string } | null;

export function CreateDealModal({ pipelineId, stages, onClose, onCreated }: CreateDealModalProps) {
    const [title, setTitle] = useState('');
    const [value, setValue] = useState('');
    const [currency, setCurrency] = useState('USD');
    const [stageId, setStageId] = useState(stages[0]?.id || '');
    const [loading, setLoading] = useState(false);
    const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
      const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldValue>>({});
      const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);
  
    useEffect(() => {

    fetch('/api/custom-fields/definitions?entityType=deal')
      .then(res => res.json())
      .then(data => setCustomFields(data.definitions || []))
      .catch(console.error);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !stageId) return;

    setLoading(true);
    try {
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            pipelineId,
            stageId,
            valueCents: Math.round(parseFloat(value || '0') * 100),
            currency: currency,
          }),
      });

      if (res.ok) {
        const { deal } = await res.json();
        
        for (const field of customFields) {
          const cfValue = customFieldValues[field.id];
          if (cfValue !== undefined && cfValue !== '' && cfValue !== null) {
          const payload: {
            fieldId: string;
            entityType: string;
            entityId: string;
            valueString?: string;
            valueNumber?: number;
            valueBool?: boolean;
            valueDate?: string;
            valueJson?: string[] | { url: string; text: string };
          } = { fieldId: field.id, entityType: 'deal', entityId: deal.id };
            if (field.type === 'text' || field.type === 'phone' || field.type === 'email') {
              payload.valueString = cfValue as string;
            } else if (field.type === 'number') {
              payload.valueNumber = parseFloat(String(cfValue));
            } else if (field.type === 'boolean') {
              payload.valueBool = cfValue as boolean;
            } else if (field.type === 'date') {
              payload.valueDate = cfValue as string;
            } else if (field.type === 'single_select') {
              payload.valueString = cfValue as string;
            } else if (field.type === 'multi_select' || field.type === 'file') {
              payload.valueJson = cfValue as string[] | { url: string; text: string };
            }
            await fetch('/api/custom-fields', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
          }
        }
        
        onCreated();
        onClose();
      } else {
        const err = await res.json();
        alert(err.error || 'Bitim yaratishda xatolik');
      }
    } catch (err) {
      console.error('Failed to create deal:', err);
    } finally {
      setLoading(false);
    }
  };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="create-deal-title">
        <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
        <div className="relative bg-background rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-hidden flex flex-col animate-in fade-in zoom-in duration-200 border border-border">
          <div className="flex items-center justify-between px-6 py-4 border-b border-border">
            <h2 id="create-deal-title" className="text-lg font-bold text-foreground">Yangi bitim</h2>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Yopish">
              <X size={20} />
            </button>
          </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="space-y-2">
            <label className="text-xs font-bold text-muted-foreground uppercase">Bitim nomi</label>
            <Input
              required
              placeholder="Masalan: Acme Corp shartnomasi"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2 col-span-2">
              <label className="text-xs font-bold text-muted-foreground uppercase">Qiymat</label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold text-muted-foreground uppercase">Valyuta</label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="UZS">UZS</SelectItem>
                  <SelectItem value="EUR">EUR</SelectItem>
                  <SelectItem value="RUB">RUB</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          
          <div className="space-y-2">
            <label className="text-xs font-bold text-muted-foreground uppercase">Bosqich</label>
            <select
              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm outline-none focus:ring-2 focus:ring-ring"
              value={stageId}
              onChange={(e) => setStageId(e.target.value)}
            >
              {stages.map((s) => (
                <option key={s.id} value={s.id} className="bg-background">
                  {s.title || s.name}
                </option>
              ))}
            </select>
          </div>

          {customFields.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-border">
                <label className="text-xs font-bold text-muted-foreground uppercase">Qo'shimcha maydonlar</label>
              <div className="grid grid-cols-2 gap-3">
                {customFields.map((field) => {
                  const currentValue = customFieldValues[field.id];
                  const stringValue = typeof currentValue === 'string' ? currentValue : typeof currentValue === 'number' ? String(currentValue) : '';
                  const boolValue = typeof currentValue === 'boolean' ? currentValue : false;
                  const fileValue = typeof currentValue === 'object' && currentValue !== null && 'url' in currentValue ? currentValue : null;
                  return (
                    <div key={field.id} className="space-y-1">
                      <label className="text-xs text-muted-foreground">{field.label}</label>
                      {field.type === 'text' || field.type === 'phone' || field.type === 'email' ? (
                        <Input
                          type={field.type === 'email' ? 'email' : 'text'}
                          value={stringValue}
                          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
                          placeholder={`${field.label} kiriting`}
                          className="h-9"
                        />
                      ) : field.type === 'number' ? (
                        <Input
                          type="number"
                          value={stringValue}
                          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
                          placeholder={`${field.label} kiriting`}
                          className="h-9"
                        />
                      ) : field.type === 'date' ? (
                        <Input
                          type="date"
                          value={stringValue}
                          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
                          className="h-9"
                        />
                      ) : field.type === 'boolean' ? (
                        <label className="flex items-center gap-2 cursor-pointer h-9">
                          <input
                            type="checkbox"
                            checked={boolValue}
                            onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.checked }))}
                            className="w-4 h-4 rounded border-border"
                          />
                          <span className="text-sm">{boolValue ? 'Ha' : 'Yo\'q'}</span>
                        </label>
                      ) : field.type === 'single_select' ? (
                        <Select value={stringValue} onValueChange={(v) => setCustomFieldValues(prev => ({ ...prev, [field.id]: v }))}>
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="Tanlang..." />
                          </SelectTrigger>
                          <SelectContent>
                        {[...new Set((field.optionsJson || []) as string[])].map((opt, idx) => (
                              <SelectItem key={`${field.id}-s-${idx}`} value={opt}>{opt}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : field.type === 'file' ? (
                        <div className="space-y-2">
                          {fileValue?.url ? (
                            <div className="flex items-center justify-between p-2 bg-muted rounded border border-border group">
                              <a href={fileValue.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline truncate max-w-[150px] font-medium">
                                {fileValue.url.split('/').pop()}
                              </a>
                              <button 
                                type="button"
                                onClick={() => setCustomFieldValues(prev => ({ ...prev, [field.id]: null }))}
                                className="text-muted-foreground hover:text-red-500 transition-colors"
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
                                      setUploadingFieldId(field.id);
                                      const res = await fetch('/api/upload', {
                                        method: 'POST',
                                        body: formData
                                      });
                                      if (res.ok) {
                                        const data = await res.json();
                                        setCustomFieldValues(prev => ({ ...prev, [field.id]: { url: data.url, text: data.text } }));
                                      }
                                    } catch (err) {
                                      console.error('Upload failed:', err);
                                    } finally {
                                      setUploadingFieldId(null);
                                    }
                                  }}
                                  className="hidden"
                                  id={`file-deal-${field.id}`}
                                  disabled={uploadingFieldId === field.id}
                                />
                                <label 
                                  htmlFor={`file-deal-${field.id}`} 
                                  className={cn(
                                    "flex items-center justify-center w-full h-9 border border-dashed border-border rounded-md cursor-pointer hover:bg-muted/50 transition-colors text-xs text-muted-foreground font-medium",
                                    uploadingFieldId === field.id && "opacity-50 cursor-not-allowed"
                                  )}
                                >
                                  {uploadingFieldId === field.id ? (
                                    <Loader2 size={14} className="animate-spin mr-1" />
                                  ) : (
                                    <Plus size={14} className="mr-1" />
                                  )}
                                  {uploadingFieldId === field.id ? 'Yuklanmoqda...' : 'Yuklash'}
                                </label>
                              </div>
                            )}
                          </div>
                        ) : null}


                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
                Bekor qilish
              </Button>
              <Button type="submit" disabled={loading}>
                {loading && <Loader2 size={16} className="mr-2 animate-spin" />}
                Bitim yaratish
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
