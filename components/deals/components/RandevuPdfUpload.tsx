/**
 * Randevu PDF Upload Component
 * 
 * Deal modal uchun PDF yuklash va randevu tekshirish komponenti
 * Refactored: Kichik, qayta ishlatilishi mumkin komponentlarga bo'lingan
 */

'use client';

import { useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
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
} from './randevu';

interface RandevuPdfUploadProps {
  onSuccess?: (data: RandevuCheckResult) => void;
}

export function RandevuPdfUpload({ onSuccess }: RandevuPdfUploadProps) {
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

    try {
      // Get file as buffer
      const buffer = await file.arrayBuffer();
      const blob = new Blob([buffer], { type: file.type });
      
      const formData = new FormData();
      formData.append('file', blob, file.name);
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

      if (data.success && onSuccess) {
        onSuccess(mappedResult);
      }
    } catch (err) {
      console.error('[RandevuUpload] Xato:', err);
      throw err;
    }
  };

  const handleRegularUpload = async () => {
    if (!file) return;

    try {
      // Get file as buffer
      const buffer = await file.arrayBuffer();
      const blob = new Blob([buffer], { type: file.type });
      
      const formData = new FormData();
      formData.append('file', blob, file.name);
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
    } catch (err) {
      console.error('[RandevuUpload] Regular upload xato:', err);
      throw err;
    }
  };

  const handleReset = () => {
    setFile(null);
    setResult(null);
    setError('');
    setFileType('randevu');
    setCheckType('phone');
  };

  return (
    <div className="space-y-4 p-4 bg-muted/30 rounded-lg border border-border">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-foreground">Randevu fayli</h4>
        {result && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs"
          >
            Tozalash
          </Button>
        )}
      </div>

      {!result ? (
        <>
          {/* File Type Selector */}
          <FileTypeSelector
            value={fileType}
            onChange={setFileType}
            disabled={uploading}
          />

          {/* Check Type Selector (faqat randevu uchun) */}
          {fileType === 'randevu' && (
            <CheckTypeSelector
              value={checkType}
              onChange={setCheckType}
              disabled={uploading}
            />
          )}

          {/* File Upload Zone */}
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
              className="w-full"
            >
              {uploading ? (
                <>
                  <Loader2 size={16} className="animate-spin mr-2" />
                  {fileType === 'randevu' ? 'Tekshirilmoqda...' : 'Yuklanmoqda...'}
                </>
              ) : (
                <>
                  <Upload size={16} className="mr-2" />
                  {fileType === 'randevu' ? 'Tekshirish' : 'Yuklash'}
                </>
              )}
            </Button>
          )}
        </>
      ) : (
        /* Result Display */
        result.success ? (
          <SuccessResult result={result} />
        ) : (
          <FailureResult result={result} />
        )
      )}
    </div>
  );
}
