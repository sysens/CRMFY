'use client'

import { Building2, GraduationCap, Pencil, Trash2, MoreVertical, BookOpen, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import type { University, Faculty, Program } from './types'

interface UniversityCardProps {
  university: University
  onEdit: (u: University) => void
  onDelete: (id: string) => void
  onAddFaculty: (u: University) => void
  onEditFaculty: (u: University, f: Faculty) => void
  onAddProgram: (u: University) => void
  onEditProgram: (u: University, p: Program) => void
}

export function UniversityCard({
  university: uni,
  onEdit,
  onDelete,
  onAddFaculty,
  onEditFaculty,
  onAddProgram,
  onEditProgram,
}: UniversityCardProps) {
  return (
    <Card className={!uni.isActive ? 'opacity-60' : ''}>
      <CardHeader className="flex flex-row items-start justify-between pb-2">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-orange-500/10 rounded-lg">
            <Building2 className="w-5 h-5 text-orange-500" />
          </div>
          <CardTitle className="text-lg">{uni.name}</CardTitle>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <MoreVertical className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onEdit(uni)}>
              <Pencil className="w-4 h-4 mr-2" />Tahrirlash
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDelete(uni.id)} className="text-destructive">
              <Trash2 className="w-4 h-4 mr-2" />O&apos;chirish
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2 mb-3">
          <BookOpen className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
          <span className="text-sm font-medium">Fakultetlar</span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onAddFaculty(uni)}>
            <Plus className="w-3 h-3 mr-1" />Qo&apos;shish
          </Button>
        </div>
        <div className="flex flex-wrap gap-1 mb-3">
          {(uni.faculties || []).length === 0 ? (
            <span className="text-xs text-neutral-500 dark:text-neutral-400">Fakultet yo&apos;q</span>
          ) : (
            (uni.faculties || []).map((f) => (
              <Badge key={f.id} variant="secondary" className="text-xs flex items-center gap-1">
                {f.name}
                <button
                  type="button"
                  onClick={() => onEditFaculty(uni, f)}
                  className="hover:text-neutral-950 dark:hover:text-neutral-50 rounded"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              </Badge>
            ))
          )}
        </div>
        <div className="flex items-center gap-2 mb-3">
          <GraduationCap className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
          <span className="text-sm font-medium">Dasturlar</span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onAddProgram(uni)}>
            <Plus className="w-3 h-3 mr-1" />Qo&apos;shish
          </Button>
          {uni._count && (
            <Badge variant="secondary">{uni._count.applications} ariza</Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {uni.programs.length === 0 ? (
            <span className="text-xs text-neutral-500 dark:text-neutral-400">Dastur yo&apos;q</span>
          ) : (
            uni.programs.map((p) => (
              <Badge
                key={p.id}
                variant="outline"
                className="text-xs flex items-center gap-1 cursor-pointer"
                onClick={() => onEditProgram(uni, p)}
              >
                {p.name}
                <Pencil className="w-3 h-3" />
              </Badge>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}
