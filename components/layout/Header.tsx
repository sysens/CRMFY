'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { 
  Menu, 
  Search, 
  Calendar,
  Bell,
  LogOut,
  User,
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
  const [showDropdown, setShowDropdown] = useState(false);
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
    <header className="h-16 bg-card backdrop-blur-md border-none flex items-center justify-between px-4 lg:px-8 sticky top-0 z-50">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" className="lg:hidden text-muted-foreground" onClick={onMenuClick}>
          <Menu size={24} />
        </Button>
        <h1 className="text-2xl font-black text-primary tracking-tight hidden sm:block">CRMFY</h1>
        <h1 className="text-lg font-bold text-foreground tracking-tight sm:hidden">{title}</h1>
      </div>

      <div className="flex-1 max-w-2xl mx-4 lg:mx-12 hidden md:block relative" ref={searchContainerRef}>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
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
              className="w-full pl-10 bg-muted/50 border-none focus-visible:ring-2 focus-visible:ring-primary/20 transition-all"
            />
            {isSearching && (
              <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground animate-spin" size={16} />
            )}
          </div>
  
          <AnimatePresence>
            {showSearchResults && (searchQuery.length >= 2) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute top-full left-0 right-0 mt-2 bg-popover border border-border rounded-xl shadow-2xl overflow-hidden z-50 max-h-[70vh] flex flex-col"
              >
                <div className="overflow-y-auto p-2">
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
                <div className="p-3 bg-muted/30 border-t border-border flex items-center justify-between">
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
  
        <div className="flex items-center gap-4">
          <Button variant="outline" className="hidden md:flex gap-2 text-foreground border-border bg-card hover:bg-accent hover:text-accent-foreground rounded-full">
            <Calendar size={16} />
            Tadbirlar
          </Button>
            
            <div className="relative">
              <Button 
                size="icon" 
                variant="secondary" 
                className="relative rounded-full w-9 h-9 bg-secondary text-secondary-foreground hover:bg-secondary/80"
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  if (!showNotifications) markAllAsRead();
                }}
              >
                <Bell size={18} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-primary text-primary-foreground text-[10px] font-bold rounded-full flex items-center justify-center animate-pulse">
                    {unreadCount}
                  </span>
                )}
              </Button>
  
              {showNotifications && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowNotifications(false)} />
                  <div className="absolute right-0 top-full mt-2 w-80 bg-popover text-popover-foreground rounded-xl shadow-2xl border border-border py-2 z-20 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="px-4 py-2 border-b border-border flex items-center justify-between">
                      <h3 className="font-bold text-sm">Bildirishnomalar</h3>
                      <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                        Jonli
                      </span>
                    </div>
                    <div className="max-h-[400px] overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-8 text-center text-muted-foreground">
                          <Bell className="mx-auto mb-2 opacity-20" size={32} />
                          <p className="text-sm">Yangi bildirishnomalar yo'q</p>
                        </div>
                      ) : (
                          notifications.map((notif, i) => (
                            <div 
                              key={i} 
                              className="p-4 hover:bg-accent/50 transition-colors border-b border-border/50 last:border-0 group cursor-pointer"
                              onClick={() => {
                                setShowNotifications(false);
                                if (notif.taskId) {
                                  router.push(`/tasks?id=${notif.taskId}`);
                                } else {
                                  router.push('/tasks');
                                }
                              }}
                            >
                              <div className="flex gap-3">
                                <div className={cn(
                                  "w-8 h-8 rounded-full flex items-center justify-center shrink-0",
                                  notif.type === 'TASK_REMINDER' ? "bg-orange-500/10 text-orange-600" : "bg-primary/10 text-primary"
                                )}>
                                  {notif.type === 'TASK_REMINDER' ? <Clock size={16} /> : <Info size={16} />}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold truncate group-hover:text-primary transition-colors">
                                    {notif.title}
                                  </p>
                                  <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                                    {notif.message}
                                  </p>
                                  {notif.ts && (
                                    <p className="text-[10px] text-muted-foreground mt-1">
                                      {new Date(notif.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
  
            <ThemeToggle />
            
            {userName && (
  
            <div className="relative">
              <button
                onClick={() => setShowDropdown(!showDropdown)}
                className="flex items-center gap-2 p-1 rounded-full hover:bg-accent transition-colors border border-transparent hover:border-border"
              >
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-bold shadow-sm shadow-primary/20">
                  {userName.charAt(0).toUpperCase()}
                </div>
                <span className="hidden md:block text-sm font-semibold text-foreground px-1 pr-2 max-w-[120px] truncate">
                  {userName}
                </span>
              </button>
              
              {showDropdown && (
                <>
                  <div 
                    className="fixed inset-0 z-10" 
                    onClick={() => setShowDropdown(false)} 
                  />
                  <div className="absolute right-0 top-full mt-2 w-48 bg-popover text-popover-foreground rounded-xl shadow-xl border border-border py-1 z-20 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="px-4 py-3 border-b border-border bg-muted/30">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Hisob</p>
                      <p className="text-sm font-bold truncate mt-0.5">{userName}</p>
                    </div>
                    <button
                      onClick={handleLogout}
                      disabled={isLoggingOut}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-destructive hover:bg-destructive/10 transition-colors font-medium"
                    >
                      {isLoggingOut ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}
                      {isLoggingOut ? 'Chiqilmoqda...' : 'Chiqish'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
      </div>
    </header>
  );
};
