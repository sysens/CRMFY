"use client";

import React, { useState, useRef, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { Search, X } from 'lucide-react';

// Alohida yuklanadi (~52 KB gzip): ungacha va WebGL2 bo'lmasa tugma oddiy CSS ko'rinishida turadi
const GlassLayer = dynamic(() => import('@/components/liquid-glass/glass-layer').then((m) => m.GlassLayer), { ssr: false });

/* ---------- Types ---------- */
export interface Category {
  id: string;
  label: string;
  icon: React.ReactNode;
  activeColor: string;
  activeTextColor: string;
}

export interface MorphingDiscoveryBarProps {
  categories: Category[];
  activeCategoryId?: string;
  afterCategories?: React.ReactNode;
  className?: string;
  onCategorySelect?: (categoryId: string) => void;
  onSearchOpenChange?: (open: boolean) => void;
  onSearchValueChange?: (value: string) => void;
  searchInputRef?: (node: HTMLInputElement | null) => void;
  searchOpen?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  showCloseButton?: boolean;
}

/* ---------- Motion Settings ---------- */
const transition = {
  type: "spring",
  stiffness: 520,
  damping: 32,
  mass: 1
} as const;

export const MorphingDiscoveryBar: React.FC<MorphingDiscoveryBarProps> = ({
  categories,
  activeCategoryId,
  afterCategories,
  className = "",
  onCategorySelect,
  onSearchOpenChange,
  onSearchValueChange,
  searchInputRef,
  searchOpen,
  searchPlaceholder = "Qidirish",
  searchValue,
  showCloseButton = true
}) => {
  const [internalSearching, setInternalSearching] = useState(false);
  const [internalActiveTab, setInternalActiveTab] = useState(categories[0]?.id);
  const [internalSearchValue, setInternalSearchValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const isSearching = searchOpen ?? internalSearching;
  const activeTab = activeCategoryId ?? internalActiveTab;
  const currentSearchValue = searchValue ?? internalSearchValue;

  const setSearching = useCallback(
    (open: boolean) => {
      if (searchOpen === undefined) {
        setInternalSearching(open);
      }
      onSearchOpenChange?.(open);
    },
    [onSearchOpenChange, searchOpen]
  );

  const setInputRefs = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      searchInputRef?.(node);
    },
    [searchInputRef]
  );

  const updateSearchValue = useCallback(
    (value: string) => {
      if (searchValue === undefined) {
        setInternalSearchValue(value);
      }
      onSearchValueChange?.(value);
    },
    [onSearchValueChange, searchValue]
  );

  useEffect(() => {
    if (isSearching) {
      const timer = setTimeout(() => inputRef.current?.focus(), 100);
      return () => clearTimeout(timer);
    }
  }, [isSearching]);

  return (
    <div className={`w-full flex flex-col items-center justify-center transition-colors duration-500 bg-transparent ${className}`}>
      {/* Container height adjusted for mobile flow */}
      <div className="flex items-center justify-center w-full max-w-full">
        <LayoutGroup>
          <motion.div
            layout
            transition={transition}
            className="flex max-w-full items-center gap-1.5"
          >
            {/* SEARCH COMPONENT */}
            <motion.div
              layout
              transition={transition}
              data-glass-host=""
              className={`relative flex items-center shadow-sm border transition-colors rounded-[28px] ${isSearching
                ? 'w-[calc(100vw-108px)] xs:w-64 sm:w-80 h-10'
                : 'w-10 h-10'
                } bg-neutral-50/80 dark:bg-neutral-950/80 border-border/60 dark:bg-neutral-900/80 dark:border-neutral-800`}
            >
              <GlassLayer surface="clear" swell={!isSearching} pull={false} />
              <div className="flex items-center justify-center w-full px-3 sm:px-4 h-full">
                <motion.div layout="position" transition={transition}>
                  <Search
                    size={18}
                    strokeWidth={3}
                    className="shrink-0 transition-colors text-neutral-900 dark:text-neutral-400"
                  />
                </motion.div>

                <AnimatePresence mode="wait">
                  {isSearching && (
                    <motion.input
                      key="search-input"
                      ref={setInputRefs}
                      initial={{ opacity: 0, x: -5 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -5 }}
                      transition={{ duration: 0.15 }}
                      placeholder={searchPlaceholder}
                      className="bg-transparent border-none outline-none w-full text-sm font-medium ml-2 text-neutral-950 dark:text-neutral-50 placeholder:text-neutral-500 dark:placeholder:text-neutral-400"
                      value={currentSearchValue}
                      onChange={(e) => updateSearchValue(e.target.value)}
                    />
                  )}
                </AnimatePresence>

                {!isSearching && (
                  <motion.button
                    layoutId="search-click-overlay"
                    type="button"
                    aria-label={searchPlaceholder}
                    className="absolute inset-0 z-10 w-full h-full"
                    onClick={() => setSearching(true)}
                  />
                )}
              </div>
            </motion.div>

            {/* CATEGORIES */}
            <AnimatePresence mode="popLayout">
              {!isSearching && categories.length > 0 ? (
                <motion.div
                  key="categories-list"
                  layout
                  initial={{ opacity: 0, scale: 0.9, filter: 'blur(10px)' }}
                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, scale: 0.9, filter: 'blur(10px)' }}
                  transition={transition}
                  className="flex items-center gap-1 rounded-full p-1 border bg-neutral-50 dark:bg-neutral-950/75 border-border/60 dark:bg-neutral-900/75 dark:border-neutral-800 overflow-hidden"
                >
                  {categories.map((cat) => {
                    const isActive = activeTab === cat.id;

                    return (
                      <motion.button
                        key={cat.id}
                        layout
                        onClick={() => {
                          setInternalActiveTab(cat.id);
                          onCategorySelect?.(cat.id);
                        }}
                        className={`relative px-3 py-2 rounded-full flex items-center gap-1.5 transition-colors whitespace-nowrap font-bold text-xs tracking-tight z-0`}
                        style={{
                          color: isActive ? cat.activeTextColor : undefined
                        }}
                      >
                        {!isActive && <span className="absolute inset-0 flex items-center justify-center text-neutral-600 dark:text-neutral-400" />}

                        {isActive && (
                          <motion.div
                            layoutId="pill-bg"
                            className="absolute inset-0 z-[-1] rounded-full shadow-sm bg-[var(--active-bg)] dark:bg-neutral-800 dark:border dark:border-neutral-700"
                            style={{
                              '--active-bg': cat.activeColor
                            } as React.CSSProperties}
                            transition={transition}
                          />
                        )}
                        <span className="relative z-10 scale-90">{cat.icon}</span>
                        <span className={`relative z-10 ${!isActive ? 'text-neutral-600 dark:text-neutral-400' : ''}`}>
                          {cat.label}
                        </span>
                      </motion.button>
                    );
                  })}
                </motion.div>
              ) : showCloseButton ? (
                <motion.button
                  key="close-action"
                  layout
                  initial={{ scale: 0.8, opacity: 0, rotate: -90 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  exit={{ scale: 0.8, opacity: 0, rotate: -90 }}
                  transition={transition}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => {
                    setSearching(false);
                    updateSearchValue("");
                  }}
                  className="w-10 h-10 rounded-full flex items-center justify-center shadow-sm border shrink-0 transition-colors bg-neutral-50/80 dark:bg-neutral-950/80 border-border/60 text-neutral-950 dark:text-neutral-50 dark:bg-neutral-900/80 dark:border-neutral-800"
                >
                  <X size={18} strokeWidth={2.5} />
                </motion.button>
              ) : null}
            </AnimatePresence>
            {!isSearching && afterCategories ? afterCategories : null}
          </motion.div>
        </LayoutGroup>
      </div>
    </div>
  );
};
