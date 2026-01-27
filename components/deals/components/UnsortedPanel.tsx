'use client'

import React from 'react'
import { cn } from '@/lib/utils'
import { UnsortedLeads } from '../UnsortedLeads'

interface UnsortedPanelProps {
  isOpen: boolean
  onClose: () => void
  onAccepted: () => void
}

export function UnsortedPanel({ isOpen, onClose, onAccepted }: UnsortedPanelProps) {
  return (
    <>
      {isOpen && (
        <div 
          className="fixed inset-0 z-40 bg-black/5 backdrop-blur-[1px] animate-in fade-in duration-300"
          onClick={onClose}
        />
      )}
      <div 
        className={cn(
          "z-50 border-l border-border bg-card overflow-y-auto transition-all duration-300 ease-in-out shadow-2xl",
          isOpen ? "w-[360px] opacity-100" : "w-0 opacity-0 overflow-hidden border-none"
        )}
      >
        <div className="min-w-[360px] h-full">
          <UnsortedLeads onAccepted={onAccepted} />
        </div>
      </div>
    </>
  )
}
