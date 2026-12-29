import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarPlus, Clock, Send } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import {
  attendanceCorrectionFormSchema,
  AttendanceCorrectionFormValues,
  leaveRequestFormSchema,
  LeaveRequestFormValues,
} from '../../shared/validation';
import { formatDateId, formatDateTimeWib, formatTimeWib, getTodayWibYmd } from '../../lib/utils';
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
  Textarea,
} from '../ui/primitives';

interface LeaveRequestItem {
  id: string;
  leaveType: 'izin' | 'cuti' | 'sakit';
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  attachmentUrl: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

interface CorrectionItem {
  id: string;
  correctionDate: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  reason: string;
  attachmentUrl: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

export function MyRequestsPage({
  prefillCorrection,
  onClearPrefill,
}: {
  prefillCorrection?: { date: string; attendanceId: string } | null;
  onClearPrefill?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'leave' | 'correction'>(
    prefillCorrection ? 'correction' : 'leave'
  );
  const [leaves, setLeaves] = useState<LeaveRequestItem[]>([]);
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const leaveForm = useForm<LeaveRequestFormValues>({
    resolver: zodResolver(leaveRequestFormSchema),
    defaultValues: {
      leaveType: 'cuti',
      startDate: getTodayWibYmd(),
      endDate: getTodayWibYmd(),
      reason: '',
      attachmentUrl: '',
    },
  });

  const corrForm = useForm<AttendanceCorrectionFormValues>({
    resolver: zodResolver(attendanceCorrectionFormSchema),
    defaultValues: {
      correctionDate: prefillCorrection?.date || getTodayWibYmd(),
      attendanceId: prefillCorrection?.attendanceId || '',
      requestedCheckInTime: '08:30',
      requestedCheckOutTime: '17:30',
      reason: '',
      attachmentUrl: '',
    },
  });

  useEffect(() => {
    if (prefillCorrection) {
      setActiveTab('correction');
      corrForm.setValue('correctionDate', prefillCorrection.date);
      corrForm.setValue('attendanceId', prefillCorrection.attendanceId);
      if (onClearPrefill) onClearPrefill();
    }
  }, [prefillCorrection, corrForm, onClearPrefill]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [leaveRes, corrRes] = await Promise.all([
        apiRequest<{ items: LeaveRequestItem[] }>('/api/leave-requests?scope=mine'),
        apiRequest<{ items: CorrectionItem[] }>('/api/attendance-corrections?scope=mine'),
      ]);
      setLeaves(leaveRes.items);
      setCorrections(corrRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat pengajuan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onSubmitLeave = async (values: LeaveRequestFormValues) => {
    try {
      await apiRequest('/api/leave-requests', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success('Pengajuan izin/cuti berhasil dikirim dan menunggu persetujuan HRD.');
      leaveForm.reset({
        leaveType: 'cuti',
        startDate: getTodayWibYmd(),
        endDate: getTodayWibYmd(),
        reason: '',
        attachmentUrl: '',
      });
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pengajuan.');
    }
  };

  const onSubmitCorrection = async (values: AttendanceCorrectionFormValues) => {
    try {
      await apiRequest('/api/attendance-corrections', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success(
        'Pengajuan koreksi absensi berhasil dikirim. Data absensi akan diperbarui setelah disetujui HRD.'
      );
      corrForm.reset({
        correctionDate: getTodayWibYmd(),
        attendanceId: '',
        requestedCheckInTime: '08:30',
        requestedCheckOutTime: '17:30',
        reason: '',
        attachmentUrl: '',
      });
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pengajuan koreksi.');
    }
  };

  const renderDecisionStatus = (status: 'pending' | 'approved' | 'rejected') => {
    if (status === 'approved') return <StatusText tone="success" label="Disetujui HRD" />;
    if (status === 'rejected') return <StatusText tone="danger" label="Ditolak HRD" />;
    return <StatusText tone="warning" label="Menunggu Tinjauan" />;
  };

  return (
    <div className="space-y-6">
      {/* Interactive Segmented Tab Control */}
      <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('leave')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'leave'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          Pengajuan Izin, Cuti &amp; Sakit
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('correction')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'correction'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          Koreksi Check-in / Check-out
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {activeTab === 'leave' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5">
            <h3 className="text-base font-bold text-slate-900">Buat Pengajuan Izin / Cuti</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Pengajuan yang disetujui HRD otomatis memperbarui status kalender kehadiran Anda.
            </p>

            <form
              onSubmit={leaveForm.handleSubmit(onSubmitLeave)}
              className="mt-5 space-y-4"
              noValidate
            >
              <div>
                <Label htmlFor="leave-type">Jenis Pengajuan</Label>
                <Select id="leave-type" {...leaveForm.register('leaveType')}>
                  <option value="cuti">Cuti Tahunan</option>
                  <option value="izin">Izin Keperluan Penting</option>
                  <option value="sakit">Sakit (Istirahat Medis)</option>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="leave-start">Tanggal Mulai</Label>
                  <Input id="leave-start" type="date" {...leaveForm.register('startDate')} />
                  {leaveForm.formState.errors.startDate && (
                    <p className="mt-1 text-xs text-red-600">
                      {leaveForm.formState.errors.startDate.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label htmlFor="leave-end">Tanggal Selesai</Label>
                  <Input id="leave-end" type="date" {...leaveForm.register('endDate')} />
                  {leaveForm.formState.errors.endDate && (
                    <p className="mt-1 text-xs text-red-600">
                      {leaveForm.formState.errors.endDate.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <Label htmlFor="leave-reason">Alasan Lengkap</Label>
                <Textarea
                  id="leave-reason"
                  placeholder="Jelaskan keperluan cuti, izin, atau keterangan medis..."
                  {...leaveForm.register('reason')}
                />
                {leaveForm.formState.errors.reason && (
                  <p className="mt-1 text-xs text-red-600">
                    {leaveForm.formState.errors.reason.message}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="leave-attachment">Tautan Dokumen / Surat Dokter (Opsional)</Label>
                <Input
                  id="leave-attachment"
                  placeholder="https://drive.google.com/..."
                  {...leaveForm.register('attachmentUrl')}
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={leaveForm.formState.isSubmitting}
                className="w-full"
              >
                <Send className="h-4 w-4" />
                Kirim Pengajuan ke HRD
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-7">
            <h3 className="text-base font-bold text-slate-900">Riwayat Pengajuan Izin &amp; Cuti Saya</h3>
            <p className="mt-0.5 text-xs text-slate-500 mb-4">
              Pantau status persetujuan dan catatan dari HRD
            </p>

            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : leaves.length === 0 ? (
              <EmptyState
                title="Belum Ada Pengajuan Izin atau Cuti"
                description="Seluruh permohonan cuti, izin, dan sakit yang Anda ajukan akan tampil di sini."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {leaves.map((item) => (
                  <div key={item.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold uppercase text-slate-900">{item.leaveType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">
                          {formatDateId(item.startDate)} – {formatDateId(item.endDate)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {item.totalDays} hari
                        </span>
                      </div>
                      {renderDecisionStatus(item.status)}
                    </div>
                    <p className="text-xs text-slate-600">{item.reason}</p>
                    {item.attachmentUrl && (
                      <a
                        href={item.attachmentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs font-medium text-blue-700 hover:underline"
                      >
                        Lihat Lampiran Dokumen
                      </a>
                    )}
                    {item.reviewedAt && (
                      <p className="text-[11px] text-slate-500">
                        Ditinjau oleh <strong>{item.reviewerName || 'HRD'}</strong> pada{' '}
                        {formatDateTimeWib(item.reviewedAt)}
                        {item.reviewNotes ? ` · Catatan: "${item.reviewNotes}"` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5">
            <h3 className="text-base font-bold text-slate-900">Pengajuan Koreksi Absensi</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Gunakan formulir ini jika lupa check-in/check-out atau terjadi kendala teknis. Data
              absensi tidak berubah sebelum disetujui HRD.
            </p>

            <form
              onSubmit={corrForm.handleSubmit(onSubmitCorrection)}
              className="mt-5 space-y-4"
              noValidate
            >
              <div>
                <Label htmlFor="corr-date">Tanggal Absensi yang Dikoreksi</Label>
                <Input id="corr-date" type="date" {...corrForm.register('correctionDate')} />
                {corrForm.formState.errors.correctionDate && (
                  <p className="mt-1 text-xs text-red-600">
                    {corrForm.formState.errors.correctionDate.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="corr-in">Usulan Jam Check-in (WIB)</Label>
                  <Input
                    id="corr-in"
                    type="time"
                    {...corrForm.register('requestedCheckInTime')}
                  />
                </div>
                <div>
                  <Label htmlFor="corr-out">Usulan Jam Check-out (WIB)</Label>
                  <Input
                    id="corr-out"
                    type="time"
                    {...corrForm.register('requestedCheckOutTime')}
                  />
                </div>
              </div>
              {corrForm.formState.errors.requestedCheckInTime && (
                <p className="text-xs text-red-600">
                  {corrForm.formState.errors.requestedCheckInTime.message}
                </p>
              )}

              <div>
                <Label htmlFor="corr-reason">Alasan Koreksi Absensi</Label>
                <Textarea
                  id="corr-reason"
                  placeholder="Contoh: Baterai ponsel habis saat pulang kerja pukul 17:35 WIB setelah rapat klien..."
                  {...corrForm.register('reason')}
                />
                {corrForm.formState.errors.reason && (
                  <p className="mt-1 text-xs text-red-600">
                    {corrForm.formState.errors.reason.message}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="corr-attachment">Bukti Pendukung / Tautan (Opsional)</Label>
                <Input
                  id="corr-attachment"
                  placeholder="https://..."
                  {...corrForm.register('attachmentUrl')}
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={corrForm.formState.isSubmitting}
                className="w-full"
              >
                <Send className="h-4 w-4" />
                Ajukan Koreksi ke HRD
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-7">
            <h3 className="text-base font-bold text-slate-900">Riwayat Koreksi Absensi Saya</h3>
            <p className="mt-0.5 text-xs text-slate-500 mb-4">
              Seluruh perubahan yang disetujui dicatat dalam Audit Log perusahaan
            </p>

            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : corrections.length === 0 ? (
              <EmptyState
                title="Belum Ada Pengajuan Koreksi"
                description="Anda belum pernah mengajukan koreksi jam check-in atau check-out."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {corrections.map((item) => (
                  <div key={item.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900">
                          {formatDateId(item.correctionDate)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          In: {formatTimeWib(item.requestedCheckIn)} / Out:{' '}
                          {formatTimeWib(item.requestedCheckOut)}
                        </span>
                      </div>
                      {renderDecisionStatus(item.status)}
                    </div>
                    <p className="text-xs text-slate-600">{item.reason}</p>
                    {item.reviewedAt && (
                      <p className="text-[11px] text-slate-500">
                        Keputusan oleh <strong>{item.reviewerName || 'HRD'}</strong> pada{' '}
                        {formatDateTimeWib(item.reviewedAt)}
                        {item.reviewNotes ? ` · Catatan: "${item.reviewNotes}"` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
