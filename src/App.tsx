import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarCheck2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  Shield,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './components/auth/LoginPage';
import { BrandIcon, BrandLogo } from './components/common/BrandLogo';
import {
  AccessDeniedPage,
  AccountInactivePage,
  NotFoundPage,
  SessionExpiredPage,
} from './components/common/StateScreens';
import { EmployeeDashboard } from './components/employee/EmployeeDashboard';
import { MyAttendancePage } from './components/employee/MyAttendancePage';
import { MyRequestsPage } from './components/employee/MyRequestsPage';
import { ProfilePage } from './components/employee/ProfilePage';
import { HrdDashboard } from './components/hrd/HrdDashboard';
import { EmployeesManagementPage } from './components/hrd/EmployeesManagementPage';
import { ApprovalsPage } from './components/hrd/ApprovalsPage';
import { SettingsGeolocationPage } from './components/hrd/SettingsGeolocationPage';
import { ReportsPage } from './components/hrd/ReportsPage';
import { AuditLogsPage } from './components/hrd/AuditLogsPage';
import { Button, ConfirmModal, Skeleton } from './components/ui/primitives';

const EMPLOYEE_ROUTES = [
  { id: 'emp-dashboard', label: 'Absensi & Dashboard', icon: LayoutDashboard },
  { id: 'my-attendance', label: 'Riwayat & Jam Kerja', icon: Clock },
  { id: 'my-requests', label: 'Izin, Cuti & Koreksi', icon: CalendarCheck2 },
  { id: 'my-profile', label: 'Profil & Akun', icon: UserCircle },
] as const;

const HRD_ROUTES = [
  { id: 'hrd-dashboard', label: 'Analitik Kehadiran', icon: BarChart3 },
  { id: 'hrd-employees', label: 'Data Karyawan', icon: Users },
  { id: 'hrd-approvals', label: 'Persetujuan Izin & Koreksi', icon: ClipboardList },
  { id: 'hrd-settings', label: 'Lokasi & Jadwal Kerja', icon: MapPinned },
  { id: 'hrd-reports', label: 'Laporan & Ekspor', icon: FileSpreadsheet },
  { id: 'hrd-audit', label: 'Audit Log Keamanan', icon: Shield },
] as const;

const ALL_VALID_ROUTES = new Set<string>([
  ...EMPLOYEE_ROUTES.map((r) => r.id),
  ...HRD_ROUTES.map((r) => r.id),
]);

function readRouteFromHash(defaultRoute: string): string {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  return raw || defaultRoute;
}

function WorkspaceShell() {
  const {
    profile,
    loading,
    accountInactive,
    sessionExpired,
    logout,
    clearSessionExpired,
  } = useAuth();

  const isHrd = profile?.role === 'hrd';
  const defaultRoute = isHrd ? 'hrd-dashboard' : 'emp-dashboard';

  const [activeRoute, setActiveRoute] = useState<string>(() =>
    readRouteFromHash('emp-dashboard')
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [prefillCorrection, setPrefillCorrection] = useState<{
    date: string;
    attendanceId: string;
  } | null>(null);

  useEffect(() => {
    const syncHash = () => {
      const next = readRouteFromHash(defaultRoute);
      setActiveRoute(next);
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [defaultRoute]);

  useEffect(() => {
    if (profile && !window.location.hash) {
      const target = profile.role === 'hrd' ? 'hrd-dashboard' : 'emp-dashboard';
      setActiveRoute(target);
    }
  }, [profile]);

  const navigateTo = (routeId: string) => {
    window.location.hash = routeId;
    setActiveRoute(routeId);
    setMobileDrawerOpen(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center gap-3">
            <BrandIcon size="md" />
            <span className="text-xl font-bold tracking-tight text-slate-900">GPresent</span>
          </div>
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  if (accountInactive) {
    return <AccountInactivePage onLogout={logout} />;
  }

  if (sessionExpired && !profile) {
    return <SessionExpiredPage onRelogin={clearSessionExpired} />;
  }

  if (!profile) {
    return <LoginPage />;
  }

  const isUnknownRoute = !ALL_VALID_ROUTES.has(activeRoute);
  const isTryingHrdWithoutRole = activeRoute.startsWith('hrd-') && profile.role !== 'hrd';

  const routeLabelMap: Record<string, string> = {
    'emp-dashboard': 'Portal Karyawan / Absensi & Dashboard',
    'my-attendance': 'Portal Karyawan / Riwayat & Rekap Jam Kerja',
    'my-requests': 'Portal Karyawan / Izin, Cuti & Koreksi Absensi',
    'my-profile': 'Portal Karyawan / Profil & Pengaturan Akun',
    'hrd-dashboard': 'Panel HRD / Dashboard Analitik Kehadiran',
    'hrd-employees': 'Panel HRD / Manajemen Data Karyawan',
    'hrd-approvals': 'Panel HRD / Persetujuan Izin, Cuti & Koreksi',
    'hrd-settings': 'Panel HRD / Pengaturan Lokasi Kantor & Jadwal Kerja',
    'hrd-reports': 'Panel HRD / Laporan Kehadiran & Ekspor Data',
    'hrd-audit': 'Panel HRD / Audit Log Aktivitas Keamanan',
  };

  const renderActiveContent = () => {
    if (isUnknownRoute) {
      return <NotFoundPage onBackToHome={() => navigateTo(defaultRoute)} />;
    }
    if (isTryingHrdWithoutRole) {
      return <AccessDeniedPage onBackToHome={() => navigateTo('emp-dashboard')} />;
    }

    switch (activeRoute) {
      case 'emp-dashboard':
        return <EmployeeDashboard onNavigate={navigateTo} />;
      case 'my-attendance':
        return (
          <MyAttendancePage
            onRequestCorrectionForDate={(date, attendanceId) => {
              setPrefillCorrection({ date, attendanceId });
              navigateTo('my-requests');
            }}
          />
        );
      case 'my-requests':
        return (
          <MyRequestsPage
            prefillCorrection={prefillCorrection}
            onClearPrefill={() => setPrefillCorrection(null)}
          />
        );
      case 'my-profile':
        return <ProfilePage />;
      case 'hrd-dashboard':
        return <HrdDashboard onNavigate={navigateTo} />;
      case 'hrd-employees':
        return <EmployeesManagementPage />;
      case 'hrd-approvals':
        return <ApprovalsPage />;
      case 'hrd-settings':
        return <SettingsGeolocationPage />;
      case 'hrd-reports':
        return <ReportsPage />;
      case 'hrd-audit':
        return <AuditLogsPage />;
      default:
        return <NotFoundPage onBackToHome={() => navigateTo(defaultRoute)} />;
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-300 no-print">
        <div className="flex items-center gap-3 px-6 h-16 border-b border-slate-800">
          <BrandLogo variant="light" iconSize="sm" />
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {isHrd && (
            <div>
              <p className="px-3 mb-2 text-[11px] font-semibold text-slate-400">
                Manajemen HRD
              </p>
              <nav className="space-y-1">
                {HRD_ROUTES.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          )}

          <div>
            <p className="px-3 mb-2 text-[11px] font-semibold text-slate-400">
              Portal Karyawan Pribadi
            </p>
            <nav className="space-y-1">
              {EMPLOYEE_ROUTES.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="border-t border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{profile.fullName}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {profile.role === 'hrd' ? 'Role: HRD' : 'Role: Karyawan'} · {profile.employeeId}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmLogoutOpen(true)}
              aria-label="Keluar sesi"
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Top Bar Contract: Breadcrumb on Left, Single Action on Right */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-slate-800 truncate">
              {routeLabelMap[activeRoute] || 'GPresent'}
            </span>
          </div>

          <div className="flex items-center shrink-0">
            {activeRoute !== 'emp-dashboard' ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigateTo('emp-dashboard')}
              >
                Terminal Check-in GPS
              </Button>
            ) : isHrd ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigateTo('hrd-dashboard')}
              >
                Buka Panel HRD
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigateTo('my-requests')}
              >
                Ajukan Izin / Cuti
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-8 max-w-[1360px] w-full mx-auto">
          {renderActiveContent()}
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation (<= 15% viewport height) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white border-t border-slate-200 grid grid-cols-4 no-print">
        {(isHrd
          ? [
              { id: 'hrd-dashboard', label: 'Analitik', icon: BarChart3 },
              { id: 'emp-dashboard', label: 'Absensi', icon: LayoutDashboard },
              { id: 'hrd-approvals', label: 'Review', icon: ClipboardList },
              { id: 'hrd-reports', label: 'Laporan', icon: FileSpreadsheet },
            ]
          : EMPLOYEE_ROUTES.map((r) => ({
              id: r.id,
              label: r.id === 'emp-dashboard' ? 'Absensi' : r.label.split(' ')[0],
              icon: r.icon,
            }))
        ).map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                active ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Drawer for Full Navigation */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/55"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[82vw] bg-slate-900 text-slate-200 flex flex-col h-full">
            <div className="flex items-center justify-between px-5 h-14 border-b border-slate-800">
              <BrandLogo variant="light" iconSize="sm" />
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {isHrd && (
                <div>
                  <p className="text-[11px] font-semibold text-slate-400 mb-2">Panel HRD</p>
                  <div className="space-y-1">
                    {HRD_ROUTES.map((r) => {
                      const Icon = r.icon;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => navigateTo(r.id)}
                          className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium cursor-pointer ${
                            activeRoute === r.id
                              ? 'bg-blue-700 text-white'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span>{r.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="text-[11px] font-semibold text-slate-400 mb-2">Portal Karyawan</p>
                <div className="space-y-1">
                  {EMPLOYEE_ROUTES.map((r) => {
                    const Icon = r.icon;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => navigateTo(r.id)}
                        className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium cursor-pointer ${
                          activeRoute === r.id
                            ? 'bg-blue-700 text-white'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{r.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-800">
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setConfirmLogoutOpen(true);
                }}
              >
                <LogOut className="h-4 w-4" />
                Keluar Akun
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmLogoutOpen}
        onClose={() => setConfirmLogoutOpen(false)}
        onConfirm={() => {
          setConfirmLogoutOpen(false);
          logout();
        }}
        title="Konfirmasi Keluar Sesi"
        description="Apakah Anda yakin ingin keluar dari sesi GPresent saat ini?"
        confirmLabel="Keluar"
        variant="danger"
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceShell />
      <Toaster position="top-right" richColors closeButton />
    </AuthProvider>
  );
}
