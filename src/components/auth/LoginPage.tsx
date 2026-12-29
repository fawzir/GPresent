import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { EnrichedProfile, useAuth } from '../../context/AuthContext';
import { ApiClientError, apiRequest } from '../../lib/api';
import {
  initialHrdSetupSchema,
  InitialHrdSetupValues,
  loginFormSchema,
  LoginFormValues,
} from '../../shared/validation';
import { Button, Input, Label } from '../ui/primitives';
import { BrandLogo } from '../common/BrandLogo';
import loginOfficeHero from '../../assets/images/login_office_hero_1793263408247.jpg';

export function LoginPage() {
  const { setupStatus, establishSession, refreshSetupStatus } = useAuth();
  const isInitialSetup = Boolean(setupStatus?.needsInitialHrdSetup);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const setupForm = useForm<InitialHrdSetupValues>({
    resolver: zodResolver(initialHrdSetupSchema),
    defaultValues: {
      fullName: setupStatus?.existingHrdName || '',
      email: setupStatus?.existingHrdEmail || '',
      password: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    if (setupStatus?.needsInitialHrdSetup) {
      setupForm.reset({
        fullName: setupStatus.existingHrdName || '',
        email: setupStatus.existingHrdEmail || '',
        password: '',
        confirmPassword: '',
      });
    }
  }, [setupStatus, setupForm]);

  const onSubmitLogin = async (values: LoginFormValues) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        token: string;
        expiresAt: string;
        profile: EnrichedProfile;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
        suppressSessionExpired: true,
      });

      establishSession(res.token, res.profile);
      toast.success(`Selamat datang kembali, ${res.profile.fullName}.`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'HRD_PASSWORD_NOT_SET') {
        await refreshSetupStatus();
      }
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melakukan autentikasi.');
    }
  };

  const onSubmitInitialHrd = async (values: InitialHrdSetupValues) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        token: string;
        expiresAt: string;
        profile: EnrichedProfile;
      }>('/api/auth/setup-initial-hrd', {
        method: 'POST',
        body: JSON.stringify(values),
        suppressSessionExpired: true,
      });

      establishSession(res.token, res.profile);
      toast.success('Akun Administrator HRD berhasil diaktifkan.');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SETUP_ALREADY_COMPLETED') {
        await refreshSetupStatus();
      }
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengaktifkan akun HRD.');
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Architectural Showcase (Desktop) */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 bg-slate-900 overflow-hidden items-end p-12">
        {!heroImgFailed ? (
          <img
            src={loginOfficeHero}
            alt="Gedung Kantor Korporat Modern di Jakarta"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-75"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-900/20" />

        <div className="relative z-10 max-w-xl text-white">
          <div className="flex items-center gap-2.5 text-blue-300 text-xs font-medium mb-4">
            <Building2 className="h-4 w-4" />
            <span>Enterprise Geolocation Attendance Platform</span>
          </div>
          <h1
            className="text-3xl xl:text-4xl font-bold tracking-tight text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Validasi Kehadiran Karyawan Akurat Berbasis Geolocation Server-Side
          </h1>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            GPresent memverifikasi koordinat GPS menggunakan rumus Haversine di sisi server,
            mencatat waktu resmi zona Asia/Jakarta, serta memusatkan pembuatan akun dan kredensial
            seluruh karyawan di bawah otoritas HRD.
          </p>

          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-2 gap-6 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <MapPin className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Radius Haversine Presisi</p>
                <p className="mt-0.5 text-slate-400">
                  Pengambilan GPS hanya saat check-in dan check-out, tanpa pelacakan latar belakang.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Akun Terkelola Penuh oleh HRD</p>
                <p className="mt-0.5 text-slate-400">
                  Tanpa registrasi publik. Seluruh email, password, shift, dan role dibuat resmi oleh
                  tim HRD.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="col-span-1 lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-14">
        <div className="mx-auto w-full max-w-md">
          <BrandLogo variant="dark" iconSize="lg" showSubtitle />

          {isInitialSetup ? (
            <>
              <h2 className="mt-8 text-2xl font-bold tracking-tight text-slate-900">
                Aktivasi Akun Administrator HRD
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
                Tetapkan kredensial password untuk akun HRD utama perusahaan. Setelah aktif, Anda
                dapat membuat akun dan password seluruh karyawan melalui Panel HRD.
              </p>

              {errorMsg && (
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3.5 flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-800 leading-relaxed">{errorMsg}</p>
                </div>
              )}

              <form
                onSubmit={setupForm.handleSubmit(onSubmitInitialHrd)}
                className="mt-6 space-y-4"
                noValidate
              >
                <div>
                  <Label htmlFor="hrd-fullname">Nama Lengkap Administrator HRD</Label>
                  <Input
                    id="hrd-fullname"
                    placeholder="Contoh: Fawzi Riziq Bassayef"
                    {...setupForm.register('fullName')}
                  />
                  {setupForm.formState.errors.fullName && (
                    <p className="mt-1 text-xs text-red-600">
                      {setupForm.formState.errors.fullName.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="hrd-email">Alamat Email Login HRD</Label>
                  <Input
                    id="hrd-email"
                    type="email"
                    autoComplete="username"
                    placeholder="hrd@perusahaan.co.id"
                    {...setupForm.register('email')}
                  />
                  {setupForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-red-600">
                      {setupForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="hrd-password">Password Baru HRD</Label>
                  <div className="relative">
                    <Input
                      id="hrd-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Minimal 8 karakter"
                      className="pr-10"
                      {...setupForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {setupForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-red-600">
                      {setupForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="hrd-confirm-password">Konfirmasi Password HRD</Label>
                  <div className="relative">
                    <Input
                      id="hrd-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Ulangi password baru"
                      className="pr-10"
                      {...setupForm.register('confirmPassword')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword
                          ? 'Sembunyikan konfirmasi password'
                          : 'Tampilkan konfirmasi password'
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {setupForm.formState.errors.confirmPassword && (
                    <p className="mt-1 text-xs text-red-600">
                      {setupForm.formState.errors.confirmPassword.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={setupForm.formState.isSubmitting}
                  className="w-full"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Aktifkan Akun HRD &amp; Masuk</span>
                </Button>
              </form>
            </>
          ) : (
            <>
              <h2 className="mt-8 text-2xl font-bold tracking-tight text-slate-900">
                Masuk ke Portal Kehadiran
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Masukkan email perusahaan dan password yang diberikan oleh HRD.
              </p>

              {errorMsg && (
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3.5 flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-800 leading-relaxed">{errorMsg}</p>
                </div>
              )}

              <form
                onSubmit={loginForm.handleSubmit(onSubmitLogin)}
                className="mt-6 space-y-4"
                noValidate
              >
                <div>
                  <Label htmlFor="login-email">Alamat Email Perusahaan</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    placeholder="nama@perusahaan.co.id"
                    {...loginForm.register('email')}
                  />
                  {loginForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-red-600">
                      {loginForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="login-password">Password</Label>
                  <div className="relative">
                    <Input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Masukkan password akun Anda"
                      className="pr-10"
                      {...loginForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-red-600">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={loginForm.formState.isSubmitting}
                  className="w-full"
                >
                  <Lock className="h-4 w-4" />
                  <span>Masuk ke Akun</span>
                </Button>
              </form>
            </>
          )}

          <div className="mt-8 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 leading-relaxed">
            <p className="font-semibold text-slate-800">Kebijakan Akses Akun Perusahaan</p>
            <p className="mt-1">
              Seluruh data pengguna, hak akses role (Karyawan / HRD), dan password login dibuat
              serta dikelola secara terpusat oleh <strong>Departemen HRD</strong>. Hubungi tim HRD
              apabila Anda membutuhkan akun baru atau penggantian password.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
