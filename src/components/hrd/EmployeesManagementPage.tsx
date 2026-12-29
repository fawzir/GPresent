import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserX,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import {
  DepartmentDto,
  OfficeLocationDto,
  useAuth,
  WorkScheduleDto,
} from '../../context/AuthContext';
import {
  employeeCreateFormSchema,
  employeeUpdateFormSchema,
  EmployeeUpdateFormValues,
} from '../../shared/validation';
import { getTodayWibYmd } from '../../lib/utils';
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
} from '../ui/primitives';

interface EmployeeListItem {
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  phone: string | null;
  departmentId: string | null;
  departmentName: string;
  officeLocationId: string | null;
  officeName: string;
  workScheduleId: string | null;
  scheduleName: string;
  position: string;
  role: 'employee' | 'hrd';
  employmentStatus: 'active' | 'inactive' | 'probation';
  joinDate: string;
  annualLeaveQuota: number;
  hasPassword: boolean;
}

function generateSecureEmployeePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const randomBytes = new Uint32Array(8);
  window.crypto.getRandomValues(randomBytes);

  const chars = [
    upper[randomBytes[0] % upper.length],
    lower[randomBytes[1] % lower.length],
    digits[randomBytes[2] % digits.length],
    digits[randomBytes[3] % digits.length],
    all[randomBytes[4] % all.length],
    all[randomBytes[5] % all.length],
    all[randomBytes[6] % all.length],
    all[randomBytes[7] % all.length],
  ];

  return `GP-${chars.join('')}`;
}

export function EmployeesManagementPage() {
  const { profile: currentProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<EmployeeListItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });

  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [offices, setOffices] = useState<OfficeLocationDto[]>([]);
  const [schedules, setSchedules] = useState<WorkScheduleDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeListItem | null>(null);
  const [showEmpPassword, setShowEmpPassword] = useState(false);
  const [deactivatingEmployee, setDeactivatingEmployee] = useState<EmployeeListItem | null>(null);
  const [deactivatingLoading, setDeactivatingLoading] = useState(false);
  const [deletingEmployee, setDeletingEmployee] = useState<EmployeeListItem | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const form = useForm<EmployeeUpdateFormValues>({
    resolver: zodResolver(editingEmployee ? employeeUpdateFormSchema : employeeCreateFormSchema),
    defaultValues: {
      employeeId: '',
      fullName: '',
      email: '',
      password: '',
      phone: '',
      departmentId: '',
      officeLocationId: '',
      workScheduleId: '',
      position: 'Staff',
      role: 'employee',
      employmentStatus: 'active',
      joinDate: getTodayWibYmd(),
      annualLeaveQuota: 12,
    },
  });

  const currentPasswordValue = form.watch('password');
  const currentEmailValue = form.watch('email');

  const loadEmployees = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        departmentId: departmentFilter,
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());

      const [empRes, masterRes] = await Promise.all([
        apiRequest<{
          items: EmployeeListItem[];
          pagination: typeof pagination;
        }>(`/api/hrd/employees?${qs.toString()}`),
        apiRequest<{
          departments: DepartmentDto[];
          officeLocations: OfficeLocationDto[];
          workSchedules: WorkScheduleDto[];
        }>('/api/master-data'),
      ]);

      setItems(empRes.items);
      setPagination(empRes.pagination);
      setDepartments(masterRes.departments);
      setOffices(masterRes.officeLocations);
      setSchedules(masterRes.workSchedules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar karyawan.');
    } finally {
      setLoading(false);
    }
  }, [page, departmentFilter, statusFilter, search]);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  const openAddModal = () => {
    setEditingEmployee(null);
    setShowEmpPassword(true);
    const nextNum = String(pagination.total + 1).padStart(4, '0');
    const initialPassword = generateSecureEmployeePassword();
    form.reset({
      employeeId: `EMP-2026-${nextNum}`,
      fullName: '',
      email: '',
      password: initialPassword,
      phone: '',
      departmentId: departments[0]?.id || '',
      officeLocationId: offices[0]?.id || '',
      workScheduleId: schedules[0]?.id || '',
      position: 'Staff Operasional',
      role: 'employee',
      employmentStatus: 'active',
      joinDate: getTodayWibYmd(),
      annualLeaveQuota: 12,
    });
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeListItem) => {
    setEditingEmployee(emp);
    setShowEmpPassword(false);
    form.reset({
      employeeId: emp.employeeId,
      fullName: emp.fullName,
      email: emp.email,
      password: '',
      phone: emp.phone || '',
      departmentId: emp.departmentId || '',
      officeLocationId: emp.officeLocationId || '',
      workScheduleId: emp.workScheduleId || '',
      position: emp.position,
      role: emp.role,
      employmentStatus: emp.employmentStatus,
      joinDate: emp.joinDate,
      annualLeaveQuota: emp.annualLeaveQuota,
    });
    setModalOpen(true);
  };

  const handleGeneratePassword = () => {
    const generated = generateSecureEmployeePassword();
    form.setValue('password', generated, { shouldValidate: true });
    setShowEmpPassword(true);
  };

  const handleCopyCredentials = async () => {
    if (!currentPasswordValue) {
      toast.error('Isi atau buat password terlebih dahulu sebelum menyalin kredensial.');
      return;
    }
    const textToCopy = currentEmailValue
      ? `Email Login: ${currentEmailValue}\nPassword: ${currentPasswordValue}`
      : currentPasswordValue;
    try {
      await navigator.clipboard.writeText(textToCopy);
      toast.success('Kredensial login karyawan berhasil disalin ke clipboard.');
    } catch {
      toast.error('Gagal menyalin ke clipboard.');
    }
  };

  const onSubmitEmployee = async (values: EmployeeUpdateFormValues) => {
    try {
      if (editingEmployee) {
        await apiRequest(`/api/hrd/employees/${editingEmployee.id}`, {
          method: 'PUT',
          body: JSON.stringify(values),
        });
        toast.success(
          values.password.trim().length >= 6
            ? `Data & password baru karyawan ${values.fullName} berhasil disimpan.`
            : `Data karyawan ${values.fullName} berhasil diperbarui.`
        );
      } else {
        await apiRequest('/api/hrd/employees', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        toast.success(`Akun & password karyawan ${values.fullName} berhasil dibuat.`);
      }
      setModalOpen(false);
      await loadEmployees();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data karyawan.');
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingEmployee) return;
    setDeactivatingLoading(true);
    try {
      await apiRequest(`/api/hrd/employees/${deactivatingEmployee.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          employeeId: deactivatingEmployee.employeeId,
          fullName: deactivatingEmployee.fullName,
          email: deactivatingEmployee.email,
          password: '',
          phone: deactivatingEmployee.phone || '',
          departmentId: deactivatingEmployee.departmentId || '',
          officeLocationId: deactivatingEmployee.officeLocationId || '',
          workScheduleId: deactivatingEmployee.workScheduleId || '',
          position: deactivatingEmployee.position,
          role: deactivatingEmployee.role,
          employmentStatus: 'inactive',
          joinDate: deactivatingEmployee.joinDate,
          annualLeaveQuota: deactivatingEmployee.annualLeaveQuota,
        }),
      });
      toast.success(`Akun karyawan ${deactivatingEmployee.fullName} telah dinonaktifkan.`);
      setDeactivatingEmployee(null);
      await loadEmployees();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menonaktifkan karyawan.');
    } finally {
      setDeactivatingLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEmployee) return;
    setDeletingLoading(true);
    try {
      await apiRequest(`/api/hrd/employees/${deletingEmployee.id}`, {
        method: 'DELETE',
      });
      toast.success(
        `Akun pengguna ${deletingEmployee.fullName} (${deletingEmployee.employeeId}) berhasil dihapus permanen.`
      );
      const shouldStepBackPage = items.length === 1 && page > 1;
      setDeletingEmployee(null);
      setModalOpen(false);
      if (shouldStepBackPage) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await loadEmployees();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus akun pengguna.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const sample = [
      {
        employeeId: 'EMP-2026-0101',
        fullName: 'Budi Santoso',
        email: 'budi.santoso@perusahaan.co.id',
        password: 'GP-Budi2026',
        phone: '081234567890',
        departmentName: 'Engineering & Technology',
        position: 'Software Engineer',
        role: 'employee',
        joinDate: '2026-02-01',
      },
      {
        employeeId: 'EMP-2026-0102',
        fullName: 'Siti Rahmawati',
        email: 'siti.rahmawati@perusahaan.co.id',
        password: 'GP-Siti2026',
        phone: '081298765432',
        departmentName: 'Finance & Accounting',
        position: 'Finance Specialist',
        role: 'employee',
        joinDate: '2026-03-10',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-impor-karyawan-gpresent.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(firstSheet);

      if (rows.length === 0) {
        toast.error('File CSV kosong atau tidak memiliki baris data.');
        return;
      }

      const res = await apiRequest<{ importedCount: number; skippedCount: number }>(
        '/api/hrd/employees/import-csv',
        {
          method: 'POST',
          body: JSON.stringify({ rows }),
        }
      );

      toast.success(
        `Impor CSV selesai: ${res.importedCount} akun karyawan dibuat, ${res.skippedCount} dilewati (duplikat/password kurang dari 6 karakter).`
      );
      await loadEmployees();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membaca atau mengimpor CSV.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Direktori, Akun &amp; Password Karyawan
            </h3>
            <p className="text-xs text-slate-500">
              Seluruh akun login dan password karyawan dibuat serta dikelola langsung oleh HRD.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx"
              onChange={handleCsvUpload}
              className="hidden"
            />
            <Button variant="outline" size="sm" onClick={handleDownloadCsvTemplate}>
              <Download className="h-3.5 w-3.5" />
              Template CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Impor CSV
            </Button>
            <Button variant="primary" size="sm" onClick={openAddModal}>
              <Plus className="h-4 w-4" />
              Buat Akun Karyawan
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
            <Input
              placeholder="Cari nama lengkap, ID karyawan, atau email..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
          <Select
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
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Semua Status Kerja</option>
            <option value="active">Aktif</option>
            <option value="probation">Masa Percobaan (Probation)</option>
            <option value="inactive">Nonaktif</option>
          </Select>
        </div>

        {error && <ErrorBanner message={error} onRetry={loadEmployees} />}

        {loading ? (
          <div className="space-y-2 pt-2">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Tidak Ada Data Karyawan Ditemukan"
            description="Buat akun dan password karyawan baru secara manual atau impor daftar karyawan menggunakan file CSV."
            action={
              <Button variant="primary" size="sm" onClick={openAddModal}>
                <Plus className="h-4 w-4" />
                Buat Akun Karyawan Pertama
              </Button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-4">ID &amp; Nama Karyawan</th>
                    <th className="py-3 px-3">Email Login &amp; Kredensial</th>
                    <th className="py-3 px-3">Departemen &amp; Jabatan</th>
                    <th className="py-3 px-3">Kantor &amp; Jadwal</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <p className="font-semibold text-slate-900">{emp.fullName}</p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {emp.employeeId}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="text-slate-800">{emp.email}</p>
                        <div className="mt-0.5 flex items-center gap-2">
                          {emp.hasPassword ? (
                            <StatusText tone="success" label="Password Aktif" />
                          ) : (
                            <StatusText tone="warning" label="Password Belum Diatur" />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="text-slate-800 font-medium">{emp.departmentName}</p>
                        <p className="text-[11px] text-slate-500">{emp.position}</p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="text-slate-800">{emp.officeName}</p>
                        <p className="text-[11px] text-slate-500">{emp.scheduleName}</p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-semibold uppercase text-slate-800">
                        {emp.role === 'hrd' ? 'HRD' : 'Karyawan'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {emp.employmentStatus === 'active' ? (
                          <StatusText tone="success" label="Aktif" />
                        ) : emp.employmentStatus === 'probation' ? (
                          <StatusText tone="info" label="Probation" />
                        ) : (
                          <StatusText tone="danger" label="Nonaktif" />
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openEditModal(emp)}
                            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit / Password
                          </button>
                          {emp.employmentStatus !== 'inactive' && emp.id !== currentProfile?.id && (
                            <button
                              type="button"
                              onClick={() => setDeactivatingEmployee(emp)}
                              className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline cursor-pointer"
                            >
                              <UserX className="h-3.5 w-3.5" />
                              Nonaktifkan
                            </button>
                          )}
                          {emp.id !== currentProfile?.id && (
                            <button
                              type="button"
                              onClick={() => setDeletingEmployee(emp)}
                              className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>
                Menampilkan <strong className="tabular-nums">{items.length}</strong> dari total{' '}
                <strong className="tabular-nums">{pagination.total}</strong> karyawan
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

      {/* Add / Edit Employee Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingEmployee
            ? 'Edit Data, Role & Reset Password Karyawan'
            : 'Buat Akun & Password Karyawan Baru'
        }
        description="HRD menetapkan alamat email login, password akses, penempatan kantor, dan jadwal shift karyawan."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={form.handleSubmit(onSubmitEmployee)}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="emp-code">ID Karyawan</Label>
              <Input id="emp-code" className="font-mono uppercase" {...form.register('employeeId')} />
              {form.formState.errors.employeeId && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.employeeId.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="emp-join">Tanggal Bergabung</Label>
              <Input id="emp-join" type="date" {...form.register('joinDate')} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="emp-name">Nama Lengkap</Label>
              <Input id="emp-name" {...form.register('fullName')} />
              {form.formState.errors.fullName && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.fullName.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="emp-email">Email Login Karyawan</Label>
              <Input
                id="emp-email"
                type="email"
                placeholder="nama@perusahaan.co.id"
                {...form.register('email')}
              />
              {form.formState.errors.email && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.email.message}
                </p>
              )}
            </div>
          </div>

          {/* HRD-Managed Password Box */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-blue-700" />
                <Label htmlFor="emp-password" className="mb-0">
                  {editingEmployee
                    ? 'Reset Password Login (Kosongkan jika tidak diubah)'
                    : 'Password Login Awal Karyawan (Wajib)'}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleGeneratePassword}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Buat Otomatis
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyCredentials}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Kredensial
                </Button>
              </div>
            </div>

            <div className="relative">
              <Input
                id="emp-password"
                type={showEmpPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={
                  editingEmployee
                    ? 'Masukkan minimal 6 karakter untuk mengganti password...'
                    : 'Minimal 6 karakter'
                }
                className="bg-white font-mono pr-10"
                {...form.register('password')}
              />
              <button
                type="button"
                onClick={() => setShowEmpPassword((prev) => !prev)}
                aria-label={showEmpPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showEmpPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {form.formState.errors.password && (
              <p className="text-xs text-red-600">{form.formState.errors.password.message}</p>
            )}
            <p className="text-[11px] text-slate-500">
              Password disimpan dalam bentuk hash kriptografis (scrypt) di server. Salin kredensial
              dan berikan kepada karyawan terkait.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="emp-phone">Nomor Telepon</Label>
              <Input id="emp-phone" placeholder="0812..." {...form.register('phone')} />
            </div>
            <div>
              <Label htmlFor="emp-pos">Jabatan</Label>
              <Input id="emp-pos" {...form.register('position')} />
              {form.formState.errors.position && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.position.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="emp-dept">Departemen</Label>
              <Select id="emp-dept" {...form.register('departmentId')}>
                <option value="">-- Pilih Departemen --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="emp-office">Lokasi Kantor Utama</Label>
              <Select id="emp-office" {...form.register('officeLocationId')}>
                <option value="">-- Pilih Kantor --</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="emp-sched">Jadwal Kerja / Shift</Label>
              <Select id="emp-sched" {...form.register('workScheduleId')}>
                <option value="">-- Pilih Jadwal --</option>
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="emp-role">Role Hak Akses</Label>
              <Select id="emp-role" {...form.register('role')}>
                <option value="employee">Karyawan (User)</option>
                <option value="hrd">HRD (Administrator SDM)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="emp-status">Status Kepegawaian</Label>
              <Select id="emp-status" {...form.register('employmentStatus')}>
                <option value="active">Aktif</option>
                <option value="probation">Masa Percobaan</option>
                <option value="inactive">Nonaktif</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="emp-quota">Kuota Cuti Tahunan (Hari)</Label>
              <Input
                id="emp-quota"
                type="number"
                min={0}
                max={60}
                {...form.register('annualLeaveQuota', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              {editingEmployee && editingEmployee.id !== currentProfile?.id && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => setDeletingEmployee(editingEmployee)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Akun User
                </Button>
              )}
            </div>
            <div className="flex items-center gap-3 ml-auto">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                {editingEmployee ? 'Simpan Perubahan' : 'Buat Akun Karyawan'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deactivatingEmployee)}
        onClose={() => setDeactivatingEmployee(null)}
        onConfirm={handleConfirmDeactivate}
        title={`Nonaktifkan ${deactivatingEmployee?.fullName}?`}
        description="Karyawan yang dinonaktifkan otomatis dikeluarkan dari seluruh sesi login aktif dan tidak dapat melakukan Check-in hingga diaktifkan kembali oleh HRD. Riwayat absensi tetap tersimpan."
        confirmLabel="Nonaktifkan Karyawan"
        variant="danger"
        loading={deactivatingLoading}
      />

      <ConfirmModal
        open={Boolean(deletingEmployee)}
        onClose={() => setDeletingEmployee(null)}
        onConfirm={handleConfirmDelete}
        title={`Hapus Permanen Akun ${deletingEmployee?.fullName}?`}
        description={`Tindakan ini akan menghapus permanen akun pengguna (${deletingEmployee?.email}), mencabut seluruh sesi login, serta menghapus riwayat absensi dan pengajuan izin/koreksi terkait dari database. Gunakan opsi "Nonaktifkan" jika Anda masih ingin menyimpan arsip absensi historis karyawan.`}
        confirmLabel="Hapus User Permanen"
        variant="danger"
        loading={deletingLoading}
      />
    </div>
  );
}
