import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Filter,
  Printer,
  Search,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { DepartmentDto } from '../../context/AuthContext';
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

interface ReportRow {
  id: string;
  attendanceDate: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  officeName: string;
  checkInAt: string | null;
  checkInLatitude: number | null;
  checkInLongitude: number | null;
  checkInDistanceMeters: number | null;
  checkOutAt: string | null;
  checkOutLatitude: number | null;
  checkOutLongitude: number | null;
  checkOutDistanceMeters: number | null;
  workDurationMinutes: number;
  overtimeMinutes: number;
  status: string;
  isLate: boolean;
  lateMinutes: number;
  notes: string | null;
}

interface SimpleEmployeeOption {
  id: string;
  employeeId: string;
  fullName: string;
}

export function ReportsPage() {
  const [startDate, setStartDate] = useState(getMonthStartWibYmd());
  const [endDate, setEndDate] = useState(getTodayWibYmd());
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<SimpleEmployeeOption[]>([]);

  const [items, setItems] = useState<ReportRow[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildFilterQuery = useCallback(
    (exportAll = false) => {
      const qs = new URLSearchParams({
        startDate,
        endDate,
        employeeId: employeeFilter,
        departmentId: departmentFilter,
        status: statusFilter,
        page: String(page),
        pageSize: '15',
      });
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      if (exportAll) qs.set('exportAll', 'true');
      return qs.toString();
    },
    [startDate, endDate, employeeFilter, departmentFilter, statusFilter, page, searchQuery]
  );

  const loadReports = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [repRes, masterRes, empRes] = await Promise.all([
        apiRequest<{ items: ReportRow[]; pagination: typeof pagination }>(
          `/api/hrd/reports?${buildFilterQuery(false)}`
        ),
        apiRequest<{ departments: DepartmentDto[] }>('/api/master-data'),
        apiRequest<{ items: SimpleEmployeeOption[] }>('/api/hrd/employees?page=1&pageSize=100'),
      ]);
      setItems(repRes.items);
      setPagination(repRes.pagination);
      setDepartments(masterRes.departments);
      setEmployeeOptions(empRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan absensi.');
    } finally {
      setLoading(false);
    }
  }, [buildFilterQuery]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const serializeForExport = (rows: ReportRow[]) =>
    rows.map((r) => ({
      Tanggal: r.attendanceDate,
      'ID Karyawan': r.employeeCode,
      'Nama Karyawan': r.employeeName,
      Departemen: r.departmentName,
      'Lokasi Kantor': r.officeName,
      'Jam Check-in (WIB)': formatTimeWib(r.checkInAt),
      'Jam Check-out (WIB)': formatTimeWib(r.checkOutAt),
      'Koordinat Check-in':
        r.checkInLatitude != null && r.checkInLongitude != null
          ? `${r.checkInLatitude.toFixed(5)}, ${r.checkInLongitude.toFixed(5)}`
          : '-',
      'Jarak dari Kantor (m)':
        r.checkInDistanceMeters != null ? Math.round(r.checkInDistanceMeters) : '-',
      'Durasi Kerja': formatDurationMinutes(r.workDurationMinutes),
      'Status Kehadiran': resolveAttendanceDisplayStatus(r).label,
      'Status Keterlambatan': r.isLate ? `Terlambat (${r.lateMinutes} menit)` : 'Tepat Waktu',
      Keterangan: r.notes || '-',
    }));

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(true);
    try {
      const fullRes = await apiRequest<{ items: ReportRow[] }>(
        `/api/hrd/reports?${buildFilterQuery(true)}`
      );
      if (fullRes.items.length === 0) {
        toast.error('Tidak ada data laporan yang sesuai dengan filter untuk diekspor.');
        return;
      }

      const formatted = serializeForExport(fullRes.items);
      const ws = XLSX.utils.json_to_sheet(formatted);

      if (format === 'xlsx') {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Laporan Absensi');
        XLSX.writeFile(wb, `laporan-absensi-geohadir-${startDate}-sd-${endDate}.xlsx`);
      } else {
        const csv = XLSX.utils.sheet_to_csv(ws);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `laporan-absensi-geohadir-${startDate}-sd-${endDate}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }

      toast.success(
        `Berhasil mengekspor ${fullRes.items.length} baris laporan ke format ${format.toUpperCase()}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6 print-container">
      {/* Filter Controls (Hidden when printing) */}
      <Card className="space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Rekapitulasi &amp; Laporan Kehadiran Perusahaan
            </h3>
            <p className="text-xs text-slate-500">
              Data ekspor Excel, CSV, dan cetak otomatis mengikuti seluruh filter yang sedang
              aktif.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={exporting}
              onClick={() => handleExport('xlsx')}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Ekspor Excel (.xlsx)
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exporting}
              onClick={() => handleExport('csv')}
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Cetak Laporan
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <Label htmlFor="rep-start">Dari Tanggal</Label>
            <Input
              id="rep-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div>
            <Label htmlFor="rep-end">Sampai Tanggal</Label>
            <Input
              id="rep-end"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div>
            <Label htmlFor="rep-emp">Karyawan</Label>
            <Select
              id="rep-emp"
              value={employeeFilter}
              onChange={(e) => {
                setEmployeeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Semua Karyawan</option>
              {employeeOptions.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.employeeId})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="rep-dept">Departemen</Label>
            <Select
              id="rep-dept"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Semua Departemen</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="rep-status">Status Kehadiran</Label>
            <Select
              id="rep-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Semua Status</option>
              <option value="present">Hadir Tepat Waktu</option>
              <option value="late">Terlambat</option>
              <option value="working">Sedang Bekerja</option>
              <option value="izin">Izin</option>
              <option value="cuti">Cuti</option>
              <option value="sakit">Sakit</option>
              <option value="absent">Tidak Hadir</option>
            </Select>
          </div>
          <div className="relative">
            <Label htmlFor="rep-search">Pencarian Cepat</Label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-3" />
              <Input
                id="rep-search"
                placeholder="Nama / ID..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="pl-8"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button variant="primary" size="sm" onClick={loadReports}>
            <Filter className="h-3.5 w-3.5" />
            Muat Ulang Laporan
          </Button>
        </div>
      </Card>

      {/* Print Header */}
      <div className="hidden print-only mb-6 border-b border-slate-300 pb-4">
        <h1 className="text-xl font-bold">GPresent — Laporan Kehadiran Karyawan</h1>
        <p className="text-xs text-slate-600">
          Periode: {startDate} s/d {endDate} · Dicetak pada {new Date().toLocaleString('id-ID')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadReports} />}

      <Card className="print-container">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Tidak Ada Data Laporan"
            description="Tidak ditemukan catatan absensi yang sesuai dengan filter rentang tanggal, departemen, atau status yang dipilih."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-3">Tanggal</th>
                    <th className="py-3 px-2">ID Karyawan</th>
                    <th className="py-3 px-2">Nama Karyawan</th>
                    <th className="py-3 px-2">Departemen</th>
                    <th className="py-3 px-2">Check-in</th>
                    <th className="py-3 px-2">Check-out</th>
                    <th className="py-3 px-2">Koordinat / Kantor</th>
                    <th className="py-3 px-2 text-right">Jarak</th>
                    <th className="py-3 px-2 text-right">Durasi Kerja</th>
                    <th className="py-3 px-2">Status Kehadiran</th>
                    <th className="py-3 px-2">Keterlambatan</th>
                    <th className="py-3 pl-2">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((r) => {
                    const st = resolveAttendanceDisplayStatus(r);
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-3 font-medium text-slate-900 whitespace-nowrap">
                          {formatDateId(r.attendanceDate)}
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {r.employeeCode}
                        </td>
                        <td className="py-3 px-2 font-semibold text-slate-900 whitespace-nowrap">
                          {r.employeeName}
                        </td>
                        <td className="py-3 px-2 text-slate-600 whitespace-nowrap">
                          {r.departmentName}
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                          {formatTimeWib(r.checkInAt)}
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                          {formatTimeWib(r.checkOutAt)}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <p className="text-slate-700">{r.officeName}</p>
                          {r.checkInLatitude != null && r.checkInLongitude != null && (
                            <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {r.checkInLatitude.toFixed(4)}, {r.checkInLongitude.toFixed(4)}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                          {r.checkInDistanceMeters != null
                            ? `${Math.round(r.checkInDistanceMeters)}m`
                            : '—'}
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-800 text-right tabular-nums whitespace-nowrap">
                          {formatDurationMinutes(r.workDurationMinutes)}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <StatusText tone={st.tone} label={st.label} />
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          {r.isLate ? (
                            <span className="font-mono text-amber-700 font-semibold tabular-nums">
                              Terlambat {r.lateMinutes}m
                            </span>
                          ) : (
                            <span className="text-slate-500">Tepat Waktu</span>
                          )}
                        </td>
                        <td className="py-3 pl-2 text-slate-600 max-w-[200px] truncate">
                          {r.notes || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 no-print">
              <span>
                Total <strong className="tabular-nums">{pagination.total}</strong> catatan absensi
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Sebelumnya
                </Button>
                <span className="font-mono tabular-nums px-2">
                  Hal {pagination.page} / {pagination.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Berikutnya
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
