/**
 * File Upload Zone Component
 */

'use client';

import { Upload, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FileUploadZoneProps {
  file: File | null;
  onFileChange: (file: File | null) => void;
  disabled?: boolean;
}

export function FileUploadZone({ file, onFileChange, disabled }: FileUploadZoneProps) {
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    onFileChange(selectedFile || null);
  };

  return (
    <div>
      <input
        type="file"
        accept=".pdf"
        onChange={handleFileChange}
        className="hidden"
        id="randevu-pdf-upload"
        disabled={disabled}
      />
      <label
        htmlFor="randevu-pdf-upload"
        className={cn(
          'flex flex-col items-center justify-center w-full px-4 py-6 border-2 border-dashed rounded-lg cursor-pointer transition-all',
          disabled
            ? 'opacity-50 cursor-not-allowed border-border'
            : 'border-border hover:border-orange-500 hover:bg-orange-500/5'
        )}
      >
        {file ? (
          <>
            <FileText size={32} className="text-orange-500 mb-2" />
            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">{file.name}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {(file.size / 1024).toFixed(2)} KB
            </p>
          </>
        ) : (
          <>
            <Upload size={32} className="text-neutral-500 dark:text-neutral-400 mb-2" />
            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Randevu faylini yuklash</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Faylni tanlash uchun bosing
            </p>
          </>
        )}
      </label>
    </div>
  );
}
