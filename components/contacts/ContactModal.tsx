'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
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
import { pickChanged } from '@/lib/client/changed-fields';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings';
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput';
import { RandevuPdfUpload } from '@/components/shared/RandevuPdfUpload';
import { useAttemptClose } from '@/components/shared/use-attempt-close';
import type {
  Contact,
  CustomFieldDefinition,
  CreateContactPayload,
  RandevuPayload,
  UpdateContactPayload,
} from '@/lib/types/contact';
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  withSavedOption,
  type ProgramOption,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences';
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  hasFilledCustomFieldValue,
  parseCustomFieldFormValues,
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
const CONTACT_SAVE_ERROR_MESSAGE = 'Mijozni saqlashda xatolik yuz berdi';
const CONTACT_EXISTS_MESSAGE = 'Bu telefon, email yoki identifikator bilan mijoz allaqachon mavjud';
const CONTACT_DEDUPED_MESSAGE = "Bunday mijoz allaqachon bor edi: yangi mijoz ochilmadi, mavjudining faqat bo'sh maydonlari to'ldirildi";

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
  const [randevuPayload, setRandevuPayload] = useState<RandevuPayload>({});

  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([]);
  const [serviceTypesLoaded, setServiceTypesLoaded] = useState(false);
  const [serviceTypesFailed, setServiceTypesFailed] = useState(false);
  const [serviceTypeId, setServiceTypeId] = useState(contact?.serviceTypeId || '');
  // Yo'nalishsiz mijozga "general" o'zi qo'yiladi, bu foydalanuvchining tahriri emas
  const [isServiceTypePicked, setIsServiceTypePicked] = useState(false);
  const [universities, setUniversities] = useState<UniversityOption[]>([]);
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null);
  const [universityId, setUniversityId] = useState(contact?.universityId || '');
  const [facultyId, setFacultyId] = useState(contact?.facultyId || '');
  const [programDegree, setProgramDegree] = useState(contact?.program?.degree || '');
  const [programId, setProgramId] = useState(contact?.programId || '');

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [leadSources, setLeadSources] = useState<LeadSource[]>([]);
  const [serviceTypeDefinitions, setServiceTypeDefinitions] = useState<CustomFieldDefinition[]>(customFields);
  const customFieldDefinitions = serviceTypeId ? serviceTypeDefinitions : customFields;
  const [initialCustomValues] = useState<Record<string, CustomFieldInputValue>>(() =>
    parseCustomFieldFormValues(contact?.customFields)
  );
  const [customValues, setCustomValues] = useState(initialCustomValues);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existingContactId, setExistingContactId] = useState<string | null>(null);

  // Moduli o'chirilgan yo'nalish ro'yxatda kelmaydi, lekin mijozda saqlangani ko'rinib turadi
  const serviceTypeOptions = useMemo(
    () => (serviceTypesLoaded ? withSavedOption<ServiceTypeOption>(serviceTypes, contact?.serviceType) : serviceTypes),
    [contact?.serviceType, serviceTypes, serviceTypesLoaded]
  );
  const selectedServiceType = useMemo(
    () => serviceTypeOptions.find((serviceType) => serviceType.id === serviceTypeId) ?? null,
    [serviceTypeId, serviceTypeOptions]
  );
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general';
  // Xizmat turlari yuklanmagan bo'lsa ham kontaktning saqlangan turiga tegishli maydonlar olinadi
  const customFieldServiceTypeKey =
    selectedServiceType?.key ??
    (serviceTypeId && serviceTypeId === contact?.serviceTypeId ? contact.serviceType?.key : undefined) ??
    'general';
  const isUniversityServiceType = selectedServiceTypeKey === 'university';
  const showUniversityFields = educationEnabled && isUniversityServiceType;
  const faculties = selectedUniversityDetails?.faculties ?? [];
  const programs = useMemo(
    () =>
      withSavedOption<ProgramOption>(
        selectedUniversityDetails?.programs ?? [],
        contact?.program && universityId === contact.universityId
          ? { ...contact.program, facultyId: contact.facultyId }
          : null
      ),
    [contact, selectedUniversityDetails, universityId]
  );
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
      // PDF turk formasidan boshidagi 0 siz mahalliy raqam qaytaradi (5XXXXXXXXX)
      setPhone(/^5\d{9}$/.test(data.phone) ? `+90${data.phone}` : data.phone);
    }
    if (data.email && !email) {
      setEmail(data.email);
    }
    setRandevuPayload({
      randevuRegistrationNumber: data.registrationNumber,
      randevuDocumentNumber: data.documentNumber,
      randevuPhone: data.phone,
      randevuEmail: data.email,
    });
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
          if (current && (current === contact?.serviceTypeId || types.some((serviceType) => serviceType.id === current))) {
            return current;
          }
          const preferred = contact?.serviceTypeId
            ? types.find((serviceType) => serviceType.id === contact.serviceTypeId)
            : null;
          const general = types.find((serviceType) => serviceType.key === 'general');
          return preferred?.id ?? general?.id ?? types[0].id;
        });
      })
      // serviceTypesLoaded false qoladi: aks holda saqlangan universitet/dastur tozalanib ketadi
      .catch(() => setServiceTypesFailed(true));
  }, [contact?.serviceTypeId]);

  React.useEffect(() => {
    if (!serviceTypeId) return;

    void api
      .request<{ definitions?: CustomFieldDefinition[] }>(
        `/api/custom-fields/definitions?entityType=contact&serviceTypeKey=${encodeURIComponent(customFieldServiceTypeKey)}`
      )
      .then((data) => setServiceTypeDefinitions(data.definitions || []))
      .catch(() => setServiceTypeDefinitions([]));
  }, [serviceTypeId, customFieldServiceTypeKey]);

  // Xizmat turlari yuklanmaguncha tozalamaymiz — aks holda tahrirlashda kontaktning
  // universitet/fakultet/dastur qiymatlari birinchi renderdayoq o'chib ketadi
  const clearsPreference = serviceTypesLoaded && (!isUniversityServiceType || !universityId);
  const [prevClearsPreference, setPrevClearsPreference] = useState(false);
  if (clearsPreference !== prevClearsPreference) {
    setPrevClearsPreference(clearsPreference);
    if (clearsPreference) {
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      setSelectedUniversityDetails(null);
    }
  }

  React.useEffect(() => {
    if (!serviceTypesLoaded || !isUniversityServiceType || !educationEnabled) return;

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]));
  }, [educationEnabled, isUniversityServiceType, serviceTypesLoaded]);

  React.useEffect(() => {
    if (!serviceTypesLoaded || !isUniversityServiceType || !universityId || !educationEnabled) return;

    // Kechikkan javob endi tanlanmagan universitet fakultetlarini qaytarib qo'ymasligi uchun
    let cancelled = false;
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!cancelled) setSelectedUniversityDetails(details);
      })
      .catch(() => {
        if (!cancelled) setSelectedUniversityDetails(null);
      });
    return () => {
      cancelled = true;
    };
  }, [educationEnabled, isUniversityServiceType, serviceTypesLoaded, universityId]);

  const selectedProgram = programId
    ? selectedUniversityDetails?.programs.find((program) => program.id === programId)
    : undefined;
  if (selectedProgram?.degree && !programDegree) setProgramDegree(selectedProgram.degree);
  if (selectedProgram?.facultyId && !facultyId) setFacultyId(selectedProgram.facultyId);

  const name = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
  const isServiceTypeChanged = isServiceTypePicked && (serviceTypeId || null) !== (contact?.serviceTypeId ?? null);
  // Ta'lim moduli o'chiq yoki xizmat turlari yuklanmagan bo'lsa universitet/fakultet/dastur
  // umuman yuborilmaydi (mavjud qiymatlar o'zgarmaydi)
  const educationPayload: Pick<UpdateContactPayload, 'universityId' | 'facultyId' | 'programId'> =
    educationEnabled && serviceTypesLoaded
      ? {
          universityId: isUniversityServiceType ? universityId || null : null,
          facultyId: isUniversityServiceType ? facultyId || null : null,
          programId: isUniversityServiceType ? programId || null : null,
        }
      : {};
  const savedEducation = {
    universityId: contact?.universityId,
    // Fakulteti saqlanmagan bo'lsa, u dasturdan o'zi to'ldiriladi
    facultyId:
      contact?.facultyId ||
      selectedUniversityDetails?.programs.find((program) => program.id === contact?.programId)?.facultyId,
    programId: contact?.programId,
  };
  const isEducationChanged =
    (isUniversityServiceType || isServiceTypeChanged) &&
    Object.keys(pickChanged(savedEducation, { ...educationPayload })).length > 0;
  // Faqat o'zgargan qiymat yuboriladi; bo'shatilgan maydon null bilan tozalanadi
  const changedFields: UpdateContactPayload = {
    ...pickChanged(
      {
        name: [initialNameParts.firstName, initialNameParts.lastName].filter(Boolean).join(' '),
        email: contact?.email,
        phone: contact?.phone,
        ownerId: contact?.ownerId,
        leadSourceId: contact?.leadSource?.id,
      },
      {
        name,
        email: email.trim() || null,
        phone: phone.trim() || null,
        ownerId: ownerId || null,
        leadSourceId: leadSourceId || null,
      }
    ),
    ...(isServiceTypeChanged && { serviceTypeId: serviceTypeId || null }),
    ...(isEducationChanged && educationPayload),
    ...randevuPayload,
  };
  const changedCustomValues = pickChanged(initialCustomValues, customValues);
  const attemptClose = useAttemptClose(
    Object.keys(changedFields).length > 0 || Object.keys(changedCustomValues).length > 0,
    onClose
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setExistingContactId(null);
    setSaving(true);

    try {
      const scopedCustomValues = Object.fromEntries(
        Object.entries(customValues).filter(([fieldId]) =>
          customFieldDefinitions.some((definition) => definition.id === fieldId)
        )
      );
      // Tahrirlashda keyin qo'shilgan majburiy maydon eski kontaktni to'sib qo'ymaydi (server qoidasi ham shu)
      const missingRequiredFields = getMissingRequiredCustomFields(
        isEditing
          ? customFieldDefinitions.filter((definition) => hasFilledCustomFieldValue(initialCustomValues[definition.id]))
          : customFieldDefinitions,
        scopedCustomValues
      );
      if (missingRequiredFields.length > 0) {
        setError(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`);
        return;
      }

      // Bo'sh majburiy maydonni server rad etadi, shuning uchun u umuman yuborilmaydi
      const cfValues = buildCustomFieldPayload(scopedCustomValues, customFieldDefinitions).filter(
        ({ fieldId, value }) =>
          hasFilledCustomFieldValue(value) ||
          !customFieldDefinitions.some((definition) => definition.id === fieldId && definition.required)
      );

      if (isEditing) {
        if (contact.name && !name) {
          setError("Ism bo'sh bo'lishi mumkin emas");
          return;
        }
        const changedCfValues = cfValues.filter(({ fieldId }) => fieldId in changedCustomValues);
        const payload: UpdateContactPayload = {
          ...changedFields,
          ...(changedCfValues.length > 0 && { customFields: changedCfValues }),
        };
        await api.contacts.update(contact.id, payload as Parameters<typeof api.contacts.update>[1]);
        toast.success("Mijoz ma'lumotlari saqlandi");
      } else {
        if (!name && !phone.trim() && !email.trim()) {
          setError('Ism, telefon yoki email kiriting');
          return;
        }
        const payload: CreateContactPayload = {
          ...(name && { name }),
          ...(email.trim() && { email: email.trim() }),
          ...(phone.trim() && { phone: phone.trim() }),
          serviceTypeId: serviceTypeId || null,
          ...educationPayload,
          ...randevuPayload,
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
            setError(message);
            // Havola formaning o'zida: modal ochiq turganda toast tugmasini bosib bo'lmaydi
            setExistingContactId(typeof body.existingId === 'string' && body.existingId ? body.existingId : null);
            toast.error(message);
            return;
          }

          setError(
            response.status === 403
              ? "Mijoz yaratish uchun ruxsat yo'q"
              : body?.error || CONTACT_SAVE_ERROR_MESSAGE
          );
          return;
        }

        if (body?.deduped === true) {
          toast.info(CONTACT_DEDUPED_MESSAGE);
        } else {
          toast.success('Mijoz yaratildi');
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
      case 'date':
        return (
          <Input
            id={`contact-field-${field.id}`}
            type="date"
            aria-label={field.label}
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
            <SelectTrigger id={`contact-field-${field.id}`} aria-label={field.label} className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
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
          <div role="group" aria-label={field.label} className="space-y-2">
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
      case 'text':
      case 'email':
      case 'phone':
      case 'number':
      case 'file': {
        return (
          <CustomFieldValueInput
            id={`contact-field-${field.id}`}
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
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && void attemptClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[88vh] max-h-[88vh] max-w-4xl flex-col gap-0 overflow-hidden rounded-xl border-border/70 p-0 shadow-xl"
      >
        <DialogHeader className="shrink-0 border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <DialogTitle className="text-xl tracking-tight text-neutral-950 dark:text-neutral-50">
                {isEditing ? 'Mijozni tahrirlash' : 'Yangi mijoz'}
              </DialogTitle>
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={() => void attemptClose()} aria-label="Yopish" className="rounded-full">
              <X size={20} />
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Aylanadigan qismdan tashqarida: pastdagi maydonlar to'ldirilayotganda ham xato ko'rinib turadi */}
          {error ? (
            <div
              role="alert"
              className="mx-6 mt-6 shrink-0 rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {error}
              {existingContactId ? (
                <Link
                  href={`/contacts/${encodeURIComponent(existingContactId)}`}
                  className="mt-1 block w-fit font-medium underline underline-offset-4"
                >
                  Mavjud mijozni ochish
                </Link>
              ) : null}
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-6 p-6">
              <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                <CardHeader className="border-b border-border/60">
                  <CardTitle className="text-base">Asosiy ma&apos;lumotlar</CardTitle>
                  <CardDescription>Mijozning asosiy aloqa ma&apos;lumotlari.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="contact-first-name" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Ism</label>
                      <Input
                        id="contact-first-name"
                        type="text"
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        placeholder="Ali"
                        className="h-11 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="contact-last-name" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Familiya</label>
                      <Input
                        id="contact-last-name"
                        type="text"
                        value={lastName}
                        onChange={(event) => setLastName(event.target.value)}
                        placeholder="Valiyev"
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
                      <label htmlFor="contact-email" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Elektron pochta</label>
                      <Input
                        id="contact-email"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="ali@example.com"
                        className="h-11 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="contact-phone" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Telefon</label>
                      <Input
                        id="contact-phone"
                        type="tel"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        placeholder="+998901234567"
                        className="h-11 rounded-xl"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
                <CardHeader className="border-b border-border/60">
                  <CardTitle className="text-base">Bog&apos;lanish konteksti</CardTitle>
                  <CardDescription>Xizmat yo&apos;nalishi, mas&apos;ul xodim va lid manbasini belgilang.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="contact-service-type" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Xizmat yo&apos;nalishi</label>
                      <Select
                        value={serviceTypeId || EMPTY_SELECT_VALUE}
                        onValueChange={(value) => {
                          setServiceTypeId(value === EMPTY_SELECT_VALUE ? '' : value);
                          setIsServiceTypePicked(true);
                        }}
                      >
                        <SelectTrigger id="contact-service-type" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                          <SelectValue placeholder="Xizmat yo'nalishini tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
                          {serviceTypeOptions.map((serviceType) => (
                            <SelectItem key={serviceType.id} value={serviceType.id}>
                              {serviceType.name}
                            </SelectItem>
                          ))}
                          {serviceTypesFailed && contact?.serviceType ? (
                            <SelectItem value={contact.serviceType.id}>{contact.serviceType.name}</SelectItem>
                          ) : null}
                        </SelectContent>
                      </Select>
                      {serviceTypesFailed ? (
                        <p role="alert" className="text-xs text-destructive">
                          Xizmat yo&apos;nalishlari yuklanmadi. Oynani yopib, qayta ochib ko&apos;ring.
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="contact-owner" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Mas&apos;ul</label>
                      <Select
                        value={ownerId || EMPTY_SELECT_VALUE}
                        onValueChange={(value) => setOwnerId(value === EMPTY_SELECT_VALUE ? '' : value)}
                      >
                        <SelectTrigger id="contact-owner" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                          <SelectValue placeholder="Biriktirilmagan" />
                        </SelectTrigger>
                        <SelectContent>
                          {/* Xodimlar ro'yxatini ko'rmaydigan operator kontaktni yo'qotib qo'ymasin */}
                          {members.length > 0 || !contact?.owner ? (
                            // Yangi kontakt egasiz qolmaydi: server uni yaratgan xodimga biriktiradi
                            <SelectItem value={EMPTY_SELECT_VALUE}>
                              {isEditing ? 'Biriktirilmagan' : "O'zim (avtomatik)"}
                            </SelectItem>
                          ) : null}
                          {members.map((member) => (
                            <SelectItem key={member.user.id} value={member.user.id}>
                              {member.user.name || member.user.email}
                            </SelectItem>
                          ))}
                          {contact?.owner && !members.some((member) => member.user.id === contact.owner?.id) ? (
                            <SelectItem value={contact.owner.id}>
                              {contact.owner.name || contact.owner.email}
                              {/* members bo'sh — ro'yxat yuklanmagan yoki uni ko'rish huquqi yo'q */}
                              {members.length > 0 ? ' (sobiq xodim)' : ''}
                            </SelectItem>
                          ) : null}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="contact-lead-source" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Lid manbasi</label>
                    <Select
                      value={leadSourceId || EMPTY_SELECT_VALUE}
                      onValueChange={(value) => setLeadSourceId(value === EMPTY_SELECT_VALUE ? '' : value)}
                    >
                      <SelectTrigger id="contact-lead-source" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                        <SelectValue placeholder="Tanlanmagan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
                        {leadSources.map((source) => (
                          <SelectItem key={source.id} value={source.id}>
                            {source.name}
                          </SelectItem>
                        ))}
                        {contact?.leadSource && !leadSources.some((source) => source.id === contact.leadSource?.id) ? (
                          <SelectItem value={contact.leadSource.id}>
                            {contact.leadSource.name}
                            {leadSources.length > 0 ? ' (nofaol)' : ''}
                          </SelectItem>
                        ) : null}
                      </SelectContent>
                    </Select>
                  </div>

                  {showUniversityFields ? (
                    <div className="space-y-4 rounded-2xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Universitet tanlovi</p>
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <label htmlFor="contact-university" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Universitet</label>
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
                            <SelectTrigger id="contact-university" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={EMPTY_SELECT_VALUE}>Tanlang</SelectItem>
                              {withSavedOption(universities, contact?.university).map((university) => (
                                <SelectItem key={university.id} value={university.id}>
                                  {university.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="contact-faculty" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Fakultet</label>
                          <Select
                            value={facultyId || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => {
                              setFacultyId(value === EMPTY_SELECT_VALUE ? '' : value);
                              setProgramId('');
                            }}
                            disabled={!universityId}
                          >
                            <SelectTrigger id="contact-faculty" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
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
                          <label htmlFor="contact-degree" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Daraja</label>
                          <Select
                            value={programDegree || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => {
                              setProgramDegree(value === EMPTY_SELECT_VALUE ? '' : value);
                              setProgramId('');
                            }}
                            disabled={!universityId}
                          >
                            <SelectTrigger id="contact-degree" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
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
                          <label htmlFor="contact-program" className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">Dastur</label>
                          <Select
                            value={programId || EMPTY_SELECT_VALUE}
                            onValueChange={(value) => setProgramId(value === EMPTY_SELECT_VALUE ? '' : value)}
                            disabled={!universityId || programsByDegree.length === 0}
                          >
                            <SelectTrigger id="contact-program" className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-950">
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
                    <CardDescription>Mijozga tegishli qo&apos;shimcha maydonlarni to&apos;ldiring.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-6">
                    {customFieldDefinitions.map((field) => (
                      <div key={field.id} className="space-y-1.5">
                        {field.type !== 'boolean' ? (
                          <label htmlFor={`contact-field-${field.id}`} className="block text-sm font-medium text-neutral-950 dark:text-neutral-50">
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
            <Button type="button" variant="outline" onClick={() => void attemptClose()} disabled={saving} className="rounded-xl">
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
