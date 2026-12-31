'use client'

import { useCallback, useEffect, useState } from "react"
import { Building2, Layers, Plus } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/lib/client/api"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { OrgUnitFormDialog } from "./org-structure/OrgUnitFormDialog"
import { OrgUnitTree } from "./org-structure/OrgUnitTree"
import type { OrgStructureResponse, OrgUnitData, OrgUnitFormValues, OrgUnitTreeData } from "./org-structure/types"

interface OrgStructureSettingsProps {
  defaultView?: "branches" | "departments"
  canEdit?: boolean
}

const DEFAULT_FORM: OrgUnitFormValues = {
  type: "BRANCH",
  name: "",
  parentId: null,
  branchId: null,
  managerUserId: null,
  sortOrder: 0,
  isActive: true,
  address: null,
}

function getViewCopy(defaultView: "branches" | "departments") {
  if (defaultView === "departments") {
    return {
      title: "Bo'limlar",
      description: "Agentlikdagi Call Center, Sotuv, Hujjatlar kabi bo'limlarni boshqaring.",
      createLabel: "Yangi bo'lim",
      createSuccess: "Bo'lim yaratildi",
      updateSuccess: "Bo'lim yangilandi",
      deleteTitle: "Bo'limni o'chirish",
      deleteSuccess: "Bo'lim o'chirildi",
      dialogCreateTitle: "Yangi bo'lim",
      dialogEditTitle: "Bo'limni tahrirlash",
    }
  }

  return {
    title: "Filiallar",
    description: "Agentlik filiallarini va ularning ichki bo'limlarini boshqaring.",
    createLabel: "Yangi filial",
    createSuccess: "Filial yaratildi",
    updateSuccess: "Filial yangilandi",
    deleteTitle: "Filialni o'chirish",
    deleteSuccess: "Filial o'chirildi",
    dialogCreateTitle: "Yangi filial",
    dialogEditTitle: "Filialni tahrirlash",
  }
}

/** Ro'yxatda filial ham, bo'lim ham bor: tahrirlash va o'chirish matni bo'limga emas, tuzilma turiga bog'liq */
function getUnitCopy(unit: OrgUnitTreeData) {
  return getViewCopy(unit.type === "BRANCH" ? "branches" : "departments")
}

export default function OrgStructureSettings({ defaultView = "branches", canEdit = true }: OrgStructureSettingsProps) {
  const { confirmAsync } = useConfirmDialog()
  const viewCopy = getViewCopy(defaultView)
  const [data, setData] = useState<OrgStructureResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<OrgUnitTreeData | null>(null)
  const [form, setForm] = useState<OrgUnitFormValues>({
    ...DEFAULT_FORM,
    type: defaultView === "departments" ? "DEPARTMENT" : "BRANCH",
  })
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Filiallar va Bo'limlar tablari bitta komponent nusxasini ishlatadi: tab almashganda yana skelet ko'rinadi
  const [loadedView, setLoadedView] = useState(defaultView)
  if (loadedView !== defaultView) {
    setLoadedView(defaultView)
    setLoading(true)
    setLoadError(null)
  }

  const fetchStructure = useCallback(() =>
    fetch("/api/org-structure", { credentials: "include", cache: "no-store" }).then(async (response) => {
      const payload = (await response.json().catch(() => null)) as (OrgStructureResponse & { error?: string }) | null

      // Xato javobi ({ error }) ni OrgStructureResponse sifatida saqlab qo'ymaslik kerak — aks holda render yiqiladi.
      if (!response.ok || !payload || !Array.isArray(payload.flatUnits) || !Array.isArray(payload.units)) {
        const message =
          response.status === 401 || response.status === 403
            ? "Bu bo'limni ko'rish uchun ruxsatingiz yo'q"
            : (payload && typeof payload.error === "string" && payload.error) || `${viewCopy.title} yuklanmadi`
        setData(null)
        setLoadError(message)
        toast.error(message)
        return
      }

      setData(payload)
    }).catch(() => {
      setData(null)
      setLoadError(`${viewCopy.title} yuklanmadi`)
      toast.error(`${viewCopy.title} yuklanmadi`)
    }).finally(() => {
      setLoading(false)
    }), [viewCopy.title])

  const load = () => {
    setLoading(true)
    setLoadError(null)
    return fetchStructure()
  }

  useEffect(() => {
    void fetchStructure()
  }, [fetchStructure])

  const openCreate = () => {
    setEditing(null)
    setForm({
      ...DEFAULT_FORM,
      type: defaultView === "departments" ? "DEPARTMENT" : "BRANCH",
      parentId:
        defaultView === "departments"
          ? (data?.flatUnits.find((unit) => unit.type === "ROOT")?.id ?? null)
          : null,
    })
    setDialogOpen(true)
  }

  const openEdit = (unit: OrgUnitTreeData) => {
    if (unit.type === "ROOT") {
      return
    }

    // Bo'limning o'zida filial yozuvi yo'q — uning filiali yuqori bo'g'ini
    const branchUnit =
      unit.type === "DEPARTMENT" ? data?.flatUnits.find((candidate) => candidate.id === unit.parentId) : unit

    setEditing(unit)
    setForm({
      type: unit.type,
      name: unit.name,
      parentId: unit.parentId,
      branchId: branchUnit?.compatibility.branchId ?? null,
      managerUserId: unit.managerUserId,
      sortOrder: unit.sortOrder,
      isActive: unit.isActive,
      address: unit.address,
    })
    setDialogOpen(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      if (editing) {
        await api.request(`/api/org-structure/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        })
      } else {
        await api.request("/api/org-structure", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        })
      }
      toast.success(editing ? getUnitCopy(editing).updateSuccess : viewCopy.createSuccess)
      setDialogOpen(false)
      await load()
      window.dispatchEvent(new CustomEvent("crm:branches-updated"))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Saqlashda xatolik")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (unit: OrgUnitTreeData) => {
    const confirmed = await confirmAsync({
      title: getUnitCopy(unit).deleteTitle,
      message: `${unit.name} nomli tuzilmani o'chirmoqchimisiz?`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }

    try {
      await api.request(`/api/org-structure/${unit.id}`, { method: "DELETE" })
      toast.success(getUnitCopy(unit).deleteSuccess)
      await load()
      window.dispatchEvent(new CustomEvent("crm:branches-updated"))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "O'chirishda xatolik")
    }
  }

  const branchCount = data?.flatUnits?.filter((unit) => unit.type === "BRANCH").length ?? 0
  const departmentCount = data?.flatUnits?.filter((unit) => unit.type === "DEPARTMENT").length ?? 0

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <CardTitle className="flex items-center gap-2">
            {defaultView === "branches" ? <Building2 className="h-5 w-5 text-indigo-600" /> : <Layers className="h-5 w-5 text-indigo-600" />}
            {viewCopy.title}
          </CardTitle>
          <CardDescription>
            {viewCopy.description}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">{branchCount} filial</Badge>
          <Badge variant="outline">{departmentCount} bo'lim</Badge>
          {canEdit ? (
            <Button onClick={openCreate} disabled={!data}>
              <Plus className="mr-2 h-4 w-4" />
              {viewCopy.createLabel}
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {canEdit ? null : (
          <div className="rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
            {viewCopy.title}ni ko'rish mumkin, lekin o'zgartirish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
          </div>
        )}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400">
            <span>{loadError}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Qayta urinish
            </Button>
          </div>
        ) : (
          <OrgUnitTree units={data?.units ?? []} canEdit={canEdit} onEdit={openEdit} onDelete={handleDelete} />
        )}
      </CardContent>

      <OrgUnitFormDialog
        open={dialogOpen}
        title={editing ? getUnitCopy(editing).dialogEditTitle : viewCopy.dialogCreateTitle}
        values={form}
        members={data?.members ?? []}
        flatUnits={(data?.flatUnits ?? []) as OrgUnitData[]}
        editingType={editing?.type ?? null}
        fixedType={defaultView === "departments" ? "DEPARTMENT" : "BRANCH"}
        onOpenChange={setDialogOpen}
        onChange={setForm}
        onSubmit={handleSave}
        submitting={saving}
      />
    </Card>
  )
}
