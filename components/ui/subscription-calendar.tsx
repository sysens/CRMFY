'use client';

import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Download,
  X,
  Loader2,
  Check,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TbCube } from 'react-icons/tb';

/* ---------- Types ---------- */
export interface SubscriptionDay {
  date: number;
  isMuted?: boolean;
  isLogo?: React.ReactNode[];
  indicators?: React.ReactNode[];
  tooltip?: string;
}

export interface SubscriptionCalendarProps {
  month: string;
  year: number;
  days: SubscriptionDay[];
  monthlyTotal: number;
  subscriptionsCount: number;
  newCount: number;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  onToday?: () => void;
  /** Joriy oyning tanlangan kuni */
  selectedDay?: number | null;
  onSelectDay?: (day: number) => void;
  showActions?: boolean;
}

/* ---------- Motion ---------- */
const spring = {
  type: 'spring',
  stiffness: 420,
  damping: 28,
  mass: 0.6,
} as const;

/* ---------- Main Component ---------- */
export const SubscriptionCalendar: React.FC<SubscriptionCalendarProps> = ({
  month,
  year,
  days,
  monthlyTotal,
  subscriptionsCount,
  newCount,
  onPrevMonth,
  onNextMonth,
  onToday,
  selectedDay = null,
  onSelectDay,
  showActions = true,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const handleDownload = () => {
    setIsDownloading(true);
    setTimeout(() => setIsDownloading(false), 2000);
  };

  return (
    <motion.div
      initial={{ scale: 0.96, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={spring}
      className="relative w-full rounded-[26px] border border-zinc-200 bg-neutral-50/60 p-5 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 transition-all duration-500 dark:border-white/10 dark:bg-neutral-950/60"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-hidden sm:gap-3">
          <h2 className="truncate text-[12px] font-medium text-zinc-800 sm:text-[13px] dark:text-neutral-200">
            {month}, {year}
          </h2>
          <button
            type="button"
            onClick={onToday}
            className="rounded-full border border-zinc-200 bg-transparent px-3 py-0.5 text-[10px] whitespace-nowrap text-zinc-500 transition-colors hover:border-zinc-300 hover:text-zinc-900 dark:border-white/20 dark:text-neutral-400 dark:hover:text-white"
          >
            Bugun
          </button>
          <div className="ml-1 flex items-center gap-1 sm:gap-2">
            <button
              title="Oldingi oy"
              onClick={onPrevMonth}
              className="shrink-0 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-neutral-500 dark:hover:bg-neutral-50/5 dark:hover:text-white"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              title="Keyingi oy"
              onClick={onNextMonth}
              className="shrink-0 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-neutral-500 dark:hover:bg-neutral-50/5 dark:hover:text-white"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        {showActions ? (
          <button
            title="Vazifa qo'shish"
            onClick={() => setIsAdding(true)}
            className="flex h-7 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-[0_0_15px] shadow-primary/20 transition-transform hover:scale-105 active:scale-95 sm:h-7 sm:w-11 dark:text-black"
          >
            <Plus size={16} />
          </button>
        ) : null}
      </div>

      <div className="">
        <AnimatePresence>
          {isAdding && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 10 }}
              className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[25px] bg-neutral-50/95 p-4 backdrop-blur-md sm:p-6 dark:bg-neutral-950/95"
            >
              <button
                onClick={() => setIsAdding(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <X size={20} />
              </button>
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Plus size={24} />
              </div>
              <h3 className="mb-1 text-sm font-bold text-zinc-900 dark:text-white">
                Tezkor vazifa
              </h3>
              <p className="mb-6 text-center text-[10px] text-zinc-500 dark:text-zinc-400">
                Vazifalar sahifasiga qo'shiladigan yangi ishni kiriting.
              </p>
              <div className="flex w-full flex-col gap-2">
                <input
                  type="text"
                  placeholder="Vazifa nomi"
                  className="w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-[11px] outline-none focus:border-primary dark:border-neutral-800 dark:focus:border-primary"
                />
                <div className="xs:flex-row flex flex-col gap-2">
                  <input
                    type="text"
                    placeholder="Mas'ul"
                    className="flex-1 rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-[11px] outline-none focus:border-primary dark:border-neutral-800 dark:focus:border-primary"
                  />
                  <input
                    type="text"
                    placeholder="Sana"
                    className="xs:w-20 w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-[11px] outline-none focus:border-primary dark:border-neutral-800 dark:focus:border-primary"
                  />
                </div>
                <button
                  onClick={() => setIsAdding(false)}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2 text-[11px] font-bold text-white transition-opacity hover:opacity-90"
                >
                  <Check size={14} /> Vazifa qo'shish
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isSearching && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 10 }}
              className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[25px] bg-neutral-50/95 p-4 backdrop-blur-md sm:p-6 dark:bg-neutral-950/95"
            >
              <button
                onClick={() => setIsSearching(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <X size={20} />
              </button>
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-800/30">
                <Search size={24} />
              </div>
              <h3 className="mb-1 text-sm font-bold text-zinc-900 dark:text-white">
                Vazifalarni qidirish
              </h3>
              <div className="mt-4 w-full">
                <input
                  autoFocus
                  type="text"
                  placeholder="Qidirish..."
                  className="w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-[11px] outline-none focus:border-primary dark:border-neutral-800 dark:focus:border-primary"
                />
              </div>
              <div className="mt-4 flex max-h-32 w-full flex-col gap-2 overflow-y-auto">
                <p className="text-center text-[10px] text-zinc-400">
                  Natijalarni ko'rish uchun yozishni boshlang
                </p>
              </div>
            </motion.div>
          )}

          {isSummaryOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 10 }}
              className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[25px] bg-neutral-50/95 p-4 backdrop-blur-md sm:p-6 dark:bg-neutral-950/95"
            >
              <button
                onClick={() => setIsSummaryOpen(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <X size={20} />
              </button>
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-purple-100 text-purple-500 dark:bg-purple-900/30">
                <TbCube size={24} />
              </div>
              <h3 className="mb-1 text-sm font-bold text-zinc-900 dark:text-white">
                Oylik vazifalar
              </h3>
              <div className="mt-4 grid w-full grid-cols-2 gap-3">
                <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900/50">
                  <div className="text-[9px] text-zinc-500">Jami</div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-white">
                    {subscriptionsCount}
                  </div>
                </div>
                <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900/50">
                  <div className="text-[9px] text-zinc-500">Yangi</div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-white">
                    {newCount}
                  </div>
                </div>
                <div className="col-span-2 rounded-lg bg-primary/8 p-3">
                  <div className="text-[9px] text-primary-strong">Oy bo'yicha</div>
                  <div className="text-sm font-bold text-primary-strong">
                    {monthlyTotal.toLocaleString()} ta
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div>
          <div className="mb-3 grid grid-cols-7 gap-2 text-[8px] font-semibold tracking-wider text-zinc-500 sm:text-[9px] dark:text-neutral-300">
            {['DUSH', 'SESH', 'CHOR', 'PAY', 'JUM', 'SHAN', 'YAK'].map((d) => (
              <div
                key={d}
                className="rounded-full border-zinc-100 bg-zinc-50/70 py-1.5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-800/45"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {days.map((day, idx) => {
              const uniqueId = `day-${day.date}-${idx}`;
              const isActive = !day.isMuted && day.date === selectedDay;

              return (
                <motion.button
                  key={uniqueId}
                  layout
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  disabled={day.isMuted}
                  aria-pressed={isActive}
                  onClick={() => onSelectDay?.(day.date)}
                  transition={spring}
                  title={day.tooltip}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-xl border text-[10px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-md transition-colors sm:h-12 sm:text-[11px] ${
                    day.isMuted
                      ? 'border-zinc-100 bg-zinc-50/35 text-zinc-300 dark:border-neutral-900 dark:bg-neutral-950/55 dark:text-neutral-600'
                      : 'border-zinc-100 bg-zinc-50/60 text-zinc-700 hover:border-zinc-300 dark:border-neutral-800 dark:bg-neutral-800/45 dark:text-neutral-300 dark:hover:border-neutral-700'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeGlow"
                      className="absolute inset-0 z-0 rounded-xl border-[1.5px] border-primary-strong bg-primary/8 dark:border-primary dark:bg-primary/15"
                      transition={spring}
                    />
                  )}

                  <div className="relative z-10 flex flex-col items-center justify-start gap-0.5 sm:gap-1">
                    <span>{day.date}</span>
                    <span className="scale-75 sm:scale-100">{day.isLogo}</span>
                  </div>

                  {day.indicators && (
                    // Nuqtalar katak chetida: ichkarida bo'lsa, tor katakda kun raqamini yopib qo'yadi
                    <div className="absolute -top-0.5 right-1.5 z-10 flex gap-0.5">
                      {day.indicators}
                    </div>
                  )}
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Footer Info*/}
      <div className="mt-5 flex items-center justify-between gap-2 text-[8px] font-semibold tracking-widest text-zinc-400 sm:text-[9px] dark:text-neutral-600">
        <div className="flex items-center gap-2 sm:gap-4">
          <span className="flex cursor-default items-center gap-1.5 transition-colors hover:text-[#fa6a2e]">
            <span className="h-1 w-1 rounded-full bg-[#fa6a2e] sm:h-1.5 sm:w-1.5" />
            OCHIQ
          </span>
          <span className="flex cursor-default items-center gap-1.5 transition-colors hover:text-emerald-500">
            <span className="h-1 w-1 rounded-full bg-emerald-400 sm:h-1.5 sm:w-1.5" />
            BAJARILGAN
          </span>
        </div>

        <span className="whitespace-nowrap text-zinc-500 dark:text-neutral-500">
          <span className="text-zinc-900 dark:text-neutral-300">
            {subscriptionsCount}
          </span>{' '}
          VAZIFA /{' '}
          <span className="text-zinc-900 dark:text-neutral-300">{newCount}</span>{' '}
          YANGI
        </span>
      </div>

      {/* Bottom Bar*/}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-100 pt-4 dark:border-neutral-900">
        {showActions ? (
          <div className="flex gap-3 text-zinc-400 sm:gap-4 dark:text-neutral-600">
            <Search
              size={16}
              onClick={() => setIsSearching(true)}
              className="shrink-0 cursor-pointer transition-colors hover:text-zinc-900 dark:hover:text-white"
            />
            <button
              onClick={handleDownload}
              disabled={isDownloading}
              className="relative flex items-center justify-center transition-colors hover:text-zinc-900 dark:hover:text-white"
            >
              {isDownloading ? (
                <Loader2 size={16} className="animate-spin text-primary" />
              ) : (
                <Download size={16} className="shrink-0 cursor-pointer" />
              )}
            </button>
            <TbCube
              size={16}
              onClick={() => setIsSummaryOpen(true)}
              className="shrink-0 cursor-pointer transition-colors hover:text-zinc-900 dark:hover:text-white"
            />
          </div>
        ) : (
          <span className="text-[9px] font-semibold tracking-widest text-zinc-400 dark:text-neutral-600">
            VAZIFALAR
          </span>
        )}

        <div className="truncate text-[9px] font-medium text-zinc-500 sm:text-[10px] dark:text-neutral-500">
          OYLIK JAMI:{' '}
          <span className="ml-1 text-[11px] font-bold text-zinc-900 sm:text-[12px] dark:text-white">
            {monthlyTotal.toLocaleString()} ta
          </span>
        </div>
      </div>
    </motion.div>
  );
};
