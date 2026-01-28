/**
 * File Type Selector Component
 */

'use client';

import { cn } from '@/lib/utils';
import type { FileType } from './types';

interface FileTypeSelectorProps {
  value: FileType;
  onChange: (type: FileType) => void;
  disabled?: boolean;
}

export function FileTypeSelector({ value, onChange, disabled }: FileTypeSelectorProps) {
  return (
    <div>
      <label className="block text-xs font-medium text-foreground mb-2">
        Fayl turi
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onChange('randevu')}
          disabled={disabled}
          className={cn(
            'flex-1 px-3 py-2 text-sm rounded-lg border transition-all',
            value === 'randevu'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-background text-muted-foreground border-border hover:border-primary/50',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          Randevu
        </button>
        <button
          type="button"
          onClick={() => onChange('boshqa')}
          disabled={disabled}
          className={cn(
            'flex-1 px-3 py-2 text-sm rounded-lg border transition-all',
            value === 'boshqa'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-background text-muted-foreground border-border hover:border-primary/50',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          Boshqa
        </button>
      </div>
    </div>
  );
}
