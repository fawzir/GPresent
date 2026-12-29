import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  Calendar,
  Clock,
  Edit3,
  LocateFixed,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import {
  DepartmentDto,
  OfficeLocationDto,
  WorkScheduleDto,
} from '../../context/AuthContext';
import {
  departmentFormSchema,
  DepartmentFormValues,
  holidayFormSchema,
  HolidayFormValues,
  officeLocationFormSchema,
  OfficeLocationFormValues,
  workScheduleFormSchema,
  WorkScheduleFormValues,
} from '../../shared/validation';
import { DAY_LABELS_ID, formatDateId, getTodayWibYmd } from '../../lib/utils';
import {
  Button,
  Card,
  ConfirmModal,
  ErrorBanner,
  Input,
  Label,
  Modal,
  Skeleton,
  StatusText,
} from '../ui/primitives';
import { GeoMap } from '../map/GeoMap';

interface HolidayDto {
  id: string;
  holidayDate: string;
  name: string;
  isNationalHoliday: boolean;
}

export function SettingsGeolocationPage() {
  const [subTab, setSubTab] = useState<'offices' | 'schedules' | 'holidays'>('offices');

  const [offices, setOffices] = useState<OfficeLocationDto[]>([]);
  const [schedules, setSchedules] = useState<WorkScheduleDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [holidays, setHolidays] = useState<HolidayDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [officeModalOpen, setOfficeModalOpen] = useState(false);
  const [editingOfficeId, setEditingOfficeId] = useState<string | null>(null);
  const [locatingMyGps, setLocatingMyGps] = useState(false);

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);

  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [purging, setPurging] = useState(false);

  const officeForm = useForm<OfficeLocationFormValues>({
    resolver: zodResolver(officeLocationFormSchema),
    defaultValues: {
      name: '',
      address: '',
      latitude: -6.2249,
      longitude: 106.8096,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 120,
      requireCheckoutInRadius: true,
      requireSelfie: false,
      requireDynamicQr: false,
      isActive: true,
    },
  });

  const scheduleForm = useForm<WorkScheduleFormValues>({
    resolver: zodResolver(workScheduleFormSchema),
    defaultValues: {
      name: '',
      startTime: '08:30',
      endTime: '17:30',
      gracePeriodMinutes: 15,
      breakDurationMinutes: 60,
      overtimeAfterMinutes: 480,
      crossesMidnight: false,
      workingDays: [1, 2, 3, 4, 5],
      timezone: 'Asia/Jakarta',
      locationRetentionDays: 90,
      isActive: true,
    },
  });

  const deptForm = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentFormSchema),
    defaultValues: { name: '', description: '' },
  });

  const holidayForm = useForm<HolidayFormValues>({
    resolver: zodResolver(holidayFormSchema),
    defaultValues: {
      holidayDate: getTodayWibYmd(),
      name: '',
      isNationalHoliday: true,
    },
  });

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiRequest<{
        departments: DepartmentDto[];
        officeLocations: OfficeLocationDto[];
        workSchedules: WorkScheduleDto[];
        holidays: HolidayDto[];
      }>('/api/master-data');
      setDepartments(res.departments);
      setOffices(res.officeLocations);
      setSchedules(res.workSchedules);
      setHolidays(res.holidays);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi perusahaan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const openNewOfficeModal = () => {
    setEditingOfficeId(null);
    officeForm.reset({
      name: '',
      address: '',
      latitude: -6.2249,
      longitude: 106.8096,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 120,
      requireCheckoutInRadius: true,
      requireSelfie: false,
      requireDynamicQr: false,
      isActive: true,
    });
    setOfficeModalOpen(true);
  };

  const openEditOfficeModal = (o: OfficeLocationDto) => {
    setEditingOfficeId(o.id);
    officeForm.reset({
      name: o.name,
      address: o.address,
      latitude: o.latitude,
      longitude: o.longitude,
      radiusMeters: o.radiusMeters,
      maxGpsAccuracyMeters: o.maxGpsAccuracyMeters,
      requireCheckoutInRadius: o.requireCheckoutInRadius,
      requireSelfie: o.requireSelfie,
      requireDynamicQr: o.requireDynamicQr,
      isActive: o.isActive,
    });
    setOfficeModalOpen(true);
  };

  const fillWithCurrentBrowserGps = () => {
    if (!('geolocation' in navigator)) {
      toast.error('Browser tidak mendukung Geolocation API.');
      return;
    }
    setLocatingMyGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        officeForm.setValue('latitude', Number(pos.coords.latitude.toFixed(6)));
        officeForm.setValue('longitude', Number(pos.coords.longitude.toFixed(6)));
        setLocatingMyGps(false);
        toast.success('Koordinat kantor diisi sesuai titik GPS Anda saat ini.');
      },
      () => {
        setLocatingMyGps(false);
        toast.error('Gagal mengambil titik GPS. Pastikan izin lokasi browser aktif.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const onSaveOffice = async (values: OfficeLocationFormValues) => {
    try {
      if (editingOfficeId) {
        await apiRequest(`/api/hrd/office-locations/${editingOfficeId}`, {
          method: 'PUT',
          body: JSON.stringify(values),
        });
        toast.success('Konfigurasi lokasi kantor berhasil diperbarui.');
      } else {
        await apiRequest('/api/hrd/office-locations', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        toast.success('Lokasi kantor baru berhasil ditambahkan.');
      }
      setOfficeModalOpen(false);
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan lokasi kantor.');
    }
  };

  const openNewScheduleModal = () => {
    setEditingScheduleId(null);
    scheduleForm.reset({
      name: '',
      startTime: '08:30',
      endTime: '17:30',
      gracePeriodMinutes: 15,
      breakDurationMinutes: 60,
      overtimeAfterMinutes: 480,
      crossesMidnight: false,
      workingDays: [1, 2, 3, 4, 5],
      timezone: 'Asia/Jakarta',
      locationRetentionDays: 90,
      isActive: true,
    });
    setScheduleModalOpen(true);
  };

  const openEditScheduleModal = (s: WorkScheduleDto) => {
    setEditingScheduleId(s.id);
    scheduleForm.reset({
      name: s.name,
      startTime: s.startTime,
      endTime: s.endTime,
      gracePeriodMinutes: s.gracePeriodMinutes,
      breakDurationMinutes: s.breakDurationMinutes,
      overtimeAfterMinutes: s.overtimeAfterMinutes,
      crossesMidnight: s.crossesMidnight,
      workingDays: s.workingDays,
      timezone: s.timezone,
      locationRetentionDays: s.locationRetentionDays,
      isActive: s.isActive,
    });
    setScheduleModalOpen(true);
  };

  const onSaveSchedule = async (values: WorkScheduleFormValues) => {
    try {
      if (editingScheduleId) {
        await apiRequest(`/api/hrd/work-schedules/${editingScheduleId}`, {
          method: 'PUT',
          body: JSON.stringify(values),
        });
        toast.success('Jadwal kerja berhasil diperbarui.');
      } else {
        await apiRequest('/api/hrd/work-schedules', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        toast.success('Jadwal kerja baru berhasil ditambahkan.');
      }
      setScheduleModalOpen(false);
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan jadwal kerja.');
    }
  };

  const onAddDepartment = async (values: DepartmentFormValues) => {
    try {
      await apiRequest('/api/hrd/departments', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success('Departemen baru berhasil ditambahkan.');
      deptForm.reset({ name: '', description: '' });
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambahkan departemen.');
    }
  };

  const onAddHoliday = async (values: HolidayFormValues) => {
    try {
      await apiRequest('/api/hrd/holidays', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success('Hari libur berhasil disimpan.');
      holidayForm.reset({
        holidayDate: getTodayWibYmd(),
        name: '',
        isNationalHoliday: true,
      });
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan hari libur.');
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await apiRequest(`/api/hrd/holidays/${id}`, { method: 'DELETE' });
      toast.success('Hari libur dihapus.');
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus hari libur.');
    }
  };

  const handlePurgeCoordinates = async () => {
    setPurging(true);
    try {
      const retentionDays = schedules[0]?.locationRetentionDays || 90;
      const res = await apiRequest<{ cutoffDate: string; purgedRecordsCount: number }>(
        '/api/hrd/privacy/purge-coordinates',
        {
          method: 'POST',
          body: JSON.stringify({ retentionDays }),
        }
      );
      toast.success(
        `Kebijakan retensi dijalankan: ${res.purgedRecordsCount} koordinat sebelum ${res.cutoffDate} dibersihkan.`
      );
      setPurgeConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menjalankan retensi data lokasi.');
    } finally {
      setPurging(false);
    }
  };

  const watchedLat = Number(officeForm.watch('latitude')) || -6.2249;
  const watchedLon = Number(officeForm.watch('longitude')) || 106.8096;
  const watchedRadius = Number(officeForm.watch('radiusMeters')) || 150;
  const watchedDays = scheduleForm.watch('workingDays') || [];

  const toggleWorkingDay = (day: number) => {
    const next = watchedDays.includes(day)
      ? watchedDays.filter((d) => d !== day)
      : [...watchedDays, day].sort((a, b) => a - b);
    scheduleForm.setValue('workingDays', next, { shouldValidate: true });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('offices')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'offices'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Lokasi Kantor &amp; Geofence
          </button>
          <button
            type="button"
            onClick={() => setSubTab('schedules')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'schedules'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Jam Kerja &amp; Shift
          </button>
          <button
            type="button"
            onClick={() => setSubTab('holidays')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'holidays'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            Departemen &amp; Hari Libur
          </button>
        </div>

        <Button variant="outline" size="sm" onClick={() => setPurgeConfirmOpen(true)}>
          <ShieldCheck className="h-4 w-4 text-blue-700" />
          Jalankan Retensi Koordinat GPS
        </Button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadSettings} />}

      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : subTab === 'offices' ? (
        <div className="space-y-6">
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Daftar Lokasi Kantor &amp; Radius Absensi
                </h3>
                <p className="text-xs text-slate-500">
                  Mendukung multi-cabang, pengaturan radius Haversine dalam meter, selfie verifikasi,
                  dan kode QR dinamis.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={openNewOfficeModal}>
                <Plus className="h-4 w-4" />
                Tambah Lokasi Kantor
              </Button>
            </div>

            <GeoMap
              offices={offices.map((o) => ({
                id: o.id,
                name: o.name,
                latitude: o.latitude,
                longitude: o.longitude,
                radiusMeters: o.radiusMeters,
                isActive: o.isActive,
              }))}
              heightClass="h-72"
            />

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-4">Nama &amp; Alamat Kantor</th>
                    <th className="py-3 px-3">Koordinat (Lat, Lon)</th>
                    <th className="py-3 px-3 text-right">Radius</th>
                    <th className="py-3 px-3">Kebijakan Tambahan</th>
                    <th className="py-3 px-3">Kode QR Dinamis</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {offices.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">{o.name}</p>
                        <p className="text-[11px] text-slate-500 max-w-xs truncate">{o.address}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {o.latitude.toFixed(5)}, {o.longitude.toFixed(5)}
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                        {o.radiusMeters}m
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {[
                          o.requireCheckoutInRadius ? 'Check-out dalam Radius' : 'Check-out Fleksibel',
                          o.requireSelfie ? 'Wajib Selfie' : null,
                          o.requireDynamicQr ? 'Wajib QR Dinamis' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                      <td className="py-3 px-3 font-mono text-blue-700 font-semibold whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <QrCode className="h-3.5 w-3.5" />
                          {o.currentDynamicQrCode || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {o.isActive ? (
                          <StatusText tone="success" label="Aktif" />
                        ) : (
                          <StatusText tone="neutral" label="Nonaktif" />
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditOfficeModal(o)}
                          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Konfigurasi
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : subTab === 'schedules' ? (
        <Card className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Pengaturan Jam Kerja &amp; Shift</h3>
              <p className="text-xs text-slate-500">
                Konfigurasi jam mulai, toleransi keterlambatan, istirahat, lembur, dan dukungan shift
                malam lintas tengah malam.
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={openNewScheduleModal}>
              <Plus className="h-4 w-4" />
              Tambah Jadwal Shift
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">Nama Jadwal / Shift</th>
                  <th className="py-3 px-3">Jam Kerja (WIB)</th>
                  <th className="py-3 px-3 text-right">Toleransi</th>
                  <th className="py-3 px-3 text-right">Istirahat</th>
                  <th className="py-3 px-3">Hari Kerja</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/80">
                    <td className="py-3 pr-4 font-semibold text-slate-900 whitespace-nowrap">
                      {s.name}
                      {s.crossesMidnight && (
                        <span className="ml-2 text-[11px] font-normal text-blue-700">
                          (Lintas Tengah Malam)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                      {s.startTime} – {s.endTime}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {s.gracePeriodMinutes} menit
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {s.breakDurationMinutes} menit
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {s.workingDays.map((d) => DAY_LABELS_ID[d]).join(', ')}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {s.isActive ? (
                        <StatusText tone="success" label="Aktif" />
                      ) : (
                        <StatusText tone="neutral" label="Nonaktif" />
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditScheduleModal(s)}
                        className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5 space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">Manajemen Departemen</h3>
              <p className="text-xs text-slate-500">Tambah unit organisasi perusahaan</p>
            </div>

            <form
              onSubmit={deptForm.handleSubmit(onAddDepartment)}
              className="space-y-3"
              noValidate
            >
              <div>
                <Label htmlFor="dept-name">Nama Departemen</Label>
                <Input
                  id="dept-name"
                  placeholder="Contoh: Quality Assurance"
                  {...deptForm.register('name')}
                />
              </div>
              <div>
                <Label htmlFor="dept-desc">Deskripsi Singkat</Label>
                <Input
                  id="dept-desc"
                  placeholder="Fungsi utama departemen..."
                  {...deptForm.register('description')}
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={deptForm.formState.isSubmitting}
              >
                <Plus className="h-4 w-4" />
                Tambah Departemen
              </Button>
            </form>

            <div className="divide-y divide-slate-100 pt-2">
              {departments.map((d) => (
                <div key={d.id} className="py-2.5 text-xs">
                  <p className="font-semibold text-slate-900">{d.name}</p>
                  {d.description && <p className="text-slate-500 mt-0.5">{d.description}</p>}
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-7 space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Kalender Hari Libur Nasional &amp; Perusahaan
              </h3>
              <p className="text-xs text-slate-500">
                Tanggal yang terdaftar di sini tidak dihitung sebagai hari keterlambatan reguler.
              </p>
            </div>

            <form
              onSubmit={holidayForm.handleSubmit(onAddHoliday)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              noValidate
            >
              <div className="sm:col-span-4">
                <Label htmlFor="hol-date">Tanggal Libur</Label>
                <Input id="hol-date" type="date" {...holidayForm.register('holidayDate')} />
              </div>
              <div className="sm:col-span-5">
                <Label htmlFor="hol-name">Keterangan Hari Libur</Label>
                <Input
                  id="hol-name"
                  placeholder="Contoh: Cuti Bersama..."
                  {...holidayForm.register('name')}
                />
              </div>
              <div className="sm:col-span-3">
                <Button
                  type="submit"
                  variant="primary"
                  loading={holidayForm.formState.isSubmitting}
                  className="w-full"
                >
                  Simpan Libur
                </Button>
              </div>
            </form>

            <div className="divide-y divide-slate-100">
              {holidays.map((h) => (
                <div
                  key={h.id}
                  className="py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatDateId(h.holidayDate)}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-700">{h.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteHoliday(h.id)}
                    className="text-red-600 hover:text-red-800 inline-flex items-center gap-1 font-medium cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Office Location Modal with Interactive Map Picker */}
      <Modal
        open={officeModalOpen}
        onClose={() => setOfficeModalOpen(false)}
        title={editingOfficeId ? 'Konfigurasi Lokasi Kantor' : 'Tambah Lokasi Kantor Baru'}
        description="Klik langsung pada peta atau gunakan tombol GPS Anda saat ini untuk menentukan titik pusat kantor."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={officeForm.handleSubmit(onSaveOffice)}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="off-name">Nama Lokasi Kantor</Label>
              <Input
                id="off-name"
                placeholder="Contoh: Kantor Pusat Jakarta"
                {...officeForm.register('name')}
              />
              {officeForm.formState.errors.name && (
                <p className="mt-1 text-xs text-red-600">
                  {officeForm.formState.errors.name.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="off-radius">Radius Absensi Sah (Meter)</Label>
              <Input
                id="off-radius"
                type="number"
                {...officeForm.register('radiusMeters', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="off-addr">Alamat Lengkap Kantor</Label>
            <Input
              id="off-addr"
              placeholder="Jl. Jend. Sudirman..."
              {...officeForm.register('address')}
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Titik Koordinat GPS Kantor (Klik Peta untuk Memindahkan)
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={locatingMyGps}
              onClick={fillWithCurrentBrowserGps}
            >
              <LocateFixed className="h-3.5 w-3.5 text-blue-700" />
              Gunakan Titik GPS Saya Saat Ini
            </Button>
          </div>

          <GeoMap
            offices={[
              {
                id: 'preview-office',
                name: officeForm.watch('name') || 'Titik Kantor',
                latitude: watchedLat,
                longitude: watchedLon,
                radiusMeters: watchedRadius,
                isActive: true,
              },
            ]}
            heightClass="h-56"
            onSelectCoordinate={(lat, lon) => {
              officeForm.setValue('latitude', lat);
              officeForm.setValue('longitude', lon);
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="off-lat">Latitude</Label>
              <Input
                id="off-lat"
                type="number"
                step="any"
                className="font-mono"
                {...officeForm.register('latitude', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Label htmlFor="off-lon">Longitude</Label>
              <Input
                id="off-lon"
                type="number"
                step="any"
                className="font-mono"
                {...officeForm.register('longitude', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Label htmlFor="off-acc">Batas Ideal Akurasi GPS (m)</Label>
              <Input
                id="off-acc"
                type="number"
                {...officeForm.register('maxGpsAccuracyMeters', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...officeForm.register('requireCheckoutInRadius')}
              />
              <span>Wajib berada dalam radius saat Check-out</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...officeForm.register('requireSelfie')}
              />
              <span>Wajib foto Selfie verifikasi saat Check-in</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...officeForm.register('requireDynamicQr')}
              />
              <span>Wajib kode QR dinamis kantor saat Check-in</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...officeForm.register('isActive')}
              />
              <span>Status Lokasi Kantor Aktif</span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setOfficeModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" loading={officeForm.formState.isSubmitting}>
              Simpan Lokasi Kantor
            </Button>
          </div>
        </form>
      </Modal>

      {/* Work Schedule Modal */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={editingScheduleId ? 'Edit Jadwal Kerja / Shift' : 'Tambah Jadwal Kerja Baru'}
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={scheduleForm.handleSubmit(onSaveSchedule)}
          className="space-y-4"
          noValidate
        >
          <div>
            <Label htmlFor="sch-name">Nama Jadwal / Shift</Label>
            <Input
              id="sch-name"
              placeholder="Contoh: Reguler Pagi WIB"
              {...scheduleForm.register('name')}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="sch-start">Jam Mulai Kerja</Label>
              <Input id="sch-start" type="time" {...scheduleForm.register('startTime')} />
            </div>
            <div>
              <Label htmlFor="sch-end">Jam Selesai Kerja</Label>
              <Input id="sch-end" type="time" {...scheduleForm.register('endTime')} />
            </div>
            <div>
              <Label htmlFor="sch-grace">Toleransi Terlambat (Menit)</Label>
              <Input
                id="sch-grace"
                type="number"
                {...scheduleForm.register('gracePeriodMinutes', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="sch-break">Potongan Istirahat (Menit)</Label>
              <Input
                id="sch-break"
                type="number"
                {...scheduleForm.register('breakDurationMinutes', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Label htmlFor="sch-ot">Lembur Setelah (Menit Kerja)</Label>
              <Input
                id="sch-ot"
                type="number"
                {...scheduleForm.register('overtimeAfterMinutes', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Label htmlFor="sch-ret">Retensi Koordinat (Hari)</Label>
              <Input
                id="sch-ret"
                type="number"
                {...scheduleForm.register('locationRetentionDays', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div>
            <Label>Hari Kerja Aktif</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const active = watchedDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleWorkingDay(d)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {DAY_LABELS_ID[d]}
                  </button>
                );
              })}
            </div>
            {scheduleForm.formState.errors.workingDays && (
              <p className="mt-1 text-xs text-red-600">
                {scheduleForm.formState.errors.workingDays.message}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-6 text-xs text-slate-700 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...scheduleForm.register('crossesMidnight')}
              />
              <span>Shift Malam Lintas Tengah Malam</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-300"
                {...scheduleForm.register('isActive')}
              />
              <span>Jadwal Aktif</span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setScheduleModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={scheduleForm.formState.isSubmitting}
            >
              Simpan Jadwal
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={purgeConfirmOpen}
        onClose={() => setPurgeConfirmOpen(false)}
        onConfirm={handlePurgeCoordinates}
        title="Jalankan Penghapusan Koordinat Lokasi Lama?"
        description="Sesuai kebijakan privasi lokasi perusahaan, koordinat latitude/longitude dan foto selfie yang melampaui masa retensi (default 90 hari) akan dihapus dari database, sedangkan status kehadiran dan rekap jam kerja tetap tersimpan."
        confirmLabel="Bersihkan Koordinat Lama"
        loading={purging}
      />
    </div>
  );
}
