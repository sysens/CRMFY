/**
 * Success Result Component
 */

'use client';

import { CheckCircle2 } from 'lucide-react';
import type { RandevuCheckResult } from './types';

interface SuccessResultProps {
  result: RandevuCheckResult;
}

export function SuccessResult({ result }: SuccessResultProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 p-3 bg-green-500/10 border border-green-500/20 rounded-lg">
        <CheckCircle2 size={16} className="text-green-500 mt-0.5 flex-shrink-0" />
        <div className="flex-1">
          <p className="text-xs font-semibold text-green-700 dark:text-green-400">
            Muvaffaqiyatli!
          </p>
          {result.randevuStatus && (
            <div className="mt-2 space-y-1 text-xs text-neutral-950 dark:text-neutral-50">
              {result.randevuStatus.status && (
                <p>
                  <span className="font-medium">Holat:</span> {result.randevuStatus.status}
                </p>
              )}
              {result.randevuStatus.permitType && (
                <p>
                  <span className="font-medium">Tur:</span> {result.randevuStatus.permitType}
                </p>
              )}
              {result.randevuStatus.dates && (
                <p>
                  <span className="font-medium">Muddat:</span> {result.randevuStatus.dates}
                </p>
              )}
              {result.randevuStatus.pttBarcode && (
                <p>
                  <span className="font-medium">PTT Barkod:</span>{' '}
                  {result.randevuStatus.pttBarcode}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Extracted Data */}
      <div className="p-3 bg-neutral-200 dark:bg-neutral-800 rounded-lg border border-border">
        <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50 mb-2">
          Randevu faylidan olingan ma&apos;lumotlar:
        </p>
        <div className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
          <p>
            <span className="font-medium">Ro&apos;yxat raqami:</span>{' '}
            {result.extractedData.registrationNumber}
          </p>
          <p>
            <span className="font-medium">Hujjat raqami:</span>{' '}
            {result.extractedData.documentNumber}
          </p>
          {result.extractedData.phone && (
            <p>
              <span className="font-medium">Telefon:</span> {result.extractedData.phone}
            </p>
          )}
          {result.extractedData.email && (
            <p>
              <span className="font-medium">Email:</span> {result.extractedData.email}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
