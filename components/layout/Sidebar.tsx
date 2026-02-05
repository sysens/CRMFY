'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  LayoutDashboard, 
  DollarSign, 
  Zap,
  MessageSquare, 
  ListTodo, 
  List,
  PieChart, 
  LogOut,
  Users,
  Settings,
    ShieldCheck,
    Trash2,
    History
  } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { motion } from 'framer-motion';
import { useHotkeys } from 'react-hotkeys-hook';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { usePusher } from '@/lib/client/use-pusher';
import type { ConversationUpdatedEvent, MessageReceivedEvent } from '@/lib/types/pusher';
  export type View = 'desktop' | 'deals' | 'leads' | 'inbox' | 'tasks' | 'lists' | 'contacts' | 'settings' | 'administrator' | 'trash' | 'audit' | 'analytics';


interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (v: boolean) => void;
  currentView: View;
  onNavigate: (view: View) => void;
}

export const Sidebar = ({ 
  isOpen, 
  setIsOpen, 
  currentView, 
  onNavigate 
}: SidebarProps) => {
  const [inboxUnread, setInboxUnread] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);

    useHotkeys('d', () => onNavigate('deals'), { preventDefault: true });
    useHotkeys('u', () => onNavigate('leads'), { preventDefault: true });
    useHotkeys('c', () => onNavigate('contacts'), { preventDefault: true });

  useHotkeys('i', () => onNavigate('inbox'), { preventDefault: true });
  useHotkeys('t', () => onNavigate('tasks'), { preventDefault: true });
  useHotkeys('l', () => onNavigate('lists'), { preventDefault: true });
  useHotkeys('a', () => onNavigate('analytics'), { preventDefault: true });
  useHotkeys('s', () => onNavigate('settings'), { preventDefault: true });

  const fetchUnread = useCallback(async () => {
    try {
      const res = await fetch('/api/inbox/unread-count');
      if (res.ok) {
        const data = await res.json();
        setInboxUnread(data.totalUnread ?? 0);
      }
    } catch (err) {
      console.warn('[Sidebar] O\'qilmagan xabarlar sonini olishda xatolik:', err);
    }
  }, []);

  const handleUnreadUpdate = useCallback((data: { totalUnread?: number }) => {
    if (typeof data.totalUnread === 'number') {
      setInboxUnread(data.totalUnread);
    }
  }, []);

  const handleMessageReceived = useCallback((event: MessageReceivedEvent) => {
    // Faqat kiruvchi (direction === 'in') xabarlar badge ni oshirishi kerak;
    // shunda o'zingiz yuborgan xabarlar "yangi habar" sifatida hisoblanmaydi.
    if (event.direction === 'in') {
      fetchUnread();
    }
  }, [fetchUnread]);

  const handleConversationUpdate = useCallback((event: ConversationUpdatedEvent) => {
    // Agar unreadCount o'zgargan bo'lsa, umumiy badge ni backenddan qayta o'qiymiz
    if (typeof event.unreadCount === 'number') {
      fetchUnread();
    }
  }, [fetchUnread]);

  usePusher({
    workspaceId,
    onNotification: handleUnreadUpdate,
    onMessage: handleMessageReceived,
    onConversationUpdate: handleConversationUpdate,
    enabled: !!workspaceId,
  });

  useEffect(() => {
    const updateIsMobile = () => {
      setIsMobile(window.innerWidth < 1024);
    };

    updateIsMobile();
    window.addEventListener('resize', updateIsMobile);
    return () => window.removeEventListener('resize', updateIsMobile);
  }, []);

  useEffect(() => {
    const fetchMe = async () => {
      try {
        const res = await fetch('/api/me');
        if (res.ok) {
          const data = await res.json();
          setIsAdmin(!!data.user.isAdmin);
          if (data.workspace?.id) {
            setWorkspaceId(data.workspace.id);
          }
        }
      } catch (err) {
        console.warn('[Sidebar] Foydalanuvchi ma\'lumotlarini olishda xatolik:', err);
      }
    };
    fetchMe();
  }, []);

  useEffect(() => {
    fetchUnread();
  }, [fetchUnread]);

  useEffect(() => {
    const onUnreadChanged = () => fetchUnread();
    window.addEventListener('inbox:unread-changed', onUnreadChanged);
    return () => window.removeEventListener('inbox:unread-changed', onUnreadChanged);
  }, [fetchUnread]);

    const menuItems: { icon: React.ElementType; label: string; id?: View; badge?: number }[] = [
        { icon: LayoutDashboard, label: 'Ish stoli', id: 'desktop' },
        { icon: DollarSign, label: 'Arizalar', id: 'deals' },
        { icon: Zap, label: 'Talabalar', id: 'leads' },
        { icon: Users, label: 'Kontaktlar', id: 'contacts' },
        { icon: MessageSquare, label: 'Xabarlar', id: 'inbox', badge: inboxUnread },
          { icon: ListTodo, label: 'Vazifalar', id: 'tasks' },
          { icon: List, label: 'Ro\'yxatlar', id: 'lists' },
          { icon: PieChart, label: 'Analitika', id: 'analytics' },
          { icon: Settings, label: 'Sozlamalar', id: 'settings' },
          ];


    if (isAdmin) {
      menuItems.push({ icon: Trash2, label: 'Savatcha', id: 'trash' });
      menuItems.push({ icon: History, label: 'Audit logi', id: 'audit' });
      menuItems.push({ icon: ShieldCheck, label: 'Tizim admini', id: 'administrator' });
    }

  return (
    <TooltipProvider delayDuration={0}>
      {/* Mobile Overlay */}
      <div 
        className={cn(
          "fixed inset-0 z-20 bg-black/50 transition-opacity lg:hidden",
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        )}
        onClick={() => setIsOpen(false)}
      />
      
      {/* Sidebar Content */}
      <motion.div 
        initial={false}
        animate={{ x: isOpen ? 0 : (isMobile ? -80 : 0) }}
        className={cn(
          "fixed inset-y-0 left-0 z-30 w-14 bg-card border-none flex flex-col items-center py-4",
          !isOpen && "hidden lg:flex"
        )}
      >
         <motion.div 
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            className="mb-8 p-2 rounded-full bg-sidebar-accent/50"
            suppressHydrationWarning
          >
             <div className="w-8 h-8 rounded-full bg-linear-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-bold text-xs shadow-lg shadow-blue-500/30">
               Edu
             </div>
          </motion.div>

        <nav className="flex-1 w-full flex flex-col gap-1 items-center overflow-y-auto overflow-x-hidden scrollbar-hide py-2">
          {menuItems.map((item, index) => {
            const isActive = item.id === currentView;
              const isSystemAdmin = item.id === 'administrator';
              return (
              <Tooltip key={index}>
                <TooltipTrigger asChild>
                  <motion.div 
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="relative group cursor-pointer w-full flex justify-center px-2"
                    onClick={() => {
                      if (item.id) {
                        onNavigate(item.id as View);
                        setIsOpen(false);
                      }
                    }}
                  >
                      <div className={cn(
                        "p-2 transition-all duration-200 w-full flex justify-center",
                        isActive ? 'bg-sidebar-accent text-sidebar-primary' : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50',
                        isSystemAdmin && !isActive && "text-amber-500 hover:text-amber-600 hover:bg-amber-50"
                      )}>
                      <item.icon size={18} strokeWidth={isActive ? 2.5 : 2} color={isActive ? '#fff' : undefined} />
                    </div>

                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="absolute top-0 right-3 bg-primary text-primary-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full border-2 border-sidebar">
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                    </motion.div>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={10}>
                  {item.label}
                </TooltipContent>
              </Tooltip>
                );
              })}
            </nav>

            <div className="mt-auto flex flex-col items-center gap-4 mb-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="text-sidebar-foreground/60 hover:text-sidebar-foreground rounded-xl">
                    <LogOut size={24} />
                  </Button>
                </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={10}>
                    Chiqish
                  </TooltipContent>
              </Tooltip>
            </div>
          </motion.div>
        </TooltipProvider>
    );
};
