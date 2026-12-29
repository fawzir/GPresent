import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { EnrichedProfile } from '../../context/AuthContext';
import defaultAvatarImg from '../../assets/images/avatar_default_profile_1793263408477.jpg';
import { calculateHaversineDistanceMeters } from '../../shared/geo-rules';
import {
  formatDateId,
  formatDurationMinutes,
  formatTimeWib,
  resolveAttendanceDisplayStatus,
} from '../../lib/utils';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  Input,
  Label,
  Modal,
  Select,
  Skeleton,
  StatusText,
  Textarea,
} from '../ui/primitives';
import { GeoMap } from '../map/GeoMap';

interface AttendanceRow {
  id: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkInLatitude: number | null;
  checkInLongitude: number | null;
  checkInAccuracy: number | null;
  checkInDistanceMeters: number | null;
  checkOutAt: string | null;
  checkOutLatitude: number | null;
  checkOutLongitude: number | null;
  checkOutAccuracy: number | null;
  checkOutDistanceMeters: number | null;
  status: string;
  isLate: boolean;
  lateMinutes: number;
  workDurationMinutes: number;
  overtimeMinutes: number;
  isSuspicious: boolean;
  suspiciousReason: string | null;
  notes: string | null;
}

interface DashboardSummaryResponse {
  serverTimeIso: string;
  effectiveDate: string;
  isHolidayToday: boolean;
  holidayName: string | null;
  profile: EnrichedProfile;
  todayAttendance: AttendanceRow | null;
  monthlySummary: {
    month: string;
    presentDays: number;
    lateDays: number;
    leaveDays: number;
    totalWorkMinutes: number;
    remainingLeaveQuota: number;
    pendingLeaves: number;
    pendingCorrections: number;
  };
  chartSeries: Array<{
    date: string;
    label: string;
    workHours: number;
    lateMinutes: number;
    status: string;
  }>;
  recentAttendance: AttendanceRow[];
}

interface LiveGpsState {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAtMs: number;
}

export function EmployeeDashboard({
  onNavigate,
}: {
  onNavigate: (tab: string) => void;
}) {
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedOfficeId, setSelectedOfficeId] = useState<string>('');
  const [liveGps, setLiveGps] = useState<LiveGpsState | null>(null);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [notes, setNotes] = useState('');
  const [dynamicQrCode, setDynamicQrCode] = useState('');
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [serverClock, setServerClock] = useState<Date>(new Date());
  const [avatarFailed, setAvatarFailed] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiRequest<DashboardSummaryResponse>('/api/employee/dashboard');
      setData(res);
      setServerClock(new Date(res.serverTimeIso));
      if (!selectedOfficeId) {
        const defaultOff =
          res.profile.officeLocation?.id || res.profile.availableOffices[0]?.id || '';
        setSelectedOfficeId(defaultOff);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard karyawan.');
    } finally {
      setLoading(false);
    }
  }, [selectedOfficeId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Keep server-synced clock ticking smoothly
  useEffect(() => {
    const timer = setInterval(() => {
      setServerClock((prev) => new Date(prev.getTime() + 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const acquireGpsPosition = useCallback((): Promise<LiveGpsState> => {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) {
        reject(new Error('Browser perangkat Anda tidak mendukung Geolocation API.'));
        return;
      }

      setLocating(true);
      setGpsError(null);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const captured: LiveGpsState = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            capturedAtMs: pos.timestamp || Date.now(),
          };
          setLiveGps(captured);
          setLocating(false);
          resolve(captured);
        },
        (geoErr) => {
          setLocating(false);
          let message = 'Gagal mengambil koordinat lokasi GPS.';
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            message =
              'Izin akses lokasi ditolak oleh browser. Aktifkan izin lokasi (Allow Location) pada bilah alamat browser Anda untuk melakukan absensi.';
          } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
            message = 'Sinyal lokasi GPS tidak tersedia. Pastikan layanan lokasi perangkat aktif.';
          } else if (geoErr.code === geoErr.TIMEOUT) {
            message = 'Waktu pengambilan lokasi GPS habis. Coba ulangi di area sinyal lebih baik.';
          }
          setGpsError(message);
          reject(new Error(message));
        },
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        }
      );
    });
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  const openSelfieCamera = async () => {
    try {
      setCameraOpen(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 480, height: 360 },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      stopCamera();
      toast.error('Tidak dapat mengakses kamera perangkat untuk selfie verifikasi.');
    }
  };

  const captureSelfieFrame = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 270;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      setSelfieDataUrl(dataUrl);
    }
    stopCamera();
  };

  const handleCheckIn = async () => {
    setSubmittingAction(true);
    try {
      const coords = await acquireGpsPosition();
      const res = await apiRequest<{
        distanceMeters: number;
        officeName: string;
        lowAccuracyWarning: string | null;
        isLate: boolean;
        lateMinutes: number;
      }>('/api/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          capturedAtMs: coords.capturedAtMs,
          officeLocationId: selectedOfficeId || undefined,
          notes: notes.trim() || undefined,
          selfieDataUrl,
          dynamicQrCode: dynamicQrCode.trim() || undefined,
        }),
      });

      toast.success(
        `Check-in berhasil di ${res.officeName} (Jarak ${Math.round(res.distanceMeters)}m)${
          res.isLate ? ` · Terlambat ${res.lateMinutes} menit` : ' · Tepat Waktu'
        }`
      );
      if (res.lowAccuracyWarning) {
        toast.warning(res.lowAccuracyWarning);
      }
      setNotes('');
      setDynamicQrCode('');
      setSelfieDataUrl(null);
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check-in gagal diproses.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCheckOutConfirmed = async () => {
    setConfirmCheckOutOpen(false);
    setSubmittingAction(true);
    try {
      const coords = await acquireGpsPosition();
      const res = await apiRequest<{
        distanceMeters: number;
        officeName: string;
        workDurationMinutes: number;
        lowAccuracyWarning: string | null;
      }>('/api/attendance/check-out', {
        method: 'POST',
        body: JSON.stringify({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          capturedAtMs: coords.capturedAtMs,
          notes: notes.trim() || undefined,
        }),
      });

      toast.success(
        `Check-out berhasil tercatat. Total durasi kerja: ${formatDurationMinutes(
          res.workDurationMinutes
        )}`
      );
      if (res.lowAccuracyWarning) {
        toast.warning(res.lowAccuracyWarning);
      }
      setNotes('');
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check-out gagal diproses.');
    } finally {
      setSubmittingAction(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="h-96 lg:col-span-7" />
          <Skeleton className="h-96 lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorBanner
        message={error || 'Gagal memuat dashboard.'}
        onRetry={loadDashboard}
      />
    );
  }

  const { profile, todayAttendance, monthlySummary, chartSeries, recentAttendance } = data;
  const activeOffice =
    profile.availableOffices.find((o) => o.id === selectedOfficeId) ||
    profile.officeLocation ||
    profile.availableOffices[0] ||
    null;

  const previewDistance =
    liveGps && activeOffice
      ? calculateHaversineDistanceMeters(
          liveGps.latitude,
          liveGps.longitude,
          activeOffice.latitude,
          activeOffice.longitude
        )
      : null;

  const isInsidePreview =
    previewDistance !== null && activeOffice
      ? previewDistance <= activeOffice.radiusMeters
      : null;

  const todayDisplayStatus = resolveAttendanceDisplayStatus(todayAttendance);
  const canCheckIn = !todayAttendance;
  const canCheckOut = Boolean(
    todayAttendance && todayAttendance.checkInAt && !todayAttendance.checkOutAt && todayAttendance.status === 'working'
  );

  // Live elapsed minutes if currently working
  const liveWorkMinutes =
    todayAttendance?.checkInAt && !todayAttendance.checkOutAt
      ? Math.max(
          0,
          Math.floor(
            (serverClock.getTime() - new Date(todayAttendance.checkInAt).getTime()) / 60000
          )
        )
      : todayAttendance?.workDurationMinutes || 0;

  const mapPins = [];
  if (liveGps) {
    mapPins.push({
      id: 'live-gps',
      label: 'Posisi GPS Perangkat Anda Saat Ini',
      sublabel:
        previewDistance !== null
          ? `Jarak ke kantor: ${Math.round(previewDistance)}m (±${Math.round(liveGps.accuracy)}m)`
          : `Akurasi ±${Math.round(liveGps.accuracy)}m`,
      latitude: liveGps.latitude,
      longitude: liveGps.longitude,
      tone: (isInsidePreview === false ? 'outside' : 'inside') as 'inside' | 'outside',
      accuracyMeters: liveGps.accuracy,
    });
  } else if (
    todayAttendance?.checkInLatitude !== null &&
    todayAttendance?.checkInLatitude !== undefined &&
    todayAttendance?.checkInLongitude !== null &&
    todayAttendance?.checkInLongitude !== undefined
  ) {
    mapPins.push({
      id: 'checkin-pin',
      label: `Lokasi Check-in (${formatTimeWib(todayAttendance.checkInAt)})`,
      sublabel: `Jarak: ${Math.round(todayAttendance.checkInDistanceMeters || 0)}m`,
      latitude: todayAttendance.checkInLatitude,
      longitude: todayAttendance.checkInLongitude,
      tone: (todayAttendance.isLate ? 'late' : 'inside') as 'late' | 'inside',
    });
  }

  return (
    <div className="space-y-6">
      {/* Employee Identity & Today Status Strip */}
      <Card className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
            {!avatarFailed ? (
              <img
                src={profile.avatarUrl || defaultAvatarImg}
                alt={profile.fullName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full flex items-center justify-center bg-slate-900 text-white font-bold text-base">
                {profile.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{profile.fullName}</h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {profile.employeeId}
              </span>
              <span aria-hidden="true">·</span>
              <span>{profile.department?.name || 'Belum Ada Departemen'}</span>
              <span aria-hidden="true">·</span>
              <span>{profile.position}</span>
            </div>
            {profile.workSchedule && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span>Jadwal: {profile.workSchedule.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {profile.workSchedule.startTime}–{profile.workSchedule.endTime} WIB
                </span>
                <span aria-hidden="true">·</span>
                <span>Toleransi {profile.workSchedule.gracePeriodMinutes}m</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 border-t md:border-t-0 pt-4 md:pt-0 border-slate-100">
          <div>
            <p className="text-xs text-slate-500">Waktu Server (WIB)</p>
            <p className="mt-0.5 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {new Intl.DateTimeFormat('id-ID', {
                timeZone: 'Asia/Jakarta',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false,
              }).format(serverClock)}
            </p>
            <p className="text-xs text-slate-500">{formatDateId(data.effectiveDate)}</p>
          </div>

          <div className="h-10 w-px bg-slate-200 hidden sm:block" />

          <div>
            <p className="text-xs text-slate-500 mb-1">Status Hari Ini</p>
            <StatusText tone={todayDisplayStatus.tone} label={todayDisplayStatus.label} />
            {data.isHolidayToday && (
              <p className="mt-1 text-xs text-blue-700 font-medium">
                Hari Libur: {data.holidayName}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Jam Check-in</span>
            <LogIn className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatTimeWib(todayAttendance?.checkInAt)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {todayAttendance?.checkInDistanceMeters != null
              ? `Jarak ${Math.round(todayAttendance.checkInDistanceMeters)}m dari kantor`
              : 'Belum tercatat hari ini'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Jam Check-out</span>
            <LogOut className="h-4 w-4 text-slate-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatTimeWib(todayAttendance?.checkOutAt)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {todayAttendance?.checkOutDistanceMeters != null
              ? `Jarak ${Math.round(todayAttendance.checkOutDistanceMeters)}m dari kantor`
              : canCheckOut
                ? 'Menunggu check-out pulang'
                : 'Belum check-out'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Jam Kerja Hari Ini</span>
            <Clock className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatDurationMinutes(liveWorkMinutes)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {todayAttendance?.isLate
              ? `Terlambat ${todayAttendance.lateMinutes} menit`
              : todayAttendance?.checkInAt
                ? 'Tepat waktu sesuai jadwal'
                : `Bulan ini: ${formatDurationMinutes(monthlySummary.totalWorkMinutes)}`}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Sisa Kuota Cuti Tahunan</span>
            <CalendarDays className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {monthlySummary.remainingLeaveQuota} Hari
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {monthlySummary.pendingLeaves > 0
              ? `${monthlySummary.pendingLeaves} pengajuan menunggu HRD`
              : `${monthlySummary.presentDays} hari hadir bulan ini`}
          </p>
        </Card>
      </div>

      {/* Main Split: GPS Check-In/Out Terminal + Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-5 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Terminal Absensi Geolocation</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Validasi jarak Haversine dilakukan langsung di server menggunakan titik GPS terbaru.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={locating}
                onClick={() => {
                  acquireGpsPosition().catch(() => {});
                }}
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Cek GPS
              </Button>
            </div>

            {profile.availableOffices.length > 0 && canCheckIn && (
              <div>
                <Label htmlFor="select-office">Lokasi Kantor Tujuan</Label>
                <Select
                  id="select-office"
                  value={selectedOfficeId}
                  onChange={(e) => setSelectedOfficeId(e.target.value)}
                >
                  {profile.availableOffices.map((off) => (
                    <option key={off.id} value={off.id}>
                      {off.name} (Radius {off.radiusMeters}m)
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {/* Live GPS Diagnostic Box */}
            {gpsError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <span>{gpsError}</span>
              </div>
            )}

            {liveGps && activeOffice && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Jarak ke {activeOffice.name}</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      isInsidePreview ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {Math.round(previewDistance || 0)}m / maks {activeOffice.radiusMeters}m
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Koordinat &amp; Akurasi Sensor</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {liveGps.latitude.toFixed(5)}, {liveGps.longitude.toFixed(5)} (±
                    {Math.round(liveGps.accuracy)}m)
                  </span>
                </div>
                {liveGps.accuracy > activeOffice.maxGpsAccuracyMeters && (
                  <div className="pt-1.5 border-t border-slate-200 flex items-start gap-2 text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Peringatan: Akurasi GPS perangkat Anda (±{Math.round(liveGps.accuracy)}m)
                      lebih rendah dari batas ideal kantor ({activeOffice.maxGpsAccuracyMeters}m).
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Optional Extra Security Policies if required by selected office */}
            {canCheckIn && activeOffice?.requireDynamicQr && (
              <div>
                <Label htmlFor="dynamic-qr-input">Kode QR Dinamis Kantor (Wajib)</Label>
                <Input
                  id="dynamic-qr-input"
                  placeholder="Contoh: GP-8X2K9A"
                  value={dynamicQrCode}
                  onChange={(e) => setDynamicQrCode(e.target.value)}
                  className="font-mono uppercase"
                />
              </div>
            )}

            {canCheckIn && activeOffice?.requireSelfie && (
              <div>
                <Label>Verifikasi Selfie Kehadiran (Wajib)</Label>
                {selfieDataUrl ? (
                  <div className="flex items-center gap-3">
                    <img
                      src={selfieDataUrl}
                      alt="Selfie verifikasi"
                      className="h-16 w-20 rounded-lg object-cover border border-slate-200"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSelfieDataUrl(null)}
                    >
                      Ambil Ulang Foto
                    </Button>
                  </div>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={openSelfieCamera}>
                    <Camera className="h-4 w-4" />
                    Buka Kamera Selfie
                  </Button>
                )}
              </div>
            )}

            {(canCheckIn || canCheckOut) && (
              <div>
                <Label htmlFor="attendance-notes">Catatan Aktivitas / Lokasi (Opsional)</Label>
                <Textarea
                  id="attendance-notes"
                  rows={2}
                  placeholder="Tambahkan keterangan singkat bila diperlukan..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-[68px]"
                />
              </div>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            {canCheckIn && (
              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={submittingAction}
                onClick={handleCheckIn}
                className="w-full"
              >
                <MapPin className="h-4 w-4" />
                Check-in Sekarang (Validasi GPS)
              </Button>
            )}

            {canCheckOut && (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                loading={submittingAction}
                onClick={() => setConfirmCheckOutOpen(true)}
                className="w-full"
              >
                <LogOut className="h-4 w-4" />
                Check-out Selesai Bekerja
              </Button>
            )}

            {!canCheckIn && !canCheckOut && todayAttendance && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>
                    Sesi absensi tanggal <strong>{todayAttendance.attendanceDate}</strong> telah
                    selesai tercatat.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('my-requests')}
                  className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap ml-3 cursor-pointer"
                >
                  Ajukan Koreksi
                </button>
              </div>
            )}

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Privasi Lokasi: Koordinat hanya diambil satu kali ketika Anda menekan tombol Check-in,
              Check-out, atau Cek GPS. Browser GPS memiliki keterbatasan terhadap rekayasa perangkat
              dan divalidasi ulang di server.
            </p>
          </div>
        </Card>

        {/* Right: Interactive Leaflet Geofence Map */}
        <Card className="lg:col-span-7 flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Peta Area Geofence Kantor &amp; Posisi Absensi
              </h3>
              <p className="text-xs text-slate-500">
                {activeOffice
                  ? `${activeOffice.name} · ${activeOffice.address}`
                  : 'Pilih lokasi kantor aktif'}
              </p>
            </div>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 self-start sm:self-auto cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan Data
            </button>
          </div>

          <GeoMap
            offices={
              activeOffice
                ? [
                    {
                      id: activeOffice.id,
                      name: activeOffice.name,
                      latitude: activeOffice.latitude,
                      longitude: activeOffice.longitude,
                      radiusMeters: activeOffice.radiusMeters,
                      isActive: activeOffice.isActive,
                    },
                  ]
                : []
            }
            pins={mapPins}
            heightClass="h-80 lg:h-[340px]"
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-500">
            <span>Lingkaran Biru: Area Radius Absensi Sah ({activeOffice?.radiusMeters || 0}m)</span>
            <span aria-hidden="true">·</span>
            <span>Pin Hitam [K]: Titik Pusat Kantor</span>
            <span aria-hidden="true">·</span>
            <span>Pin Hijau/Merah: Titik GPS Anda</span>
          </div>
        </Card>
      </div>

      {/* Bottom Row: 14-Day Work Hours Chart & Recent Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Grafik Jam Kerja 14 Hari Terakhir</h3>
              <p className="text-xs text-slate-500">Durasi kerja bersih dalam satuan jam</p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  unit="j"
                />
                <Tooltip
                  formatter={(value: unknown) => [`${value} jam`, 'Durasi Kerja']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="workHours" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Riwayat Absensi Terbaru</h3>
              <p className="text-xs text-slate-500">Catatan kehadiran pribadi Anda</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('my-attendance')}>
              Lihat Semua Riwayat
            </Button>
          </div>

          {recentAttendance.length === 0 ? (
            <EmptyState
              title="Belum Ada Catatan Kehadiran"
              description="Lakukan Check-in pertama Anda melalui terminal geolocation di atas untuk mulai mencatat jam kerja."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Tanggal</th>
                    <th className="py-2.5 px-3">Check-in</th>
                    <th className="py-2.5 px-3">Check-out</th>
                    <th className="py-2.5 px-3 text-right">Jarak</th>
                    <th className="py-2.5 px-3 text-right">Durasi</th>
                    <th className="py-2.5 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {recentAttendance.slice(0, 6).map((row) => {
                    const st = resolveAttendanceDisplayStatus(row);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">
                          {formatDateId(row.attendanceDate)}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {formatTimeWib(row.checkInAt)}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {formatTimeWib(row.checkOutAt)}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 text-right tabular-nums whitespace-nowrap">
                          {row.checkInDistanceMeters != null
                            ? `${Math.round(row.checkInDistanceMeters)}m`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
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

      {/* Selfie Capture Modal */}
      <Modal
        open={cameraOpen}
        onClose={stopCamera}
        title="Ambil Foto Selfie Verifikasi Kehadiran"
        description="Pastikan wajah terlihat jelas sebelum mengambil foto verifikasi check-in."
      >
        <div className="space-y-4">
          <div className="rounded-xl overflow-hidden bg-slate-900 aspect-4/3">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={stopCamera}>
              Batal
            </Button>
            <Button type="button" variant="primary" onClick={captureSelfieFrame}>
              <Camera className="h-4 w-4" />
              Gunakan Foto Ini
            </Button>
          </div>
        </div>
      </Modal>

      {/* Check-out Confirmation Modal */}
      <ConfirmModal
        open={confirmCheckOutOpen}
        onClose={() => setConfirmCheckOutOpen(false)}
        onConfirm={handleCheckOutConfirmed}
        title="Konfirmasi Check-out Selesai Kerja"
        description="Sistem akan mengambil koordinat GPS terbaru Anda dan menghitung total durasi jam kerja hari ini berdasarkan waktu server. Lanjutkan Check-out?"
        confirmLabel="Ya, Check-out Sekarang"
        loading={submittingAction}
      />
    </div>
  );
}
