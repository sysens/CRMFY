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
import { api } from '@/lib/client/api'
import { Button } from '@/components/ui/button'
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
      const res = await fetch(`/api/contacts/${contactId}`, {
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
      toast.error('Avval PDF yuklang va ma\'lumotlarni saqlang')
      return
    }

    setChecking(true)
    const toastId = toast.loading('Randevu tekshirilmoqda...', {
      description: 'Bu bir necha soniya davom etishi mumkin'
    })

    try {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'debug-session',
          runId: 'pre-fix',
          hypothesisId: 'H4',
          location: 'DealPeopleSection.tsx:88',
          message: 'Check randevu started',
          data: {
            hasRegistrationNumber: !!contact.randevuRegistrationNumber,
            hasDocumentNumber: !!contact.randevuDocumentNumber,
            checkType: contact.randevuPhone ? 'phone' : 'email',
          },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion agent log

      await api.csrf.refresh()
      const token = await api.getAuthToken()

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'debug-session',
          runId: 'pre-fix',
          hypothesisId: 'H4',
          location: 'DealPeopleSection.tsx:103',
          message: 'CSRF token presence for check',
          data: { tokenPresent: !!token },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion agent log

      if (!token) {
        throw new Error('CSRF token olinmadi. Sahifani yangilang.')
      }

      const headers = new Headers()
      headers.append('Content-Type', 'application/json')
      headers.append('x-csrf-token', token)

      const res = await fetch('/api/randevu/check', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          registrationNumber: contact.randevuRegistrationNumber,
          documentNumber: contact.randevuDocumentNumber,
          phone: contact.randevuPhone,
          email: contact.randevuEmail,
          checkType: contact.randevuPhone ? 'phone' : 'email',
        }),
      })

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'debug-session',
          runId: 'pre-fix',
          hypothesisId: 'H4',
          location: 'DealPeopleSection.tsx:126',
          message: 'Check randevu response',
          data: { status: res.status, ok: res.ok },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion agent log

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
          await api.csrf.refresh()
          const patchToken = await api.getAuthToken()
          if (!patchToken) {
            throw new Error('CSRF token olinmadi. Sahifani yangilang.')
          }
          const patchHeaders = new Headers()
          patchHeaders.append('Content-Type', 'application/json')
          patchHeaders.append('x-csrf-token', patchToken)

          await fetch(`/api/contacts/${contactId}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: patchHeaders,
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
    <div className="space-y-4">
      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
        {LABEL_PEOPLE}
      </h3>
      <div className="space-y-3">
        <RandevuPdfUpload 
          variant="full" 
          onDataExtracted={handleDataExtracted}
        />

        {hasRandevuData && (
          <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-blue-600 dark:text-blue-400 uppercase font-bold">
                Randevu ma'lumotlari
              </p>
              {contact?.randevuStatus && (
                <span className="text-[10px] px-2 py-0.5 bg-green-500/20 text-green-700 dark:text-green-400 rounded-full">
                  {contact.randevuStatus}
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground space-y-1">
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
              className="w-full mt-2"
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
          <div className="p-3 bg-primary/5 border border-primary/10 rounded-lg">
            <p className="text-[10px] text-primary uppercase font-bold mb-2">
              {LABEL_CONTACT}
            </p>
            <div className="flex items-center gap-3">
              <div 
                className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-xs font-bold"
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
        <div className="flex items-start gap-3">
          <User size={18} className="text-muted-foreground mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_OWNER}</p>
            <p className="text-sm font-medium text-foreground">
              {deal.owner?.name || deal.owner?.email || DEFAULT_OWNER_TEXT}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
