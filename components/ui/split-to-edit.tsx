"use client";

import React, { useState, useRef, useEffect, type FC } from "react";
import {
  motion,
  AnimatePresence,
  MotionConfig,
  type Transition,
} from "motion/react";
import { Check, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

interface SplitToEditProps {
  compact?: boolean;
  initialHours?: number;
  initialMinutes?: number;
  onSave?: (hours: number, minutes: number) => void;
}

const layoutConfig: Transition = {
  type: "spring",
  stiffness: 450,
  damping: 25,
  mass: 2,
};

const collapsedConfig: Transition = {
  type: "spring",
  stiffness: 450,
  damping: 25,
  mass: 1,
};

export const SplitToEdit: FC<SplitToEditProps> = ({
  compact = false,
  initialHours = 2,
  initialMinutes = 30,
  onSave,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const [hours, setHours] = useState<number>(initialHours);
  const [minutes, setMinutes] = useState<number>(initialMinutes);

  const [tempHours, setTempHours] = useState<string>(String(initialHours));
  const [tempMinutes, setTempMinutes] = useState<string>(
    String(initialMinutes)
  );

  const hoursInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isExpanded) {
      const t = setTimeout(() => {
        hoursInputRef.current?.focus();
        hoursInputRef.current?.select();
      }, 50);
      return () => clearTimeout(t);
    }
  }, [isExpanded]);

  const handleEdit = () => {
    setTempHours(String(hours));
    setTempMinutes(String(minutes));
    setIsExpanded(true);
  };

  const handleSave = () => {
    const h = Math.max(0, parseInt(tempHours) || 0);
    const m = Math.min(59, Math.max(0, parseInt(tempMinutes) || 0));

    setHours(h);
    setMinutes(m);

    setTempHours(String(h));
    setTempMinutes(String(m));

    setIsExpanded(false);

    onSave?.(h, m);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSave();
    if (e.key === "Escape") setIsExpanded(false);
  };

  return (
    <MotionConfig transition={isExpanded ? layoutConfig : collapsedConfig}>
      <motion.div
        layout
        className={cn("flex max-w-full items-center font-mono", isExpanded && (compact ? "gap-1" : "gap-4"))}
      >
        <motion.div
          layout
          animate={{
            borderTopLeftRadius: 8,
            borderBottomLeftRadius: 8,
            borderTopRightRadius: isExpanded ? 8 : 0,
            borderBottomRightRadius: isExpanded ? 8 : 0,
          }}
          className={cn(
            "flex cursor-pointer items-center justify-end gap-1 bg-neutral-100 px-1 pl-2 dark:bg-neutral-800",
            compact && "pl-1.5",
            isExpanded && (compact ? "gap-2 px-2" : "gap-5 px-3")
          )}
          onClick={!isExpanded ? handleEdit : undefined}
        >
          <motion.input
            ref={hoursInputRef}
            layout
            value={tempHours}
            onChange={(e) =>
              setTempHours(e.target.value.replace(/\D/g, "").slice(0, 2))
            }
            readOnly={!isExpanded}
            onKeyDown={handleKeyPress}
            className={cn(
              "w-[2ch] bg-transparent text-center font-mono font-semibold text-neutral-900 outline-none dark:text-neutral-200",
              compact ? "h-8 text-base" : "h-10 text-xl"
            )}
          />

          <motion.span
            layout
            className={cn("font-medium text-neutral-500 dark:text-neutral-400", compact ? "text-sm" : "text-lg")}
          >
            Hr.
          </motion.span>
        </motion.div>

        <motion.div
          layout
          animate={{
            borderTopLeftRadius: isExpanded ? 8 : 0,
            borderBottomLeftRadius: isExpanded ? 8 : 0,
            borderTopRightRadius: isExpanded ? 8 : 0,
            borderBottomRightRadius: isExpanded ? 8 : 0,
          }}
          className={cn(
            "flex cursor-pointer items-center justify-end gap-1 bg-neutral-100 px-1 will-change-transform dark:bg-neutral-800",
            isExpanded && (compact ? "gap-2 px-2" : "gap-5 px-3")
          )}
          onClick={!isExpanded ? handleEdit : undefined}
        >
          <motion.input
            layout
            value={tempMinutes}
            onChange={(e) =>
              setTempMinutes(e.target.value.replace(/\D/g, "").slice(0, 2))
            }
            readOnly={!isExpanded}
            onKeyDown={handleKeyPress}
            className={cn(
              "w-[2ch] bg-transparent text-center font-mono font-semibold text-neutral-900 outline-none dark:text-neutral-200",
              compact ? "h-8 text-base" : "h-10 text-xl"
            )}
          />

          <motion.span
            layout
            className={cn("font-medium text-neutral-500 dark:text-neutral-400", compact ? "text-sm" : "text-lg")}
          >
            Min.
          </motion.span>
        </motion.div>

        <motion.div
          layout
          animate={{
            borderTopLeftRadius: isExpanded ? 8 : 0,
            borderBottomLeftRadius: isExpanded ? 8 : 0,
            borderTopRightRadius: 8,
            borderBottomRightRadius: 8,
          }}
          className={cn(
            "flex items-center justify-center bg-neutral-100 will-change-transform dark:bg-neutral-800",
            compact ? "h-8 w-8" : "h-10 w-10"
          )}
        >
          <button
            onClick={isExpanded ? handleSave : handleEdit}
            className="cursor-pointer"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={isExpanded ? "check" : "pen"}
                initial={{
                  opacity: 0,
                  scale: 0.25,
                  filter: "blur(4px)",
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  filter: "blur(0px)",
                }}
                exit={{
                  opacity: 0,
                  scale: 0.25,
                  filter: "blur(4px)",
                }}
                transition={{
                  type: "spring",
                  visualDuration: 0.25,
                  bounce: 0,
                }}
              >
                {isExpanded ? (
                  <Check className={cn("text-neutral-500", compact ? "size-4" : "size-5")} />
                ) : (
                  <Pencil className={cn("text-neutral-500", compact ? "size-4" : "size-5")} />
                )}
              </motion.div>
            </AnimatePresence>
          </button>
        </motion.div>
      </motion.div>
    </MotionConfig>
  );
};
