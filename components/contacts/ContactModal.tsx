'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, ApiError } from '@/lib/client/api';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings';
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput';
import { RandevuPdfUpload } from '@/components/shared/RandevuPdfUpload';
import type { Contact, CustomFieldDefinition, CreateContactPayload, UpdateContactPayload } from '@/lib/types/contact';
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences';
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
} from '@/lib/client/custom-fields';
import { deriveProgramDegreeOptions } from '@/lib/program-degrees';

interface ContactModalProps {
  contact: Contact | null;
  customFields: CustomFieldDefinition[];
  onClose: () => void;
  onSaved: () => void;
}

type CustomFieldInputValue = string | number | boolean | string[] | { url: string; text?: string } | null;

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

const EMPTY_SELECT_VALUE = '__none__';
const CONTACT_SAVE_ERROR_MESSAGE = 'Kontaktni saqlashda xatolik yuz berdi';
const CONTACT_EXISTS_MESSAGE = 'Bu telefon, email yoki identifikator bilan kontakt allaqachon mavjud';
const CONTACT_DEDUPED_MESSAGE = "Bu ma'lumotlar bilan kontakt allaqachon mavjud edi — mavjud kontakt yangilandi";

/** POST /api/contacts javobi: muvaffaqiyatda `{ contact, deduped? }`, xatoda `{ error, code?, existingId? }` */
interface CreateContactResponseBody {
  deduped?: boolean;
  error?: string;
  code?: string;
  existingId?: string;
}

function splitFullName(value: string | null | undefined): { firstName: string; lastName: string } {
  const trimmedValue = (value ?? '').trim()
  if (!trimmedValue) {
    return { firstName: '', lastName: '' }
  }

  const [firstName, ...rest] = trimmedValue.split(/\s+/)
  return {
    firstName: firstName || '',
    lastName: rest.join(' '),
  }
}

export function ContactModal({ contact, customFields, onClose, onSaved }: ContactModalProps) {
  const isEditing = !!contact;
  const initialNameParts = splitFullName(contact?.name)
  const router = useRouter();
  const { isEnabled } = useWorkspaceSettings();
  // Sozlamalar yuklanayotganda false — ta'lim/randevu maydonlari ko'rsatilmaydi va yuborilmaydi
  const educationEnabled = isEnabled('education');
  const trResidenceEnabled = isEnabled('tr_residence');

  const [firstName, setFirstName] = useState(initialNameParts.firstName);
  const [lastName, setLastName] = useState(initialNameParts.lastName);
  const [email, setEmail] = useState(contact?.email || '');
  const [phone, setPhone] = useState(contact?.phone || '');
  const [ownerId, setOwnerId] = useState(contact?.ownerId || '');
  const [leadSourceId, setLeadSourceId] = useState(contact?.leadSource?.id || '');

  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([]);
  const [serviceTypesLoaded, setServiceTypesLoaded] = useState(false);
  const [serviceTypeId, setServiceTypeId] = useState(contact?.serviceTypeId || '');
  const [universities, setUniversities] = useState<UniversityOption[]>([]);
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null);
  const [universityId, setUniversityId] = useState(contact?.universityId || '');
  const [facultyId, setFacultyId] = useState(contact?.facultyId || '');
  const [programDegree, setProgramDegree] = useState(contact?.program?.degree || '');
  const [programId, setProgramId] = useState(contact?.programId || '');

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [leadSources, setLeadSources] = useState<LeadSource[]>([]);
  const [customFieldDefinitions, setCustomFieldDefinitions] = useState<CustomFieldDefinition[]>(customFields);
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

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedServiceType = useMemo(
    () => serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null,
    [serviceTypeId, serviceTypes]
  );
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general';
  const isUniversityServiceType = selectedServiceTypeKey === 'university';
  const showUniversityFields = educationEnabled && isUniversityServiceType;
  const faculties = selectedUniversityDetails?.faculties ?? [];
  const programs = useMemo(() => selectedUniversityDetails?.programs ?? [], [selectedUniversityDetails]);
  const programDegreeOptions = useMemo(() => deriveProgramDegreeOptions(programs), [programs]);
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true;
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true;
    return matchesDegree && matchesFaculty;
  });

  const handleRandevuDataExtracted = (data: {
    registrationNumber: string;
    documentNumber: string;
    phone?: string;
    email?: string;
  }) => {
    if (data.phone && !phone) {
      setPhone(data.phone);
    }
    if (data.email && !email) {
      setEmail(data.email);
    }
  };

  React.useEffect(() => {
    fetch('/api/settings/workspace/members')
      .then((res) => res.json())
      .then((data) => setMembers(data.members || []))
      .catch((loadError) => console.error('Failed to load members:', loadError));

    fetch('/api/lead-sources?active=true')
      .then((res) => res.json())
      .then((data) => setLeadSources(data.sources || []))
      .catch((loadError) => console.error('Failed to load lead sources:', loadError));

    void fetchServiceTypes()
      .then((types) => {
        setServiceTypesLoaded(true);
        setServiceTypes(types);
        if (types.length === 0) {
          setServiceTypeId('');
          return;
        }
        setServiceTypeId((current) => {
          if (current && types.some((serviceType) => serviceType.id === current)) {
            return current;
          }
          const preferred = contact?.serviceTypeId
            ? types.find((serviceType) => serviceType.id === contact.serviceTypeId)
            : null;
          const general = types.find((serviceType) => serviceType.key === 'general');
          return preferred?.id ?? general?.id ?? types[0].id;
        });
      })
      .catch(() => {
        setServiceTypesLoaded(true);
        setServiceTypes([]);
      });
  }, [contact?.serviceTypeId]);

  React.useEffect(() => {
    if (!serviceTypeId) {
      setCustomFieldDefinitions(customFields);
      return;
    }

    void api
      .request<{ definitions?: CustomFieldDefinition[] }>(
        `/api/custom-fields/definitions?entityType=contact&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`
      )
      .then((data) => setCustomFieldDefinitions(data.definitions || []))
      .catch(() => setCustomFieldDefinitions([]));
  }, [customFields, serviceTypeId, selectedServiceTypeKey]);

  React.useEffect(() => {
    // Xizmat turlari yuklanmaguncha tozalamaymiz — aks holda tahrirlashda kontaktning
    // universitet/fakultet/dastur qiymatlari birinchi renderdayoq o'chib ketadi
    if (!serviceTypesLoaded) return;

    if (!isUniversityServiceType) {
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      setUniversities([]);
      setSelectedUniversityDetails(null);
      return;
    }

    if (!educationEnabled) return;

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]));
  }, [educationEnabled, isUniversityServiceType, serviceTypesLoaded]);

  React.useEffect(() => {
    if (!serviceTypesLoaded) return;

    if (!isUniversityServiceType || !universityId) {
      setSelectedUniversityDetails(null);
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      return;
    }

    if (!educationEnabled) return;

    void fetchUniversityDetails(universityId)
      .then((details) => setSelectedUniversityDetails(details))
      .catch(() => setSelectedUniversityDetails(null));
  }, [educationEnabled, isUniversityServiceType, serviceTypesLoaded, universityId]);

  React.useEffect(() => {
    if (!selectedUniversityDetails || !programId) return;
    const selectedProgram = selectedUniversityDetails.programs.find((program) => program.id === programId);
    if (selectedProgram?.degree) {
      setProgramDegree((current) => current || selectedProgram.degree || '');
    }
    if (selectedProgram?.facultyId) {
      setFacultyId((current) => current || selectedProgram.facultyId || '');
    }
  }, [programId, selectedUniversityDetails]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      const scopedCustomValues = Object.fromEntries(
        Object.entries(customValues).filter(([fieldId]) =>
          customFieldDefinitions.some((definition) => definition.id === fieldId)
        )
      );
      const missingRequiredFields = getMissingRequiredCustomFields(customFieldDefinitions, scopedCustomValues);
      if (missingRequiredFields.length > 0) {
        setError(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`);
        return;
      }

      const cfValues = buildCustomFieldPayload(scopedCustomValues);
      const name = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ').trim()
      // Ta'lim moduli o'chiq bo'lsa universitet/fakultet/dastur umuman yuborilmaydi (mavjud qiymatlar o'zgarmaydi)
      const educationPayload: Pick<UpdateContactPayload, 'universityId' | 'facultyId' | 'programId'> =
        educationEnabled
          ? {
              universityId: isUniversityServiceType ? universityId || null : null,
              facultyId: isUniversityServiceType ? facultyId || null : null,
              programId: isUniversityServiceType ? programId || null : null,
            }
          : {};
      const preferencePayload = {
        serviceTypeId: serviceTypeId || null,
        ...educationPayload,
      };

      if (isEditing) {
        const payload: UpdateContactPayload = {
          ...(name && { name }),
          ...(email && { email }),
          ...(phone && { phone }),
          ...preferencePayload,
          ownerId: ownerId || null,
          leadSourceId: leadSourceId || null,
          ...(cfValues.length > 0 && { customFields: cfValues }),
        };
        await api.contacts.update(contact.id, payload as Parameters<typeof api.contacts.update>[1]);
      } else {
        const payload: CreateContactPayload = {
          ...(name && { name }),
          ...(email && { email }),
          ...(phone && { phone }),
          ...preferencePayload,
          ownerId: ownerId || undefined,
          leadSourceId: leadSourceId || undefined,
          ...(cfValues.length > 0 && { customFields: cfValues }),
        };
        // api.contacts.create xato javobidagi `code`/`existingId` ni yo'qotadi, shuning uchun to'g'ridan-to'g'ri so'rov
        const response = await fetchWithCsrf('/api/contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = (await response.json().catch(() => null)) as CreateContactResponseBody | null;

        if (!response.ok) {
          if (response.status === 409 && body && body.code === 'CONTACT_EXISTS') {
            const message = body.error || CONTACT_EXISTS_MESSAGE;
            const existingId = typeof body.existingId === 'string' && body.existingId ? body.existingId : null;
            setError(message);
            toast.error(
              message,
              existingId
                ? {
                    action: {
                      label: 'Mavjud kontaktni ochish',
                      onClick: () => router.push(`/contacts/${encodeURIComponent(existingId)}`),
                    },
                  }
                : undefined
            );
            return;
          }

          setError(
            response.status === 403
              ? "Kontakt yaratish uchun ruxsat yo'q"
              : body?.error || CONTACT_SAVE_ERROR_MESSAGE
          );
          return;
        }

        if (body?.deduped === true) {
          toast.info(CONTACT_DEDUPED_MESSAGE);
        }
      }

      onSaved();
    } catch (submitError) {
      setError(submitError instanceof ApiError ? submitError.message : CONTACT_SAVE_ERROR_MESSAGE);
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
            onChange={(event) => setCustomValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
            placeholder={field.label}
          />
        );
      case 'number':
        return (
          <Input
            type="number"
            value={(value as number) || ''}
            onChange={(event) =>
              setCustomValues((prev) => ({ ...prev, [field.id]: parseFloat(event.target.value) || 0 }))
            }
            placeholder={field.label}
          />
        );
      case 'date':
        return (
          <Input
            type="date"
            value={(value as string) || ''}
            onChange={(event) => setCustomValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
          />
        );
      case 'boolean':
        return (
          <label className="flex items-center gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 px-3 py-2.5">
            <Checkbox
              checked={!!value}
              onCheckedChange={(checked) =>
                setCustomValues((prev) => ({ ...prev, [field.id]: checked === true }))
              }
            />
            <span className="text-sm text-neutral-500 dark:text-neutral-400">{field.label}</span>
          </label>
        );
      case 'single_select':
        return (
          <Select
            value={(value as string) || EMPTY_SELECT_VALUE}
            onValueChange={(nextValue) =>
              setCustomValues((prev) => ({
                ...prev,
                [field.id]: nextValue === EMPTY_SELECT_VALUE ? '' : nextValue,
              }))
            }
          >
            <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
              <SelectValue placeholder={`Tanlang: ${field.label}`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang: {field.label}</SelectItem>
              {(field.optionsJson || []).map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      case 'multi_select': {
        const selectedValues = (value as string[]) || [];
        return (
          <div className="space-y-2">
            {(field.optionsJson || []).map((option) => (
              <label key={option} className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={selectedValues.includes(option)}
                  onCheckedChange={(checked) => {
                    const newValues = checked === true
                      ? [...selectedValues, option]
                      : selectedValues.filter((current) => current !== option);
                    setCustomValues((prev) => ({ ...prev, [field.id]: newValues }));
                  }}
                  className="w-4 h-4 rounded border-input"
                />
                <span className="text-sm text-neutral-500 dark:text-neutral-400">{option}</span>
              </label>
            ))}
          </div>
        );
      }
      case 'file': {
        return (
          <CustomFieldValueInput
            field={field}
            value={customValues[field.id]}
            disabled={saving}
            onChange={(nextValue) =>
              setCustomValues((prev) => ({
                ...prev,
                [field.id]: nextValue,
              }))
            }
          />
        );
      }
      default:
        return null;
    }
  };

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[88vh] max-h-[88vh] max-w-4xl flex-col gap-0 overflow-hidden rounded-xl border-border/70 p-0 shadow-xl"
      >
        <DialogHeader className="shrink-0 border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <DialogTitle className="text-xl tracking-tight text-neutral-950 dark:text-neutral-50">
                {isEditing ? 'Kontaktni tahrirlash' : 'Yangi kontakt'}
              </DialogTitle>
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={onClose} className="rounded-full">
              <X size={20} />
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-6 p-6">
              {error ? (
                <div className="rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  {error}
                </div>
              ) : null}

              <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                <CardHeader className="border-b border-border/60">
                  <CardTitle className="text-base">Asosiy ma&apos;lumotlar</CardTitle>
                  <CardDescription>Kontaktning asosiy aloqa ma&apos;lumotlari.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Ism</label>
                      <Input
                        type="text"
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        placeholder="John"
                        className="h-11 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Familya</label>
                      <Input
                        type="text"
                        value={lastName}
                        onChange={(event) => setLastName(event.target.value)}
                        placeholder="Doe"
                        className="h-11 rounded-xl"
                      />
                    </div>
                  </div>

                  {trResidenceEnabled ? (
                    <RandevuPdfUpload
                      variant="compact"
                      onDataExtracted={handleRandevuDataExtracted}
                    />
                  ) : null}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Elektron pochta</label>
                      <Input
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="john@example.com"
                        className="h-11 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Telefon</label>
                      <Input
                        type="tel"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        placeholder="+1234567890"
                        className="h-11 rounded-xl"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                <CardHeader className="border-b border-border/60">
                  <CardTitle className="text-base">Bog&apos;lanish konteksti</CardTitle>
                  <CardDescription>Xizmat yo&apos;nalishi, owner va lead manbasini belgilang.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Xizmat yo&apos;nalishi</label>
                      <Select
                        value={serviceTypeId || EMPTY_SELECT_VALUE}
                        onValueChange={(value) => setServiceTypeId(value === EMPTY_SELECT_VALUE ? '' : value)}
                      >
                        <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                          <SelectValue placeholder="Xizmat yo'nalishini tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
                          {serviceTypes.map((serviceType) => (
                            <SelectItem key={serviceType.id} value={serviceType.id}>
                              {serviceType.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Mas&apos;ul</label>
                      <Select
                        value={ownerId || EMPTY_SELECT_VALUE}
                        onValueChange={(value) => setOwnerId(value === EMPTY_SELECT_VALUE ? '' : value)}
                      >
                        <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                          <SelectValue placeholder="Biriktirilmagan" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_SELECT_VALUE}>Biriktirilmagan</SelectItem>
                          {members.map((member) => (
                            <SelectItem key={member.user.id} value={member.user.id}>
                              {member.user.name || member.user.email}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Lead manbasi</label>
                    <Select
                      value={leadSourceId || EMPTY_SELECT_VALUE}
                      onValueChange={(value) => setLeadSourceId(value === EMPTY_SELECT_VALUE ? '' : value)}
                    >
                      <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                        <SelectValue placeholder="Tanlanmagan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
                        {leadSources.map((source) => (
                          <SelectItem key={source.id} value={source.id}>
                            {source.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {showUniversityFields ? (
                    <div className="space-y-4 rounded-2xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Universitet tanlovi</p>
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Universitet</label>
                          <Select
                            value={universityId || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => {
                              const nextValue = value === EMPTY_SELECT_VALUE ? '' : value;
                              setUniversityId(nextValue);
                              setFacultyId('');
                              setProgramDegree('');
                              setProgramId('');
                            }}
                          >
                            <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang</SelectItem>
                              {universities.map((university) => (
                                <SelectItem key={university.id} value={university.id}>
                                  {university.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Fakultet</label>
                          <Select
                            value={facultyId || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => {
                              setFacultyId(value === EMPTY_SELECT_VALUE ? '' : value);
                              setProgramId('');
                            }}
                            disabled={!universityId}
                          >
                            <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang</SelectItem>
                              {faculties.map((faculty) => (
                                <SelectItem key={faculty.id} value={faculty.id}>
                                  {faculty.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Daraja</label>
                          <Select
                            value={programDegree || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => {
                              setProgramDegree(value === EMPTY_SELECT_VALUE ? '' : value);
                              setProgramId('');
                            }}
                            disabled={!universityId}
                          >
                            <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang</SelectItem>
                              {programDegreeOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Dastur</label>
                          <Select
                            value={programId || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => setProgramId(value === EMPTY_SELECT_VALUE ? '' : value)}
                            disabled={!universityId || programsByDegree.length === 0}
                          >
                            <SelectTrigger className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang</SelectItem>
                              {programsByDegree.map((program) => (
                                <SelectItem key={program.id} value={program.id}>
                                  {program.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {customFieldDefinitions.length > 0 ? (
                <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                  <CardHeader className="border-b border-border/60">
                    <CardTitle className="text-base">Maxsus maydonlar</CardTitle>
                    <CardDescription>Kontaktga tegishli qo&apos;shimcha maydonlarni to&apos;ldiring.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-6">
                    {customFieldDefinitions.map((field) => (
                      <div key={field.id} className="space-y-1.5">
                        {field.type !== 'boolean' ? (
                          <label className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">
                            {field.label}
                            {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                          </label>
                        ) : null}
                        {renderCustomField(field)}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 flex items-center justify-end gap-3 border-t border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="rounded-xl">
              Bekor qilish
            </Button>
            <Button type="submit" disabled={saving} className="rounded-xl">
              {saving ? 'Saqlanmoqda...' : isEditing ? 'Yangilash' : 'Yaratish'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
