export interface AccentColorOption {
  label: string
  value: string
}

export const DEFAULT_ACCENT_COLOR = "#FF7A3F"

export const ACCENT_COLOR_OPTIONS: readonly AccentColorOption[] = [
  { label: "Orange", value: "#FF7A3F" },
  { label: "Amber", value: "#F59E0B" },
  { label: "Yellow", value: "#EAB308" },
  { label: "Lime", value: "#84CC16" },
  { label: "Green", value: "#22C55E" },
  { label: "Emerald", value: "#10B981" },
  { label: "Teal", value: "#14B8A6" },
  { label: "Cyan", value: "#06B6D4" },
  { label: "Sky", value: "#0EA5E9" },
  { label: "Blue", value: "#3B82F6" },
  { label: "Indigo", value: "#6366F1" },
  { label: "Violet", value: "#8B5CF6" },
  { label: "Purple", value: "#A855F7" },
  { label: "Fuchsia", value: "#D946EF" },
  { label: "Pink", value: "#EC4899" },
  { label: "Rose", value: "#F43F5E" },
  { label: "Red", value: "#EF4444" },
  { label: "Neutral", value: "#737373" },
  { label: "Zinc", value: "#71717A" },
  { label: "Slate", value: "#64748B" },
]

export const WORKFLOW_BOARD_COLORS: readonly string[] = [
  "#FF7A3F", "#F97316", "#EA580C", "#F59E0B", "#D97706", "#EAB308", "#CA8A04", "#A16207",
  "#EF4444", "#DC2626", "#F43F5E", "#E11D48", "#EC4899", "#DB2777", "#D946EF", "#C026D3",
  "#A855F7", "#9333EA", "#8B5CF6", "#7C3AED", "#6366F1", "#4F46E5", "#3B82F6", "#2563EB",
  "#0EA5E9", "#0284C7", "#06B6D4", "#0891B2", "#14B8A6", "#0D9488", "#10B981", "#059669",
  "#22C55E", "#16A34A", "#84CC16", "#65A30D", "#737373", "#525252", "#71717A", "#52525B",
  "#64748B", "#475569", "#78716C", "#57534E", "#8E8C89", "#77736E", "#6F766F", "#59645B",
]

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

export function normalizeAccentColor(value: string | null | undefined): string {
  const color = value?.trim()
  if (!color || !HEX_COLOR_PATTERN.test(color)) {
    return DEFAULT_ACCENT_COLOR
  }

  return color.toUpperCase()
}
