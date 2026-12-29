import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTimeWib } from '../../lib/utils';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  Skeleton,
} from '../ui/primitives';

interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorName: string;
  actorCode: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [filterText, setFilterText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiRequest<{ items: AuditLogDto[] }>('/api/hrd/audit-logs?limit=150');
      setLogs(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat jejak audit keamanan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filtered = logs.filter((l) => {
    if (!filterText.trim()) return true;
    const q = filterText.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.entityType.toLowerCase().includes(q)
    );
  });

  return (
    <Card className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Jejak Audit Aktivitas Penting</h3>
            <p className="text-xs text-slate-500">
              Mencatat persetujuan/penolakan izin &amp; koreksi, perubahan lokasi geofence, jadwal
              kerja, perubahan role, dan penolakan GPS.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Input
            placeholder="Cari aksi atau pelaku..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-56"
          />
          <Button variant="outline" size="sm" onClick={loadLogs}>
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadLogs} />}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Tidak Ada Log Audit"
          description="Belum ada aktivitas yang cocok dengan kata kunci pencarian Anda."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 pr-4">Waktu Server (WIB)</th>
                <th className="py-3 px-3">Pelaku (Actor)</th>
                <th className="py-3 px-3">Aksi Sistem</th>
                <th className="py-3 px-3">Entitas</th>
                <th className="py-3 pl-3">Detail Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                  <td className="py-3 pr-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                    {formatDateTimeWib(item.createdAt)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <p className="font-semibold text-slate-900">{item.actorName}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {item.actorCode} · {item.actorRole.toUpperCase()}
                    </p>
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {item.action}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                    {item.entityType}
                  </td>
                  <td className="py-3 pl-3 font-mono text-[11px] text-slate-600 max-w-md break-words">
                    {item.metadata ? JSON.stringify(item.metadata) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
