'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search, 
  Bell,
  LogOut,
  Loader2,
  Users,
  Briefcase,
  CheckCircle2,
  Clock,
  Info
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ThemeToggle } from '@/components/theme-toggle';
import { SidebarTrigger } from '@/components/animate-ui/components/radix/sidebar';
import { motion, AnimatePresence } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';
import { cn } from '@/lib/utils';
import { useRealtime } from '@/components/realtime-provider';
import { clearCsrfToken } from '@/lib/client/api';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { toast } from 'sonner';
import { formatCurrencyValue } from '@/lib/currency';
import { PresenceToggle } from '@/components/layout/PresenceToggle';
import { MorphingDiscoveryBar } from '@/components/ui/morphing-discovery-bar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';

interface SearchContact {
  id: string;
  name: string;
  email?: string;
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
  const [showNotifications, setShowNotifications] = useState(false);
  const { notifications, unreadCount, markAllAsRead } = useRealtime();
  const [searchQuery, setSearchQuery] = useState('');
  const [showDiscoverySearch, setShowDiscoverySearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);

  useHotkeys('/', (e) => {
    e.preventDefault();
    setShowDiscoverySearch(true);
  });

  useHotkeys('esc', () => {
    setShowSearchResults(false);
    setShowDiscoverySearch(false);
    searchInputRef.current?.blur();
  });

  useEffect(() => {
    if (!showDiscoverySearch) return;

    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [showDiscoverySearch]);

  const performSearch = useCallback(async (query: string) => {
    if (!query || query.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults(null);
      setIsSearching(false);
      return;
    }

    searchAbortRef.current?.abort();
    const requestId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        if (requestId === searchRequestIdRef.current) {
          setSearchResults(data.results);
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      console.error('Search failed:', err);
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setIsSearching(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery) {
        performSearch(searchQuery);
      } else {
        setSearchResults(null);
      }
    }, 300);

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
        throw new Error(typeof data.error === 'string' ? data.error : 'Logout failed');
      }

      clearCsrfToken();
      window.location.replace('/login');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chiqishda xatolik yuz berdi';
      toast.error(message);
      setIsLoggingOut(false);
    }
  };

  const handleResultClick = (type: 'contact' | 'deal' | 'task', id: string) => {
    setShowSearchResults(false);
    setSearchQuery('');
    
    if (type === 'contact') router.push(`/contacts?id=${id}`);
    else if (type === 'deal') router.push(`/deals?id=${id}`);
    else if (type === 'task') router.push(`/tasks?id=${id}`);
  };

  const notificationControl = (
    <Popover
      open={showNotifications}
      onOpenChange={(open) => {
        setShowNotifications(open)
        if (open) {
          markAllAsRead()
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="secondary"
          className="relative size-10 rounded-full border border-border/60 bg-background/80 text-secondary-foreground shadow-sm backdrop-blur-xl hover:bg-accent/80"
        >
          <Bell size={17} />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] rounded-2xl border-border/70 bg-popover/95 p-0 shadow-xl backdrop-blur-2xl">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <div>
            <p className="text-sm font-medium">Bildirishnomalar</p>
            <p className="text-[11px] text-muted-foreground">Jonli hodisalar</p>
          </div>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            Jonli
          </span>
        </div>
        <ScrollArea className="max-h-[360px]">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <Bell className="mx-auto mb-2 opacity-20" size={32} />
              <p className="text-sm">Yangi bildirishnomalar yo'q</p>
            </div>
          ) : (
            <div className="p-1.5">
              {notifications.map((notif, i) => (
                <button
                  key={i}
                  type="button"
                  className="group flex w-full items-start gap-2 rounded-md px-2.5 py-2.5 text-left transition-colors hover:bg-accent"
                  onClick={() => {
                    setShowNotifications(false)
                    if (notif.taskId) {
                      router.push(`/tasks?id=${notif.taskId}`)
                    } else {
                      router.push('/tasks')
                    }
                  }}
                >
                  <div
                    className={cn(
                      'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md',
                      notif.type === 'TASK_REMINDER'
                        ? 'bg-orange-500/10 text-orange-600 dark:text-orange-300'
                        : 'bg-primary/10 text-primary'
                    )}
                  >
                    {notif.type === 'TASK_REMINDER' ? <Clock size={16} /> : <Info size={16} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold transition-colors group-hover:text-primary">
                      {notif.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {notif.message}
                    </p>
                    {notif.ts ? (
                      <p className="mt-2 text-[10px] text-muted-foreground">
                        {new Date(notif.ts).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-card/55 shadow-sm backdrop-blur-[28px] backdrop-saturate-200 supports-[backdrop-filter]:bg-card/45 dark:bg-[#171717]/55">
      <div className="flex h-14 items-center justify-between gap-4 px-3 lg:px-4">
        <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger className="size-9 rounded-xl border border-border/60 bg-background/70 text-muted-foreground shadow-sm backdrop-blur-xl hover:bg-accent/80 [&_svg]:size-4" />
        <Separator orientation="vertical" className="hidden h-4 sm:block" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-foreground">{title}</p>
          <p className="hidden text-[10px] font-medium text-muted-foreground sm:block">Dashboard</p>
        </div>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-2">
          <div className="relative hidden md:block" ref={searchContainerRef}>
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
            <Loader2 className="absolute left-11 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" size={14} />
          ) : null}
  
          <AnimatePresence>
            {showSearchResults && (searchQuery.length >= 2) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute right-0 top-full z-50 mt-2 flex max-h-[70vh] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border/70 bg-popover/90 shadow-xl backdrop-blur-2xl"
              >
                <ScrollArea className="max-h-[62vh]">
                  <div className="p-1.5">
                  {!searchResults && isSearching && (
                    <div className="p-6 text-center text-muted-foreground">
                      <Loader2 className="animate-spin mx-auto mb-2" size={24} />
                      <p className="text-sm font-medium">Qidirilmoqda...</p>
                    </div>
                  )}
  
                  {searchResults && (
                    <div className="space-y-4">
                      {/* Contacts */}
                      {searchResults.contacts.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            <Users size={12} />
                            Mijozlar
                          </div>
                          {searchResults.contacts.map((contact) => (
                            <button
                              key={contact.id}
                              onClick={() => handleResultClick('contact', contact.id)}
                              className="group flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent"
                            >
                              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                                {contact.name?.charAt(0).toUpperCase() || '?'}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium">{contact.name}</p>
                                <p className="text-xs text-muted-foreground truncate">{contact.email}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
  
                      {/* Deals */}
                      {searchResults.deals.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            <Briefcase size={12} />
                            Bitimlar
                          </div>
                          {searchResults.deals.map((deal) => (
                            <button
                              key={deal.id}
                              onClick={() => handleResultClick('deal', deal.id)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent"
                            >
                              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-green-500/10 text-[11px] font-bold text-green-600">
                                $
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium">{deal.title}</p>
                                <p className="text-xs text-muted-foreground truncate">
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
                          <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            <CheckCircle2 size={12} />
                            Vazifalar
                          </div>
                          {searchResults.tasks.map((task) => (
                            <button
                              key={task.id}
                              onClick={() => handleResultClick('task', task.id)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent"
                            >
                              <div className={cn(
                                "flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-bold",
                                task.isDone ? "bg-green-500/10 text-green-600" : "bg-orange-500/10 text-orange-600"
                              )}>
                                {task.isDone ? <CheckCircle2 size={16} /> : <div className="w-2 h-2 rounded-full bg-current" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium">{task.title}</p>
                                <p className="text-xs text-muted-foreground truncate">
                                  {task.dueAt ? new Date(task.dueAt).toLocaleDateString() : 'Muddati yo\'q'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
  
                      {searchResults.contacts.length === 0 && searchResults.deals.length === 0 && searchResults.tasks.length === 0 && !isSearching && (
                        <div className="p-8 text-center text-muted-foreground">
                          <Search className="mx-auto mb-2 opacity-20" size={32} />
                          <p className="text-sm font-medium">"{searchQuery}" bo'yicha natija topilmadi</p>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                </ScrollArea>
                <div className="flex items-center justify-between border-t border-border bg-muted/30 px-3 py-2">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    Global qidiruv
                  </p>
                  <div className="flex gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-[10px] font-mono text-muted-foreground">ESC</kbd>
                    <span className="text-[10px] text-muted-foreground">yopish uchun</span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          </div>
  
          <PresenceToggle />
          {notificationControl}
          <ThemeToggle />
            
          {userName ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-9 rounded-xl border border-border/60 bg-card/55 px-1.5 shadow-sm backdrop-blur-xl hover:bg-accent/80"
                >
                  <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground shadow-none">
                    {userName.charAt(0).toUpperCase()}
                  </div>
                  <span className="hidden max-w-[140px] truncate px-1 text-sm font-medium md:block">
                    {userName}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 rounded-lg p-1 shadow-sm">
                <DropdownMenuLabel className="px-3 py-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    Hisob
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold text-foreground">{userName}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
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
