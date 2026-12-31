'use client';

import { useState, useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings';
import { api, getAccessErrorMessage } from '@/lib/client/api';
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
import { DEFAULT_CURRENCY_CODE } from '@/lib/currency';
import { deriveProgramDegreeOptions } from '@/lib/program-degrees';
import { VALIDATION_VALUE_NON_NEGATIVE } from '@/components/deals/constants';
import { parseMoneyInputToCents } from '@/components/deals/utils/formatters';

type LeadStatus = 'NEW' | 'CONTACTED' | 'JUNK';

const LEAD_STATUS_OPTIONS: Array<{ value: LeadStatus; label: string }> = [
  { value: 'NEW', label: 'Yangi' },
  { value: 'CONTACTED', label: "Bog'lanildi" },
  { value: 'JUNK', label: 'Keraksiz' },
];

const EMPTY_SELECT_VALUE = '__none__';
const fromSelectValue = (value: string) => (value === EMPTY_SELECT_VALUE ? '' : value);

interface CreateLeadModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  conversation: Conversation | null;
  onCreated: () => void;
  canCreateLead?: boolean;
  canCreateDeal?: boolean;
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
  canCreateLead = true,
  canCreateDeal = true,
}: CreateLeadModalProps) {
  const [selectedType, setSelectedType] = useState<'lead' | 'deal'>('deal');
  const entityType = !canCreateDeal ? 'lead' : !canCreateLead ? 'deal' : selectedType;
  const conversationRef = useRef(conversation);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [contactAge, setContactAge] = useState('');
  const [dealTitle, setDealTitle] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [stageId, setStageId] = useState('');
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('NEW');
  const [valueCents, setValueCents] = useState('');
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(false);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldValue>>({});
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
  // Universitet/fakultet/dastur maydonlari faqat "education" moduli yoqilgan workspace'larda.
  const { settings: workspaceSettings, isEnabled: isWorkspaceModuleEnabled } = useWorkspaceSettings();
  const educationModuleEnabled = isWorkspaceModuleEnabled('education');
  const isUniversityServiceType = educationModuleEnabled && selectedServiceTypeKey === 'university';

  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  useEffect(() => {
    if (open) {
      // Chat ro'yxati yangilanib turadi: har yangilanishda yozilgan ism o'chib ketmasin, faqat ochilganda to'ldiramiz.
      const prefill = buildPrefillFromConversation(conversationRef.current);
      setFirstName(prefill.firstName);
      setLastName(prefill.lastName);
      setUsername(prefill.username);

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
      setSelectedType('deal');
      setFirstName('');
      setLastName('');
      setUsername('');
      setContactAge('');
      setDealTitle('');
      setPipelineId('');
      setStageId('');
      setLeadStatus('NEW');
      setValueCents('');
      setCustomFieldValues({});
      setServiceTypeId('');
      setServiceTypes([]);
      setUniversities([]);
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
    }
  }, [conversationId, open]);

  useEffect(() => {
    if (!open || entityType !== 'deal') return;
    void api.request<{ pipelines?: Pipeline[] }>('/api/pipelines?purpose=deals')
      .then((data) => setPipelines(data.pipelines || []))
      .catch((err) => {
        setPipelines([]);
        toast.error(getAccessErrorMessage(err, "Voronkalarni yuklab bo'lmadi"));
      });
  }, [entityType, open]);

  if (!serviceTypeId && customFields.length > 0) setCustomFields([]);

  useEffect(() => {
    if (!open || !serviceTypeId) return;

    // Kechikkan javob endi tanlanmagan yo'nalish, voronka yoki universitet ma'lumotini qaytarib qo'ymasligi uchun
    let cancelled = false;
    void api.request<{ definitions?: CustomFieldDefinition[] }>(
      `/api/custom-fields/definitions?entityType=${entityType}&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`
    )
      .then((data) => {
        if (!cancelled) setCustomFields(data.definitions || []);
      })
      .catch((err) => {
        console.warn('[CreateLeadModal] Custom fields yuklashda xatolik:', err);
        if (!cancelled) setCustomFields([]);
      });
    return () => {
      cancelled = true;
    };
  }, [entityType, open, selectedServiceTypeKey, serviceTypeId]);

  useEffect(() => {
    if (!pipelineId) return;

    let cancelled = false;
    void api.request<{ stages?: Stage[] }>(`/api/pipelines/${pipelineId}/stages`)
      .then((data) => {
        if (cancelled) return;
        const list = data.stages || [];
        setStages(list);
        if (list.length > 0) setStageId(list[0].id);
      })
      .catch((err) => {
        if (cancelled) return;
        setStages([]);
        toast.error(getAccessErrorMessage(err, "Bosqichlarni yuklab bo'lmadi"));
      });
    return () => {
      cancelled = true;
    };
  }, [pipelineId]);

  // Xizmat turi yoki universitet almashsa, unga bog'liq tanlovlar tozalanadi
  const universityKey = open && isUniversityServiceType ? universityId : null;
  const [prevUniversityKey, setPrevUniversityKey] = useState(universityKey);
  if (universityKey !== prevUniversityKey) {
    setPrevUniversityKey(universityKey);
    if (universityKey === null) {
      setUniversities([]);
      setUniversityId('');
    }
    if (!universityKey) setSelectedUniversityDetails(null);
    setFacultyId('');
    setProgramDegree('');
    setProgramId('');
  }

  useEffect(() => {
    if (!open || !isUniversityServiceType) return;

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch((err) => console.warn('[CreateLeadModal] Universitetlar yuklashda xatolik:', err));
  }, [isUniversityServiceType, open]);

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) return;

    let cancelled = false;
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!cancelled) setSelectedUniversityDetails(details as UniversityDetails | null);
      })
      .catch(() => {
        if (!cancelled) setSelectedUniversityDetails(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isUniversityServiceType, universityId]);

  const faculties = selectedUniversityDetails?.faculties ?? [];
  const programs = selectedUniversityDetails?.programs ?? [];
  const programDegreeOptions = deriveProgramDegreeOptions(programs);

  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true;
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true;
    return matchesDegree && matchesFaculty;
  });

  const handleSubmit = async () => {
    // Validate based on entity type
    const title = dealTitle.trim();
    if (entityType === 'deal' && (!title || !pipelineId || !stageId)) {
      toast.error('Bitim nomi, voronka va bosqichni to\'ldiring');
      return;
    }
    if (entityType === 'lead' && !title) {
      toast.error('Lid nomini kiriting');
      return;
    }
    const age = contactAge ? Number(contactAge) : undefined;
    if (age !== undefined && (!Number.isInteger(age) || age < 1 || age > 120)) {
      toast.error("Mijozning yoshi 1 dan 120 gacha butun son bo'lishi kerak");
      return;
    }

    const dealValueCents = entityType === 'deal' ? parseMoneyInputToCents(valueCents) : 0;
    if (dealValueCents === null) {
      toast.error(VALIDATION_VALUE_NON_NEGATIVE);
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

    // Ism kanal profilidan to'ldiriladi: mijoz faqat operator uni o'zgartirgan bo'lsa qayta nomlanadi.
    const prefill = buildPrefillFromConversation(conversationRef.current);
    const typedFirstName = firstName.trim();
    const typedLastName = lastName.trim();
    const isNameEdited = typedFirstName !== prefill.firstName || typedLastName !== prefill.lastName;

    setLoading(true);
    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}/create-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType,
          contactName: isNameEdited ? [typedFirstName, typedLastName].filter(Boolean).join(' ') || undefined : undefined,
          firstName: typedFirstName || undefined,
          lastName: typedLastName || undefined,
          username: username.trim() || undefined,
          contactAge: age,
          dealTitle: title,
          leadStatus: entityType === 'lead' ? leadStatus : undefined,
          pipelineId: entityType === 'deal' ? pipelineId : undefined,
          stageId: entityType === 'deal' ? stageId : undefined,
          valueCents: dealValueCents,
          serviceTypeId: serviceTypeId || undefined,
          universityId: isUniversityServiceType ? universityId || undefined : undefined,
          facultyId: isUniversityServiceType ? facultyId || undefined : undefined,
          programId: isUniversityServiceType ? programId || undefined : undefined,
          customFields: buildCustomFieldPayload(scopedCustomValues, customFields),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || `${entityType === 'lead' ? 'Lid' : 'Bitim'} yaratilmadi. Birozdan keyin qayta urinib ko'ring.`);
        return;
      }
      toast.success(entityType === 'lead' ? 'Lid muvaffaqiyatli yaratildi' : 'Bitim muvaffaqiyatli yaratildi');
      onCreated();
      onClose();
    } catch (err) {
      console.warn('[CreateLeadModal] Yaratishda xatolik:', err);
      toast.error(`${entityType === 'lead' ? 'Lid' : 'Bitim'} yaratilmadi. Internet aloqasini tekshirib, qayta urinib ko'ring.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden rounded-xl border-border/80 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-5">
          <DialogTitle>Chatdan yaratish</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.04),transparent_28%)] px-6 py-5">
          {/* Entity Type Selection */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Yaratish turi *</Label>
            <RadioGroup
              className="flex gap-3 rounded-2xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3"
              value={entityType}
              onValueChange={(value) => setSelectedType(value as 'lead' | 'deal')}
            >
              {canCreateLead && <label className={cn(
                "flex-1 flex items-center gap-2 cursor-pointer p-3 rounded-lg transition-all border-2",
                entityType === 'lead'
                  ? "bg-primary/10 border-primary text-primary font-bold"
                  : "bg-neutral-50 dark:bg-neutral-950 border-border hover:border-primary/50"
              )}>
                <RadioGroupItem value="lead" />
                <span className="text-sm">Lid</span>
              </label>}
              {canCreateDeal && <label className={cn(
                "flex-1 flex items-center gap-2 cursor-pointer p-3 rounded-lg transition-all border-2",
                entityType === 'deal'
                  ? "bg-primary/10 border-primary text-primary font-bold"
                  : "bg-neutral-50 dark:bg-neutral-950 border-border hover:border-primary/50"
              )}>
                <RadioGroupItem value="deal" />
                <span className="text-sm">Bitim</span>
              </label>}
            </RadioGroup>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-first-name" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Ism</Label>
              <Input
                id="create-lead-first-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-last-name" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Familiya</Label>
              <Input
                id="create-lead-last-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-username" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Username</Label>
              <Input
                id="create-lead-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ixtiyoriy"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-age" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Mijozning yoshi</Label>
              <Input
                id="create-lead-age"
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
                <Label htmlFor="create-lead-lead-title" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Lid nomi *</Label>
                <Input
                  id="create-lead-lead-title"
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="Lid nomini kiriting"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-lead-lead-status" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Lid bosqichi</Label>
                <Select value={leadStatus} onValueChange={(v) => setLeadStatus(v as LeadStatus)}>
                  <SelectTrigger id="create-lead-lead-status" className="rounded-xl">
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
                <Label htmlFor="create-lead-deal-value" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bitim qiymati ({workspaceSettings?.defaultCurrency ?? DEFAULT_CURRENCY_CODE})</Label>
                <Input
                  id="create-lead-deal-value"
                  type="text"
                  inputMode="decimal"
                  value={valueCents}
                  onChange={(e) => setValueCents(e.target.value)}
                  placeholder="0"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-lead-deal-title" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bitim nomi *</Label>
                <Input
                  id="create-lead-deal-title"
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="Bitim nomini kiriting"
                  className="rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="create-lead-pipeline" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Voronka *</Label>
                  <Select
                    value={pipelineId}
                    onValueChange={(value) => {
                      setPipelineId(value);
                      setStageId('');
                    }}
                  >
                    <SelectTrigger id="create-lead-pipeline" className="rounded-xl">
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
                  <Label htmlFor="create-lead-stage" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bosqich *</Label>
                  <Select value={stageId} onValueChange={setStageId} disabled={!pipelineId}>
                    <SelectTrigger id="create-lead-stage" className="rounded-xl">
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
            <Label htmlFor="create-lead-service-type" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Xizmat yo'nalishi</Label>
            <Select value={serviceTypeId || undefined} onValueChange={setServiceTypeId}>
              <SelectTrigger id="create-lead-service-type" className="rounded-xl">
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
            <div className="space-y-3 rounded-2xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-900/60 p-4 shadow-sm">
              <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Universitet va dastur</Label>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label htmlFor="create-lead-university" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Universitet nomi</Label>
                  <Select value={universityId} onValueChange={(value) => setUniversityId(fromSelectValue(value))}>
                    <SelectTrigger id="create-lead-university" className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {universityId ? <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem> : null}
                      {universities.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label htmlFor="create-lead-faculty" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Fakultet</Label>
                  <Select
                    value={facultyId}
                    onValueChange={(value) => {
                      setFacultyId(fromSelectValue(value));
                      setProgramId('');
                    }}
                    disabled={!universityId}
                  >
                    <SelectTrigger id="create-lead-faculty" className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {facultyId ? <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem> : null}
                      {faculties.map((f) => (
                        <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label htmlFor="create-lead-degree" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Dastur darajasi</Label>
                  <Select
                    value={programDegree}
                    onValueChange={(value) => {
                      setProgramDegree(fromSelectValue(value));
                      setProgramId('');
                    }}
                    disabled={!universityId}
                  >
                    <SelectTrigger id="create-lead-degree" className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {programDegree ? <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem> : null}
                      {programDegreeOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label htmlFor="create-lead-program" className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Dastur nomi</Label>
                  <Select
                    value={programId}
                    onValueChange={(value) => setProgramId(fromSelectValue(value))}
                    disabled={!universityId || programsByDegree.length === 0}
                  >
                    <SelectTrigger id="create-lead-program" className="rounded-xl">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {programId ? <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem> : null}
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
            <div className="space-y-3 rounded-2xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-900/60 p-4 shadow-sm">
              <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Qo&apos;shimcha maydonlar</Label>
              <div className="grid grid-cols-2 gap-3">
                {customFields.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label htmlFor={`create-lead-field-${field.id}`} className="text-xs text-neutral-500 dark:text-neutral-400">{field.label}{field.required ? ' *' : ''}</label>
                    <CustomFieldValueInput
                      id={`create-lead-field-${field.id}`}
                      field={field}
                      value={customFieldValues[field.id]}
                      onChange={(value) => setCustomFieldValues((prev) => ({ ...prev, [field.id]: value }))}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <Button
            onClick={handleSubmit}
            disabled={loading || !dealTitle.trim() ||(entityType === 'deal' && (!pipelineId || !stageId))}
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
