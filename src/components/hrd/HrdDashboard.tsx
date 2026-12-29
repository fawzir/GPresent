import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClockAlert,
  FileWarning,
  Filter,
  Percent,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../lib/api';
import { DepartmentDto, OfficeLocationDto } from '../../context/AuthContext';
import {
  formatDateId,
  formatDurationMinutes,
  formatTimeWib,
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
import { GeoMap, MapEmployeePin } from '../map/GeoMap';

interface HrdAnalyticsResponse {
  targetDate: string;
  serverTimeIso: string;
  kpis: {
    totalActiveEmployees: number;
    presentToday: number;
    lateToday: number;
    onLeaveToday: number;
    notCheckedInYet: number;
    attendanceRate: number;
    pendingLeaves: number;
    pendingCorrections: number;
  };
  dailyChart: Array<{
    date: string;
    label: string;
    hadir: number;
    terlambat: number;
    izinCuti: number;
  }>;
  deptBreakdown: Array<{
    department: string;
    hadir: number;
    terlambat: number;
    izinCuti: number;
  }>;
  todayAttendance: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    departmentName: string;
    officeName: string;
    attendanceDate: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    checkInDistanceMeters: number | null;
    workDurationMinutes: number;
    status: string;
    isLate: boolean;
    lateMinutes: number;
    isSuspicious: boolean;
    suspiciousReason: string | null;
  }>;
  suspiciousRecords: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    departmentName: string;
    attendanceDate: string;
    checkInAccuracy: number | null;
    suspiciousReason: string | null;
  }>;
  mapPins: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    departmentName: string;
    status: string;
    isLate: boolean;
    isSuspicious: boolean;
    checkInAt: string | null;
    checkInLat: number;
    checkInLon: number;
    checkInDistanceMeters: number | null;
    checkOutAt: string | null;
    checkOutLat: number | null;
    checkOutLon: number | null;
  }>;
  offices: OfficeLocationDto[];
}

export function HrdDashboard({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [dateFilter, setDateFilter] = useState(getTodayWibYmd());
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');

  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [analytics, setAnalytics] = useState<HrdAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const qs = new URLSearchParams({
        date: dateFilter,
        departmentId: departmentFilter,
        officeLocationId: officeFilter,
      });
      if (searchFilter.trim()) qs.set('search', searchFilter.trim());

      const [masterRes, hrdRes] = await Promise.all([
        apiRequest<{ departments: DepartmentDto[] }>('/api/master-data'),
        apiRequest<HrdAnalyticsResponse>(`/api/hrd/dashboard?${qs.toString()}`),
      ]);
      setDepartments(masterRes.departments);
      setAnalytics(hrdRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat analitik HRD.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, departmentFilter, officeFilter, searchFilter]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  if (loading && !analytics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (error || !analytics) {
    return <ErrorBanner message={error || 'Data analitik belum tersedia.'} onRetry={loadAnalytics} />;
  }

  const { kpis } = analytics;

  const pinsForMap: MapEmployeePin[] = [];
  for (const p of analytics.mapPins) {
    pinsForMap.push({
      id: `in-${p.id}`,
      label: `${p.employeeName} (${p.employeeCode}) — Check-in`,
      sublabel: `${p.departmentName} · Jam ${formatTimeWib(p.checkInAt)} · Jarak ${Math.round(
        p.checkInDistanceMeters || 0
      )}m`,
      latitude: p.checkInLat,
      longitude: p.checkInLon,
      tone: p.isSuspicious ? 'outside' : p.isLate ? 'late' : 'inside',
    });
    if (p.checkOutLat !== null && p.checkOutLon !== null) {
      pinsForMap.push({
        id: `out-${p.id}`,
        label: `${p.employeeName} (${p.employeeCode}) — Check-out`,
        sublabel: `Jam ${formatTimeWib(p.checkOutAt)}`,
        latitude: p.checkOutLat,
        longitude: p.checkOutLon,
        tone: 'checkout',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Filter Controls */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <Label htmlFor="hrd-date">Tanggal Monitoring</Label>
            <Input
              id="hrd-date"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="hrd-dept">Departemen</Label>
            <Select
              id="hrd-dept"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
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
            <Label htmlFor="hrd-office">Lokasi Kantor</Label>
            <Select
              id="hrd-office"
              value={officeFilter}
              onChange={(e) => setOfficeFilter(e.target.value)}
            >
              <option value="all">Semua Kantor</option>
              {analytics.offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="hrd-search">Cari Nama / ID Karyawan</Label>
            <Input
              id="hrd-search"
              placeholder="Ketik nama atau ID..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
            />
          </div>
          <Button variant="primary" onClick={loadAnalytics} className="w-full">
            <Filter className="h-4 w-4" />
            Terapkan Filter
          </Button>
        </div>
      </Card>

      {/* 8 Real-time KPI Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Karyawan Aktif</span>
            <Users className="h-4 w-4 text-slate-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.totalActiveEmployees}
          </p>
          <p className="mt-1 text-xs text-slate-500">Terdaftar sesuai filter</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Hadir Tanggal Ini</span>
            <UserCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {kpis.presentToday}
          </p>
          <p className="mt-1 text-xs text-slate-500">Sudah melakukan check-in</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Karyawan Terlambat</span>
            <ClockAlert className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {kpis.lateToday}
          </p>
          <p className="mt-1 text-xs text-slate-500">Melewati toleransi jadwal</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Persentase Kehadiran</span>
            <Percent className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {kpis.attendanceRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500">Rasio hadir vs karyawan aktif</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Izin / Cuti / Sakit</span>
            <CalendarClock className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.onLeaveToday}
          </p>
          <p className="mt-1 text-xs text-slate-500">Telah disetujui HRD</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Belum Absensi</span>
            <UserMinus className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-red-600 tabular-nums">
            {kpis.notCheckedInYet}
          </p>
          <p className="mt-1 text-xs text-slate-500">Belum check-in tanggal ini</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Izin Menunggu Review</span>
            <CheckCircle2 className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.pendingLeaves}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('hrd-approvals')}
            className="mt-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            Tinjau Pengajuan
          </button>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Koreksi Menunggu Review</span>
            <FileWarning className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.pendingCorrections}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('hrd-approvals')}
            className="mt-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            Tinjau Koreksi
          </button>
        </Card>
      </div>

      {/* Charts Row: Daily Attendance Trend & Tardiness + Monthly Department Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <h3 className="text-base font-bold text-slate-900">
            Tren Kehadiran &amp; Keterlambatan Harian (14 Hari)
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Perbandingan jumlah karyawan hadir vs terlambat per hari
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={analytics.dailyChart}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area
                  type="monotone"
                  dataKey="hadir"
                  name="Hadir"
                  stroke="#1d4ed8"
                  fill="#3b82f6"
                  fillOpacity={0.16}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="terlambat"
                  name="Terlambat"
                  stroke="#d97706"
                  fill="#f59e0b"
                  fillOpacity={0.16}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-5">
          <h3 className="text-base font-bold text-slate-900">
            Rekap Kehadiran &amp; Keterlambatan Bulanan per Departemen
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Distribusi kehadiran bulan {analytics.targetDate.slice(0, 7)}
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.deptBreakdown}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="department"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="hadir" name="Hadir" fill="#0f172a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="terlambat" name="Terlambat" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Map + Suspicious Activity Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-7 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Peta Sebaran Lokasi Check-in &amp; Check-out ({formatDateId(analytics.targetDate)})
            </h3>
            <p className="text-xs text-slate-500">
              Klik pin pada peta untuk meninjau nama karyawan, jam absensi, dan jarak dari kantor.
            </p>
          </div>

          <GeoMap
            offices={analytics.offices.map((o) => ({
              id: o.id,
              name: o.name,
              latitude: o.latitude,
              longitude: o.longitude,
              radiusMeters: o.radiusMeters,
              isActive: o.isActive,
            }))}
            pins={pinsForMap}
            heightClass="h-80"
          />

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>Hijau: Check-in Tepat Waktu</span>
            <span aria-hidden="true">·</span>
            <span>Kuning: Check-in Terlambat</span>
            <span aria-hidden="true">·</span>
            <span>Biru: Titik Check-out</span>
            <span aria-hidden="true">·</span>
            <span>Merah: Aktivitas Perlu Ditinjau</span>
          </div>
        </Card>

        <Card className="lg:col-span-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h3 className="text-base font-bold text-slate-900">
                Indikator Aktivitas Absensi Mencurigakan
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Mendeteksi anomali akurasi GPS rendah, presisi sintetis, atau selisih jam perangkat vs
              server untuk ditinjau HRD.
            </p>

            {analytics.suspiciousRecords.length === 0 ? (
              <EmptyState
                title="Tidak Ada Anomali Terdeteksi"
                description="Seluruh catatan absensi dalam 30 hari terakhir memiliki parameter akurasi GPS dan waktu perangkat yang wajar."
              />
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {analytics.suspiciousRecords.map((item) => (
                  <div key={item.id} className="py-3 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {item.employeeName}{' '}
                        <span className="font-mono text-slate-500">({item.employeeCode})</span>
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {item.attendanceDate}
                      </span>
                    </div>
                    <p className="text-xs text-amber-800">{item.suspiciousReason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Today's Live Attendance Table */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tabel Monitoring Absensi Tanggal {formatDateId(analytics.targetDate)}
            </h3>
            <p className="text-xs text-slate-500">
              Data real-time langsung dari database PostgreSQL perusahaan
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigate('hrd-reports')}>
            Buka Laporan Lengkap &amp; Ekspor
          </Button>
        </div>

        {analytics.todayAttendance.length === 0 ? (
          <EmptyState
            title="Belum Ada Catatan Absensi pada Tanggal Ini"
            description="Karyawan yang melakukan check-in pada tanggal terpilih akan langsung muncul di tabel monitoring ini."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">Karyawan</th>
                  <th className="py-3 px-3">Departemen</th>
                  <th className="py-3 px-3">Kantor</th>
                  <th className="py-3 px-3">Check-in</th>
                  <th className="py-3 px-3">Check-out</th>
                  <th className="py-3 px-3 text-right">Jarak</th>
                  <th className="py-3 px-3 text-right">Durasi</th>
                  <th className="py-3 pl-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {analytics.todayAttendance.map((row) => {
                  const st = resolveAttendanceDisplayStatus(row);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="font-semibold text-slate-900">{row.employeeName}</p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {row.employeeCode}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {row.departmentName}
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
                      <td className="py-3 pl-3 whitespace-nowrap">
                        <StatusText tone={st.tone} label={st.label} />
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
