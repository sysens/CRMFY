"use client"

import { Palette } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { ACCENT_COLOR_OPTIONS, normalizeAccentColor } from "@/lib/theme/accent-colors"

interface AppearanceAccentSettingsProps {
  accentColor: string
  onAccentColorChange: (color: string) => void
}

export function AppearanceAccentSettings({
  accentColor,
  onAccentColorChange,
}: AppearanceAccentSettingsProps) {
  const selectedColor = normalizeAccentColor(accentColor)

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Palette className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
          <div>
            <CardTitle>Rang sozlamasi</CardTitle>
            <CardDescription>Asosiy rang tugmalar, fokus va aktiv holatlarga qo'llanadi.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label>Asosiy rang</Label>
        <div className="grid max-w-xl grid-cols-10 gap-2 rounded-2xl border border-border/70 bg-neutral-50/45 p-3 dark:bg-neutral-950/45">
          {ACCENT_COLOR_OPTIONS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-label={`${item.label} rangi`}
              aria-pressed={selectedColor === item.value}
              title={item.label}
              className={cn(
                "h-7 w-7 rounded-full border border-white/30 shadow-sm ring-offset-background transition-transform hover:scale-110",
                selectedColor === item.value && "ring-2 ring-primary ring-offset-2"
              )}
              style={{ backgroundColor: item.value }}
              onClick={() => onAccentColorChange(item.value)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
