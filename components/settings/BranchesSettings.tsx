'use client'

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Plus, Trash2, Building2, MapPin, Layers, ChevronRight, ChevronDown } from "lucide-react"
import { toast } from "sonner"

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
  const [branches, setBranches] = useState<Branch[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [newBranchName, setNewBranchName] = useState("")
  const [newBranchAddress, setNewBranchAddress] = useState("")
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null)
  const [newDeptName, setNewDeptName] = useState("")

  const fetchBranches = async () => {
    try {
      const res = await fetch("/api/branches")
      const data = await res.json()
      if (data.branches) {
        setBranches(data.branches)
        if (defaultView === 'departments' && data.branches.length > 0) {
          // Auto-expand first branch if in departments view
          setExpandedBranch(data.branches[0].id)
          fetchDepartments(data.branches[0].id)
        }
      }
    } catch (error) {
      toast.error("Filiallarni yuklashda xatolik")
    } finally {
      setIsLoading(false)
    }
  }

  const fetchDepartments = async (branchId: string) => {
    try {
      const res = await fetch(`/api/departments?branchId=${branchId}`)
      const data = await res.json()
      if (data.departments) {
        setBranches(prev => prev.map(b => 
          b.id === branchId ? { ...b, departments: data.departments } : b
        ))
      }
    } catch (error) {
      toast.error("Bo'limlarni yuklashda xatolik")
    }
  }

  useEffect(() => {
    fetchBranches()
  }, [])

  const handleCreateBranch = async () => {
    if (!newBranchName) return
    try {
      const res = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newBranchName, address: newBranchAddress }),
      })
        if (res.ok) {
          toast.success("Filial yaratildi")
          setNewBranchName("")
          setNewBranchAddress("")
          fetchBranches()
          window.dispatchEvent(new CustomEvent('crm:branches-updated'))
        } else {
        const data = await res.json()
        toast.error(data.error || "Xatolik yuz berdi")
      }
    } catch (error) {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleDeleteBranch = async (id: string) => {
    if (!confirm("Haqiqatan ham ushbu filialni o'chirmoqchimisiz?")) return
    try {
      const res = await fetch(`/api/branches/${id}`, { method: "DELETE" })
        if (res.ok) {
          toast.success("Filial o'chirildi")
          fetchBranches()
          window.dispatchEvent(new CustomEvent('crm:branches-updated'))
        }
    } catch (error) {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleCreateDept = async (branchId: string) => {
    if (!newDeptName) return
    try {
      const res = await fetch("/api/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId, name: newDeptName }),
      })
        if (res.ok) {
          toast.success("Bo'lim yaratildi")
          setNewDeptName("")
          fetchDepartments(branchId)
          window.dispatchEvent(new CustomEvent('crm:branches-updated'))
        }
    } catch (error) {
      toast.error("Xatolik yuz berdi")
    }
  }

  const handleDeleteDept = async (branchId: string, deptId: string) => {
    try {
      const res = await fetch(`/api/departments/${deptId}`, { method: "DELETE" })
        if (res.ok) {
          toast.success("Bo'lim o'chirildi")
          fetchDepartments(branchId)
          window.dispatchEvent(new CustomEvent('crm:branches-updated'))
        }
    } catch (error) {
      toast.error("Xatolik yuz berdi")
    }
  }

  const toggleBranch = (branchId: string) => {
    if (expandedBranch === branchId) {
      setExpandedBranch(null)
    } else {
      setExpandedBranch(branchId)
      fetchDepartments(branchId)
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border border-border rounded-lg bg-muted">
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
              <div className="md:col-span-2 flex justify-end">
                <Button onClick={handleCreateBranch} disabled={!newBranchName}>
                  <Plus className="w-4 h-4 mr-2" />
                  Filial qo'shish
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {isLoading ? (
              <div className="text-center py-4 text-muted-foreground">Yuklanmoqda...</div>
            ) : branches.length === 0 ? (
              <div className="text-center py-4 text-muted-foreground border rounded-lg border-dashed">
                Hozircha filiallar mavjud emas.
              </div>
            ) : (
              branches.map(branch => (
                <div key={branch.id} className="border border-border rounded-lg overflow-hidden">
                  <div 
                    className="flex items-center justify-between p-4 bg-card cursor-pointer hover:bg-muted transition-colors"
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
                      <div className="text-xs text-muted-foreground flex items-center gap-3">
                        <span className="bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-1 rounded">
                          {branch._count.departments} bo'lim
                        </span>
                        {defaultView === 'branches' && (
                          <span className="bg-muted text-muted-foreground px-2 py-1 rounded">
                            {branch._count.members} hodim
                          </span>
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
                    <div className="p-4 bg-muted border-t border-border space-y-4">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground">Ichki bo'limlar</span>
                      </div>

                      <div className="space-y-2">
                        {branch.departments?.map(dept => (
                          <div key={dept.id} className="flex items-center justify-between bg-card p-2 px-3 rounded border border-border text-sm">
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
                          <div className="text-xs text-muted-foreground italic px-1">Bo'limlar mavjud emas</div>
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
                </div>
              ))
            )}
          </div>
        </CardContent>
    </Card>
  )
}
