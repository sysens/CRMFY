/**
 * Check Type Selector Component
 */

'use client';

import { cn } from '@/lib/utils';
import type { CheckType } from './types';

interface CheckTypeSelectorProps {
  value: CheckType;
  onChange: (type: CheckType) => void;
  disabled?: boolean;
}

export function CheckTypeSelector({ value, onChange, disabled }: CheckTypeSelectorProps) {
  return (
    <div>
      <label className="block text-xs font-medium text-foreground mb-2">
        Tekshirish turi
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onChange('phone')}
          disabled={disabled}
          className={cn(
            'flex-1 px-3 py-2 text-sm rounded-lg border transition-all',
            value === 'phone'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-background text-muted-foreground border-border hover:border-primary/50',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          Telefon
        </button>
        <button
          type="button"
          onClick={() => onChange('email')}
          disabled={disabled}
          className={cn(
            'flex-1 px-3 py-2 text-sm rounded-lg border transition-all',
            value === 'email'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-background text-muted-foreground border-border hover:border-primary/50',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          Email
        </button>
      </div>
    </div>
  );
}
