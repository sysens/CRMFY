"use client"

import { useEffect, useState } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Download, RefreshCcw, TrendingUp, DollarSign, Zap, Activity } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

interface RoiDataItem {
  source: string
  revenue: number
  spend: number
  profit: number
  roi: number
  dealCount: number
  [key: string]: string | number
}

interface StageStats {
  stageId: string
  stageName: string
  avgDaysInStage: number
  dealCount: number
}

interface VelocityData {
  averageVelocityDays: number
  stageStats: StageStats[]
}

interface HeatmapDataItem {
  day: number
  hour: number
  count: number
}

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899"]

const WEEKDAYS = ["Dush", "Sesh", "Chor", "Pay", "Jum", "Shan", "Yak"]

export default function AnalyticsPage() {
  const [loading, setLoading] = useState(true)
  const [roiData, setRoiData] = useState<RoiDataItem[]>([])
  const [velocityData, setVelocityData] = useState<VelocityData | null>(null)
  const [heatmapData, setHeatmapData] = useState<HeatmapDataItem[]>([])

  const fetchData = async () => {
    setLoading(true)
    try {
      const [roiRes, velocityRes, heatmapRes] = await Promise.all([
        fetch("/api/analytics/roi"),
        fetch("/api/analytics/sales-velocity"),
        fetch("/api/analytics/activity-heatmap"),
      ])

        const roiJson = await roiRes.json()
        const velocityJson = await velocityRes.json()
        const heatmapJson = await heatmapRes.json()

        if (roiRes.ok) {
          setRoiData(roiJson.roiData || [])
        }
        if (velocityRes.ok && velocityJson.averageVelocityDays !== undefined) {
          setVelocityData(velocityJson)
        }
        if (heatmapRes.ok && Array.isArray(heatmapJson)) {
          setHeatmapData(heatmapJson)
        }
    } catch (error) {
      console.error("Analitikani yuklashda xatolik:", error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  if (loading) {
    return (
      <div className="p-8 space-y-8">
        <div className="flex justify-between items-center">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-10 w-32" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Skeleton className="h-[400px]" />
          <Skeleton className="h-[400px]" />
        </div>
      </div>
    )
  }

  return (
    <div className="p-8 space-y-8">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Analitika va Hisobotlar</h1>
          <p className="text-muted-foreground">Savdo samaradorligi va marketing ROI bo'yicha batafsil tahlil.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchData}>
            <RefreshCcw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
          <Button size="sm">
            <Download className="mr-2 h-4 w-4" /> Eksport
          </Button>
        </div>
      </div>

      {/* KPI kartalar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-blue-500" /> Savdo tezligi
            </CardDescription>
            <CardTitle className="text-2xl">{velocityData?.averageVelocityDays?.toFixed(1) || 0} kun</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Bitimni yopish uchun o'rtacha vaqt</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-500" /> Jami daromad
            </CardDescription>
            <CardTitle className="text-2xl">
              {roiData.reduce((acc, curr) => acc + curr.revenue, 0).toLocaleString()} so'm
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Yutilgan bitimlardan</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-yellow-500" /> ROI
            </CardDescription>
            <CardTitle className="text-2xl">
                {(() => {
                  const totalSpend = roiData.reduce((acc, curr) => acc + curr.spend, 0)
                  const totalProfit = roiData.reduce((acc, curr) => acc + curr.profit, 0)
                  if (totalSpend <= 0) return "—"
                  return `${((totalProfit / totalSpend) * 100).toFixed(0)}%`
                })()}
              </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">O'rtacha marketing daromadi</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-purple-500" /> Konversiya
            </CardDescription>
            <CardTitle className="text-2xl">
              {roiData.reduce((acc, curr) => acc + curr.dealCount, 0)} ta yutilgan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Muvaffaqiyatli konversiyalar</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Manba bo'yicha ROI */}
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Manba bo'yicha marketing ROI</CardTitle>
            <CardDescription>Turli kanallar bo'yicha daromad va xarajatlar</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roiData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="source" />
                <YAxis />
                <Tooltip 
                    formatter={(value: number | undefined) => value !== undefined ? [`${value.toLocaleString()} so'm`, ""] : ["", ""]}
                    contentStyle={{ borderRadius: "8px", border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
                  />
                <Legend />
                <Bar dataKey="revenue" name="Daromad" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="spend" name="Xarajat" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Bosqich bo'yicha vaqt */}
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Bosqichdagi vaqt</CardTitle>
            <CardDescription>Bitimlar har bir bosqichda o'rtacha qancha vaqt turadi</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={velocityData?.stageStats || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="stageName" />
                <YAxis />
                <Tooltip 
                    formatter={(value: number | undefined) => value !== undefined ? [`${value.toFixed(1)} kun`, "O'rtacha vaqt"] : ["", ""]}
                    contentStyle={{ borderRadius: "8px", border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
                  />
                <Legend />
                <Line 
                  type="monotone" 
                  dataKey="avgDaysInStage" 
                  name="O'rtacha kun" 
                  stroke="#8b5cf6" 
                  strokeWidth={2}
                  dot={{ r: 4 }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Lead manbalari */}
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Lead manbalari</CardTitle>
            <CardDescription>Leadlar qayerdan kelmoqda</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px] flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={roiData}
                    dataKey="dealCount"
                    nameKey="source"
                    cx="50%"
                    cy="50%"
                    outerRadius={100}
                    fill="#8884d8"
                    label={({ name, percent }) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}
                >
                  {roiData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Faollik xaritasi */}
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Faollik xaritasi</CardTitle>
            <CardDescription>Xabarlar va bitim faolligi uchun eng band vaqtlar (So'nggi 30 kun)</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            {(() => {
              const maxCount = Math.max(...heatmapData.map(d => d.count), 1)
              return (
                <div className="flex flex-col h-full">
                  <div className="flex-1 grid grid-rows-[repeat(24,1fr)] gap-[2px]">
                    {Array.from({ length: 24 }).map((_, hour) => (
                      <div key={hour} className="grid grid-cols-7 gap-[2px]">
                        {Array.from({ length: 7 }).map((_, day) => {
                          const count = heatmapData.find(d => d.day === day && d.hour === hour)?.count || 0
                          const intensity = count / maxCount
                          return (
                            <div
                              key={day}
                              className="w-full h-full rounded-[2px] min-h-[8px]"
                              style={{
                                backgroundColor: count > 0 
                                  ? `rgba(59, 130, 246, ${0.15 + intensity * 0.85})` 
                                  : "hsl(var(--muted))"
                              }}
                              title={`${WEEKDAYS[day]}, ${hour}:00 - ${count} faollik`}
                            />
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between mt-2 text-[10px] text-muted-foreground">
                    {WEEKDAYS.map((day) => (
                      <span key={day} className="flex-1 text-center">{day}</span>
                    ))}
                  </div>
                </div>
              )
            })()}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
