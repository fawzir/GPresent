import React from 'react';
import { Compass, Lock, LogIn, ShieldAlert, UserX } from 'lucide-react';
import { Button, Card } from '../ui/primitives';

export function AccessDeniedPage({
  onBackToHome,
  reason,
}: {
  onBackToHome: () => void;
  reason?: string;
}) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <p className="font-mono text-xs font-semibold text-red-600 tabular-nums">HTTP 403</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">Akses Ditolak</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          {reason ||
            'Akun Anda tidak memiliki otorisasi untuk mengakses halaman manajemen HRD. Seluruh hak akses diverifikasi langsung di server berdasarkan role profil Anda.'}
        </p>
        <div className="mt-6 flex justify-center">
          <Button variant="primary" onClick={onBackToHome}>
            Kembali ke Dashboard Saya
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function AccountInactivePage({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
          <UserX className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Status Karyawan Nonaktif</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Akun kepegawaian Anda saat ini berstatus nonaktif dalam sistem HRD, sehingga fitur
          check-in dan akses operasional dihentikan sementara. Silakan hubungi departemen HRD
          perusahaan Anda.
        </p>
        <div className="mt-6 flex justify-center">
          <Button variant="secondary" onClick={onLogout}>
            Keluar dari Akun
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function SessionExpiredPage({ onRelogin }: { onRelogin: () => void }) {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
          <Lock className="h-7 w-7" />
        </div>
        <p className="font-mono text-xs font-semibold text-blue-700 tabular-nums">SESI BERAKHIR</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">Sesi Autentikasi Kedaluwarsa</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Demi keamanan data kepegawaian dan lokasi absensi, sesi Anda telah dihentikan secara
          otomatis. Silakan masuk kembali untuk melanjutkan.
        </p>
        <div className="mt-6 flex justify-center">
          <Button variant="primary" onClick={onRelogin}>
            <LogIn className="h-4 w-4" />
            Masuk Kembali
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function NotFoundPage({ onBackToHome }: { onBackToHome: () => void }) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Compass className="h-7 w-7" />
        </div>
        <p className="font-mono text-xs font-semibold text-slate-500 tabular-nums">HTTP 404</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">Halaman Tidak Ditemukan</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Tautan atau alamat halaman yang Anda tuju tidak tersedia di sistem GPresent. Pastikan
          alamat navigasi sudah benar.
        </p>
        <div className="mt-6 flex justify-center">
          <Button variant="primary" onClick={onBackToHome}>
            Kembali ke Beranda
          </Button>
        </div>
      </Card>
    </div>
  );
}
