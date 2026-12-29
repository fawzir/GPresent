import { z } from 'zod';

export const loginFormSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format alamat email tidak valid'),
  password: z.string().min(6, 'Password minimal terdiri dari 6 karakter'),
});

export const initialHrdSetupSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Nama lengkap HRD minimal 2 karakter').max(120),
    email: z.string().trim().toLowerCase().email('Format alamat email HRD tidak valid'),
    password: z.string().min(8, 'Password HRD minimal terdiri dari 8 karakter').max(128),
    confirmPassword: z.string().min(8, 'Konfirmasi password wajib diisi'),
  })
  .refine((val) => val.password === val.confirmPassword, {
    message: 'Konfirmasi password tidak cocok dengan password baru',
    path: ['confirmPassword'],
  });

export const checkInPayloadSchema = z.object({
  latitude: z.number({ message: 'Koordinat latitude wajib berupa angka' }).min(-90).max(90),
  longitude: z.number({ message: 'Koordinat longitude wajib berupa angka' }).min(-180).max(180),
  accuracy: z.number().min(0, 'Akurasi GPS tidak boleh negatif'),
  capturedAtMs: z.number().optional(),
  officeLocationId: z.string().uuid('Lokasi kantor tidak valid').optional(),
  notes: z.string().max(500, 'Catatan maksimal 500 karakter').optional(),
  selfieDataUrl: z.string().max(1_500_000, 'Ukuran foto selfie terlalu besar').optional().nullable(),
  dynamicQrCode: z.string().max(32).optional().nullable(),
});

export const checkOutPayloadSchema = z.object({
  latitude: z.number({ message: 'Koordinat latitude wajib berupa angka' }).min(-90).max(90),
  longitude: z.number({ message: 'Koordinat longitude wajib berupa angka' }).min(-180).max(180),
  accuracy: z.number().min(0, 'Akurasi GPS tidak boleh negatif'),
  capturedAtMs: z.number().optional(),
  notes: z.string().max(500, 'Catatan maksimal 500 karakter').optional(),
});

export const employeeCreateFormSchema = z.object({
  employeeId: z
    .string()
    .trim()
    .min(3, 'ID Karyawan minimal 3 karakter')
    .max(32, 'ID Karyawan maksimal 32 karakter'),
  fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(120),
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  password: z
    .string()
    .min(6, 'Password awal karyawan wajib diisi minimal 6 karakter')
    .max(128, 'Password maksimal 128 karakter'),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  departmentId: z.string().uuid().optional().nullable().or(z.literal('')),
  officeLocationId: z.string().uuid().optional().nullable().or(z.literal('')),
  workScheduleId: z.string().uuid().optional().nullable().or(z.literal('')),
  position: z.string().trim().min(2, 'Jabatan wajib diisi').max(100),
  role: z.enum(['employee', 'hrd']),
  employmentStatus: z.enum(['active', 'inactive', 'probation']),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal bergabung harus YYYY-MM-DD'),
  annualLeaveQuota: z.number().int().min(0).max(60),
});

export const employeeUpdateFormSchema = z.object({
  employeeId: z
    .string()
    .trim()
    .min(3, 'ID Karyawan minimal 3 karakter')
    .max(32, 'ID Karyawan maksimal 32 karakter'),
  fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(120),
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  password: z
    .string()
    .max(128, 'Password maksimal 128 karakter')
    .refine((val) => val.length === 0 || val.length >= 6, {
      message: 'Jika ingin mereset password, masukkan minimal 6 karakter',
    }),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  departmentId: z.string().uuid().optional().nullable().or(z.literal('')),
  officeLocationId: z.string().uuid().optional().nullable().or(z.literal('')),
  workScheduleId: z.string().uuid().optional().nullable().or(z.literal('')),
  position: z.string().trim().min(2, 'Jabatan wajib diisi').max(100),
  role: z.enum(['employee', 'hrd']),
  employmentStatus: z.enum(['active', 'inactive', 'probation']),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal bergabung harus YYYY-MM-DD'),
  annualLeaveQuota: z.number().int().min(0).max(60),
});

export const profileSelfUpdateSchema = z.object({
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  avatarUrl: z.string().trim().max(1000).optional().or(z.literal('')),
});

export const officeLocationFormSchema = z.object({
  name: z.string().trim().min(2, 'Nama lokasi kantor minimal 2 karakter').max(120),
  address: z.string().trim().min(5, 'Alamat kantor minimal 5 karakter').max(300),
  latitude: z.number().min(-90, 'Latitude minimal -90').max(90, 'Latitude maksimal 90'),
  longitude: z.number().min(-180, 'Longitude minimal -180').max(180, 'Longitude maksimal 180'),
  radiusMeters: z
    .number()
    .int()
    .min(10, 'Radius minimal 10 meter')
    .max(5000, 'Radius maksimal 5000 meter'),
  maxGpsAccuracyMeters: z
    .number()
    .int()
    .min(15, 'Toleransi GPS minimal 15 meter')
    .max(1000, 'Toleransi GPS maksimal 1000 meter'),
  requireCheckoutInRadius: z.boolean(),
  requireSelfie: z.boolean(),
  requireDynamicQr: z.boolean(),
  isActive: z.boolean(),
});

export const workScheduleFormSchema = z.object({
  name: z.string().trim().min(2, 'Nama jadwal minimal 2 karakter').max(120),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format jam mulai harus HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format jam selesai harus HH:mm'),
  gracePeriodMinutes: z.number().int().min(0).max(180),
  breakDurationMinutes: z.number().int().min(0).max(180),
  overtimeAfterMinutes: z.number().int().min(60).max(1440),
  crossesMidnight: z.boolean(),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pilih minimal 1 hari kerja'),
  timezone: z.string().trim().min(3),
  locationRetentionDays: z.number().int().min(7).max(3650),
  isActive: z.boolean(),
});

export const departmentFormSchema = z.object({
  name: z.string().trim().min(2, 'Nama departemen minimal 2 karakter').max(100),
  description: z.string().trim().max(250).optional().or(z.literal('')),
});

export const holidayFormSchema = z.object({
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal libur harus YYYY-MM-DD'),
  name: z.string().trim().min(2, 'Nama hari libur minimal 2 karakter').max(150),
  isNationalHoliday: z.boolean(),
});

export const leaveRequestFormSchema = z
  .object({
    leaveType: z.enum(['izin', 'cuti', 'sakit']),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal mulai wajib diisi'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal selesai wajib diisi'),
    reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(1000),
    attachmentUrl: z.string().trim().max(1000).optional().or(z.literal('')),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai',
    path: ['endDate'],
  });

export const attendanceCorrectionFormSchema = z
  .object({
    correctionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal absensi wajib dipilih'),
    attendanceId: z.string().uuid().optional().nullable().or(z.literal('')),
    requestedCheckInTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, 'Format jam check-in HH:mm')
      .optional()
      .or(z.literal('')),
    requestedCheckOutTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, 'Format jam check-out HH:mm')
      .optional()
      .or(z.literal('')),
    reason: z.string().trim().min(8, 'Jelaskan alasan koreksi minimal 8 karakter').max(1000),
    attachmentUrl: z.string().trim().max(1000).optional().or(z.literal('')),
  })
  .refine(
    (data) => Boolean(data.requestedCheckInTime || data.requestedCheckOutTime),
    {
      message: 'Isi minimal salah satu waktu koreksi (Check-in atau Check-out)',
      path: ['requestedCheckInTime'],
    }
  );

export const reviewDecisionSchema = z
  .object({
    status: z.enum(['approved', 'rejected']),
    reviewNotes: z.string().trim().max(500).optional().or(z.literal('')),
  })
  .refine(
    (val) => (val.status === 'rejected' ? Boolean(val.reviewNotes && val.reviewNotes.length >= 3) : true),
    {
      message: 'Alasan penolakan wajib diisi minimal 3 karakter',
      path: ['reviewNotes'],
    }
  );

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type InitialHrdSetupValues = z.infer<typeof initialHrdSetupSchema>;
export type EmployeeCreateFormValues = z.infer<typeof employeeCreateFormSchema>;
export type EmployeeUpdateFormValues = z.infer<typeof employeeUpdateFormSchema>;
export type ProfileSelfUpdateValues = z.infer<typeof profileSelfUpdateSchema>;
export type OfficeLocationFormValues = z.infer<typeof officeLocationFormSchema>;
export type WorkScheduleFormValues = z.infer<typeof workScheduleFormSchema>;
export type DepartmentFormValues = z.infer<typeof departmentFormSchema>;
export type HolidayFormValues = z.infer<typeof holidayFormSchema>;
export type LeaveRequestFormValues = z.infer<typeof leaveRequestFormSchema>;
export type AttendanceCorrectionFormValues = z.infer<typeof attendanceCorrectionFormSchema>;
export type ReviewDecisionValues = z.infer<typeof reviewDecisionSchema>;
