'use client';

import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

interface FailedIntegration {
  id: string;
  name: string;
  provider: string;
  status: string;
}

export function IntegrationStatusAlerts() {
  const [shownIds, setShownIds] = useState<Set<string>>(new Set());
  const router = useRouter();
  const initialFetchDone = useRef(false);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/integrations/all-status');
      if (!res.ok) return;
      
      const data = await res.json();
      const failed: FailedIntegration[] = data.failed || [];
      
      failed.forEach((int) => {
        if (!shownIds.has(int.id)) {
          toast.error(`${int.provider} ulanishi uzildi`, {
            description: `${int.name} akkauntingiz bilan aloqa uzildi. Xabarlar sinxronlanmasligi mumkin.`,
            duration: 10000,
            action: {
              label: 'Sozlamalar',
              onClick: () => router.push('/settings'),
            },
          });
          setShownIds((prev) => new Set(prev).add(int.id));
        }
      });
    } catch (error) {
      console.error('Failed to fetch integration status:', error);
    }
  };

  useEffect(() => {
    if (!initialFetchDone.current) {
      initialFetchDone.current = true;
      fetchStatus();
    }
    const interval = setInterval(fetchStatus, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  return null;
}
