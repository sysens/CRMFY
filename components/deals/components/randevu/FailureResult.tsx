/**
 * Failure Result Component
 */

'use client';

import { XCircle } from 'lucide-react';
import type { RandevuCheckResult } from './types';

interface FailureResultProps {
  result: RandevuCheckResult;
}

export function FailureResult({ result }: FailureResultProps) {
  return (
    <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
      <XCircle size={16} className="text-destructive mt-0.5 flex-shrink-0" />
      <div className="flex-1">
        <p className="text-xs font-semibold text-destructive">Xatolik</p>
        <p className="text-xs text-destructive/80 mt-1">{result.error}</p>
        {result.attempts && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Urinishlar: {result.attempts}
          </p>
        )}
      </div>
    </div>
  );
}
