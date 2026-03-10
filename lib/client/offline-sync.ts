'use client';

/**
 * Simple offline sync utility using LocalStorage.
 * Tracks pending updates when the browser is offline and syncs them when online.
 */

import { logger } from '@/lib/utils/logger';

interface PendingUpdate {
  id: string;
  url: string;
  method: string;
  body: unknown;
  timestamp: number;
}

const STORAGE_KEY = 'crm_pending_updates';

export function getPendingUpdates(): PendingUpdate[] {
  if (typeof window === 'undefined') return [];
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored ? JSON.parse(stored) : [];
}

export function addPendingUpdate(url: string, method: string, body: unknown) {
  const updates = getPendingUpdates();
  const newUpdate: PendingUpdate = {
    id: Math.random().toString(36).substr(2, 9),
    url,
    method,
    body,
    timestamp: Date.now(),
  };
  updates.push(newUpdate);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updates));
}

export async function syncPendingUpdates() {
  if (typeof window === 'undefined' || !navigator.onLine) return;

  const updates = getPendingUpdates();
  if (updates.length === 0) return;

  logger.info(`Syncing ${updates.length} pending updates...`);

  const remainingUpdates: PendingUpdate[] = [];

  for (const update of updates) {
    try {
      const response = await fetch(update.url, {
        method: update.method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(update.body),
      });

      if (!response.ok) {
        throw new Error(`Failed to sync update: ${response.statusText}`);
      }
    } catch (error) {
      logger.error('Error syncing update', error);
      remainingUpdates.push(update);
    }
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(remainingUpdates));
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', syncPendingUpdates);
}
