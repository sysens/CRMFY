/**
 * Shared Randevu PDF Upload Component
 * 
 * Deal va Contact modal'lar uchun umumiy komponent
 */

'use client';

import { useState } from 'react';
import { Upload, Loader2, CheckCircle2, XCircle, FileText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { api } from '@/lib/client/api';

export interface ExtractedData {
  registrationNumber: string;
  documentNumber: string;
  phone?: string;
  email?: string;
}

interface RandevuCheckResult {
  success: boolean;
  extractedData: ExtractedData;
  checkType: 'email' | 'phone';
  randevuStatus?: {
    status?: string;
    permitType?: string;
    dates?: string;
    pttBarcode?: string;
  };
  error?: string;
  attempts?: number;
}

interface RandevuPdfUploadProps {
  variant?: 'full' | 'compact';
  onDataExtracted?: (data: ExtractedData) => void;
  onSuccess?: (result: RandevuCheckResult) => void;
}

export function RandevuPdfUpload({ 
  variant = 'full',
  onDataExtracted,
  onSuccess 
}: RandevuPdfUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [fileType, setFileType] = useState<'randevu' | 'boshqa'>('randevu');
  const [checkType, setCheckType] = useState<'email' | 'phone'>('phone');
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<RandevuCheckResult | null>(null);
  const [error, setError] = useState<string>('');

  const isCompact = variant === 'compact';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setResult(null);
      setError('');
    }
  };

  const handleUpload = async () => {
    if (!file) return;

    setUploading(true);
    setError('');
    setResult(null);

    try {
      if (fileType === 'randevu') {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: 'debug-session',
              runId: 'pre-fix',
              hypothesisId: 'H1',
              location: 'shared/RandevuPdfUpload.tsx:75',
              message: 'Randevu upload started',
              data: { hasFile: true },
              timestamp: Date.now(),
            }),
          }).catch(() => {});
          // #endregion agent log

          const formData = new FormData();
          formData.append('file', file);

          await api.csrf.refresh();
          const token = await api.getAuthToken();

          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: 'debug-session',
              runId: 'pre-fix',
              hypothesisId: 'H2',
              location: 'shared/RandevuPdfUpload.tsx:89',
              message: 'CSRF token presence',
              data: { tokenPresent: !!token },
              timestamp: Date.now(),
            }),
          }).catch(() => {});
          // #endregion agent log

          if (!token) {
            throw new Error('CSRF token olinmadi. Sahifani yangilang.');
          }

          formData.append('csrfToken', token);

          const headers = new Headers();
          headers.append('x-csrf-token', token);

          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: 'debug-session',
              runId: 'pre-fix',
              hypothesisId: 'H1',
              location: 'shared/RandevuPdfUpload.tsx:110',
              message: 'Prepared request',
              data: {
                hasHeaderToken: headers.has('x-csrf-token'),
                formDataKeys: Array.from(formData.keys()),
              },
              timestamp: Date.now(),
            }),
          }).catch(() => {});
          // #endregion agent log

          const res = await fetch('/api/randevu/parse-pdf', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: formData,
          });

          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/6c1668c3-ecc9-444e-beb0-bfbd73519a20', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: 'debug-session',
              runId: 'pre-fix',
              hypothesisId: 'H3',
              location: 'shared/RandevuPdfUpload.tsx:123',
              message: 'Randevu upload response',
              data: { status: res.status, ok: res.ok },
              timestamp: Date.now(),
            }),
          }).catch(() => {});
          // #endregion agent log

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
          
          if (data.success) {
            if (onDataExtracted) {
              onDataExtracted(data.data);
            }
            if (onSuccess) {
              onSuccess(mappedResult);
            }
          }
      } else {
        const formData = new FormData();
        formData.append('file', file);

        await api.csrf.refresh();
        const token = await api.getAuthToken();
        if (!token) {
          throw new Error('CSRF token olinmadi. Sahifani yangilang.');
        }

        formData.append('csrfToken', token);

        const headers = new Headers();
        headers.append('x-csrf-token', token);

        const res = await fetch('/api/upload', {
          method: 'POST',
          credentials: 'include',
          headers,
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
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi');
    } finally {
      setUploading(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setError('');
    setFileType('randevu');
    setCheckType('phone');
  };

  const containerClass = isCompact 
    ? 'space-y-3' 
    : 'space-y-4 p-4 bg-muted/30 rounded-lg border border-border';

  const buttonSize = isCompact ? 'sm' : 'default';
  const textSize = isCompact ? 'text-xs' : 'text-sm';
  const iconSize = isCompact ? 14 : 16;

  return (
    <div className={containerClass}>
      <div className="flex items-center justify-between">
        <label className={cn('block font-medium text-foreground', textSize)}>
          {isCompact ? 'PDF Yuklash (Randevu)' : 'PDF Yuklash'}
        </label>
        {result && (
          <button
            type="button"
            onClick={handleReset}
            className={cn('text-muted-foreground hover:text-foreground transition-colors', textSize)}
          >
            <X size={iconSize} />
          </button>
        )}
      </div>

      {!result ? (
        <div className={isCompact ? 'space-y-3 p-3 bg-muted/30 rounded-lg border border-border' : 'space-y-3'}>
          {/* File Type Select */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setFileType('randevu')}
              className={cn(
                'flex-1 px-2 py-1.5 rounded border transition-all',
                textSize,
                fileType === 'randevu'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border hover:border-primary/50'
              )}
            >
              Randevu
            </button>
            <button
              type="button"
              onClick={() => setFileType('boshqa')}
              className={cn(
                'flex-1 px-2 py-1.5 rounded border transition-all',
                textSize,
                fileType === 'boshqa'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border hover:border-primary/50'
              )}
            >
              Boshqa
            </button>
          </div>

          {/* Check Type Select */}
          {fileType === 'randevu' && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCheckType('phone')}
                className={cn(
                  'flex-1 px-2 py-1.5 rounded border transition-all',
                  textSize,
                  checkType === 'phone'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:border-primary/50'
                )}
              >
                Telefon
              </button>
              <button
                type="button"
                onClick={() => setCheckType('email')}
                className={cn(
                  'flex-1 px-2 py-1.5 rounded border transition-all',
                  textSize,
                  checkType === 'email'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:border-primary/50'
                )}
              >
                Email
              </button>
            </div>
          )}

          {/* File Input */}
          <div>
            <input
              type="file"
              accept=".pdf"
              onChange={handleFileChange}
              className="hidden"
              id={`randevu-pdf-${variant}`}
              disabled={uploading}
            />
            <label
              htmlFor={`randevu-pdf-${variant}`}
              className={cn(
                'flex flex-col items-center justify-center w-full border-2 border-dashed rounded-lg cursor-pointer transition-all',
                isCompact ? 'px-3 py-4' : 'px-4 py-6',
                uploading
                  ? 'opacity-50 cursor-not-allowed border-border'
                  : 'border-border hover:border-primary hover:bg-primary/5'
              )}
            >
              {file ? (
                <>
                  <FileText size={isCompact ? 24 : 32} className="text-primary mb-1" />
                  <p className={cn('font-medium text-foreground truncate max-w-full px-2', textSize)}>
                    {file.name}
                  </p>
                  <p className={cn('text-muted-foreground mt-0.5', isCompact ? 'text-[10px]' : 'text-xs')}>
                    {(file.size / 1024).toFixed(2)} KB
                  </p>
                </>
              ) : (
                <>
                  <Upload size={isCompact ? 24 : 32} className="text-muted-foreground mb-1" />
                  <p className={cn('font-medium text-foreground', textSize)}>
                    {isCompact ? 'PDF yuklash' : 'PDF fayl yuklash'}
                  </p>
                  <p className={cn('text-muted-foreground mt-0.5', isCompact ? 'text-[10px]' : 'text-xs')}>
                    {isCompact ? 'Bosing' : 'Faylni tanlash uchun bosing'}
                  </p>
                </>
              )}
            </label>
          </div>

          {/* Error */}
          {error && (
            <div className={cn('flex items-start gap-2 p-2 bg-destructive/10 border border-destructive/20 rounded', isCompact && 'p-2')}>
              <XCircle size={iconSize} className="text-destructive mt-0.5 flex-shrink-0" />
              <p className={cn('text-destructive', isCompact ? 'text-[10px]' : textSize)}>{error}</p>
            </div>
          )}

          {/* Upload Button */}
          {file && (
            <Button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              size={buttonSize}
              className={cn('w-full', textSize)}
            >
              {uploading ? (
                <>
                  <Loader2 size={iconSize} className="animate-spin mr-1" />
                  {fileType === 'randevu' ? 'Tekshirilmoqda...' : 'Yuklanmoqda...'}
                </>
              ) : (
                <>
                  <Upload size={iconSize} className="mr-1" />
                  {fileType === 'randevu' ? 'Tekshirish' : 'Yuklash'}
                </>
              )}
            </Button>
          )}
        </div>
      ) : (
        /* Result Display */
        <div className="space-y-2">
          {result.success ? (
            <>
              <div className={cn('flex items-start gap-2 p-2 bg-green-500/10 border border-green-500/20 rounded', isCompact && 'p-2')}>
                <CheckCircle2 size={iconSize} className="text-green-500 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className={cn('font-semibold text-green-700 dark:text-green-400', isCompact ? 'text-[10px]' : textSize)}>
                    Muvaffaqiyatli!
                  </p>
                  {result.randevuStatus && (
                    <div className={cn('mt-1 space-y-0.5 text-foreground', isCompact ? 'text-[10px]' : textSize)}>
                      {result.randevuStatus.status && (
                        <p><span className="font-medium">Holat:</span> {result.randevuStatus.status}</p>
                      )}
                      {result.randevuStatus.permitType && (
                        <p><span className="font-medium">Tur:</span> {result.randevuStatus.permitType}</p>
                      )}
                      {!isCompact && result.randevuStatus.dates && (
                        <p><span className="font-medium">Muddat:</span> {result.randevuStatus.dates}</p>
                      )}
                      {!isCompact && result.randevuStatus.pttBarcode && (
                        <p><span className="font-medium">PTT Barkod:</span> {result.randevuStatus.pttBarcode}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Extracted Data */}
              <div className={cn('p-2 bg-muted rounded border border-border', isCompact && 'p-2')}>
                <p className={cn('font-semibold text-foreground mb-1', isCompact ? 'text-[10px]' : textSize)}>
                  {isCompact ? 'Olingan ma\'lumotlar:' : 'PDF\'dan olingan ma\'lumotlar:'}
                </p>
                <div className={cn('space-y-0.5 text-muted-foreground', isCompact ? 'text-[10px]' : textSize)}>
                  <p><span className="font-medium">{isCompact ? 'Ro\'yxat:' : 'Ro\'yxat raqami:'}</span> {result.extractedData.registrationNumber}</p>
                  <p><span className="font-medium">{isCompact ? 'Hujjat:' : 'Hujjat raqami:'}</span> {result.extractedData.documentNumber}</p>
                  {result.extractedData.phone && (
                    <p><span className="font-medium">{isCompact ? 'Tel:' : 'Telefon:'}</span> {result.extractedData.phone}</p>
                  )}
                  {result.extractedData.email && (
                    <p><span className="font-medium">Email:</span> {result.extractedData.email}</p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className={cn('flex items-start gap-2 p-2 bg-destructive/10 border border-destructive/20 rounded', isCompact && 'p-2')}>
              <XCircle size={iconSize} className="text-destructive mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className={cn('font-semibold text-destructive', isCompact ? 'text-[10px]' : textSize)}>Xatolik</p>
                <p className={cn('text-destructive/80 mt-0.5', isCompact ? 'text-[10px]' : textSize)}>{result.error}</p>
                {result.attempts && (
                  <p className={cn('text-muted-foreground mt-0.5', isCompact ? 'text-[10px]' : textSize)}>
                    Urinishlar: {result.attempts}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
