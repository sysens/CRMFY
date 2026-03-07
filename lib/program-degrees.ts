export interface ProgramDegreeChoice {
  value: string
  label: string
}

export const DEFAULT_PROGRAM_DEGREE_NAMES = [
  "Bakalavr",
  "Magistr",
  "Doktorantura",
  "Associate",
  "Sertifikat",
  "Til kursi",
] as const

export const DEFAULT_PROGRAM_DEGREE_OPTIONS: ProgramDegreeChoice[] =
  DEFAULT_PROGRAM_DEGREE_NAMES.map((name) => ({
    value: name,
    label: name,
  }))

export function normalizeProgramDegreeName(value: string): string {
  return value.trim().replace(/\s+/g, " ")
}

export function deriveProgramDegreeOptions(
  programs: ReadonlyArray<{ degree?: string | null }>
): ProgramDegreeChoice[] {
  const seen = new Set<string>()
  const options: ProgramDegreeChoice[] = []

  for (const program of programs) {
    const degreeName = normalizeProgramDegreeName(program.degree ?? "")
    if (!degreeName || seen.has(degreeName.toLocaleLowerCase())) {
      continue
    }

    seen.add(degreeName.toLocaleLowerCase())
    options.push({
      value: degreeName,
      label: degreeName,
    })
  }

  return options.sort((left, right) => left.label.localeCompare(right.label, "uz"))
}
