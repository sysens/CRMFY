export interface Program {
  id: string
  name: string
  degree: string
  language: string
  durationYears: number
  tuitionFee: number | null
  currency: string
}

export interface Faculty {
  id: string
  name: string
}

export interface University {
  id: string
  name: string
  logoUrl: string | null
  description: string | null
  isActive: boolean
  programs: Program[]
  faculties: Faculty[]
  _count?: { applications: number }
}
