import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileEdit, Filter } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiRequest } from '../../lib/api';
import {
  formatDateId,
  formatDurationMinutes,
  formatTimeWib,
  getMonthStartWibYmd,
  getTodayWibYmd,
  resolveAttendanceDisplayStatus,
} from '../../lib/utils';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  Label,
  Select,
  Skeleton,
  StatusText,
} from '../ui/primitives';

interface OwnAttendanceItem {
  id: string;
  attendanceDate: string;
  officeName: string;
  checkInAt: string | null;
  checkInLatitude: number | null;
  checkInLongitude: number | null;
  checkInDistanceMeters: number | null;
  checkOutAt: string | null;
  checkOutDistanceMeters: number | null;
  status: string;
  isLate: boolean;
  lateMinutes: number;
  workDurationMinutes: number;
  overtimeMinutes: number;
  notes: string | null;
}

export function MyAttendancePage({
  onRequestCorrectionForDate,
}: {
  onRequestCorrectionForDate: (dateYmd: string, attendanceId: string) => void;
}) {
  const [startDate, setStartDate] = useState(getMonthStartWibYmd());
  const [endDate, setEndDate] = useState(getTodayWibYmd());
  const [statusFilter, setStatusFilter] = useState('all');

  const [items, setItems] = useState<OwnAttendanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const qs = new URLSearchParams({
        startDate,
        endDate,
        status: statusFilter,
      });
      const res = await apiRequest<{ items: OwnAttendanceItem[] }>(
        `/api/attendance/my-history?${qs.toString()}`
      );
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat absensi.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, statusFilter]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const recap = useMemo(() => {
    const totalPresent = items.filter((i) =>
      ['present', 'late', 'working'].includes(i.status)
    ).length;
    const totalLate = items.filter((i) => i.isLate).length;
    const totalMinutes = items.reduce((acc, i) => acc + (i.workDurationMinutes || 0), 0);
    const totalOvertime = items.reduce((acc, i) => acc + (i.overtimeMinutes || 0), 0);
    return { totalPresent, totalLate, totalMinutes, totalOvertime };
  }, [items]);

  const handleDownloadCsv = () => {
    const rows = items.map((r) => ({
      Tanggal: r.attendanceDate,
      'Lokasi Kantor': r.officeName,
      'Jam Check-In (WIB)': formatTimeWib(r.checkInAt),
      'Jam Check-Out (WIB)': formatTimeWib(r.checkOutAt),
      'Jarak Check-In (m)': r.checkInDistanceMeters != null ? Math.round(r.checkInDistanceMeters) : '',
      'Durasi Kerja (Menit)': r.workDurationMinutes,
      'Lembur (Menit)': r.overtimeMinutes,
      'Status Kehadiran': resolveAttendanceDisplayStatus(r).label,
      'Keterlambatan (Menit)': r.lateMinutes,
      Catatan: r.notes || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riwayat-absensi-saya-${startDate}-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Recap Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Hari Kehadiran</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {recap.totalPresent} Hari
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Akumulasi Jam Kerja</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatDurationMinutes(recap.totalMinutes)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Frekuensi Terlambat</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {recap.totalLate} Kali
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Akumulasi Lembur</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {formatDurationMinutes(recap.totalOvertime)}
          </p>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <div>
              <Label htmlFor="own-start">Dari Tanggal</Label>
              <Input
                id="own-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="own-end">Sampai Tanggal</Label>
              <Input
                id="own-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="own-status">Status Kehadiran</Label>
              <Select
                id="own-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Semua Status</option>
                <option value="present">Hadir Tepat Waktu</option>
                <option value="late">Terlambat</option>
                <option value="working">Sedang Bekerja</option>
                <option value="izin">Izin</option>
                <option value="cuti">Cuti</option>
                <option value="sakit">Sakit</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={loadHistory}>
              <Filter className="h-4 w-4" />
              Terapkan
            </Button>
            <Button
              variant="secondary"
              disabled={items.length === 0}
              onClick={handleDownloadCsv}
            >
              <Download className="h-4 w-4" />
              Unduh CSV
            </Button>
          </div>
        </div>

        {error && <ErrorBanner message={error} onRetry={loadHistory} />}

        {loading ? (
          <div className="space-y-2 pt-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Tidak Ada Riwayat pada Rentang Ini"
            description="Ubah rentang tanggal filter atau lakukan absensi harian untuk menampilkan rekap jam kerja."
          />
        ) : (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">Tanggal</th>
                  <th className="py-3 px-3">Kantor</th>
                  <th className="py-3 px-3">Check-in</th>
                  <th className="py-3 px-3">Check-out</th>
                  <th className="py-3 px-3 text-right">Jarak GPS</th>
                  <th className="py-3 px-3 text-right">Durasi</th>
                  <th className="py-3 px-3">Status &amp; Keterlambatan</th>
                  <th className="py-3 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {items.map((row) => {
                  const st = resolveAttendanceDisplayStatus(row);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">
                        {formatDateId(row.attendanceDate)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {row.officeName}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {formatTimeWib(row.checkInAt)}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {formatTimeWib(row.checkOutAt)}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 text-right tabular-nums whitespace-nowrap">
                        {row.checkInDistanceMeters != null
                          ? `${Math.round(row.checkInDistanceMeters)}m`
                          : '—'}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-800 text-right tabular-nums whitespace-nowrap">
                        {formatDurationMinutes(row.workDurationMinutes)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <StatusText tone={st.tone} label={st.label} />
                          {row.lateMinutes > 0 && (
                            <span className="text-amber-700 font-mono tabular-nums">
                              · +{row.lateMinutes}m
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onRequestCorrectionForDate(row.attendanceDate, row.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <FileEdit className="h-3.5 w-3.5" />
                          Koreksi
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
