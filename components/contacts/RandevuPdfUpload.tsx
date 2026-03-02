/**
 * Randevu PDF Upload Component for Contacts
 * 
 * Contact modal uchun PDF yuklash va randevu tekshirish komponenti
 * Refactored: Deals komponentlaridan qayta foydalanish (DRY)
 */

'use client';

import { useState } from 'react';
import { Upload, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import {
  FileTypeSelector,
  CheckTypeSelector,
  FileUploadZone,
  ErrorAlert,
  SuccessResult,
  FailureResult,
  type RandevuCheckResult,
  type FileType,
  type CheckType,
} from '../deals/components/randevu';

interface RandevuPdfUploadProps {
  onDataExtracted?: (data: ExtractedData) => void;
}

interface ExtractedData {
  registrationNumber: string;
  documentNumber: string;
  phone?: string;
  email?: string;
}

export function RandevuPdfUpload({ onDataExtracted }: RandevuPdfUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [fileType, setFileType] = useState<FileType>('randevu');
  const [checkType, setCheckType] = useState<CheckType>('phone');
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<RandevuCheckResult | null>(null);
  const [error, setError] = useState<string>('');

  const handleFileChange = (selectedFile: File | null) => {
    setFile(selectedFile);
    setResult(null);
    setError('');
  };

  const handleUpload = async () => {
    if (!file) return;

    setUploading(true);
    setError('');
    setResult(null);

    try {
      if (fileType === 'randevu') {
        await handleRandevuUpload();
      } else {
        await handleRegularUpload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi');
    } finally {
      setUploading(false);
    }
  };

  const handleRandevuUpload = async () => {
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    const res = await fetchWithCsrf('/api/randevu/parse-pdf', {
      method: 'POST',
      body: formData,
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || data.details?.join(', ') || 'Xatolik yuz berdi');
    }

    const mappedResult: RandevuCheckResult = {
      success: data.success,
      extractedData: data.data,
      checkType,
      error: data.errors?.join(', '),
    };

    setResult(mappedResult);

    if (data.success && onDataExtracted) {
      onDataExtracted(data.data);
    }
  };

  const handleRegularUpload = async () => {
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    const res = await fetchWithCsrf('/api/upload', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Yuklash xato');
    }

    setResult({
      success: true,
      extractedData: {
        registrationNumber: '',
        documentNumber: '',
      },
      checkType: 'phone',
    });
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setError('');
    setFileType('randevu');
    setCheckType('phone');
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-foreground">
          PDF Yuklash (Randevu)
        </label>
        {result && (
          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {!result ? (
        <div className="space-y-3 p-3 bg-muted/30 rounded-lg border border-border">
          {/* File Type Selector - Compact version */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setFileType('randevu')}
              disabled={uploading}
              className={`flex-1 px-2 py-1.5 text-xs rounded border transition-all ${
                fileType === 'randevu'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border hover:border-primary/50'
              } ${uploading ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              Randevu
            </button>
            <button
              type="button"
              onClick={() => setFileType('boshqa')}
              disabled={uploading}
              className={`flex-1 px-2 py-1.5 text-xs rounded border transition-all ${
                fileType === 'boshqa'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border hover:border-primary/50'
              } ${uploading ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              Boshqa
            </button>
          </div>

          {/* Check Type Selector - Compact version */}
          {fileType === 'randevu' && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCheckType('phone')}
                disabled={uploading}
                className={`flex-1 px-2 py-1.5 text-xs rounded border transition-all ${
                  checkType === 'phone'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:border-primary/50'
                } ${uploading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                Telefon
              </button>
              <button
                type="button"
                onClick={() => setCheckType('email')}
                disabled={uploading}
                className={`flex-1 px-2 py-1.5 text-xs rounded border transition-all ${
                  checkType === 'email'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:border-primary/50'
                } ${uploading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                Email
              </button>
            </div>
          )}

          {/* File Upload Zone - Custom compact version */}
          <FileUploadZone
            file={file}
            onFileChange={handleFileChange}
            disabled={uploading}
          />

          {/* Error Alert */}
          <ErrorAlert message={error} />

          {/* Upload Button */}
          {file && (
            <Button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              size="sm"
              className="w-full text-xs"
            >
              {uploading ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-1" />
                  {fileType === 'randevu' ? 'Tekshirilmoqda...' : 'Yuklanmoqda...'}
                </>
              ) : (
                <>
                  <Upload size={14} className="mr-1" />
                  {fileType === 'randevu' ? 'Tekshirish' : 'Yuklash'}
                </>
              )}
            </Button>
          )}
        </div>
      ) : (
        /* Result Display - Compact version */
        <div className="space-y-2 text-xs">
          {result.success ? (
            <SuccessResult result={result} />
          ) : (
            <FailureResult result={result} />
          )}
        </div>
      )}
    </div>
  );
}
