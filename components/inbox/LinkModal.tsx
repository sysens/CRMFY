'use client';

import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';

interface LinkModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  onLinked: () => void;
}

export function LinkModal({ open, onClose, conversationId, onLinked }: LinkModalProps) {
  const [contactId, setContactId] = useState('');
  const [dealId, setDealId] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setContactId('');
      setDealId('');
    }
  }, [open]);

  const handleSubmit = async () => {
    if (!contactId && !dealId) return;
    setLoading(true);
    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId: contactId || undefined, dealId: dealId || undefined }),
      });
      if (res.ok) {
        toast.success('Chat muvaffaqiyatli bog\'landi');
        onLinked();
        onClose();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Bog\'lashda xatolik yuz berdi');
      }
    } catch (err) {
      console.warn('[LinkModal] Bog\'lashda xatolik:', err);
      toast.error('Bog\'lashda xatolik yuz berdi');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>Chatni bog'lash</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Kontakt ID</Label>
            <Input 
              value={contactId} 
              onChange={(e) => setContactId(e.target.value)} 
              placeholder="Kontakt UUID sini kiriting"
              className="rounded-xl border-muted"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bitim ID</Label>
            <Input 
              value={dealId} 
              onChange={(e) => setDealId(e.target.value)} 
              placeholder="Bitim UUID sini kiriting"
              className="rounded-xl border-muted"
            />
          </div>
          <Button onClick={handleSubmit} disabled={loading || (!contactId && !dealId)} className="w-full rounded-xl h-11">
            {loading ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
            Bog'lash
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
