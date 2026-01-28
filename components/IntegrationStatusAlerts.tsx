'use client';

import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import Link from 'next/link';

interface FailedIntegration {
  id: string;
  name: string;
  provider: string;
  status: string;
}

export function IntegrationStatusAlerts() {
  const [failedIntegrations, setFailedIntegrations] = useState<FailedIntegration[]>([]);
  const shownToastsRef = useRef<Set<string>>(new Set());

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/integrations/all-status');
      if (!res.ok) return;
      
      const data = await res.json();
      const failed = data.failed || [];
      setFailedIntegrations(failed);
      
      failed.forEach((int: FailedIntegration) => {
        if (!shownToastsRef.current.has(int.id)) {
          shownToastsRef.current.add(int.id);
          toast.error(
            `${int.provider} integratsiyasi uzildi`,
            {
              description: `${int.name} akkauntingiz uzilgan. Xabarlar sinxronlanmasligi mumkin. Qayta ulash uchun Sozlamalar > Integratsiyalar bo'limiga o'ting.`,
              duration: 10000,
              action: {
                label: "Sozlamalarga o'tish",
                onClick: () => {
                  window.location.href = '/settings';
                },
              },
            }
          );
        }
      });
      
      const currentIds = new Set(failed.map((f: FailedIntegration) => f.id));
      shownToastsRef.current.forEach((id) => {
        if (!currentIds.has(id)) {
          shownToastsRef.current.delete(id);
        }
      });
    } catch (error) {
      console.error('Failed to fetch integration status:', error);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  return null;
}
