/**
 * Deal People Section Component
 * 
 * Bitim bilan bog'liq shaxslar bo'limi
 */

'use client'

import { useState } from 'react'
import { User, CalendarSearch, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Deal } from '../types'
import { getInitials } from '../utils/formatters'
import { RandevuPdfUpload, type ExtractedData } from '@/components/shared/RandevuPdfUpload'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { 
  LABEL_PEOPLE, 
  LABEL_CONTACT, 
  LABEL_OWNER,
  DEFAULT_CONTACT_NAME,
  DEFAULT_OWNER_TEXT,
  DEFAULT_CONTACT_INITIAL
} from '../constants'

interface DealPeopleSectionProps {
  deal: Deal
  onDealUpdate?: () => void
}

export function DealPeopleSection({ deal, onDealUpdate }: DealPeopleSectionProps) {
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const contactId = deal.contact?.id

  const handleDataExtracted = async (data: ExtractedData) => {
    if (!contactId) {
      toast.error('Kontakt topilmadi')
      return
    }

    setSaving(true)
    const toastId = toast.loading('Ma\'lumotlar saqlanmoqda...')

    try {
      const res = await fetchWithCsrf(`/api/contacts/${contactId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          randevuRegistrationNumber: data.registrationNumber,
          randevuDocumentNumber: data.documentNumber,
          randevuPhone: data.phone,
          randevuEmail: data.email,
        }),
      })

      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || 'Saqlashda xatolik')
      }

      toast.success('Randevu ma\'lumotlari saqlandi', { id: toastId })
      onDealUpdate?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi', { id: toastId })
    } finally {
      setSaving(false)
    }
  }

  const handleCheckRandevu = async () => {
    if (!deal.contact) {
      toast.error('Kontakt topilmadi')
      return
    }

    const contact = deal.contact as { randevuRegistrationNumber?: string; randevuDocumentNumber?: string; randevuPhone?: string; randevuEmail?: string }
    
    if (!contact.randevuRegistrationNumber || !contact.randevuDocumentNumber) {
      toast.error('Avval randevu faylini yuklang va ma\'lumotlarni saqlang')
      return
    }

    setChecking(true)
    const toastId = toast.loading('Randevu tekshirilmoqda...', {
      description: 'Bu bir necha soniya davom etishi mumkin'
    })

    try {
      const res = await fetchWithCsrf('/api/randevu/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationNumber: contact.randevuRegistrationNumber,
          documentNumber: contact.randevuDocumentNumber,
          phone: contact.randevuPhone,
          email: contact.randevuEmail,
          checkType: contact.randevuPhone ? 'phone' : 'email',
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Tekshirishda xatolik')
      }

      if (data.success) {
        toast.success('Randevu tekshirildi!', { 
          id: toastId,
          description: data.randevuStatus?.status || 'Muvaffaqiyatli'
        })

        if (contactId && data.randevuStatus) {
          await fetchWithCsrf(`/api/contacts/${contactId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              randevuStatus: data.randevuStatus.status,
              randevuPermitType: data.randevuStatus.permitType,
              randevuDates: data.randevuStatus.dates,
              randevuPttBarcode: data.randevuStatus.pttBarcode,
              randevuLastCheck: new Date().toISOString(),
            }),
          })
          onDealUpdate?.()
        }
      } else {
        toast.error('Randevu tekshirilmadi', { 
          id: toastId,
          description: data.error || 'Xatolik yuz berdi'
        })
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi', { id: toastId })
    } finally {
      setChecking(false)
    }
  }

  const contact = deal.contact as { 
    randevuRegistrationNumber?: string; 
    randevuDocumentNumber?: string; 
    randevuPhone?: string; 
    randevuEmail?: string; 
    randevuStatus?: string;
    randevuPermitType?: string;
    randevuDates?: string;
    randevuPttBarcode?: string;
  } | undefined
  const hasRandevuData = contact?.randevuRegistrationNumber && contact?.randevuDocumentNumber

  return (
    <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
      <CardHeader className="border-b border-border/60">
        <CardTitle className="text-base">{LABEL_PEOPLE}</CardTitle>
        <CardDescription>Kontakt, mas&apos;ul va randevu bilan bog&apos;liq ma&apos;lumotlar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        <RandevuPdfUpload 
          variant="full" 
          onDataExtracted={handleDataExtracted}
        />

        {hasRandevuData && (
          <div className="space-y-2 rounded-xl border border-blue-500/20 bg-blue-500/10 p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                Randevu ma'lumotlari
              </p>
              {contact?.randevuStatus && (
                <span className="rounded-full bg-green-500/20 px-2 py-0.5 text-[10px] text-green-700 dark:text-green-400">
                  {contact.randevuStatus}
                </span>
              )}
            </div>
            <div className="space-y-1 text-xs text-muted-foreground">
              <p><span className="font-medium">Ro'yxat:</span> {contact.randevuRegistrationNumber}</p>
              <p><span className="font-medium">Hujjat:</span> {contact.randevuDocumentNumber}</p>
              {contact.randevuPhone && <p><span className="font-medium">Tel:</span> {contact.randevuPhone}</p>}
              {contact.randevuEmail && <p><span className="font-medium">Email:</span> {contact.randevuEmail}</p>}
              {contact.randevuPermitType && <p><span className="font-medium">Tur:</span> {contact.randevuPermitType}</p>}
              {contact.randevuDates && <p><span className="font-medium">Muddat:</span> {contact.randevuDates}</p>}
              {contact.randevuPttBarcode && <p><span className="font-medium">PTT Barkod:</span> {contact.randevuPttBarcode}</p>}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 h-9 w-full rounded-xl"
              onClick={handleCheckRandevu}
              disabled={checking}
            >
              {checking ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-2" />
                  Tekshirilmoqda...
                </>
              ) : (
                <>
                  <CalendarSearch size={14} className="mr-2" />
                  Randevu tekshirish
                </>
              )}
            </Button>
          </div>
        )}
        
        {deal.contact && (
          <div className="rounded-xl border border-primary/15 bg-primary/5 p-4">
            <p className="mb-2 text-[10px] font-bold uppercase text-primary">
              {LABEL_CONTACT}
            </p>
            <div className="flex items-center gap-3">
              <div 
                className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                aria-hidden="true"
              >
                {getInitials(deal.contact.name, DEFAULT_CONTACT_INITIAL)}
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">
                  {deal.contact.name || DEFAULT_CONTACT_NAME}
                </p>
                {deal.contact.email && (
                  <p className="text-xs text-muted-foreground">{deal.contact.email}</p>
                )}
              </div>
            </div>
          </div>
        )}
        <Separator />
        <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-background/70 p-3">
          <User size={18} className="mt-0.5 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_OWNER}</p>
            <p className="text-sm font-medium text-foreground">
              {deal.owner?.name || deal.owner?.email || DEFAULT_OWNER_TEXT}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
