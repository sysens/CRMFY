'use client';

import React, { useMemo, useState } from 'react';
import { X, Plus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { api } from '@/lib/client/api';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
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

export function ContactModal({ contact, customFields, onClose, onSaved }: ContactModalProps) {
  const isEditing = !!contact;

  const [name, setName] = useState(contact?.name || '');
  const [email, setEmail] = useState(contact?.email || '');
  const [phone, setPhone] = useState(contact?.phone || '');
  const [ownerId, setOwnerId] = useState(contact?.ownerId || '');
  const [leadSourceId, setLeadSourceId] = useState(contact?.leadSource?.id || '');

  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([]);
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

  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedServiceType = useMemo(
    () => serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null,
    [serviceTypeId, serviceTypes]
  );
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general';
  const isUniversityServiceType = selectedServiceTypeKey === 'university';
  const faculties = selectedUniversityDetails?.faculties ?? [];
  const programs = selectedUniversityDetails?.programs ?? [];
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
    if (!isUniversityServiceType) {
      setUniversityId('');
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      setUniversities([]);
      setSelectedUniversityDetails(null);
      return;
    }

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]));
  }, [isUniversityServiceType]);

  React.useEffect(() => {
    if (!isUniversityServiceType || !universityId) {
      setSelectedUniversityDetails(null);
      setFacultyId('');
      setProgramDegree('');
      setProgramId('');
      return;
    }

    void fetchUniversityDetails(universityId)
      .then((details) => setSelectedUniversityDetails(details))
      .catch(() => setSelectedUniversityDetails(null));
  }, [isUniversityServiceType, universityId]);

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
      const preferencePayload = {
        serviceTypeId: serviceTypeId || null,
        universityId: isUniversityServiceType ? universityId || null : null,
        facultyId: isUniversityServiceType ? facultyId || null : null,
        programId: isUniversityServiceType ? programId || null : null,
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
        await api.contacts.create(payload as Parameters<typeof api.contacts.create>[0]);
      }

      onSaved();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Something went wrong');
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
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!!value}
              onChange={(event) => setCustomValues((prev) => ({ ...prev, [field.id]: event.target.checked }))}
              className="w-4 h-4 rounded border-input"
            />
            <span className="text-sm text-muted-foreground">{field.label}</span>
          </label>
        );
      case 'single_select':
        return (
          <select
            value={(value as string) || ''}
            onChange={(event) => setCustomValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
            className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
          >
            <option value="">Tanlang: {field.label}</option>
            {(field.optionsJson || []).map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        );
      case 'multi_select': {
        const selectedValues = (value as string[]) || [];
        return (
          <div className="space-y-2">
            {(field.optionsJson || []).map((option) => (
              <label key={option} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedValues.includes(option)}
                  onChange={(event) => {
                    const newValues = event.target.checked
                      ? [...selectedValues, option]
                      : selectedValues.filter((current) => current !== option);
                    setCustomValues((prev) => ({ ...prev, [field.id]: newValues }));
                  }}
                  className="w-4 h-4 rounded border-input"
                />
                <span className="text-sm text-muted-foreground">{option}</span>
              </label>
            ))}
          </div>
        );
      }
      case 'file': {
        const fileValue = value as { url: string; text: string } | null;
        const isUploading = uploadingFieldId === field.id;
        return (
          <div className="space-y-2">
            {fileValue?.url ? (
              <div className="flex items-center justify-between p-2 bg-muted rounded-lg border border-border group">
                <a
                  href={fileValue.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-primary hover:underline truncate max-w-[200px]"
                >
                  {fileValue.url.split('/').pop()}
                </a>
                <button
                  type="button"
                  onClick={() => setCustomValues((prev) => ({ ...prev, [field.id]: null }))}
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
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const formData = new FormData();
                    formData.append('file', file);
                    try {
                      setUploadingFieldId(field.id);
                      const response = await fetchWithCsrf('/api/upload', {
                        method: 'POST',
                        body: formData,
                      });
                      if (response.ok) {
                        const data = await response.json();
                        setCustomValues((prev) => ({
                          ...prev,
                          [field.id]: { url: data.url, text: data.text },
                        }));
                      }
                    } catch (uploadError) {
                      console.error('Upload failed:', uploadError);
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
                    'flex items-center justify-center w-full px-4 py-2 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-primary hover:bg-primary/5 transition-all text-sm text-muted-foreground font-medium',
                    isUploading && 'opacity-50 cursor-not-allowed'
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
      }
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
          {error ? (
            <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-sm">
              {error}
            </div>
          ) : null}

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Ism</label>
              <Input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="John Doe"
              />
            </div>

            <RandevuPdfUpload
              variant="compact"
              onDataExtracted={handleRandevuDataExtracted}
            />

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Elektron pochta</label>
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="john@example.com"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Telefon</label>
              <Input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+1234567890"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Xizmat yo'nalishi</label>
              <select
                value={serviceTypeId}
                onChange={(event) => setServiceTypeId(event.target.value)}
                className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
              >
                {serviceTypes.map((serviceType) => (
                  <option key={serviceType.id} value={serviceType.id}>
                    {serviceType.name}
                  </option>
                ))}
              </select>
            </div>

            {isUniversityServiceType ? (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <p className="text-sm font-medium text-foreground">Universitet tanlovi</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-foreground">Universitet</label>
                    <select
                      value={universityId}
                      onChange={(event) => {
                        setUniversityId(event.target.value);
                        setFacultyId('');
                        setProgramDegree('');
                        setProgramId('');
                      }}
                      className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background"
                    >
                      <option value="">Tanlang</option>
                      {universities.map((university) => (
                        <option key={university.id} value={university.id}>
                          {university.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-foreground">Fakultet</label>
                    <select
                      value={facultyId}
                      onChange={(event) => {
                        setFacultyId(event.target.value);
                        setProgramId('');
                      }}
                      disabled={!universityId}
                      className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background disabled:opacity-60"
                    >
                      <option value="">Tanlang</option>
                      {faculties.map((faculty) => (
                        <option key={faculty.id} value={faculty.id}>
                          {faculty.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-foreground">Daraja</label>
                    <select
                      value={programDegree}
                      onChange={(event) => {
                        setProgramDegree(event.target.value);
                        setProgramId('');
                      }}
                      disabled={!universityId}
                      className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background disabled:opacity-60"
                    >
                      <option value="">Tanlang</option>
                      {programDegreeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-foreground">Dastur</label>
                    <select
                      value={programId}
                      onChange={(event) => setProgramId(event.target.value)}
                      disabled={!universityId || programsByDegree.length === 0}
                      className="w-full px-3 py-2 border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background disabled:opacity-60"
                    >
                      <option value="">Tanlang</option>
                      {programsByDegree.map((program) => (
                        <option key={program.id} value={program.id}>
                          {program.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : null}

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Mas'ul</label>
              <select
                value={ownerId}
                onChange={(event) => setOwnerId(event.target.value)}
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
                onChange={(event) => setLeadSourceId(event.target.value)}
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

            {customFieldDefinitions.length > 0 ? (
              <>
                <div className="pt-4 border-t border-border">
                  <h3 className="text-sm font-semibold text-foreground mb-3">Maxsus maydonlar</h3>
                </div>
                {customFieldDefinitions.map((field) => (
                  <div key={field.id}>
                    {field.type !== 'boolean' ? (
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {field.label}
                        {field.required ? <span className="text-destructive ml-1">*</span> : null}
                      </label>
                    ) : null}
                    {renderCustomField(field)}
                  </div>
                ))}
              </>
            ) : null}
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
