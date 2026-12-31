'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search, 
  LogOut,
  Loader2,
  Users,
  Briefcase,
  CheckCircle2,
  Zap
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ThemeToggle } from '@/components/theme-toggle';
import { SidebarTrigger } from '@/components/animate-ui/components/radix/sidebar';
import { motion, AnimatePresence } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';
import { cn } from '@/lib/utils';
import { getSafeNotificationLink, useRealtime } from '@/components/realtime-provider';
import { clearCsrfToken } from '@/lib/client/api';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { moveSearchFocus } from '@/lib/client/search-result-keys';
import { toast } from 'sonner';
import { formatCurrencyValue } from '@/lib/currency';
import { formatUzDate } from '@/lib/shared/uz-date';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { PresenceToggle } from '@/components/layout/PresenceToggle';
import { MorphingDiscoveryBar } from '@/components/ui/morphing-discovery-bar';
import { NotificationPopover } from '@/components/layout/NotificationPopover';
import { useInboxUnread } from '@/components/layout/Sidebar';
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';

interface SearchContact {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
}

interface SearchLead {
  id: string;
  title: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
}

interface SearchDeal {
  id: string;
  title: string;
  valueCents: number;
  currency: string;
}

interface SearchTask {
  id: string;
  title: string;
  isDone: boolean;
  dueAt?: string;
}

interface SearchResults {
  leads: SearchLead[];
  contacts: SearchContact[];
  deals: SearchDeal[];
  tasks: SearchTask[];
}

interface HeaderProps {
  title: string;
  userName?: string;
}

export const Header = ({ title, userName }: HeaderProps) => {
  const router = useRouter();
  const { notifications, unreadCount, loadOlderNotifications, markAllAsRead, markAsRead } = useRealtime();
  const inboxUnread = useInboxUnread().data?.totalUnread ?? 0;
  const [searchQuery, setSearchQuery] = useState('');
  const [showDiscoverySearch, setShowDiscoverySearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);

  useHotkeys('/', (e) => {
    e.preventDefault();
    setShowDiscoverySearch(true);
    // useKey: kutubxona aks holda "/" ni event.code ("Slash") bilan solishtiradi va hech qachon topmaydi
  }, { useKey: true });

  useHotkeys('esc', () => {
    setShowSearchResults(false);
    setShowDiscoverySearch(false);
    setSearchQuery('');
    searchInputRef.current?.blur();
  }, { enableOnFormTags: true });

  useEffect(() => {
    if (!showDiscoverySearch) return;

    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [showDiscoverySearch]);

  const performSearch = useCallback(async (query: string) => {
    if (!query || query.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults(null);
      setSearchFailed(false);
      setIsSearching(false);
      return;
    }

    searchAbortRef.current?.abort();
    const requestId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsSearching(true);
    setSearchFailed(false);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`search ${res.status}`);
      const data = await res.json();
      if (requestId === searchRequestIdRef.current) {
        setSearchResults(data.results);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      console.error('Search failed:', err);
      if (requestId === searchRequestIdRef.current) {
        // Oldingi so'rov natijalari yangi matn ostida qolmasin
        setSearchResults(null);
        setSearchFailed(true);
      }
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setIsSearching(false);
      }
    }
  }, []);

  useEffect(() => {
    // Bo'sh matn ham shu yerdan o'tadi: ketayotgan so'rov bekor qilinmasa, javobi keyingi qidiruv ostida chiqib qoladi
    const timer = setTimeout(() => void performSearch(searchQuery), 300);

    return () => clearTimeout(timer);
  }, [searchQuery, performSearch]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setShowSearchResults(false);
        setShowDiscoverySearch(false);
        setSearchQuery('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);

    try {
      const res = await fetchWithCsrf('/api/auth/logout', {
        method: 'POST',
        cache: 'no-store',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(typeof data.error === 'string' ? data.error : 'Chiqishda xatolik yuz berdi');
      }

      clearCsrfToken();
      window.location.replace('/login');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chiqishda xatolik yuz berdi';
      toast.error(message);
      setIsLoggingOut(false);
    }
  };

  const handleResultClick = (type: 'lead' | 'contact' | 'deal' | 'task', id: string) => {
    setShowSearchResults(false);
    // Yopilmasa keyingi "/" holatni o'zgartirmaydi va maydonga fokus tushmaydi
    setShowDiscoverySearch(false);
    setSearchQuery('');

    if (type === 'contact') router.push(`/contacts/${id}`);
    else if (type === 'lead') router.push(`/leads?id=${id}`);
    else if (type === 'deal') router.push(`/deals?id=${id}`);
    else if (type === 'task') router.push(`/tasks?id=${id}`);
  };

  const notificationControl = (
    <NotificationPopover
      notifications={notifications}
      unreadCount={unreadCount}
      onLoadOlder={loadOlderNotifications}
      onMarkAllAsRead={markAllAsRead}
      onNotificationClick={(notification) => {
        markAsRead(notification)
        // Faqat ilova ichidagi yo'llar; havolasiz bildirishnoma shunchaki o'qilgan bo'ladi
        const link = getSafeNotificationLink(notification.link)
        if (link) {
          router.push(link)
        } else if (notification.taskId) {
          router.push(`/tasks?id=${encodeURIComponent(notification.taskId)}`)
        }
      }}
    />
  )

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-neutral-50 dark:bg-neutral-900/55 shadow-sm backdrop-blur-[28px] backdrop-saturate-200 supports-[backdrop-filter]:bg-neutral-50 dark:bg-neutral-900/45 dark:bg-neutral-900/55">
      <div className="flex h-14 items-center justify-between gap-2 px-3 sm:gap-4 lg:px-4">
        <div className="flex min-w-0 items-center gap-3">
        <div className="relative">
          <SidebarTrigger className="size-9 rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-950/70 text-neutral-500 dark:text-neutral-400 shadow-sm backdrop-blur-xl hover:bg-neutral-200 dark:hover:bg-neutral-800/80 [&_svg]:size-4" />
          {/* Telefonda menyu yopiq turadi: o'qilmagan xabarlar soni menyu tugmasida ko'rinadi */}
          {inboxUnread > 0 ? (
            <span className="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground md:hidden">
              {inboxUnread > 99 ? '99+' : inboxUnread}
              <span className="sr-only"> ta o'qilmagan xabar</span>
            </span>
          ) : null}
        </div>
        <Separator orientation="vertical" className="hidden h-4 sm:block" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">{title}</p>
        </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
          <div
            className="relative hidden md:block"
            ref={searchContainerRef}
            onKeyDown={(e) => {
              if (!isSearching) moveSearchFocus(e)
            }}
          >
          <MorphingDiscoveryBar
            categories={[]}
            className="w-auto"
            onSearchOpenChange={(open) => {
              setShowDiscoverySearch(open)
              if (open) {
                setShowSearchResults(true)
                return
              }
              setShowSearchResults(false)
              setSearchQuery('')
            }}
            onSearchValueChange={(value) => {
              setSearchQuery(value)
              setShowSearchResults(true)
            }}
            searchInputRef={(node) => {
              searchInputRef.current = node
            }}
            searchOpen={showDiscoverySearch}
            searchPlaceholder="Qidirish uchun / ni bosing"
            searchValue={searchQuery}
            showCloseButton={false}
          />
          {isSearching && showDiscoverySearch ? (
            <Loader2 className="absolute left-11 top-1/2 -translate-y-1/2 animate-spin text-neutral-500 dark:text-neutral-400" size={14} />
          ) : null}
  
          <AnimatePresence>
            {showSearchResults && (searchQuery.length >= 2) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute right-0 top-full z-50 mt-2 flex max-h-[70vh] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border/70 bg-popover shadow-xl"
              >
                {/* block!: Radix ichki qutisi matn bo'yicha kengayadi va uzun nom "…" siz kesiladi */}
                <ScrollArea className="max-h-[62vh] [&>[data-radix-scroll-area-viewport]>div]:block!">
                  <div className="p-1.5">
                  {!searchResults && isSearching && (
                    <div className="p-6 text-center text-neutral-500 dark:text-neutral-400">
                      <Loader2 className="animate-spin mx-auto mb-2" size={24} />
                      <p className="text-sm font-medium">Qidirilmoqda...</p>
                    </div>
                  )}

                  {searchFailed && !isSearching && (
                    <p role="alert" className="p-6 text-center text-sm font-medium text-destructive">
                      Qidiruvda xatolik, qayta urinib ko'ring
                    </p>
                  )}
  
                  {searchResults && (
                    <div className="space-y-4">
                      {/* Leads */}
                      {searchResults.leads.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                            <Zap size={12} />
                            Lidlar
                          </div>
                          {searchResults.leads.map((lead) => (
                            <button
                              key={lead.id}
                              data-search-result
                              onClick={() => handleResultClick('lead', lead.id)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left outline-none transition-colors hover:bg-neutral-200 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800"
                            >
                              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                                <Zap size={14} />
                              </div>
                              <p className="min-w-0 flex-1 truncate text-sm font-medium">
                                {lead.title || lead.name || lead.phone || lead.email || 'Nomsiz'}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Contacts */}
                      {searchResults.contacts.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                            <Users size={12} />
                            Mijozlar
                          </div>
                          {searchResults.contacts.map((contact) => {
                            const [title, subtitle] = [contact.name, contact.phone, contact.email].filter((value) => !!value);
                            return (
                              <button
                                key={contact.id}
                                data-search-result
                                onClick={() => handleResultClick('contact', contact.id)}
                                className="group flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left outline-none transition-colors hover:bg-neutral-200 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800"
                              >
                                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                                  {contact.name?.charAt(0).toUpperCase() || '?'}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="truncate text-sm font-medium">{title || 'Nomsiz mijoz'}</p>
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{subtitle}</p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
  
                      {/* Deals */}
                      {searchResults.deals.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                            <Briefcase size={12} />
                            Bitimlar
                          </div>
                          {searchResults.deals.map((deal) => (
                            <button
                              key={deal.id}
                              data-search-result
                              onClick={() => handleResultClick('deal', deal.id)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left outline-none transition-colors hover:bg-neutral-200 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800"
                            >
                              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-green-500/10 text-[11px] font-bold text-green-600">
                                $
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium">{deal.title}</p>
                                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                  {formatCurrencyValue(deal.valueCents / 100, deal.currency, {
                                    locale: 'uz-UZ',
                                  })}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
  
                      {/* Tasks */}
                      {searchResults.tasks.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                            <CheckCircle2 size={12} />
                            Vazifalar
                          </div>
                          {searchResults.tasks.map((task) => (
                            <button
                              key={task.id}
                              data-search-result
                              onClick={() => handleResultClick('task', task.id)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left outline-none transition-colors hover:bg-neutral-200 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800"
                            >
                              <div className={cn(
                                "flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-bold",
                                task.isDone ? "bg-green-500/10 text-green-600" : "bg-primary/10 text-primary"
                              )}>
                                {task.isDone ? <CheckCircle2 size={16} /> : <div className="w-2 h-2 rounded-full bg-current" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium">{task.title}</p>
                                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                  {task.dueAt ? formatUzDate(task.dueAt, { year: true }) : 'Muddati yo\'q'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
  
                      {searchResults.leads.length === 0 && searchResults.contacts.length === 0 && searchResults.deals.length === 0 && searchResults.tasks.length === 0 && !isSearching && (
                        <div className="p-8 text-center text-neutral-500 dark:text-neutral-400">
                          <Search className="mx-auto mb-2 opacity-20" size={32} />
                          <p className="text-sm font-medium">"{searchQuery}" bo'yicha natija topilmadi</p>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                </ScrollArea>
                <div className="flex items-center justify-between border-t border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Global qidiruv
                  </p>
                  <div className="flex gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 border border-border text-[10px] font-mono text-neutral-500 dark:text-neutral-400">ESC</kbd>
                    <span className="text-[10px] text-neutral-500 dark:text-neutral-400">yopish uchun</span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          </div>
  
          <CommandPalette />
          <PresenceToggle />
          {notificationControl}
          <ThemeToggle />
            
          {userName ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label={`Hisob: ${userName}`}
                  className="h-9 rounded-xl border border-border/60 bg-neutral-50 dark:bg-neutral-900/55 px-1.5 shadow-sm backdrop-blur-xl hover:bg-neutral-200 dark:hover:bg-neutral-800/80"
                >
                  <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground shadow-none">
                    {userName.charAt(0).toUpperCase()}
                  </div>
                  <span className="hidden max-w-35 truncate px-1 text-sm font-medium md:block">
                    {userName}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 rounded-lg p-1 shadow-sm">
                <DropdownMenuLabel className="px-3 py-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                    Hisob
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">{userName}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <WorkspaceSwitcher />
                <DropdownMenuItem
                  disabled={isLoggingOut}
                  variant="destructive"
                  onClick={() => {
                    void handleLogout()
                  }}
                >
                  {isLoggingOut ? <Loader2 className="animate-spin" size={16} /> : <LogOut size={16} />}
                  {isLoggingOut ? 'Chiqilmoqda...' : 'Chiqish'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </header>
  );
};
