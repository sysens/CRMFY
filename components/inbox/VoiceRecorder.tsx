'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, SendHorizontal, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createVoiceFile, findRecorderType } from '@/lib/client/voice-file';
import { cn } from '@/lib/utils';
import { CHAT_ICON_BUTTON } from './shared';

const TICK_MS = 60;
const VISIBLE_BARS = 90;
/** Tasodifiy bosilgan tugma mijozga bo'sh yozuv yubormasin */
const MIN_LENGTH_MS = 700;
/** Bundan uzuni fayl yuklash chegarasiga (10 MB) sig'may qolishi mumkin */
const MAX_LENGTH_MS = 30 * 60 * 1000;

/** Yozish vaqti Telegram'dagidek, soniyaning yuzdan biri bilan: "0:02,96" */
function formatRecordingTime(ms: number): string {
  const hundredths = Math.floor(ms / 10);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${Math.floor(hundredths / 6000)}:${pad(Math.floor(hundredths / 100) % 60)},${pad(hundredths % 100)}`;
}

function describeMicrophoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') return 'Mikrofonga ruxsat berilmagan. Brauzer sozlamasidan ruxsat bering';
  if (name === 'NotFoundError') return 'Mikrofon topilmadi';
  return "Bu brauzerda ovoz yozib bo'lmaydi";
}

interface VoiceRecorderProps {
  onClose: () => void;
  onRecorded: (file: File) => void;
}

/** Ochilishi bilan yozishni boshlaydi; yopilganda mikrofonni o'chiradi */
export function VoiceRecorder({ onClose, onRecorded }: VoiceRecorderProps) {
  const [length, setLength] = useState(0);
  const [bars, setBars] = useState<number[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const levelsRef = useRef<number[]>([]);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let isClosed = false;
    const cleanups: (() => void)[] = [];

    const start = async () => {
      const mimeType = findRecorderType();
      if (!navigator.mediaDevices) throw new Error('Recording is not supported');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      cleanups.push(() => stream.getTracks().forEach((track) => track.stop()));
      if (isClosed) return cleanups.forEach((cleanup) => cleanup());

      const context = new AudioContext();
      cleanups.push(() => void context.close());
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
      recorderRef.current = recorder;
      levelsRef.current = [];
      recorder.start();

      let lastTick = performance.now();
      let recorded = 0;
      const timer = window.setInterval(() => {
        const now = performance.now();
        const passed = now - lastTick;
        lastTick = now;
        if (recorder.state !== 'recording') return;
        recorded += passed;
        analyser.getByteTimeDomainData(samples);
        levelsRef.current.push(samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample - 128)), 0) / 128);
        setBars(levelsRef.current.slice(-VISIBLE_BARS));
        setLength(recorded);
        if (recorded >= MAX_LENGTH_MS) {
          recorder.pause();
          setIsPaused(true);
          toast.info("Ovozli xabar ko'pi bilan 30 daqiqa bo'ladi");
        }
      }, TICK_MS);
      cleanups.push(() => window.clearInterval(timer));
    };

    start().catch((error) => {
      if (isClosed) return;
      toast.error(describeMicrophoneError(error));
      onCloseRef.current();
    });
    return () => {
      isClosed = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, []);

  const togglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === 'paused') {
      if (length >= MAX_LENGTH_MS) return;
      recorder.resume();
    } else recorder.pause();
    setIsPaused(recorder.state === 'paused');
  };

  const finish = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    if (length < MIN_LENGTH_MS) {
      toast.error('Ovozli xabar juda qisqa');
      onClose();
      return;
    }
    recorder.ondataavailable = async ({ data }) => {
      try {
        onRecorded(createVoiceFile(new Uint8Array(await data.arrayBuffer()), levelsRef.current));
      } catch {
        toast.error("Ovozli xabarni tayyorlab bo'lmadi. Qayta yozib ko'ring");
      }
      onClose();
    };
    recorder.stop();
  };

  return (
    <div className="flex items-center gap-1 p-1" role="group" aria-label="Ovozli xabar yozish">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(CHAT_ICON_BUTTON, 'text-red-600 hover:text-red-600 dark:text-red-400')}
        aria-label="Yozuvni o'chirish"
        title="Yozuvni o'chirish"
        onClick={onClose}
      >
        <Trash2 />
      </Button>
      <span className={cn('ml-1 size-2.5 shrink-0 rounded-full bg-red-600 dark:bg-red-400', !isPaused && 'animate-pulse')} aria-hidden />
      <div className="flex h-6 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden px-2" aria-hidden>
        {bars.map((level, index) => (
          <span key={index} className="w-0.5 shrink-0 rounded-full bg-(--chat-accent)" style={{ height: 3 + level * 21 }} />
        ))}
      </div>
      <span className="w-16 shrink-0 text-right text-base tabular-nums" role="timer">
        {formatRecordingTime(length)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={CHAT_ICON_BUTTON}
        aria-label={isPaused ? 'Yozishni davom ettirish' : "Yozishni to'xtatib turish"}
        title={isPaused ? 'Davom ettirish' : "To'xtatib turish"}
        onClick={togglePause}
      >
        {isPaused ? <Mic /> : <Pause fill="currentColor" />}
      </Button>
      <Button
        type="button"
        size="icon"
        aria-label="Ovozli xabarni yuborish"
        className="ml-1 size-10 shrink-0 rounded-full bg-(--chat-accent) text-white hover:bg-(--chat-accent)/90 [&_svg]:size-5"
        onClick={finish}
      >
        <SendHorizontal fill="currentColor" />
      </Button>
    </div>
  );
}
