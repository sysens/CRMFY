'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, XCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

interface FailedIntegration {
  id: string;
  name: string;
  provider: string;
  status: string;
}

export function IntegrationStatusAlerts() {
  const [failedIntegrations, setFailedIntegrations] = useState<FailedIntegration[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/integrations/all-status');
      if (!res.ok) return;
      
      const data = await res.json();
      setFailedIntegrations(data.failed || []);
    } catch (error) {
      console.error('Failed to fetch integration status:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    // Poll every 5 minutes
    const interval = setInterval(fetchStatus, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  if (loading || failedIntegrations.length === 0) return null;

  return (
    <div className="space-y-3 mb-6">
      {failedIntegrations.map((int) => (
        <Alert key={int.id} variant="destructive" className="bg-red-50 border-red-200 text-red-800">
          <XCircle className="h-4 w-4" />
          <AlertTitle className="font-bold uppercase text-xs">Integration Error: {int.provider}</AlertTitle>
          <AlertDescription className="flex items-center justify-between mt-1">
            <span>
              Your <strong>{int.name}</strong> account is {int.status}. Messages may not be syncing.
            </span>
            <Link href="/settings">
              <Button size="sm" variant="outline" className="h-7 text-xs bg-white hover:bg-red-100 border-red-300 text-red-800">
                Reconnect
              </Button>
            </Link>
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
