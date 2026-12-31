'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Mic, MicOff, PhoneOff } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  dismissTelegramCall,
  endTelegramCall,
  getTelegramCall,
  isTelegramCallActive,
  subscribeToTelegramCall,
  toggleTelegramCallMute,
  type TelegramCallState,
} from '@/lib/client/telegram-call';
import { cn } from '@/lib/utils';

export function useTelegramCall(): TelegramCallState | null {
  return useSyncExternalStore(subscribeToTelegramCall, getTelegramCall, () => null);
}

const PHASES: Record<Exclude<TelegramCallState['phase'], 'talking' | 'ended'>, string> = {
  starting: 'Mikrofonga ruxsat bering',
  calling: 'Chaqirilmoqda…',
  ringing: 'Jiringlayapti…',
  connecting: 'Ulanmoqda…',
};

function TalkTimer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <span role="timer">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</span>;
}

function CallErrorDialog({ name, error }: { name: string; error: string }) {
  return (
    <AlertDialog open onOpenChange={dismissTelegramCall}>
      <AlertDialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl sm:rounded-2xl">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>Telegram</AlertDialogTitle>
          <AlertDialogDescription className="text-base text-foreground dark:text-foreground">
            Kechirasiz, <b className="font-semibold">{name}</b> bilan bog&apos;lanib bo&apos;lmadi. {error}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row justify-end">
          <AlertDialogAction>OK</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const CONTROL = 'size-9 shrink-0 rounded-full text-white [&_svg]:size-[18px]';

/** Qo'ng'iroq paneli har qaysi sahifada ko'rinib turadi va suhbatni to'smaydi: gaplashayotib yozish mumkin */
export function TelegramCallPanel() {
  const call = useTelegramCall();
  if (!call) return null;
  const { contact, phase, isMuted, isRecording, talkingSince, outcome, error } = call;
  if (error) return <CallErrorDialog name={contact.name} error={error} />;
  const muteLabel = isMuted ? 'Mikrofonni yoqish' : "Mikrofonni o'chirish";

  return (
    <section
      aria-label="Telegram qo'ng'irog'i"
      className="fixed top-1 left-1/2 z-50 flex min-h-12 w-[min(22rem,calc(100vw-1rem))] -translate-x-1/2 items-center gap-2.5 rounded-3xl bg-linear-to-r from-[#2f6ea8] to-[#2a5d92] py-1 pr-1.5 pl-1 text-white shadow-lg"
    >
      <Avatar className={cn('size-10', (phase === 'calling' || phase === 'ringing') && 'animate-pulse')}>
        <AvatarImage src={contact.avatarUrl} alt="" className="object-cover" referrerPolicy="no-referrer" />
        <AvatarFallback className="bg-white/20 text-white">{contact.name.substring(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm/5 font-medium">{contact.name}</p>
        <p className="flex items-center gap-1.5 text-xs/4 text-white/90" aria-live="polite">
          {isRecording && phase === 'talking' && (
            <span
              role="img"
              aria-label="Suhbat yozib olinmoqda"
              title="Suhbat yozib olinmoqda"
              className="size-2 shrink-0 animate-pulse rounded-full bg-red-400"
            />
          )}
          {phase === 'talking' ? <TalkTimer since={talkingSince!} /> : phase === 'ended' ? outcome : PHASES[phase]}
        </p>
      </div>
      {isTelegramCallActive(call) && (
        <>
          <Button
            type="button"
            size="icon"
            aria-label={muteLabel}
            title={muteLabel}
            aria-pressed={isMuted}
            className={cn(CONTROL, isMuted ? 'bg-white text-[#2a5d92] hover:bg-white/90' : 'bg-white/20 hover:bg-white/30')}
            onClick={toggleTelegramCallMute}
          >
            {isMuted ? <MicOff /> : <Mic />}
          </Button>
          <Button
            type="button"
            size="icon"
            aria-label="Qo'ng'iroqni tugatish"
            title="Qo'ng'iroqni tugatish"
            className={cn(CONTROL, 'bg-red-600 hover:bg-red-700')}
            onClick={endTelegramCall}
          >
            <PhoneOff />
          </Button>
        </>
      )}
    </section>
  );
}
