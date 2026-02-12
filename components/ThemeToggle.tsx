"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Moon, SunMedium } from "lucide-react";

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Yorug' rejimga o'tish" : "Tungi rejimga o'tish"}
      className="inline-flex h-9 w-9 items-center justify-center text-xs font-medium cursor-pointer"
    >
      {isDark ? (
        <Moon className="h-4 w-4 text-white" />
      ) : (
        <SunMedium className="h-4 w-4 text-yellow-400" />
      )}
    </button>
  );
}


