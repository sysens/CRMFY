'use client';

import React, { useState, useEffect } from 'react';
import { 
  History, 
  ChevronLeft, 
  ChevronRight,
  Clock,
  Info,
  RefreshCw
} from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

interface AuditLog {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  payload: JsonObject | null;
  ipAddress: string | null;
  createdAt: string;
  user: {
    name: string | null;
    email: string;
  } | null;
}

export default function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const limit = 20;
  const REDACTED_KEYS = new Set(['password', 'passwordHash', 'token', 'secret', 'accessToken', 'refreshToken', 'authorization'])

  const sanitizePayload = (value: JsonValue, depth: number = 0): JsonValue => {
    if (depth > 6) return '[depth-limited]'
    if (typeof value === 'string') {
      return value.length > 400 ? `${value.slice(0, 400)}...[truncated]` : value
    }
    if (Array.isArray(value)) {
      return value.slice(0, 30).map((entry) => sanitizePayload(entry, depth + 1))
    }
    if (value && typeof value === 'object') {
      const sanitized: { [key: string]: JsonValue } = {}
      for (const [key, val] of Object.entries(value)) {
        sanitized[key] = REDACTED_KEYS.has(key) ? '[REDACTED]' : sanitizePayload(val as JsonValue, depth + 1)
      }
      return sanitized
    }
    return value
  }

    const fetchLogs = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('limit', limit.toString());
        params.set('offset', offset.toString());
        if (entityType) params.set('entityType', entityType);
        if (action) params.set('action', action);
        
        const res = await fetch(`/api/admin/audit?${params}`);
        const data = await res.json();
        
        if (res.ok) {
          setLogs(data.logs);
          setTotal(data.total);
        } else {
          toast.error(data.error || 'Loglarni yuklashda xatolik');
        }
      } catch {
        toast.error('Loglarni yuklashda xatolik');
      } finally {
        setLoading(false);
      }
    };

  useEffect(() => {
    fetchLogs();
  }, [offset, entityType, action]);

    const getActionColor = (action: string) => {
      switch (action) {
        case 'CREATE': return 'bg-green-100 text-green-700';
        case 'UPDATE': return 'bg-blue-100 text-blue-700';
        case 'DELETE': return 'bg-red-100 text-red-700';
        case 'RESTORE': return 'bg-purple-100 text-purple-700';
        default: return 'bg-gray-100 text-gray-700';
      }
    };

    const getActionLabel = (action: string) => {
      switch (action) {
        case 'CREATE': return 'Yaratish';
        case 'UPDATE': return 'Tahrirlash';
        case 'DELETE': return "O'chirish";
        case 'RESTORE': return 'Tiklash';
        default: return action;
      }
    };

    const getEntityTypeLabel = (entityType: string | null) => {
      if (!entityType) return '-';
      switch (entityType) {
        case 'contact': return 'Kontakt';
        case 'deal': return 'Bitim';
        case 'task': return 'Vazifa';
        case 'pipeline': return 'Voronka';
        case 'stage': return 'Bosqich';
        case 'webform': return 'Veb-forma';
        case 'note': return 'Eslatma';
        case 'lead': return 'Lead';
        default: return entityType;
      }
    };

    const parseDetails = (payload: JsonObject | null): string => {
      if (!payload) return '-';
      try {
        return JSON.stringify(sanitizePayload(payload), null, 2);
      } catch {
        return '-';
      }
    };

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <History className="text-primary" />
              Tizim amallari tarixi
            </h1>
          <p className="text-muted-foreground">Tizimda foydalanuvchilar tomonidan amalga oshirilgan barcha o'zgarishlar.</p>
        </div>

          <div className="flex items-center gap-2">
            <select 
              className="p-2 border rounded-md text-sm bg-background"
              value={entityType}
              onChange={(e) => { setEntityType(e.target.value); setOffset(0); }}
            >
              <option value="">Barcha turlar</option>
              <option value="contact">Kontaktlar</option>
              <option value="deal">Bitimlar</option>
              <option value="task">Vazifalar</option>
              <option value="lead">Leadlar</option>
              <option value="pipeline">Voronkalar</option>
              <option value="stage">Bosqichlar</option>
              <option value="webform">Veb-formalar</option>
              <option value="note">Eslatmalar</option>
            </select>

            <select 
              className="p-2 border rounded-md text-sm bg-background"
              value={action}
              onChange={(e) => { setAction(e.target.value); setOffset(0); }}
            >
              <option value="">Barcha amallar</option>
              <option value="CREATE">Yaratish</option>
              <option value="UPDATE">Tahrirlash</option>
              <option value="DELETE">O'chirish</option>
              <option value="RESTORE">Tiklash</option>
            </select>

            <Button variant="outline" size="sm" onClick={fetchLogs} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
              Yangilash
            </Button>
          </div>
      </div>

      <Card className="overflow-hidden border-none shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-muted-foreground font-medium border-b">
              <tr>
                <th className="px-4 py-3">Vaqt</th>
                <th className="px-4 py-3">Foydalanuvchi</th>
                <th className="px-4 py-3">Amal</th>
                <th className="px-4 py-3">Ob'ekt turi</th>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Tafsilotlar</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={6} className="px-4 py-4 h-12 bg-gray-50/50"></td>
                  </tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Hech qanday ma'lumot topilmadi.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Clock size={14} />
                        {format(new Date(log.createdAt), 'dd.MM.yyyy HH:mm')}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">
                            {log.user?.name?.[0] || log.user?.email?.[0]?.toUpperCase() || '?'}
                          </div>
                          <div>
                              <div className="font-medium">{log.user?.name || "Noma'lum"}</div>
                            <div className="text-[10px] text-muted-foreground">{log.user?.email || '-'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase ${getActionColor(log.action)}`}>
                          {getActionLabel(log.action)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground font-medium text-[11px]">
                        {getEntityTypeLabel(log.entityType)}
                      </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                      {log.entityId || '-'}
                    </td>
                    <td className="px-4 py-3">
                          {log.payload ? (
                            <div className="group relative">
                              <button className="text-primary hover:underline flex items-center gap-1">
                                <Info size={14} /> Ko'rish
                              </button>
                              <div className="absolute right-0 bottom-full mb-2 hidden group-hover:block z-50">
                                <Card className="p-3 w-80 shadow-xl border bg-popover text-popover-foreground">
                                  <pre className="text-[10px] whitespace-pre-wrap font-mono max-h-40 overflow-y-auto">
                                    {parseDetails(log.payload)}
                                  </pre>
                                </Card>
                              </div>
                            </div>
                          ) : '-'}
                        </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 border-t flex items-center justify-between bg-muted/20">
            <p className="text-xs text-muted-foreground">
              {total > 0 ? (
                <>Jami: <span className="font-medium text-foreground">{total}</span> tadan {offset + 1}-{Math.min(offset + limit, total)} ko'rsatilmoqda</>
              ) : (
                <>Hech qanday yozuv topilmadi</>
              )}
            </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
            >
              <ChevronLeft size={16} /> Oldingi
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + limit >= total || loading}
              onClick={() => setOffset(offset + limit)}
            >
              Keyingi <ChevronRight size={16} />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
