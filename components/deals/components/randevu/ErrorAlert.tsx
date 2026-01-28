/**
 * Error Alert Component
 */

'use client';

import { XCircle } from 'lucide-react';

interface ErrorAlertProps {
  message: string;
}

export function ErrorAlert({ message }: ErrorAlertProps) {
  if (!message) return null;

  return (
    <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
      <XCircle size={16} className="text-destructive mt-0.5 flex-shrink-0" />
      <p className="text-xs text-destructive">{message}</p>
    </div>
  );
}
