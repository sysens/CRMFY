'use client';

import { useState, useEffect } from 'react';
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
import type {
  Conversation,
  Pipeline,
  Stage,
  CustomFieldDefinition,
  CustomFieldValue,
} from '@/lib/types/inbox';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { api } from '@/lib/client/api';
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ServiceTypeOption,
} from '@/lib/client/entity-preferences';
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
} from '@/lib/client/custom-fields';
import { deriveProgramDegreeOptions } from '@/lib/program-degrees';
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy';

type LeadStatus = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'JUNK';

const LEAD_STATUS_OPTIONS: Array<{ value: LeadStatus; label: string }> = [
  { value: 'NEW', label: 'Yangi' },
  { value: 'CONTACTED', label: "Bog'lanildi" },
  { value: 'QUALIFIED', label: 'Saralandi' },
  { value: 'JUNK', label: 'Keraksiz' },
];

interface CreateLeadModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  conversation: Conversation | null;
  onCreated: () => void;
}

interface UniversityOption {
  id: string;
  name: string;
}

interface UniversityDetails extends UniversityOption {
  faculties: Array<{ id: string; name: string }>;
  programs: Array<{
    id: string;
    name: string;
    degree?: string;
    facultyId?: string | null;
    faculty?: { id: string; name: string } | null;
  }>;
}

type ConversationIdentity = NonNullable<NonNullable<Conversation['contact']>['identities']>[number];

function splitContactName(name: string | null | undefined): { firstName: string; lastName: string } {
  const trimmedName = name?.trim() ?? '';
  if (!trimmedName) {
    return { firstName: '', lastName: '' };
  }

  const [firstName, ...rest] = trimmedName.split(/\s+/);
  return {
    firstName: firstName ?? '',
    lastName: rest.join(' '),
  };
}

function getConversationIdentity(conversation: Conversation | null): ConversationIdentity | null {
  if (!conversation?.contact?.identities || conversation.contact.identities.length === 0) {
    return null;
  }

  const provider = conversation.channel?.provider?.toLowerCase();
  return (
    conversation.contact.identities.find((identity) => identity.provider.toLowerCase() === provider) ??
    conversation.contact.identities[0] ??
    null
  );
}

function buildPrefillFromConversation(conversation: Conversation | null): {
  firstName: string;
  lastName: string;
  username: string;
} {
  const identity = getConversationIdentity(conversation);
  const fallbackName = splitContactName(conversation?.contact?.name);

  return {
    firstName: identity?.firstName?.trim() || fallbackName.firstName,
    lastName: identity?.lastName?.trim() || fallbackName.lastName,
    username: identity?.username?.trim() || '',
  };
}

export function CreateLeadModal({
  open,
  onClose,
  conversationId,
  conversation,
  onCreated,
}: CreateLeadModalProps) {
  const [entityType, setEntityType] = useState<'lead' | 'deal'>('deal');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [contactAge, setContactAge] = useState('');
  const [dealTitle, setDealTitle] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [stageId, setStageId] = useState('');
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('NEW');
  const [valueCents, setValueCents] = useState('0');
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(false);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldValue>>({});
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([]);
  const [serviceTypeId, setServiceTypeId] = useState('');
  const [universities, setUniversities] = useState<UniversityOption[]>([]);
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null);
  const [universityId, setUniversityId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [programDegree, setProgramDegree] = useState('');
  const [programId, setProgramId] = useState('');
  const selectedServiceType = serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null;
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general';
  const isUniversityServiceType = selectedServiceTypeKey === 'university';

  useEffect(() => {
    if (open) {
      const prefill = buildPrefillFromConversation(conversation);
      setFirstName(prefill.firstName);
      setLastName(prefill.lastName);
      setUsername(prefill.username);

      void api.request<{ pipelines?: Pipeline[] }>('/api/pipelines')
        .then((data) => setPipelines(data.pipelines || []))
        .catch(() => setPipelines([]));
      void fetchServiceTypes()
        .then((types) => {
          setServiceTypes(types);
          if (types.length === 0) {
            setServiceTypeId('');
            return;
          }
          const general = types.find((serviceType) => serviceType.key === 'general');
          setServiceTypeId((current) => {
            if (current && types.some((serviceType) => serviceType.id === current)) {
              return current;
            }
            return general?.id || types[0].id;
          });
        })
        .catch(() => {
          setServiceTypes([]);
          setServiceTypeId('');
        });
    } else {
      setSelectedUniversityDetails(null);
      setEntityType('deal');
      setFirstName('');
      setLastName('');
      setUsername('');
      setContactAge('');
      setDealTitle('');
      setPipelineId('');
      setStageId('');
      setLeadStatus('NEW');
      setValueCents('0');
      setCustomFieldValues({});
      setUploadingFieldId(null);
      setServiceTypeId('');
      setServiceTypes([]);
      setUniversities([]);
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
    }
  }, [conversation, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (!serviceTypeId) {
      setCustomFields([]);
      return;
    }

    void api.request<{ definitions?: CustomFieldDefinition[] }>(
      `/api/custom-fields/definitions?entityType=${entityType}&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`
    )
      .then((data) => setCustomFields(data.definitions || []))
      .catch((err) => {
        console.warn('[CreateLeadModal] Custom fields yuklashda xatolik:', err);
        setCustomFields([]);
      });
  }, [entityType, open, selectedServiceTypeKey, serviceTypeId]);

  useEffect(() => {
    if (pipelineId) {
      void api.request<{ stages?: Stage[] }>(`/api/pipelines/${pipelineId}/stages`)
        .then((data) => {
          const list = data.stages || [];
          setStages(list);
          if (list.length > 0) setStageId(list[0].id);
        })
        .catch(() => setStages([]));
    }
  }, [pipelineId]);

  useEffect(() => {
    if (!open || !isUniversityServiceType) {
      setUniversities([]);
      setSelectedUniversityDetails(null);
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      return;
    }

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch((err) => console.warn('[CreateLeadModal] Universitetlar yuklashda xatolik:', err));
  }, [isUniversityServiceType, open]);

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) {
      setSelectedUniversityDetails(null);
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      return;
    }

    setFacultyId('');
    setProgramDegree('');
    setProgramId('');
    void fetchUniversityDetails(universityId)
      .then((details) => setSelectedUniversityDetails(details as UniversityDetails | null))
      .catch(() => setSelectedUniversityDetails(null));
  }, [isUniversityServiceType, universityId]);

  const faculties = selectedUniversityDetails?.faculties ?? [];
  const programs = selectedUniversityDetails?.programs ?? [];
  const programDegreeOptions = deriveProgramDegreeOptions(programs);

  useEffect(() => {
    setProgramId('');
  }, [programDegree]);

  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true;
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true;
    return matchesDegree && matchesFaculty;
  });

  const handleSubmit = async () => {
    // Validate based on entity type
    if (entityType === 'deal' && (!dealTitle || !pipelineId || !stageId)) {
      toast.error('Bitim nomi, voronka va bosqichni to\'ldiring');
      return;
    }
    if (entityType === 'lead' && !dealTitle) {
      toast.error('Lid nomini kiriting');
      return;
    }

    const missingRequiredFields = getMissingRequiredCustomFields(customFields, customFieldValues);
    if (missingRequiredFields.length > 0) {
      toast.error(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`);
      return;
    }

    const scopedCustomValues = Object.fromEntries(
      Object.entries(customFieldValues).filter(([fieldId]) =>
        customFields.some((field) => field.id === fieldId)
      )
    );
    
    setLoading(true);
    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}/create-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType,
          firstName: firstName.trim() || undefined,
          lastName: lastName.trim() || undefined,
          username: username.trim() || undefined,
          contactAge: contactAge ? parseInt(contactAge, 10) : undefined,
          dealTitle,
          leadStatus: entityType === 'lead' ? leadStatus : undefined,
          pipelineId: entityType === 'deal' ? pipelineId : undefined,
          stageId: entityType === 'deal' ? stageId : undefined,
          valueCents: entityType === 'deal' ? ((parseInt(valueCents, 10) || 0) * 100) : 0,
          serviceTypeId: serviceTypeId || undefined,
          universityId: isUniversityServiceType ? universityId || undefined : undefined,
          facultyId: isUniversityServiceType ? facultyId || undefined : undefined,
          programId: isUniversityServiceType ? programId || undefined : undefined,
          customFields: buildCustomFieldPayload(scopedCustomValues),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || `${entityType === 'lead' ? 'Lid' : 'Bitim'} yaratishda xatolik yuz berdi`);
        return;
      }
      toast.success(entityType === 'lead' ? 'Lid muvaffaqiyatli yaratildi' : 'Bitim muvaffaqiyatli yaratildi');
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
                accept={UPLOAD_FILE_INPUT_ACCEPT}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const formData = new FormData();
                  formData.append('file', file);
                  try {
                    setUploadingFieldId(field.id);
                    const res = await fetchWithCsrf('/api/upload', {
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
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden rounded-xl border-border/80 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border/60 bg-card/95 px-6 py-5">
          <DialogTitle>Chatdan yaratish</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.04),transparent_28%)] px-6 py-5">
          {/* Entity Type Selection */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase text-muted-foreground">Yaratish turi *</Label>
            <div className="flex gap-3 rounded-2xl border border-border/60 bg-muted/20 p-3">
              <label className={cn(
                "flex-1 flex items-center gap-2 cursor-pointer p-3 rounded-lg transition-all border-2",
                entityType === 'lead' 
                  ? "bg-primary/10 border-primary text-primary font-bold" 
                  : "bg-background border-border hover:border-primary/50"
              )}>
                <input
                  type="radio"
                  name="entityType"
                  value="lead"
                  checked={entityType === 'lead'}
                  onChange={(e) => setEntityType(e.target.value as 'lead' | 'deal')}
                  className="sr-only"
                />
                <div className={cn(
                  "w-4 h-4 rounded-full border-2 flex items-center justify-center",
                  entityType === 'lead' ? "border-primary" : "border-muted-foreground"
                )}>
                  {entityType === 'lead' && <div className="w-2 h-2 rounded-full bg-primary" />}
                </div>
                <span className="text-sm">Lid</span>
              </label>
              <label className={cn(
                "flex-1 flex items-center gap-2 cursor-pointer p-3 rounded-lg transition-all border-2",
                entityType === 'deal' 
                  ? "bg-primary/10 border-primary text-primary font-bold" 
                  : "bg-background border-border hover:border-primary/50"
              )}>
                <input
                  type="radio"
                  name="entityType"
                  value="deal"
                  checked={entityType === 'deal'}
                  onChange={(e) => setEntityType(e.target.value as 'lead' | 'deal')}
                  className="sr-only"
                />
                <div className={cn(
                  "w-4 h-4 rounded-full border-2 flex items-center justify-center",
                  entityType === 'deal' ? "border-primary" : "border-muted-foreground"
                )}>
                  {entityType === 'deal' && <div className="w-2 h-2 rounded-full bg-primary" />}
                </div>
                <span className="text-sm">Bitim</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Ism</Label>
              <Input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Familya</Label>
              <Input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Username</Label>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Mijozning yoshi</Label>
              <Input
                type="number"
                min={1}
                max={120}
                value={contactAge}
                onChange={(e) => setContactAge(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
          </div>

          {entityType === 'lead' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Lid nomi *</Label>
                <Input
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="Lid nomini kiriting"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Lid bosqichi</Label>
                <Select value={leadStatus} onValueChange={(v) => setLeadStatus(v as LeadStatus)}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="Bosqichni tanlang" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {LEAD_STATUS_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {entityType === 'deal' && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Bitim qiymati ($)</Label>
                <Input
                  type="number"
                  value={valueCents}
                  onChange={(e) => setValueCents(e.target.value)}
                  placeholder="0"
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
            </>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase text-muted-foreground">Xizmat yo'nalishi</Label>
            <Select value={serviceTypeId || undefined} onValueChange={setServiceTypeId}>
              <SelectTrigger className="rounded-xl">
                <SelectValue placeholder="Tanlang" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {serviceTypes.map((serviceType) => (
                  <SelectItem key={serviceType.id} value={serviceType.id}>
                    {serviceType.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isUniversityServiceType ? (
            <div className="space-y-3 rounded-2xl border border-border/60 bg-card/90 p-4 shadow-sm">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Universitet va dastur</Label>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Universitet nomi</Label>
                  <Select value={universityId} onValueChange={setUniversityId}>
                    <SelectTrigger className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {universities.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Fakultet</Label>
                  <Select
                    value={facultyId}
                    onValueChange={(value) => {
                      setFacultyId(value);
                      setProgramId('');
                    }}
                    disabled={!universityId}
                  >
                    <SelectTrigger className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {faculties.map((f) => (
                        <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Dastur darajasi</Label>
                  <Select value={programDegree} onValueChange={setProgramDegree} disabled={!universityId}>
                    <SelectTrigger className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {programDegreeOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Dastur nomi</Label>
                  <Select
                    value={programId}
                    onValueChange={setProgramId}
                    disabled={!universityId || programsByDegree.length === 0}
                  >
                    <SelectTrigger className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {programsByDegree.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          ) : null}

          {customFields.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-border/60 bg-card/90 p-4 shadow-sm">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Qo&apos;shimcha maydonlar</Label>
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
            disabled={loading || !dealTitle || (entityType === 'deal' && (!pipelineId || !stageId))} 
            className="h-12 w-full rounded-xl"
          >
            {loading ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
            {entityType === 'lead' ? 'Lid yaratish' : 'Bitim yaratish'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
