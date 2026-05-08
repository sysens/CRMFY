
'use client';

import React from 'react';
import { Sidebar, View } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from './CommandPalette';
import {
  SidebarInset,
  SidebarProvider,
} from '@/components/animate-ui/components/radix/sidebar'

interface MainLayoutProps {
  children: React.ReactNode;
  currentView: View;
  onNavigate: (view: View) => void;
}

export default function MainLayout({ children, currentView, onNavigate }: MainLayoutProps) {
    const getPageTitle = (view: View) => {
      switch (view) {
        case 'desktop': return 'Ish stoli';
        case 'deals': return 'Bitimlar';
        case 'inbox': return 'Kiruvchi';
        case 'tasks': return 'Vazifalar';
        case 'leads': return 'Lidlar';
        case 'contacts': return 'Mijozlar';
        case 'settings': return 'Sozlamalar';
        case 'analytics': return 'Analitika';
        case 'trash': return 'Savatcha';
        case 'audit': return 'Audit logi';
        case 'administrator': return 'Tizim admini';
        default: return 'Ish stoli';
      }
    };

    return (
      <SidebarProvider defaultOpen={false}>
        <div className="flex min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50 font-sans">
          <Sidebar
            currentView={currentView}
            onNavigate={onNavigate}
          />

          <CommandPalette />

          <SidebarInset className="min-h-screen bg-transparent">

          <Header 
            title={getPageTitle(currentView)}
          />
          
          <main className="flex-1 p-4 lg:p-6 overflow-x-hidden h-[calc(100vh-64px)] overflow-y-auto">
            <div className="max-w-7xl mx-auto w-full">
              {children}
            </div>
          </main>
          </SidebarInset>
        </div>
      </SidebarProvider>
    );

}
