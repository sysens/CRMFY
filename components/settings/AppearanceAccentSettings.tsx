"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
        <CardTitle>Asosiy rang</CardTitle>
        <CardDescription>Tugmalar, fokus va aktiv holatlarga qo'llanadi.</CardDescription>
      </CardHeader>
      <CardContent>
        <div role="group" aria-label="Asosiy rang" className="flex flex-wrap gap-3">
          {ACCENT_COLOR_OPTIONS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-label={`${item.label} rangi`}
              aria-pressed={selectedColor === item.value}
              title={item.label}
              className={cn(
                "size-9 rounded-full ring-offset-(--chat-panel) transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
                selectedColor === item.value && "ring-2 ring-primary ring-offset-3"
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
