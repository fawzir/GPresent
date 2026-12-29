import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  AuthRequest,
  extractSessionToken,
  requireActiveEmployee,
  requireAuth,
  requireHrd,
  SESSION_COOKIE_NAME,
} from './src/middleware/auth.ts';
import {
  completeInitialHrdSetup,
  createDepartmentByHrd,
  createEmployeeAttendanceCorrection,
  createEmployeeByHrd,
  createEmployeeLeaveRequest,
  createHolidayByHrd,
  deleteEmployeeByHrd,
  deleteHolidayByHrd,
  DomainRuleError,
  getAllMasterSettings,
  getEmployeeDashboardSummary,
  getEnrichedProfileById,
  getHrdDashboardAnalytics,
  getInitialHrdSetupStatus,
  importEmployeesBatchByHrd,
  listAttendanceCorrectionsForActor,
  listAuditLogsByHrd,
  listEmployeeOwnAttendance,
  listEmployeesPaginated,
  listLeaveRequestsForActor,
  loginWithEmailAndPassword,
  performEmployeeCheckIn,
  performEmployeeCheckOut,
  purgeExpiredGpsCoordinatesByHrd,
  queryAttendanceReports,
  revokeAuthSessionToken,
  reviewAttendanceCorrectionByHrd,
  reviewLeaveRequestByHrd,
  saveOfficeLocationByHrd,
  saveWorkScheduleByHrd,
  updateEmployeeByHrd,
  updateSelfProfile,
} from './src/db/repository.ts';
import {
  attendanceCorrectionFormSchema,
  checkInPayloadSchema,
  checkOutPayloadSchema,
  departmentFormSchema,
  employeeCreateFormSchema,
  employeeUpdateFormSchema,
  holidayFormSchema,
  initialHrdSetupSchema,
  leaveRequestFormSchema,
  loginFormSchema,
  officeLocationFormSchema,
  profileSelfUpdateSchema,
  reviewDecisionSchema,
  workScheduleFormSchema,
} from './src/shared/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function sendApiError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof DomainRuleError) {
    res.status(error.statusCode).json({
      code: error.code,
      error: error.message,
    });
    return;
  }
  const message = error instanceof Error ? error.message : fallbackMessage;
  res.status(500).json({
    code: 'SERVER_ERROR',
    error: message || fallbackMessage,
  });
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return Boolean(process.env.APP_URL && process.env.APP_URL.startsWith('https://'));
}

function setSessionCookie(req: Request, res: Response, rawToken: string) {
  const secure = isSecureRequest(req);
  const maxAgeSeconds = 7 * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '3mb' }));

  // =========================================================================
  // 1. Auth & Current Profile Session (HRD-Managed Credentials, No Google Login)
  // =========================================================================
  app.get('/api/auth/setup-status', async (_req: Request, res: Response) => {
    try {
      const status = await getInitialHrdSetupStatus();
      res.json(status);
    } catch (error) {
      sendApiError(res, error, 'Gagal memeriksa status inisialisasi HRD.');
    }
  });

  app.post('/api/auth/setup-initial-hrd', async (req: Request, res: Response) => {
    try {
      const parsed = initialHrdSetupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Data aktivasi HRD tidak valid.',
        });
        return;
      }

      const result = await completeInitialHrdSetup({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        password: parsed.data.password,
        userAgent: req.headers['user-agent'] || 'Browser',
      });

      setSessionCookie(req, res, result.rawToken);
      res.status(201).json({
        token: result.rawToken,
        expiresAt: result.expiresAt.toISOString(),
        profile: result.profile,
      });
    } catch (error) {
      sendApiError(res, error, 'Gagal mengaktifkan akun HRD utama.');
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const parsed = loginFormSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Format email atau password tidak valid.',
        });
        return;
      }

      const result = await loginWithEmailAndPassword({
        email: parsed.data.email,
        password: parsed.data.password,
        userAgent: req.headers['user-agent'] || 'Browser',
      });

      setSessionCookie(req, res, result.rawToken);
      res.json({
        token: result.rawToken,
        expiresAt: result.expiresAt.toISOString(),
        profile: result.profile,
      });
    } catch (error) {
      sendApiError(res, error, 'Gagal masuk ke akun.');
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    try {
      const token = extractSessionToken(req);
      if (token) {
        await revokeAuthSessionToken(token);
      }
      clearSessionCookie(req, res);
      res.json({ success: true });
    } catch (error) {
      clearSessionCookie(req, res);
      sendApiError(res, error, 'Gagal mengakhiri sesi.');
    }
  });

  app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const enriched = await getEnrichedProfileById(req.profile!.id);
      res.json({
        serverTimeIso: new Date().toISOString(),
        profile: enriched,
      });
    } catch (error) {
      sendApiError(res, error, 'Gagal memuat profil pengguna.');
    }
  });

  app.put(
    '/api/me/profile',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = profileSelfUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Input profil tidak valid.',
          });
          return;
        }
        await updateSelfProfile(req.profile!.id, parsed.data);
        const enriched = await getEnrichedProfileById(req.profile!.id);
        res.json({ profile: enriched });
      } catch (error) {
        sendApiError(res, error, 'Gagal memperbarui profil.');
      }
    }
  );

  // =========================================================================
  // 2. Employee Dashboard & Geolocation Check-in / Check-out
  // =========================================================================
  app.get(
    '/api/employee/dashboard',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const summary = await getEmployeeDashboardSummary(req.profile!.id);
        res.json(summary);
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat dashboard karyawan.');
      }
    }
  );

  app.post(
    '/api/attendance/check-in',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = checkInPayloadSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Data koordinat Check-in tidak valid.',
          });
          return;
        }

        const result = await performEmployeeCheckIn({
          profileId: req.profile!.id,
          ...parsed.data,
          deviceInfo: req.headers['user-agent'] || 'Browser',
        });

        res.status(201).json(result);
      } catch (error) {
        sendApiError(res, error, 'Gagal memproses Check-in.');
      }
    }
  );

  app.post(
    '/api/attendance/check-out',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = checkOutPayloadSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Data koordinat Check-out tidak valid.',
          });
          return;
        }

        const result = await performEmployeeCheckOut({
          profileId: req.profile!.id,
          ...parsed.data,
          deviceInfo: req.headers['user-agent'] || 'Browser',
        });

        res.json(result);
      } catch (error) {
        sendApiError(res, error, 'Gagal memproses Check-out.');
      }
    }
  );

  app.get(
    '/api/attendance/my-history',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const items = await listEmployeeOwnAttendance(req.profile!.id, {
          startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
          endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        });
        res.json({ items });
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat riwayat absensi pribadi.');
      }
    }
  );

  // =========================================================================
  // 3. Leave Requests & Attendance Corrections (Employee & HRD)
  // =========================================================================
  app.get(
    '/api/leave-requests',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const scope = req.query.scope === 'all' ? 'all' : 'mine';
        const items = await listLeaveRequestsForActor(
          { id: req.profile!.id, role: req.profile!.role },
          {
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            scope,
          }
        );
        res.json({ items });
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat daftar pengajuan izin/cuti.');
      }
    }
  );

  app.post(
    '/api/leave-requests',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = leaveRequestFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Form pengajuan izin/cuti tidak valid.',
          });
          return;
        }
        const created = await createEmployeeLeaveRequest(req.profile!.id, parsed.data);
        res.status(201).json({ item: created });
      } catch (error) {
        sendApiError(res, error, 'Gagal membuat pengajuan izin/cuti.');
      }
    }
  );

  app.post(
    '/api/hrd/leave-requests/:id/review',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = reviewDecisionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Keputusan review tidak valid.',
          });
          return;
        }
        const updated = await reviewLeaveRequestByHrd(
          {
            id: req.profile!.id,
            role: req.profile!.role,
            employmentStatus: req.profile!.employmentStatus,
          },
          String(req.params.id),
          parsed.data
        );
        res.json({ item: updated });
      } catch (error) {
        sendApiError(res, error, 'Gagal memproses persetujuan izin/cuti.');
      }
    }
  );

  app.get(
    '/api/attendance-corrections',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const scope = req.query.scope === 'all' ? 'all' : 'mine';
        const items = await listAttendanceCorrectionsForActor(
          { id: req.profile!.id, role: req.profile!.role },
          {
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            scope,
          }
        );
        res.json({ items });
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat daftar koreksi absensi.');
      }
    }
  );

  app.post(
    '/api/attendance-corrections',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = attendanceCorrectionFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Form koreksi absensi tidak valid.',
          });
          return;
        }
        const created = await createEmployeeAttendanceCorrection(req.profile!.id, parsed.data);
        res.status(201).json({ item: created });
      } catch (error) {
        sendApiError(res, error, 'Gagal mengirim pengajuan koreksi absensi.');
      }
    }
  );

  app.post(
    '/api/hrd/attendance-corrections/:id/review',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = reviewDecisionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Keputusan review tidak valid.',
          });
          return;
        }
        const updated = await reviewAttendanceCorrectionByHrd(
          {
            id: req.profile!.id,
            role: req.profile!.role,
            employmentStatus: req.profile!.employmentStatus,
          },
          String(req.params.id),
          parsed.data
        );
        res.json({ item: updated });
      } catch (error) {
        sendApiError(res, error, 'Gagal memproses koreksi absensi.');
      }
    }
  );

  // =========================================================================
  // 4. Master Data & HRD Operational Endpoints
  // =========================================================================
  app.get(
    '/api/master-data',
    requireAuth,
    requireActiveEmployee,
    async (req: AuthRequest, res: Response) => {
      try {
        const isHrd = req.profile!.role === 'hrd';
        const data = await getAllMasterSettings(isHrd);
        res.json(data);
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat data master perusahaan.');
      }
    }
  );

  app.get(
    '/api/hrd/dashboard',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const analytics = await getHrdDashboardAnalytics({
          date: typeof req.query.date === 'string' ? req.query.date : undefined,
          departmentId:
            typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
          officeLocationId:
            typeof req.query.officeLocationId === 'string'
              ? req.query.officeLocationId
              : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json(analytics);
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat dashboard analitik HRD.');
      }
    }
  );

  app.get(
    '/api/hrd/employees',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const result = await listEmployeesPaginated({
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          departmentId:
            typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          page: req.query.page ? Number(req.query.page) : 1,
          pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
        });
        res.json(result);
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat daftar karyawan.');
      }
    }
  );

  app.post(
    '/api/hrd/employees',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = employeeCreateFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Data karyawan tidak valid.',
          });
          return;
        }
        const created = await createEmployeeByHrd(req.profile!.id, {
          ...parsed.data,
          departmentId: parsed.data.departmentId || null,
          officeLocationId: parsed.data.officeLocationId || null,
          workScheduleId: parsed.data.workScheduleId || null,
        });
        res.status(201).json({ item: created });
      } catch (error) {
        sendApiError(res, error, 'Gagal menambahkan karyawan baru.');
      }
    }
  );

  app.put(
    '/api/hrd/employees/:id',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = employeeUpdateFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Data karyawan tidak valid.',
          });
          return;
        }
        const updated = await updateEmployeeByHrd(req.profile!.id, String(req.params.id), {
          ...parsed.data,
          departmentId: parsed.data.departmentId || null,
          officeLocationId: parsed.data.officeLocationId || null,
          workScheduleId: parsed.data.workScheduleId || null,
        });
        res.json({ item: updated });
      } catch (error) {
        sendApiError(res, error, 'Gagal memperbarui data karyawan.');
      }
    }
  );

  app.delete(
    '/api/hrd/employees/:id',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const targetId = String(req.params.id || '').trim();
        if (!targetId) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: 'ID pengguna yang akan dihapus tidak valid.',
          });
          return;
        }

        const deleted = await deleteEmployeeByHrd(
          {
            id: req.profile!.id,
            role: req.profile!.role,
            employmentStatus: req.profile!.employmentStatus,
          },
          targetId
        );

        res.json({
          success: true,
          deleted,
        });
      } catch (error) {
        sendApiError(res, error, 'Gagal menghapus akun pengguna.');
      }
    }
  );

  app.post(
    '/api/hrd/employees/import-csv',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
        if (rows.length === 0 || rows.length > 500) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: 'Jumlah baris impor CSV harus antara 1 hingga 500 karyawan.',
          });
          return;
        }
        const summary = await importEmployeesBatchByHrd(req.profile!.id, rows);
        res.json(summary);
      } catch (error) {
        sendApiError(res, error, 'Gagal mengimpor data CSV karyawan.');
      }
    }
  );

  app.post(
    '/api/hrd/office-locations',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = officeLocationFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Pengaturan lokasi kantor tidak valid.',
          });
          return;
        }
        const item = await saveOfficeLocationByHrd(req.profile!.id, null, parsed.data);
        res.status(201).json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal menyimpan lokasi kantor.');
      }
    }
  );

  app.put(
    '/api/hrd/office-locations/:id',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = officeLocationFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Pengaturan lokasi kantor tidak valid.',
          });
          return;
        }
        const item = await saveOfficeLocationByHrd(
          req.profile!.id,
          String(req.params.id),
          parsed.data
        );
        res.json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal memperbarui lokasi kantor.');
      }
    }
  );

  app.post(
    '/api/hrd/work-schedules',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = workScheduleFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Pengaturan jadwal kerja tidak valid.',
          });
          return;
        }
        const item = await saveWorkScheduleByHrd(req.profile!.id, null, parsed.data);
        res.status(201).json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal menyimpan jadwal kerja.');
      }
    }
  );

  app.put(
    '/api/hrd/work-schedules/:id',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = workScheduleFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Pengaturan jadwal kerja tidak valid.',
          });
          return;
        }
        const item = await saveWorkScheduleByHrd(
          req.profile!.id,
          String(req.params.id),
          parsed.data
        );
        res.json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal memperbarui jadwal kerja.');
      }
    }
  );

  app.post(
    '/api/hrd/departments',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = departmentFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Nama departemen tidak valid.',
          });
          return;
        }
        const item = await createDepartmentByHrd(req.profile!.id, parsed.data);
        res.status(201).json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal menambahkan departemen.');
      }
    }
  );

  app.post(
    '/api/hrd/holidays',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const parsed = holidayFormSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            error: parsed.error.issues[0]?.message || 'Data hari libur tidak valid.',
          });
          return;
        }
        const item = await createHolidayByHrd(req.profile!.id, parsed.data);
        res.status(201).json({ item });
      } catch (error) {
        sendApiError(res, error, 'Gagal menyimpan hari libur.');
      }
    }
  );

  app.delete(
    '/api/hrd/holidays/:id',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        await deleteHolidayByHrd(req.profile!.id, String(req.params.id));
        res.json({ success: true });
      } catch (error) {
        sendApiError(res, error, 'Gagal menghapus hari libur.');
      }
    }
  );

  app.post(
    '/api/hrd/privacy/purge-coordinates',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const retentionDays = Math.max(7, Number(req.body?.retentionDays) || 90);
        const result = await purgeExpiredGpsCoordinatesByHrd(req.profile!.id, retentionDays);
        res.json(result);
      } catch (error) {
        sendApiError(res, error, 'Gagal menjalankan kebijakan retensi koordinat.');
      }
    }
  );

  app.get(
    '/api/hrd/reports',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const result = await queryAttendanceReports({
          startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
          endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
          employeeId:
            typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
          departmentId:
            typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          page: req.query.page ? Number(req.query.page) : 1,
          pageSize: req.query.pageSize ? Number(req.query.pageSize) : 15,
          exportAll: req.query.exportAll === 'true',
        });
        res.json(result);
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat laporan absensi.');
      }
    }
  );

  app.get(
    '/api/hrd/audit-logs',
    requireAuth,
    requireHrd,
    async (req: AuthRequest, res: Response) => {
      try {
        const limitCount = req.query.limit ? Number(req.query.limit) : 100;
        const items = await listAuditLogsByHrd(limitCount);
        res.json({ items });
      } catch (error) {
        sendApiError(res, error, 'Gagal memuat audit log keamanan.');
      }
    }
  );

  // =========================================================================
  // 5. Vite Dev Middleware / Production Static Serving
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GPresent server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
