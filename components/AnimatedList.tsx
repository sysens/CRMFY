import React, { useRef, useState, useEffect, useCallback, ReactNode, MouseEventHandler, UIEvent } from 'react';
import { motion, useInView } from 'motion/react';

type AnimatedItemWrapper = 'div' | 'tr';

interface AnimatedItemProps {
  children: ReactNode;
  delay?: number;
  index: number;
  wrapper?: AnimatedItemWrapper;
  rowClassName?: string;
  onMouseEnter?: MouseEventHandler<HTMLDivElement | HTMLTableRowElement>;
  onClick?: MouseEventHandler<HTMLDivElement | HTMLTableRowElement>;
}

const AnimatedItem: React.FC<AnimatedItemProps> = ({ children, delay = 0, index, wrapper = 'div', rowClassName, onMouseEnter, onClick }) => {
  const ref = useRef<HTMLDivElement | HTMLTableRowElement>(null);
  // 'some': telefonda jadval qatori ekrandan keng, 50% chegarasiga hech qachon yetmay ko'rinmas bo'lib qolardi.
  const inView = useInView(ref, { amount: 'some', once: false });
  const motionProps = {
    'data-index': index,
    onMouseEnter,
    onClick,
    initial: { scale: 0.7, opacity: 0 } as const,
    animate: inView ? { scale: 1, opacity: 1 } : { scale: 0.7, opacity: 0 },
    transition: { duration: 0.2, delay },
  };
  if (wrapper === 'tr') {
    return (
      <motion.tr
        {...motionProps}
        ref={ref as React.RefObject<HTMLTableRowElement>}
        className={['cursor-pointer border-border border-b hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50', rowClassName].filter(Boolean).join(' ')}
      >
        {children}
      </motion.tr>
    );
  }
  return (
    <motion.div
      {...motionProps}
      ref={ref as React.RefObject<HTMLDivElement>}
      className="mb-4 cursor-pointer"
    >
      {children}
    </motion.div>
  );
};

interface AnimatedListProps<T = string> {
  /** Ro'yxat elementlari (string yoki ixtiyoriy tip, masalan Contact). */
  items?: T[];
  /** Har bir elementni qanday render qilish. Berilmasa va T string bo'lsa, oddiy matn ko'rsatiladi. */
  renderItem?: (item: T, index: number) => ReactNode;
  onItemSelect?: (item: T, index: number) => void;
  showGradients?: boolean;
  enableArrowNavigation?: boolean;
  className?: string;
  itemClassName?: string;
  displayScrollbar?: boolean;
  initialSelectedIndex?: number;
  /** 'div' — oddiy ro'yxat (default). 'tr' — TableBody ichida: har bir element &lt;tr&gt; ichida (renderItem TableCell'lar qaytarsin). */
  wrapperElement?: AnimatedItemWrapper;
  /** wrapperElement='tr' bo'lganda har bir qator uchun qo'shimcha className (masalan archived opacity). */
  getRowClassName?: (item: T, index: number) => string | undefined;
}

const DEFAULT_ITEMS: string[] = [
  'Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 5',
  'Item 6', 'Item 7', 'Item 8', 'Item 9', 'Item 10',
  'Item 11', 'Item 12', 'Item 13', 'Item 14', 'Item 15',
];

function AnimatedList<T = string>({
  items = DEFAULT_ITEMS as T[],
  renderItem,
  onItemSelect,
  showGradients = true,
  enableArrowNavigation = true,
  className = '',
  itemClassName = '',
  displayScrollbar = true,
  initialSelectedIndex = -1,
  wrapperElement = 'div',
  getRowClassName,
}: AnimatedListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const keyboardNavRef = useRef<boolean>(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(initialSelectedIndex);
  const [topGradientOpacity, setTopGradientOpacity] = useState<number>(0);
  const [bottomGradientOpacity, setBottomGradientOpacity] = useState<number>(1);

  const handleItemMouseEnter = useCallback((index: number) => {
    setSelectedIndex(index);
  }, []);

  const handleItemClick = useCallback(
    (item: T, index: number) => {
      setSelectedIndex(index);
      onItemSelect?.(item, index);
    },
    [onItemSelect]
  );

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    setTopGradientOpacity(Math.min(scrollTop / 50, 1));
    const bottomDistance = scrollHeight - (scrollTop + clientHeight);
    setBottomGradientOpacity(scrollHeight <= clientHeight ? 0 : Math.min(bottomDistance / 50, 1));
  };

  useEffect(() => {
    if (!enableArrowNavigation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        keyboardNavRef.current = true;
        setSelectedIndex(prev => Math.min(prev + 1, items.length - 1));
      } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        keyboardNavRef.current = true;
        setSelectedIndex(prev => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter') {
        if (selectedIndex >= 0 && selectedIndex < items.length) {
          e.preventDefault();
          onItemSelect?.(items[selectedIndex], selectedIndex);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [items, selectedIndex, onItemSelect, enableArrowNavigation]);

  useEffect(() => {
    if (!keyboardNavRef.current || selectedIndex < 0 || !listRef.current) return;
    const container = listRef.current;
    const selectedItem = container.querySelector(`[data-index="${selectedIndex}"]`) as HTMLElement | null;
    if (selectedItem) {
      const extraMargin = 50;
      const containerScrollTop = container.scrollTop;
      const containerHeight = container.clientHeight;
      const itemTop = selectedItem.offsetTop;
      const itemBottom = itemTop + selectedItem.offsetHeight;
      if (itemTop < containerScrollTop + extraMargin) {
        container.scrollTo({ top: itemTop - extraMargin, behavior: 'smooth' });
      } else if (itemBottom > containerScrollTop + containerHeight - extraMargin) {
        container.scrollTo({
          top: itemBottom - containerHeight + extraMargin,
          behavior: 'smooth'
        });
      }
    }
    keyboardNavRef.current = false;
  }, [selectedIndex]);

  const content = items.map((item, index) => (
    <AnimatedItem
      key={typeof item === 'object' && item !== null && 'id' in item ? (item as { id: string }).id : index}
      delay={0.1}
      index={index}
      wrapper={wrapperElement}
      rowClassName={getRowClassName?.(item, index)}
      onMouseEnter={() => handleItemMouseEnter(index)}
      onClick={() => handleItemClick(item, index)}
    >
      {renderItem
        ? renderItem(item, index)
        : (
          <div className={`rounded-xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-4 ${selectedIndex === index ? 'bg-neutral-200/40 dark:bg-neutral-800/40' : ''} ${itemClassName}`}>
            <p className="m-0 text-neutral-950 dark:text-neutral-50">{String(item)}</p>
          </div>
        )}
    </AnimatedItem>
  ));

  if (wrapperElement === 'tr') {
    return <>{content}</>;
  }

  return (
    <div className={`relative w-125 ${className}`}>
      <div
        ref={listRef}
        className={`max-h-100 overflow-y-auto p-4 ${
          displayScrollbar
            ? '[&::-webkit-scrollbar-thumb]:rounded-lg [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-lg'
            : 'scrollbar-hide'
        }`}
        onScroll={handleScroll}
        style={{
          scrollbarWidth: displayScrollbar ? 'thin' : 'none',
          scrollbarColor: 'var(--border) transparent'
        }}
      >
        {content}
      </div>
      {showGradients && (
        <>
          <div
            className="absolute top-0 left-0 right-0 h-12.5 bg-linear-to-b from-background to-transparent pointer-events-none transition-opacity duration-300 ease"
            style={{ opacity: topGradientOpacity }}
          />
          <div
            className="absolute bottom-0 left-0 right-0 h-25 bg-linear-to-t from-background to-transparent pointer-events-none transition-opacity duration-300 ease"
            style={{ opacity: bottomGradientOpacity }}
          />
        </>
      )}
    </div>
  );
}

export default AnimatedList;
