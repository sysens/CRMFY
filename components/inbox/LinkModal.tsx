'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContactPicker } from '@/components/ui/ContactPicker';
import { DealPicker } from '@/components/ui/DealPicker';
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
  const [contact, setContact] = useState<{ id: string; name: string | null } | null>(null);
  const [deal, setDeal] = useState<{ id: string; title: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setContact(null);
      setDeal(null);
    }
  }

  const handleSubmit = async () => {
    if (!contact && !deal) return;
    setLoading(true);
    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId: contact?.id, dealId: deal?.id }),
      });
      if (res.ok) {
        toast.success('Chat muvaffaqiyatli bog\'landi');
        onLinked();
        onClose();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "Chat bog'lanmadi. Birozdan keyin qayta urinib ko'ring.");
      }
    } catch (err) {
      console.warn('[LinkModal] Bog\'lashda xatolik:', err);
      toast.error("Chat bog'lanmadi. Internet aloqasini tekshirib, qayta urinib ko'ring.");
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
            <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Kontakt</Label>
            <ContactPicker
              value={contact}
              onChange={setContact}
              placeholder="Kontaktni ism yoki telefon bo'yicha qidiring"
              className="w-full"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bitim</Label>
            <DealPicker
              value={deal}
              onChange={setDeal}
              placeholder="Bitimni nomi bo'yicha qidiring"
              className="w-full"
            />
          </div>
          <Button onClick={handleSubmit} disabled={loading || (!contact && !deal)} className="w-full rounded-xl h-11">
            {loading ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
            Bog'lash
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
