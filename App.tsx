
'use client';

import React, { useState } from 'react';
import MainLayout from './components/layout/MainLayout';
import { View } from './components/layout/Sidebar';
import DashboardPage from './components/DashboardPage';
import { DealsBoard } from './components/DealsBoard';
import { InboxPage } from './components/InboxPage';
import { TasksPage } from './components/TasksPage';
import { ListsPage } from './components/ListsPage';

export default function App() {
  // In a real Next.js app, this state would be handled by the URL via usePathname
  const [currentView, setCurrentView] = useState<View>('desktop');

  return (
    <MainLayout currentView={currentView} onNavigate={setCurrentView}>
      {currentView === 'desktop' && <DashboardPage />}
      {currentView === 'deals' && <DealsBoard />}
      {currentView === 'inbox' && <InboxPage />}
      {currentView === 'tasks' && <TasksPage />}
      {currentView === 'lists' && <ListsPage />}
    </MainLayout>
  );
}
