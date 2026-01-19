'use client';

import React, { useState, useEffect } from 'react';
import { Loader2, X, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { Pipeline, Stage, CustomFieldDefinition, CustomFieldValue, CustomFieldPayload } from '@/lib/types/inbox';

interface CreateLeadModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  onCreated: () => void;
}

export function CreateLeadModal({ open, onClose, conversationId, onCreated }: CreateLeadModalProps) {
  const [contactName, setContactName] = useState('');
  const [dealTitle, setDealTitle] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [stageId, setStageId] = useState('');
  const [valueCents, setValueCents] = useState('0');
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(false);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldValue>>({});
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      fetch('/api/pipelines').then(r => r.json()).then((data: { pipelines: Pipeline[] }) => setPipelines(data.pipelines || []));
      fetch('/api/custom-fields/definitions?entityType=deal')
        .then(res => res.json())
        .then(data => setCustomFields(data.definitions || []))
        .catch(err => console.warn('[CreateLeadModal] Custom fields yuklashda xatolik:', err));
    } else {
      setContactName('');
      setDealTitle('');
      setPipelineId('');
      setStageId('');
      setValueCents('0');
      setCustomFieldValues({});
      setUploadingFieldId(null);
    }
  }, [open]);

  useEffect(() => {
    if (pipelineId) {
      fetch(`/api/pipelines/${pipelineId}/stages`).then(r => r.json()).then((data: { stages: Stage[] }) => {
        setStages(data.stages || []);
        if (data.stages && data.stages.length > 0) setStageId(data.stages[0].id);
      });
    }
  }, [pipelineId]);

  const handleSubmit = async () => {
    if (!dealTitle || !pipelineId || !stageId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/create-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactName: contactName || undefined,
          dealTitle,
          pipelineId,
          stageId,
          valueCents: parseInt(valueCents, 10) || 0,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Lid yaratishda xatolik yuz berdi');
        return;
      }
      const { deal } = await res.json();
      
      for (const field of customFields) {
        const cfValue = customFieldValues[field.id];
        if (cfValue !== undefined && cfValue !== '' && cfValue !== null) {
          const payload: CustomFieldPayload = { fieldId: field.id, entityType: 'deal', entityId: deal.id };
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
          } else if (field.type === 'multi_select') {
            payload.valueJson = cfValue as string[];
          } else if (field.type === 'file') {
            payload.valueJson = cfValue as { url: string; text?: string };
          }

          await fetch('/api/custom-fields', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
        }
      }
      
      toast.success('Lid muvaffaqiyatli yaratildi');
      onCreated();
      onClose();
    } catch (err) {
      console.warn('[CreateLeadModal] Lid yaratishda xatolik:', err);
      toast.error('Lid yaratishda xatolik yuz berdi');
    } finally {
      setLoading(false);
    }
  };

  const renderCustomField = (field: CustomFieldDefinition) => {
    const currentValue = customFieldValues[field.id];
    
    if (field.type === 'text' || field.type === 'phone' || field.type === 'email') {
      return (
        <Input
          type={field.type === 'email' ? 'email' : 'text'}
          value={(currentValue as string) || ''}
          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
          placeholder={`${field.label}ni kiriting`}
          className="rounded-xl h-9"
        />
      );
    }
    
    if (field.type === 'number') {
      return (
        <Input
          type="number"
          value={typeof currentValue === 'string' || typeof currentValue === 'number' ? String(currentValue) : ''}
          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
          placeholder={`${field.label}ni kiriting`}
          className="rounded-xl h-9"
        />
      );
    }
    
    if (field.type === 'date') {
      return (
        <Input
          type="date"
          value={(currentValue as string) || ''}
          onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))}
          className="rounded-xl h-9"
        />
      );
    }
    
    if (field.type === 'boolean') {
      return (
        <label className="flex items-center gap-2 cursor-pointer h-9">
          <input
            type="checkbox"
            checked={typeof currentValue === 'boolean' ? currentValue : false}
            onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [field.id]: e.target.checked }))}
            className="w-4 h-4 rounded border-border"
          />
          <span className="text-sm">{currentValue ? 'Ha' : "Yo'q"}</span>
        </label>
      );
    }
    
    if (field.type === 'single_select') {
      return (
        <Select value={typeof currentValue === 'string' ? currentValue : ''} onValueChange={(v) => setCustomFieldValues(prev => ({ ...prev, [field.id]: v }))}>
          <SelectTrigger className="rounded-xl h-9">
            <SelectValue placeholder="Tanlang..." />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            {[...new Set(field.optionsJson || [])].map((opt: string, idx: number) => (
              <SelectItem key={`${field.id}-s-${idx}`} value={opt}>{opt}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    
    if (field.type === 'multi_select') {
      return (
        <Select
          value={Array.isArray(currentValue) && currentValue.length > 0 ? currentValue.join(',') : ''}
          onValueChange={(v) => {
            const current = Array.isArray(currentValue) ? currentValue : [];
            const newValue = current.includes(v)
              ? current.filter((x: string) => x !== v)
              : [...current, v];
            setCustomFieldValues(prev => ({ ...prev, [field.id]: newValue }));
          }}
        >
          <SelectTrigger className="rounded-xl h-9">
            <SelectValue placeholder="Tanlang...">
              {Array.isArray(currentValue) && currentValue.length > 0 
                ? `${currentValue.length} ta tanlandi` 
                : 'Tanlang...'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            {[...new Set(field.optionsJson || [])].map((opt: string, idx: number) => {
              const isSelected = Array.isArray(currentValue) && currentValue.includes(opt);
              return (
                <SelectItem key={`${field.id}-m-${idx}`} value={opt} className={cn(isSelected && "bg-primary/10")}>
                  <span className="flex items-center gap-2">
                    <span className={cn("w-3 h-3 border rounded", isSelected ? "bg-primary border-primary" : "border-muted-foreground")} />
                    {opt}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      );
    }
    
    if (field.type === 'file') {
      return (
        <div className="space-y-2">
          {currentValue && typeof currentValue === 'object' && 'url' in currentValue ? (
            <div className="flex items-center justify-between p-2 bg-muted rounded-xl border border-border group">
              <a href={(currentValue as { url: string }).url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline truncate max-w-[150px] font-medium">
                {(currentValue as { url: string }).url.split('/').pop()}
              </a>
              <button 
                type="button"
                onClick={() => setCustomFieldValues(prev => ({ ...prev, [field.id]: null as unknown as CustomFieldValue }))}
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
                  } catch(err) {
                    toast.error('Fayl yuklashda xatolik yuz berdi');
                    console.warn('[CreateLeadModal] Fayl yuklashda xatolik:', err);
                  } finally {
                    setUploadingFieldId(null);
                  }
                }}
                className="hidden"
                id={`file-inbox-${field.id}`}
                disabled={uploadingFieldId === field.id}
              />
              <label 
                htmlFor={`file-inbox-${field.id}`} 
                className={cn(
                  "flex items-center justify-center w-full h-9 border border-dashed border-border rounded-xl cursor-pointer hover:bg-muted/50 transition-colors text-xs text-muted-foreground font-medium",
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
      );
    }
    
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md rounded-3xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Chatdan lid yaratish</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4 overflow-y-auto">
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase text-muted-foreground">Kontakt ismi</Label>
            <Input 
              value={contactName} 
              onChange={(e) => setContactName(e.target.value)} 
              placeholder="Ixtiyoriy"
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase text-muted-foreground">Bitim nomi *</Label>
            <Input 
              value={dealTitle} 
              onChange={(e) => setDealTitle(e.target.value)} 
              placeholder="Bitim nomini kiriting"
              className="rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Voronka *</Label>
              <Select value={pipelineId} onValueChange={setPipelineId}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {pipelines.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Bosqich *</Label>
              <Select value={stageId} onValueChange={setStageId} disabled={!pipelineId}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {stages.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase text-muted-foreground">Qiymat (tiyinda)</Label>
            <Input 
              type="number"
              value={valueCents} 
              onChange={(e) => setValueCents(e.target.value)} 
              placeholder="0"
              className="rounded-xl"
            />
          </div>
          
          {customFields.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-border">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Qo'shimcha maydonlar</Label>
              <div className="grid grid-cols-2 gap-3">
                {customFields.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label className="text-xs text-muted-foreground">{field.label}</label>
                    {renderCustomField(field)}
                  </div>
                ))}
              </div>
            </div>
          )}
          
          <Button 
            onClick={handleSubmit} 
            disabled={loading || !dealTitle || !pipelineId || !stageId} 
            className="w-full rounded-xl h-12"
          >
            {loading ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
            Lid yaratish
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
