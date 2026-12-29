import React, { useCallback, useEffect, useState } from 'react';
import { Check, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { formatDateId, formatDateTimeWib, formatTimeWib } from '../../lib/utils';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Label,
  Modal,
  Select,
  Skeleton,
  StatusText,
  Textarea,
} from '../ui/primitives';

interface HrdLeaveItem {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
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

interface HrdCorrectionItem {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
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

export function ApprovalsPage() {
  const [queueTab, setQueueTab] = useState<'leave' | 'correction'>('leave');
  const [statusFilter, setStatusFilter] = useState('pending');

  const [leaves, setLeaves] = useState<HrdLeaveItem[]>([]);
  const [corrections, setCorrections] = useState<HrdCorrectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reviewModal, setReviewModal] = useState<{
    kind: 'leave' | 'correction';
    id: string;
    title: string;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadQueues = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const qs = new URLSearchParams({ scope: 'all', status: statusFilter });
      const [leaveRes, corrRes] = await Promise.all([
        apiRequest<{ items: HrdLeaveItem[] }>(`/api/leave-requests?${qs.toString()}`),
        apiRequest<{ items: HrdCorrectionItem[] }>(`/api/attendance-corrections?${qs.toString()}`),
      ]);
      setLeaves(leaveRes.items);
      setCorrections(corrRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat antrean persetujuan.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadQueues();
  }, [loadQueues]);

  const submitReviewDecision = async () => {
    if (!reviewModal) return;
    if (reviewModal.decision === 'rejected' && reviewNotes.trim().length < 3) {
      toast.error('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmittingReview(true);
    try {
      const endpoint =
        reviewModal.kind === 'leave'
          ? `/api/hrd/leave-requests/${reviewModal.id}/review`
          : `/api/hrd/attendance-corrections/${reviewModal.id}/review`;

      await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          status: reviewModal.decision,
          reviewNotes: reviewNotes.trim(),
        }),
      });

      toast.success(
        reviewModal.decision === 'approved'
          ? 'Pengajuan berhasil disetujui dan tercatat di Audit Log.'
          : 'Pengajuan telah ditolak beserta catatan alasan.'
      );
      setReviewModal(null);
      setReviewNotes('');
      await loadQueues();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses keputusan.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const renderStatus = (st: 'pending' | 'approved' | 'rejected') => {
    if (st === 'approved') return <StatusText tone="success" label="Disetujui" />;
    if (st === 'rejected') return <StatusText tone="danger" label="Ditolak" />;
    return <StatusText tone="warning" label="Menunggu Keputusan" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setQueueTab('leave')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              queueTab === 'leave'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Persetujuan Izin, Cuti &amp; Sakit ({leaves.length})
          </button>
          <button
            type="button"
            onClick={() => setQueueTab('correction')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              queueTab === 'correction'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Persetujuan Koreksi Absensi ({corrections.length})
          </button>
        </div>

        <div className="w-full sm:w-56">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="pending">Status: Menunggu Keputusan</option>
            <option value="approved">Status: Disetujui</option>
            <option value="rejected">Status: Ditolak</option>
            <option value="all">Semua Riwayat Keputusan</option>
          </Select>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadQueues} />}

      <Card>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : queueTab === 'leave' ? (
          leaves.length === 0 ? (
            <EmptyState
              title="Tidak Ada Pengajuan Izin / Cuti"
              description="Tidak ditemukan permohonan izin, cuti, atau sakit dengan filter status saat ini."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {leaves.map((item) => (
                <div
                  key={item.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900">{item.employeeName}</span>
                      <span className="font-mono text-slate-500">({item.employeeCode})</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold uppercase text-blue-700">{item.leaveType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">
                        {formatDateId(item.startDate)} s/d {formatDateId(item.endDate)} (
                        {item.totalDays} hari)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{item.reason}</p>
                    {item.attachmentUrl && (
                      <a
                        href={item.attachmentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs font-medium text-blue-700 hover:underline"
                      >
                        Buka Lampiran Bukti
                      </a>
                    )}
                    {item.reviewedAt && (
                      <p className="text-[11px] text-slate-500">
                        Diputuskan oleh <strong>{item.reviewerName || 'HRD'}</strong> pada{' '}
                        {formatDateTimeWib(item.reviewedAt)}
                        {item.reviewNotes ? ` · Catatan: "${item.reviewNotes}"` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'pending' ? (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setReviewNotes('');
                            setReviewModal({
                              kind: 'leave',
                              id: item.id,
                              title: `Setujui ${item.leaveType.toUpperCase()} — ${item.employeeName}`,
                              decision: 'approved',
                            });
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Setujui
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReviewNotes('');
                            setReviewModal({
                              kind: 'leave',
                              id: item.id,
                              title: `Tolak ${item.leaveType.toUpperCase()} — ${item.employeeName}`,
                              decision: 'rejected',
                            });
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5 text-red-600" />
                          Tolak
                        </Button>
                      </>
                    ) : (
                      renderStatus(item.status)
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : corrections.length === 0 ? (
          <EmptyState
            title="Tidak Ada Pengajuan Koreksi Absensi"
            description="Tidak ditemukan permohonan koreksi check-in/check-out dengan filter status saat ini."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {corrections.map((item) => (
              <div
                key={item.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-900">{item.employeeName}</span>
                    <span className="font-mono text-slate-500">({item.employeeCode})</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-800">
                      Tanggal: {formatDateId(item.correctionDate)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-blue-700 tabular-nums">
                      Usulan Check-in: {formatTimeWib(item.requestedCheckIn)} | Check-out:{' '}
                      {formatTimeWib(item.requestedCheckOut)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{item.reason}</p>
                  {item.attachmentUrl && (
                    <a
                      href={item.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block text-xs font-medium text-blue-700 hover:underline"
                    >
                      Buka Lampiran Bukti
                    </a>
                  )}
                  {item.reviewedAt && (
                    <p className="text-[11px] text-slate-500">
                      Diputuskan oleh <strong>{item.reviewerName || 'HRD'}</strong> pada{' '}
                      {formatDateTimeWib(item.reviewedAt)}
                      {item.reviewNotes ? ` · Catatan: "${item.reviewNotes}"` : ''}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'pending' ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setReviewNotes('');
                          setReviewModal({
                            kind: 'correction',
                            id: item.id,
                            title: `Setujui Koreksi Absensi — ${item.employeeName}`,
                            decision: 'approved',
                          });
                        }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Setujui Koreksi
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setReviewNotes('');
                          setReviewModal({
                            kind: 'correction',
                            id: item.id,
                            title: `Tolak Koreksi Absensi — ${item.employeeName}`,
                            decision: 'rejected',
                          });
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5 text-red-600" />
                        Tolak
                      </Button>
                    </>
                  ) : (
                    renderStatus(item.status)
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={reviewModal?.title || 'Konfirmasi Keputusan HRD'}
        description={
          reviewModal?.decision === 'approved'
            ? 'Keputusan persetujuan akan langsung memperbarui data absensi resmi dan mencatat identitas Anda di Audit Log.'
            : 'Masukkan alasan penolakan yang jelas agar karyawan mengetahui dasar keputusan HRD.'
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="review-notes">
              Catatan Keputusan HRD{' '}
              {reviewModal?.decision === 'rejected' ? '(Wajib Diisi)' : '(Opsional)'}
            </Label>
            <Textarea
              id="review-notes"
              placeholder={
                reviewModal?.decision === 'rejected'
                  ? 'Tuliskan alasan penolakan pengajuan...'
                  : 'Tambahkan catatan persetujuan bila diperlukan...'
              }
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReviewModal(null)}
              disabled={submittingReview}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant={reviewModal?.decision === 'rejected' ? 'danger' : 'primary'}
              loading={submittingReview}
              onClick={submitReviewDecision}
            >
              {reviewModal?.decision === 'rejected'
                ? 'Konfirmasi Tolak'
                : 'Konfirmasi Setujui'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
