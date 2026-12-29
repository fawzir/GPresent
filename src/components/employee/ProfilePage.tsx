import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, LogOut, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';
import { profileSelfUpdateSchema, ProfileSelfUpdateValues } from '../../shared/validation';
import { DAY_LABELS_ID, formatDateId } from '../../lib/utils';
import { Button, Card, ConfirmModal, Input, Label } from '../ui/primitives';

export function ProfilePage() {
  const { profile, refreshProfile, logout } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileSelfUpdateValues>({
    resolver: zodResolver(profileSelfUpdateSchema),
    defaultValues: {
      phone: profile?.phone || '',
      avatarUrl: profile?.avatarUrl || '',
    },
  });

  if (!profile) return null;

  const onSaveProfile = async (values: ProfileSelfUpdateValues) => {
    try {
      await apiRequest('/api/me/profile', {
        method: 'PUT',
        body: JSON.stringify(values),
      });
      await refreshProfile();
      toast.success('Informasi kontak profil berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <Card className="lg:col-span-7 space-y-5">
        <div>
          <h3 className="text-base font-bold text-slate-900">Profil &amp; Pengaturan Akun</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Data identitas utama, hak akses, dan password login dikelola oleh Departemen HRD. Anda
            dapat memperbarui kontak telepon dan foto profil di bawah ini.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSaveProfile)} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>ID Karyawan (Dikelola HRD)</Label>
              <Input value={profile.employeeId} disabled className="font-mono" />
            </div>
            <div>
              <Label>Email Login (Dikelola HRD)</Label>
              <Input value={profile.email} disabled />
            </div>
          </div>

          <div>
            <Label>Nama Lengkap (Dikelola HRD)</Label>
            <Input value={profile.fullName} disabled />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="prof-phone">Nomor Telepon / WhatsApp</Label>
              <Input id="prof-phone" placeholder="0812xxxxxxx" {...register('phone')} />
              {errors.phone && (
                <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="prof-avatar">URL Foto Profil (Opsional)</Label>
              <Input id="prof-avatar" placeholder="https://..." {...register('avatarUrl')} />
              {errors.avatarUrl && (
                <p className="mt-1 text-xs text-red-600">{errors.avatarUrl.message}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 text-xs text-slate-600">
            <KeyRound className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Penggantian atau reset password akun dilakukan secara terpusat oleh{' '}
              <strong>Administrator HRD</strong> untuk menjaga keamanan akses kehadiran perusahaan.
            </p>
          </div>

          <div className="pt-2 flex items-center justify-between">
            <Button type="submit" variant="primary" loading={isSubmitting}>
              <Save className="h-4 w-4" />
              Simpan Kontak Profil
            </Button>

            <Button type="button" variant="outline" onClick={() => setConfirmLogout(true)}>
              <LogOut className="h-4 w-4 text-red-600" />
              Keluar Sesi
            </Button>
          </div>
        </form>
      </Card>

      <div className="lg:col-span-5 space-y-6">
        <Card className="space-y-3">
          <h3 className="text-base font-bold text-slate-900">Penugasan Kepegawaian</h3>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Role Sistem</dt>
              <dd className="font-semibold text-slate-900 uppercase">{profile.role}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Departemen</dt>
              <dd className="font-medium text-slate-900">
                {profile.department?.name || 'Belum Ditentukan'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Jabatan</dt>
              <dd className="font-medium text-slate-900">{profile.position}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Tanggal Bergabung</dt>
              <dd className="font-medium text-slate-900">{formatDateId(profile.joinDate)}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Lokasi Kantor Utama</dt>
              <dd className="font-medium text-slate-900 text-right">
                {profile.officeLocation
                  ? `${profile.officeLocation.name} (${profile.officeLocation.radiusMeters}m)`
                  : 'Mengikuti kantor aktif'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Jadwal Kerja</dt>
              <dd className="font-mono text-slate-900 text-right tabular-nums">
                {profile.workSchedule
                  ? `${profile.workSchedule.name} (${profile.workSchedule.startTime}–${profile.workSchedule.endTime})`
                  : 'Reguler'}
              </dd>
            </div>
            {profile.workSchedule && (
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Hari Kerja</dt>
                <dd className="text-slate-700 text-right">
                  {profile.workSchedule.workingDays.map((d) => DAY_LABELS_ID[d]).join(', ')}
                </dd>
              </div>
            )}
          </dl>
        </Card>

        <Card className="space-y-2 bg-slate-50/70">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-xs">
            <ShieldCheck className="h-4 w-4 text-blue-700" />
            <span>Komitmen Privasi Data Lokasi</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Aplikasi ini hanya membaca koordinat GPS ketika Anda melakukan Check-in atau Check-out
            secara eksplisit. Tidak ada pelacakan lokasi latar belakang di luar jam atau tindakan
            absensi. Koordinat mentah dihapus berkala sesuai kebijakan retensi perusahaan (
            {profile.workSchedule?.locationRetentionDays || 90} hari).
          </p>
        </Card>
      </div>

      <ConfirmModal
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={logout}
        title="Keluar dari Aplikasi GPresent?"
        description="Sesi autentikasi Anda pada perangkat ini akan diakhiri dengan aman."
        confirmLabel="Keluar Sekarang"
        variant="danger"
      />
    </div>
  );
}
