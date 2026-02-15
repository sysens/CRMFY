'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from './ui/button';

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
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold">{int.provider} integratsiyasi uzildi</span>
              <span className="text-sm opacity-90">
                {int.name} akkaunti uzilgan. Integratsiyalar bo'limidan qayta ulang.
              </span>
              <Button
                onClick={() => { window.location.href = '/settings'; }}
                className="mt-0.5 w-fit rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90"
              >
                Sozlamalarga o'tish
              </Button>
            </div>,
            { duration: 10000 }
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
