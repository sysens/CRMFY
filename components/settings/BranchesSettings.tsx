'use client'

import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Plus, Trash2, Building2, MapPin, Layers, ChevronRight, ChevronDown } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/client/api"

interface Department {
  id: string
  name: string
}

interface Branch {
  id: string
  name: string
  address: string | null
  _count: {
    members: number
    departments: number
  }
  departments?: Department[]
}

interface BranchesSettingsProps {
  defaultView?: 'branches' | 'departments'
}

export default function BranchesSettings({ defaultView = 'branches' }: BranchesSettingsProps) {
  const { confirmAsync } = useConfirmDialog()
  const [branches, setBranches] = useState<Branch[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [newBranchName, setNewBranchName] = useState("")
  const [newBranchAddress, setNewBranchAddress] = useState("")
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null)
  const [newDeptName, setNewDeptName] = useState("")

  const fetchDepartments = useCallback(async (branchId: string) => {
    try {
      const res = await fetch(`/api/departments?branchId=${branchId}`)
      const data = await res.json()
      if (data.departments) {
        setBranches(prev => prev.map(b => 
          b.id === branchId ? { ...b, departments: data.departments } : b
        ))
      }
    } catch {
      toast.error("Bo'limlarni yuklashda xatolik")
    }
  }, [])

  const fetchBranches = useCallback(async () => {
    try {
      const res = await fetch("/api/branches")
      const data = await res.json()
      if (data.branches) {
        setBranches(data.branches)
        if (defaultView === 'departments' && data.branches.length > 0) {
          // Auto-expand first branch if in departments view
          setExpandedBranch(data.branches[0].id)
          void fetchDepartments(data.branches[0].id)
        }
      }
    } catch {
      toast.error("Filiallarni yuklashda xatolik")
    } finally {
      setIsLoading(false)
    }
  }, [defaultView, fetchDepartments])

  useEffect(() => {
    void fetchBranches()
  }, [fetchBranches])

  const handleCreateBranch = async () => {
    if (!newBranchName) return
    try {
      await api.request("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newBranchName, address: newBranchAddress }),
      })
      toast.success("Filial yaratildi")
      setNewBranchName("")
      setNewBranchAddress("")
      void fetchBranches()
      window.dispatchEvent(new CustomEvent('crm:branches-updated'))
    } catch {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleDeleteBranch = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Filialni o'chirish",
      message: "Haqiqatan ham ushbu filialni o'chirmoqchimisiz?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    try {
      await api.request(`/api/branches/${id}`, { method: "DELETE" })
      toast.success("Filial o'chirildi")
      void fetchBranches()
      window.dispatchEvent(new CustomEvent('crm:branches-updated'))
    } catch {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleCreateDept = async (branchId: string) => {
    if (!newDeptName) return
    try {
      await api.request("/api/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId, name: newDeptName }),
      })
      toast.success("Bo'lim yaratildi")
      setNewDeptName("")
      void fetchDepartments(branchId)
      window.dispatchEvent(new CustomEvent('crm:branches-updated'))
    } catch {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleDeleteDept = async (branchId: string, deptId: string) => {
    try {
      await api.request(`/api/departments/${deptId}`, { method: "DELETE" })
      toast.success("Bo'lim o'chirildi")
      void fetchDepartments(branchId)
      window.dispatchEvent(new CustomEvent('crm:branches-updated'))
    } catch {
      toast.error("Xatolik yuz berdi")
    }
  }

  const toggleBranch = (branchId: string) => {
    if (expandedBranch === branchId) {
      setExpandedBranch(null)
    } else {
      setExpandedBranch(branchId)
      void fetchDepartments(branchId)
    }
  }

  return (
    <Card>
      <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {defaultView === 'branches' ? (
              <>
                <Building2 className="w-5 h-5 text-indigo-600" />
                Filiallar
              </>
            ) : (
              <>
                <Layers className="w-5 h-5 text-indigo-600" />
                Bo'limlar
              </>
            )}
          </CardTitle>
          <CardDescription>
            {defaultView === 'branches' 
              ? "Kompaniya filiallarini yarating va boshqaring."
              : "Filiallar tarkibidagi ichki bo'limlarni boshqaring."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {defaultView === 'branches' && (
            <Card className="border-border/70 bg-muted/20 shadow-none">
              <CardHeader className="pb-4">
                <CardTitle className="text-base">Yangi filial</CardTitle>
                <CardDescription>Nom va ixtiyoriy manzilni kiriting, keyin filialni yarating.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Filial nomi</Label>
                    <Input 
                      placeholder="Masalan: Toshkent filiali" 
                      value={newBranchName} 
                      onChange={e => setNewBranchName(e.target.value)} 
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Manzil (ixtiyoriy)</Label>
                    <Input 
                      placeholder="Masalan: Chilonzor 1-mavze" 
                      value={newBranchAddress} 
                      onChange={e => setNewBranchAddress(e.target.value)} 
                    />
                  </div>
                  <div className="flex justify-end md:col-span-2">
                    <Button onClick={handleCreateBranch} disabled={!newBranchName} className="gap-2">
                      <Plus className="h-4 w-4" />
                      Filial qo&apos;shish
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="space-y-4">
            {isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={index} className="h-16 w-full" />
                ))}
              </div>
            ) : branches.length === 0 ? (
              <div className="text-center py-4 text-muted-foreground border rounded-lg border-dashed">
                Hozircha filiallar mavjud emas.
              </div>
            ) : (
              branches.map(branch => (
                <Card key={branch.id} className="overflow-hidden border-border/70 bg-card/95 shadow-none">
                  <div 
                    className="flex cursor-pointer items-center justify-between p-4 transition-colors hover:bg-muted/40"
                    onClick={() => toggleBranch(branch.id)}
                  >
                    <div className="flex items-center gap-4">
                      {(expandedBranch === branch.id || defaultView === 'departments') ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                      <div>
                        <h4 className="font-medium text-foreground">{branch.name}</h4>
                        {branch.address && defaultView === 'branches' && (
                          <div className="flex items-center text-xs text-muted-foreground mt-1">
                            <MapPin className="w-3 h-3 mr-1" />
                            {branch.address}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        <Badge variant="outline" className="text-indigo-700 dark:text-indigo-300">
                          {branch._count.departments} bo'lim
                        </Badge>
                        {defaultView === 'branches' && (
                          <Badge variant="secondary">
                            {branch._count.members} hodim
                          </Badge>
                        )}
                      </div>
                      {defaultView === 'branches' && (
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeleteBranch(branch.id)
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {(expandedBranch === branch.id || defaultView === 'departments') && (
                    <div className="space-y-4 border-t border-border/70 bg-muted/20 p-4">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground">Ichki bo'limlar</span>
                      </div>

                      <div className="space-y-2">
                        {branch.departments?.map(dept => (
                          <div key={dept.id} className="flex items-center justify-between rounded-lg border border-border/70 bg-background/80 p-2 px-3 text-sm">
                            <span>{dept.name}</span>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-7 w-7 text-muted-foreground hover:text-red-500"
                              onClick={() => handleDeleteDept(branch.id, dept.id)}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        ))}
                        {(!branch.departments || branch.departments.length === 0) && (
                          <div className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-xs italic text-muted-foreground">
                            Bo&apos;limlar mavjud emas
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <Input 
                          placeholder="Yangi bo'lim nomi (masalan: Sotuv)" 
                          className="bg-background text-sm" 
                          value={expandedBranch === branch.id || defaultView === 'departments' ? newDeptName : ''}
                          onChange={e => setNewDeptName(e.target.value)}
                        />
                        <Button size="sm" onClick={() => handleCreateDept(branch.id)} disabled={!newDeptName}>
                          Qo'shish
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        </CardContent>
    </Card>
  )
}
