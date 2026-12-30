import { cn } from "@/lib/utils";
import { Trash2, Undo2 } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

interface ShimmerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

export function ShimmerButton({ children, className, ...props }: ShimmerButtonProps) {
  return (
    <button
      className={cn(
        "relative overflow-hidden px-6 py-3 rounded-lg font-medium",
        "bg-primary text-white",
        "hover:shadow-lg transition-shadow duration-300",
        "group",
        className
      )}
      {...props}
    >
      <span className="relative z-10">{children}</span>
      <div
        className={cn(
          "absolute inset-0 -translate-x-full",
          "bg-linear-to-r from-transparent via-white/20 to-transparent",
          "group-hover:translate-x-full transition-transform duration-700"
        )}
      />
    </button>
  );
}

interface TimedUndoActionProps {
  className?: string;
  deleteLabel?: string;
  disabled?: boolean;
  icon?: ReactNode;
  initialSeconds?: number;
  onConfirm?: () => Promise<void> | void;
  onImmediateDelete?: () => Promise<void> | void;
  /** Ortga sanash boshlansa `true`, tugasa yoki bekor qilinsa `false` */
  onPendingChange?: (pending: boolean) => void;
  undoLabel?: string;
}

export function TimedUndoAction({
  className,
  deleteLabel = "O'chirish",
  disabled = false,
  icon,
  initialSeconds = 8,
  onConfirm,
  onImmediateDelete,
  onPendingChange,
  undoLabel = "Bekor qilish",
}: TimedUndoActionProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [countDown, setCountDown] = useState(initialSeconds);

  useEffect(() => {
    onPendingChange?.(isDeleting);
  }, [isDeleting, onPendingChange]);

  useEffect(() => {
    if (!isDeleting) return;

    const interval = window.setInterval(() => {
      setCountDown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setIsDeleting(false);
          void onConfirm?.();
          return initialSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [initialSeconds, isDeleting, onConfirm]);

  const handleClick = () => {
    if (disabled) return;
    if (isDeleting) {
      setIsDeleting(false);
      setCountDown(initialSeconds);
      return;
    }
    setCountDown(initialSeconds);
    setIsDeleting(true);
  };

  const handleImmediateDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    setIsDeleting(false);
    setCountDown(initialSeconds);
    void onImmediateDelete?.();
  };

  return (
    <MotionConfig transition={{ type: "spring", stiffness: 260, damping: 23 }}>
      <motion.button
        type="button"
        onClick={handleClick}
        disabled={disabled}
        className={cn(
          "inline-flex items-center justify-center overflow-hidden rounded-full bg-red-500 text-neutral-50 shadow-sm disabled:cursor-not-allowed disabled:opacity-60",
          isDeleting && "bg-red-500/10 text-red-500 dark:bg-red-500/20",
          className
        )}
        animate={{ width: isDeleting ? 188 : 132 }}
      >
        <span className={cn("flex h-10 items-center justify-center gap-2 px-4 text-sm font-semibold", isDeleting && "px-2")}>
          <AnimatePresence mode="popLayout">
            {isDeleting ? (
              <motion.span
                key="undo"
                className="rounded-full bg-red-500 p-1.5 text-neutral-50 cursor-pointer"
                initial={{ opacity: 0, filter: "blur(3px)" }}
                animate={{ opacity: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, filter: "blur(3px)" }}
                onClick={onImmediateDelete ? handleImmediateDelete : undefined}
                title={onImmediateDelete ? "Darhol o'chirish" : undefined}
              >
                {onImmediateDelete ? <Trash2 className="h-4 w-4" /> : (icon ?? <Undo2 className="h-4 w-4" />)}
              </motion.span>
            ) : null}
          </AnimatePresence>
          <AnimatedUndoText text={isDeleting ? undoLabel : deleteLabel} />
          <AnimatePresence mode="popLayout">
            {isDeleting ? (
              <motion.span
                key="counter"
                className="rounded-full bg-red-500 px-2 py-0.5 text-sm font-bold tabular-nums text-neutral-50"
                initial={{ opacity: 0, y: -8, filter: "blur(2px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: 8, filter: "blur(2px)" }}
              >
                {countDown}
              </motion.span>
            ) : null}
          </AnimatePresence>
        </span>
      </motion.button>
    </MotionConfig>
  );
}

function AnimatedUndoText({ text }: { text: string }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={text}
        className="whitespace-nowrap"
        initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -8, filter: "blur(2px)" }}
      >
        {text}
      </motion.span>
    </AnimatePresence>
  );
}
