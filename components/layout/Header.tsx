'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { 
  Menu, 
  Search, 
  Calendar,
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
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/theme-toggle';
import { motion, AnimatePresence } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';
import { cn } from '@/lib/utils';
import { useRealtime } from '@/components/realtime-provider';
import { clearCsrfToken } from '@/lib/client/api';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { toast } from 'sonner';
import { formatCurrencyValue } from '@/lib/currency';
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
  onMenuClick: () => void;
  title: string;
  userName?: string;
}

export const Header = ({ onMenuClick, title, userName }: HeaderProps) => {
  const router = useRouter();
  const [showNotifications, setShowNotifications] = useState(false);
  const { notifications, unreadCount, markAllAsRead } = useRealtime();
  const [searchQuery, setSearchQuery] = useState('');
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
    searchInputRef.current?.focus();
  });

  useHotkeys('esc', () => {
    setShowSearchResults(false);
    searchInputRef.current?.blur();
  });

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

  return (
    <header className="sticky top-0 z-40 flex h-18 items-center justify-between border-b border-border/80 bg-background/80 px-4 backdrop-blur-xl lg:px-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          className="rounded-2xl text-muted-foreground lg:hidden"
          onClick={onMenuClick}
        >
          <Menu size={24} />
        </Button>
        <div className="hidden sm:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
            CRMFY
          </p>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">{title}</h1>
        </div>
        <h1 className="text-lg font-semibold tracking-tight text-foreground sm:hidden">{title}</h1>
      </div>

      <div className="flex-1 max-w-2xl mx-4 lg:mx-12 hidden md:block relative" ref={searchContainerRef}>
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
            <Input 
              ref={searchInputRef}
              type="text" 
              placeholder="Qidirish uchun / ni bosing" 
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSearchResults(true);
              }}
              onFocus={() => setShowSearchResults(true)}
              className="h-11 rounded-2xl border-border/70 bg-card/80 pl-11 shadow-sm transition-all focus-visible:ring-primary/25"
            />
            {isSearching && (
              <Loader2 className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" size={16} />
            )}
          </div>
  
          <AnimatePresence>
            {showSearchResults && (searchQuery.length >= 2) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute top-full left-0 right-0 z-50 mt-3 flex max-h-[72vh] flex-col overflow-hidden rounded-3xl border border-border/80 bg-popover/95 shadow-2xl backdrop-blur-xl"
              >
                <ScrollArea className="max-h-[62vh]">
                  <div className="p-2.5">
                  {!searchResults && isSearching && (
                    <div className="p-8 text-center text-muted-foreground">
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
                            Kontaktlar
                          </div>
                          {searchResults.contacts.map((contact) => (
                            <button
                              key={contact.id}
                              onClick={() => handleResultClick('contact', contact.id)}
                              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-accent transition-colors text-left group"
                            >
                              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                                {contact.name?.charAt(0).toUpperCase() || '?'}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold truncate">{contact.name}</p>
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
                              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-accent transition-colors text-left"
                            >
                              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center text-green-600 font-bold text-xs">
                                $
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold truncate">{deal.title}</p>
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
                              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-accent transition-colors text-left"
                            >
                              <div className={cn(
                                "w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs",
                                task.isDone ? "bg-green-500/10 text-green-600" : "bg-orange-500/10 text-orange-600"
                              )}>
                                {task.isDone ? <CheckCircle2 size={16} /> : <div className="w-2 h-2 rounded-full bg-current" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold truncate">{task.title}</p>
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
                <div className="flex items-center justify-between border-t border-border/80 bg-muted/40 px-4 py-3">
                  <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                    Kontaktlar, bitimlar va vazifalar bo'ylab qidiruv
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
  
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            className="hidden rounded-2xl border-border/70 bg-card/80 text-foreground shadow-sm hover:bg-accent md:flex"
          >
            <Calendar size={16} />
            Tadbirlar
          </Button>
          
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
                className="relative size-10 rounded-2xl border border-border/70 bg-card/80 text-secondary-foreground shadow-sm hover:bg-accent"
              >
                <Bell size={18} />
                {unreadCount > 0 ? (
                  <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                ) : null}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[360px] rounded-3xl border-border/80 p-0 shadow-2xl">
              <div className="flex items-center justify-between border-b border-border/80 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">Bildirishnomalar</p>
                  <p className="text-xs text-muted-foreground">Jonli task va tizim eventlari</p>
                </div>
                <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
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
                  <div className="p-2">
                    {notifications.map((notif, i) => (
                      <button
                        key={i}
                        type="button"
                        className="group flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-accent"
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
                            'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-2xl',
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
  
          <ThemeToggle />
            
          {userName ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-11 rounded-2xl border border-transparent px-1.5 hover:border-border/70 hover:bg-accent"
                >
                  <div className="flex size-8 items-center justify-center rounded-2xl bg-primary text-sm font-semibold text-primary-foreground shadow-sm">
                    {userName.charAt(0).toUpperCase()}
                  </div>
                  <span className="hidden max-w-[140px] truncate px-1 text-sm font-medium md:block">
                    {userName}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-2xl p-1.5 shadow-xl">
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
    </header>
  );
};
