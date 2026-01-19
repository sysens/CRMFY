
'use client';

import React, { useState } from 'react';
import { Sidebar, View } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from './CommandPalette';

interface MainLayoutProps {
  children: React.ReactNode;
  currentView: View;
  onNavigate: (view: View) => void;
}

export default function MainLayout({ children, currentView, onNavigate }: MainLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

    const getPageTitle = (view: View) => {
      switch (view) {
        case 'desktop': return 'Ish stoli';
        case 'deals': return 'Bitimlar';
        case 'inbox': return 'Kiruvchi';
        case 'tasks': return 'Vazifalar';
        case 'lists': return 'Ro\'yxatlar';
        case 'leads': return 'Lidlar';
        case 'contacts': return 'Kontaktlar';
        case 'settings': return 'Sozlamalar';
        case 'analytics': return 'Analitika';
        case 'trash': return 'Savatcha';
        case 'audit': return 'Audit logi';
        case 'administrator': return 'Tizim admini';
        default: return 'Ish stoli';
      }
    };

    return (
      <div className="min-h-screen bg-background text-foreground font-sans">
          <Sidebar 
            isOpen={sidebarOpen} 
            setIsOpen={setSidebarOpen} 
            currentView={currentView} 
            onNavigate={onNavigate}
          />

          <CommandPalette />
          
          <div className="lg:ml-20 min-h-screen flex flex-col transition-all duration-300">

          <Header 
            onMenuClick={() => setSidebarOpen(true)} 
            title={getPageTitle(currentView)}
          />
          
          <main className="flex-1 p-4 lg:p-6 overflow-x-hidden h-[calc(100vh-64px)] overflow-y-auto">
            <div className="max-w-7xl mx-auto w-full">
              {children}
            </div>
          </main>
        </div>
      </div>
    );

}
