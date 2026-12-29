import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  or,
} from 'drizzle-orm';
import { db } from './index.ts';
import {
  attendance,
  attendanceCorrections,
  auditLogs,
  authSessions,
  departments,
  holidays,
  leaveRequests,
  officeLocations,
  profiles,
  workSchedules,
} from './schema.ts';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../lib/password-security.ts';
import {
  calculateTardiness,
  calculateWorkDuration,
  canApproveRequest,
  canDeleteEmployeeAccount,
  DEFAULT_COMPANY_TIMEZONE,
  evaluateGeofenceCheck,
  generateDynamicOfficeQrCode,
  getZonedDateTimeParts,
  resolveEffectiveAttendanceDate,
} from '../shared/geo-rules.ts';

export class DomainRuleError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'DOMAIN_ERROR') {
    super(message);
    this.name = 'DomainRuleError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function handleRepoError(context: string, error: unknown): never {
  if (error instanceof DomainRuleError) {
    throw error;
  }
  console.error(`[Repository Error] ${context}:`, error);
  throw new Error('Operasi database gagal diproses. Silakan coba beberapa saat lagi.', {
    cause: error,
  });
}

export async function recordAuditLog(params: {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorId: params.actorId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: params.metadata ?? {},
    });
  } catch (error) {
    console.error('[AuditLog Failure]:', error);
  }
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type SanitizedProfile<T extends { passwordHash?: string | null }> = Omit<
  T,
  'passwordHash'
> & {
  hasPassword: boolean;
};

export function sanitizeProfile<T extends { passwordHash?: string | null }>(
  profile: T
): SanitizedProfile<T> {
  const { passwordHash, ...rest } = profile;
  return {
    ...rest,
    hasPassword: Boolean(passwordHash),
  };
}

export async function getInitialHrdSetupStatus() {
  try {
    const activeHrdWithPasswordRows = await db
      .select({ total: count() })
      .from(profiles)
      .where(
        and(
          eq(profiles.role, 'hrd'),
          eq(profiles.employmentStatus, 'active'),
          isNotNull(profiles.passwordHash)
        )
      );

    const activeCount = Number(activeHrdWithPasswordRows[0]?.total ?? 0);
    if (activeCount > 0) {
      return {
        needsInitialHrdSetup: false,
        existingHrdEmail: null as string | null,
        existingHrdName: null as string | null,
      };
    }

    const existingHrdRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.role, 'hrd'))
      .orderBy(asc(profiles.createdAt))
      .limit(1);

    const existing = existingHrdRows[0] ?? null;

    return {
      needsInitialHrdSetup: true,
      existingHrdEmail: existing?.email ?? null,
      existingHrdName: existing?.fullName ?? null,
    };
  } catch (error) {
    handleRepoError('getInitialHrdSetupStatus', error);
  }
}

export async function completeInitialHrdSetup(params: {
  fullName: string;
  email: string;
  password: string;
  userAgent?: string;
}) {
  try {
    const status = await getInitialHrdSetupStatus();
    if (!status.needsInitialHrdSetup) {
      throw new DomainRuleError(
        'Akun HRD utama sudah aktif. Silakan masuk menggunakan email dan password Anda.',
        403,
        'SETUP_ALREADY_COMPLETED'
      );
    }

    const normalizedEmail = params.email.trim().toLowerCase();
    const trimmedName = params.fullName.trim();
    const hashed = hashPassword(params.password);

    const existingHrdRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.role, 'hrd'))
      .orderBy(asc(profiles.createdAt))
      .limit(1);

    const byEmailRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, normalizedEmail))
      .limit(1);

    let targetProfileId: string;

    if (existingHrdRows.length > 0) {
      const target = existingHrdRows[0];
      if (byEmailRows.length > 0 && byEmailRows[0].id !== target.id) {
        throw new DomainRuleError(
          `Email ${normalizedEmail} sudah digunakan oleh akun karyawan lain.`,
          409,
          'DUPLICATE_EMAIL'
        );
      }

      const updated = await db
        .update(profiles)
        .set({
          fullName: trimmedName,
          email: normalizedEmail,
          passwordHash: hashed,
          role: 'hrd',
          employmentStatus: 'active',
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, target.id))
        .returning();

      targetProfileId = updated[0].id;
    } else if (byEmailRows.length > 0) {
      const updated = await db
        .update(profiles)
        .set({
          fullName: trimmedName,
          passwordHash: hashed,
          role: 'hrd',
          employmentStatus: 'active',
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, byEmailRows[0].id))
        .returning();

      targetProfileId = updated[0].id;
    } else {
      const [allDepts, allOffices, allSchedules, totalProfilesRows] = await Promise.all([
        db.select().from(departments).orderBy(asc(departments.name)).limit(5),
        db
          .select()
          .from(officeLocations)
          .where(eq(officeLocations.isActive, true))
          .orderBy(asc(officeLocations.createdAt))
          .limit(1),
        db
          .select()
          .from(workSchedules)
          .where(eq(workSchedules.isActive, true))
          .orderBy(asc(workSchedules.createdAt))
          .limit(1),
        db.select({ total: count() }).from(profiles),
      ]);

      const seqNumber = Number(totalProfilesRows[0]?.total ?? 0) + 1;
      const todayWib = getZonedDateTimeParts(new Date(), DEFAULT_COMPANY_TIMEZONE).dateStr;
      const yearStr = todayWib.slice(0, 4);
      const generatedEmpId = `EMP-${yearStr}-${String(seqNumber).padStart(4, '0')}`;
      const hrDept =
        allDepts.find((d) => d.name.toLowerCase().includes('human')) || allDepts[0] || null;

      const inserted = await db
        .insert(profiles)
        .values({
          employeeId: generatedEmpId,
          fullName: trimmedName,
          email: normalizedEmail,
          passwordHash: hashed,
          departmentId: hrDept?.id ?? null,
          officeLocationId: allOffices[0]?.id ?? null,
          workScheduleId: allSchedules[0]?.id ?? null,
          position: 'HRD Manager',
          role: 'hrd',
          employmentStatus: 'active',
          joinDate: todayWib,
          annualLeaveQuota: 12,
        })
        .returning();

      targetProfileId = inserted[0].id;
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await db.insert(authSessions).values({
      profileId: targetProfileId,
      tokenHash,
      userAgent: params.userAgent?.slice(0, 300) || null,
      expiresAt,
    });

    await recordAuditLog({
      actorId: targetProfileId,
      action: 'INITIALIZE_HRD_PASSWORD',
      entityType: 'profiles',
      entityId: targetProfileId,
      metadata: { email: normalizedEmail },
    });

    const enriched = await getEnrichedProfileById(targetProfileId);
    return {
      rawToken,
      expiresAt,
      profile: enriched,
    };
  } catch (error) {
    handleRepoError('completeInitialHrdSetup', error);
  }
}

export async function loginWithEmailAndPassword(params: {
  email: string;
  password: string;
  userAgent?: string;
}) {
  try {
    const normalizedEmail = params.email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, normalizedEmail))
      .limit(1);

    if (rows.length === 0) {
      throw new DomainRuleError(
        'Email atau password tidak sesuai. Seluruh akun karyawan didaftarkan oleh HRD.',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    const account = rows[0];

    if (!account.passwordHash) {
      if (account.role === 'hrd') {
        throw new DomainRuleError(
          'Password akun HRD belum diaktifkan. Silakan selesaikan aktivasi password HRD terlebih dahulu.',
          403,
          'HRD_PASSWORD_NOT_SET'
        );
      }
      throw new DomainRuleError(
        'Password akun Anda belum diatur oleh HRD. Silakan hubungi tim HRD perusahaan.',
        401,
        'PASSWORD_NOT_SET'
      );
    }

    const passwordValid = verifyPassword(params.password, account.passwordHash);
    if (!passwordValid) {
      throw new DomainRuleError(
        'Email atau password tidak sesuai. Periksa kembali kredensial yang diberikan HRD.',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    if (account.employmentStatus === 'inactive') {
      throw new DomainRuleError(
        'Akun karyawan Anda saat ini berstatus nonaktif. Silakan hubungi tim HRD.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await db.insert(authSessions).values({
      profileId: account.id,
      tokenHash,
      userAgent: params.userAgent?.slice(0, 300) || null,
      expiresAt,
    });

    await recordAuditLog({
      actorId: account.id,
      action: 'USER_LOGIN',
      entityType: 'auth_sessions',
      entityId: account.id,
      metadata: { email: normalizedEmail, role: account.role },
    });

    const enriched = await getEnrichedProfileById(account.id);
    return {
      rawToken,
      expiresAt,
      profile: enriched,
    };
  } catch (error) {
    handleRepoError('loginWithEmailAndPassword', error);
  }
}

export async function verifyAuthSessionToken(rawToken: string) {
  try {
    if (!rawToken || rawToken.length < 32) {
      return null;
    }
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();

    const rows = await db
      .select({
        session: authSessions,
        profile: profiles,
      })
      .from(authSessions)
      .innerJoin(profiles, eq(authSessions.profileId, profiles.id))
      .where(and(eq(authSessions.tokenHash, tokenHash), gte(authSessions.expiresAt, now)))
      .limit(1);

    if (rows.length === 0) {
      return null;
    }

    return rows[0].profile;
  } catch (error) {
    handleRepoError('verifyAuthSessionToken', error);
  }
}

export async function revokeAuthSessionToken(rawToken: string) {
  try {
    if (!rawToken) return;
    const tokenHash = hashSessionToken(rawToken);
    await db.delete(authSessions).where(eq(authSessions.tokenHash, tokenHash));
  } catch (error) {
    handleRepoError('revokeAuthSessionToken', error);
  }
}

export async function revokeAllSessionsForProfile(profileId: string) {
  try {
    await db.delete(authSessions).where(eq(authSessions.profileId, profileId));
  } catch (error) {
    handleRepoError('revokeAllSessionsForProfile', error);
  }
}

export async function getEnrichedProfileById(profileId: string) {
  try {
    const rows = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
    if (rows.length === 0) return null;
    const p = rows[0];
    const safeProfile = sanitizeProfile(p);

    const [deptRows, officeRows, scheduleRows] = await Promise.all([
      p.departmentId
        ? db.select().from(departments).where(eq(departments.id, p.departmentId)).limit(1)
        : Promise.resolve([]),
      p.officeLocationId
        ? db.select().from(officeLocations).where(eq(officeLocations.id, p.officeLocationId)).limit(1)
        : db.select().from(officeLocations).where(eq(officeLocations.isActive, true)).limit(1),
      p.workScheduleId
        ? db.select().from(workSchedules).where(eq(workSchedules.id, p.workScheduleId)).limit(1)
        : db.select().from(workSchedules).where(eq(workSchedules.isActive, true)).limit(1),
    ]);

    const activeOffices = await db
      .select()
      .from(officeLocations)
      .where(eq(officeLocations.isActive, true))
      .orderBy(asc(officeLocations.name));

    return {
      ...safeProfile,
      department: deptRows[0] ?? null,
      officeLocation: officeRows[0] ?? null,
      workSchedule: scheduleRows[0] ?? null,
      availableOffices: activeOffices.map((o) => ({
        id: o.id,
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
      })),
    };
  } catch (error) {
    handleRepoError('getEnrichedProfileById', error);
  }
}

export async function updateSelfProfile(
  profileId: string,
  data: { phone?: string; avatarUrl?: string }
) {
  try {
    const updated = await db
      .update(profiles)
      .set({
        phone: data.phone?.trim() || null,
        avatarUrl: data.avatarUrl?.trim() || null,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profileId))
      .returning();

    await recordAuditLog({
      actorId: profileId,
      action: 'UPDATE_OWN_PROFILE',
      entityType: 'profiles',
      entityId: profileId,
      metadata: { updatedContact: true },
    });

    return sanitizeProfile(updated[0]);
  } catch (error) {
    handleRepoError('updateSelfProfile', error);
  }
}

export async function getEmployeeDashboardSummary(profileId: string) {
  try {
    const enriched = await getEnrichedProfileById(profileId);
    if (!enriched) {
      throw new DomainRuleError('Profil karyawan tidak ditemukan.', 404, 'PROFILE_NOT_FOUND');
    }

    const serverNow = new Date();
    const effectiveDate = resolveEffectiveAttendanceDate(serverNow, enriched.workSchedule);
    const currentMonthPrefix = effectiveDate.slice(0, 7); // YYYY-MM

    const [todayRows, recentRows, holidayRows, pendingLeaveRows, pendingCorrRows] =
      await Promise.all([
        db
          .select()
          .from(attendance)
          .where(and(eq(attendance.employeeId, profileId), eq(attendance.attendanceDate, effectiveDate)))
          .limit(1),
        db
          .select()
          .from(attendance)
          .where(eq(attendance.employeeId, profileId))
          .orderBy(desc(attendance.attendanceDate))
          .limit(35),
        db.select().from(holidays).where(eq(holidays.holidayDate, effectiveDate)).limit(1),
        db
          .select({ total: count() })
          .from(leaveRequests)
          .where(and(eq(leaveRequests.employeeId, profileId), eq(leaveRequests.status, 'pending'))),
        db
          .select({ total: count() })
          .from(attendanceCorrections)
          .where(
            and(
              eq(attendanceCorrections.employeeId, profileId),
              eq(attendanceCorrections.status, 'pending')
            )
          ),
      ]);

    const monthlyRows = recentRows.filter((r) => r.attendanceDate.startsWith(currentMonthPrefix));
    const presentCount = monthlyRows.filter((r) =>
      ['present', 'late', 'working'].includes(r.status)
    ).length;
    const lateCount = monthlyRows.filter((r) => r.isLate).length;
    const leaveCount = monthlyRows.filter((r) =>
      ['izin', 'cuti', 'sakit'].includes(r.status)
    ).length;
    const totalWorkMinutesMonth = monthlyRows.reduce(
      (sum, r) => sum + (r.workDurationMinutes || 0),
      0
    );

    // Build last 14 days chart series
    const chartSeries: Array<{
      date: string;
      label: string;
      workHours: number;
      lateMinutes: number;
      status: string;
    }> = [];

    for (let i = 13; i >= 0; i--) {
      const d = new Date(serverNow.getTime() - i * 24 * 60 * 60 * 1000);
      const dStr = getZonedDateTimeParts(d, DEFAULT_COMPANY_TIMEZONE).dateStr;
      const match = recentRows.find((r) => r.attendanceDate === dStr);
      chartSeries.push({
        date: dStr,
        label: dStr.slice(5),
        workHours: match ? Math.round(((match.workDurationMinutes || 0) / 60) * 10) / 10 : 0,
        lateMinutes: match?.lateMinutes || 0,
        status: match?.status || 'none',
      });
    }

    return {
      serverTimeIso: serverNow.toISOString(),
      effectiveDate,
      isHolidayToday: holidayRows.length > 0,
      holidayName: holidayRows[0]?.name ?? null,
      profile: enriched,
      todayAttendance: todayRows[0] ?? null,
      monthlySummary: {
        month: currentMonthPrefix,
        presentDays: presentCount,
        lateDays: lateCount,
        leaveDays: leaveCount,
        totalWorkMinutes: totalWorkMinutesMonth,
        remainingLeaveQuota: enriched.annualLeaveQuota,
        pendingLeaves: Number(pendingLeaveRows[0]?.total ?? 0),
        pendingCorrections: Number(pendingCorrRows[0]?.total ?? 0),
      },
      chartSeries,
      recentAttendance: recentRows.slice(0, 10),
    };
  } catch (error) {
    handleRepoError('getEmployeeDashboardSummary', error);
  }
}

export async function performEmployeeCheckIn(params: {
  profileId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAtMs?: number;
  officeLocationId?: string;
  notes?: string;
  selfieDataUrl?: string | null;
  dynamicQrCode?: string | null;
  deviceInfo?: string;
}) {
  try {
    const enriched = await getEnrichedProfileById(params.profileId);
    if (!enriched) {
      throw new DomainRuleError('Data profil karyawan tidak ditemukan.', 404, 'PROFILE_NOT_FOUND');
    }
    if (enriched.employmentStatus === 'inactive') {
      throw new DomainRuleError(
        'Akun karyawan Anda berstatus nonaktif. Hubungi HRD untuk informasi lebih lanjut.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    // Resolve target office (assigned office or selected active office)
    let targetOffice = enriched.officeLocation;
    if (params.officeLocationId) {
      const selectedRows = await db
        .select()
        .from(officeLocations)
        .where(eq(officeLocations.id, params.officeLocationId))
        .limit(1);
      if (selectedRows.length === 0) {
        throw new DomainRuleError('Lokasi kantor yang dipilih tidak ditemukan.', 404, 'OFFICE_NOT_FOUND');
      }
      targetOffice = selectedRows[0];
    }

    if (!targetOffice) {
      throw new DomainRuleError(
        'Belum ada lokasi kantor aktif yang dikonfigurasi oleh HRD.',
        400,
        'NO_OFFICE_CONFIGURED'
      );
    }

    const serverNow = new Date();
    const schedule = enriched.workSchedule;
    const effectiveDate = resolveEffectiveAttendanceDate(serverNow, schedule);

    // Check existing session on the same effective date
    const existingRows = await db
      .select()
      .from(attendance)
      .where(
        and(
          eq(attendance.employeeId, params.profileId),
          eq(attendance.attendanceDate, effectiveDate)
        )
      )
      .limit(1);

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      if (['izin', 'cuti', 'sakit'].includes(existing.status)) {
        throw new DomainRuleError(
          `Anda tercatat sedang ${existing.status.toUpperCase()} pada tanggal ${effectiveDate}.`,
          409,
          'ON_APPROVED_LEAVE'
        );
      }
      throw new DomainRuleError(
        `Anda sudah melakukan Check-in untuk sesi kerja tanggal ${effectiveDate}. Check-in berulang tidak diizinkan.`,
        409,
        'DUPLICATE_CHECK_IN'
      );
    }

    // Backend Haversine & Geofence security validation
    const geoEval = evaluateGeofenceCheck({
      employeeLat: params.latitude,
      employeeLon: params.longitude,
      accuracy: params.accuracy,
      capturedAtMs: params.capturedAtMs,
      serverNowMs: serverNow.getTime(),
      office: targetOffice,
      isCheckOut: false,
      selfieDataUrl: params.selfieDataUrl,
      dynamicQrCode: params.dynamicQrCode,
    });

    if (!geoEval.allowed) {
      await recordAuditLog({
        actorId: params.profileId,
        action: 'CHECK_IN_REJECTED',
        entityType: 'attendance',
        entityId: params.profileId,
        metadata: {
          officeName: targetOffice.name,
          distanceMeters: geoEval.distanceMeters,
          radiusMeters: targetOffice.radiusMeters,
          accuracy: params.accuracy,
          reason: geoEval.rejectionReason,
        },
      });
      throw new DomainRuleError(
        geoEval.rejectionReason || 'Validasi lokasi GPS gagal.',
        422,
        'GEOFENCE_REJECTED'
      );
    }

    // Check holiday status
    const holidayRows = await db
      .select()
      .from(holidays)
      .where(eq(holidays.holidayDate, effectiveDate))
      .limit(1);
    const isHoliday = holidayRows.length > 0;

    const tardiness = calculateTardiness(serverNow, schedule, isHoliday);

    const methods = ['gps'];
    if (params.selfieDataUrl) methods.push('selfie');
    if (params.dynamicQrCode && targetOffice.requireDynamicQr) methods.push('qr');

    const inserted = await db
      .insert(attendance)
      .values({
        employeeId: params.profileId,
        officeLocationId: targetOffice.id,
        workScheduleId: schedule?.id ?? null,
        attendanceDate: effectiveDate,
        checkInAt: serverNow,
        checkInLatitude: params.latitude,
        checkInLongitude: params.longitude,
        checkInAccuracy: params.accuracy,
        checkInCapturedAt: params.capturedAtMs ? new Date(params.capturedAtMs) : serverNow,
        checkInDistanceMeters: geoEval.distanceMeters,
        status: 'working',
        isLate: tardiness.isLate,
        lateMinutes: tardiness.lateMinutes,
        isSuspicious: geoEval.isSuspicious,
        suspiciousReason:
          geoEval.suspiciousReasons.length > 0 ? geoEval.suspiciousReasons.join('; ') : null,
        verificationMethod: methods.join('+'),
        selfieDataUrl: params.selfieDataUrl || null,
        deviceInfo: params.deviceInfo?.slice(0, 255) || null,
        notes: params.notes?.trim() || null,
      })
      .returning();

    const record = inserted[0];

    await recordAuditLog({
      actorId: params.profileId,
      action: 'CHECK_IN_SUCCESS',
      entityType: 'attendance',
      entityId: record.id,
      metadata: {
        attendanceDate: effectiveDate,
        officeName: targetOffice.name,
        distanceMeters: geoEval.distanceMeters,
        accuracy: params.accuracy,
        isLate: tardiness.isLate,
        lateMinutes: tardiness.lateMinutes,
        isSuspicious: geoEval.isSuspicious,
      },
    });

    return {
      attendance: record,
      distanceMeters: geoEval.distanceMeters,
      officeName: targetOffice.name,
      lowAccuracyWarning: geoEval.lowAccuracyWarning || null,
      isLate: tardiness.isLate,
      lateMinutes: tardiness.lateMinutes,
    };
  } catch (error) {
    handleRepoError('performEmployeeCheckIn', error);
  }
}

export async function performEmployeeCheckOut(params: {
  profileId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAtMs?: number;
  notes?: string;
  deviceInfo?: string;
}) {
  try {
    const enriched = await getEnrichedProfileById(params.profileId);
    if (!enriched) {
      throw new DomainRuleError('Data profil karyawan tidak ditemukan.', 404, 'PROFILE_NOT_FOUND');
    }

    const serverNow = new Date();
    const schedule = enriched.workSchedule;
    const effectiveDate = resolveEffectiveAttendanceDate(serverNow, schedule);

    // Find active session today (or open 'working' session from overnight shift)
    let sessionRows = await db
      .select()
      .from(attendance)
      .where(
        and(
          eq(attendance.employeeId, params.profileId),
          eq(attendance.attendanceDate, effectiveDate)
        )
      )
      .limit(1);

    if (sessionRows.length === 0) {
      // Fallback check for open overnight working session from yesterday
      const yesterdayDate = getZonedDateTimeParts(
        new Date(serverNow.getTime() - 24 * 60 * 60 * 1000),
        DEFAULT_COMPANY_TIMEZONE
      ).dateStr;
      sessionRows = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.employeeId, params.profileId),
            eq(attendance.attendanceDate, yesterdayDate),
            eq(attendance.status, 'working')
          )
        )
        .limit(1);
    }

    if (sessionRows.length === 0 || !sessionRows[0].checkInAt) {
      throw new DomainRuleError(
        'Anda belum melakukan Check-in hari ini. Silakan Check-in terlebih dahulu sebelum Check-out.',
        400,
        'CHECK_OUT_WITHOUT_CHECK_IN'
      );
    }

    const session = sessionRows[0];
    if (session.checkOutAt) {
      throw new DomainRuleError(
        'Anda sudah melakukan Check-out pada sesi kerja ini. Check-out ganda tidak diizinkan.',
        409,
        'DUPLICATE_CHECK_OUT'
      );
    }

    // Load session office or assigned office
    let office = enriched.officeLocation;
    if (session.officeLocationId) {
      const offRows = await db
        .select()
        .from(officeLocations)
        .where(eq(officeLocations.id, session.officeLocationId))
        .limit(1);
      if (offRows.length > 0) office = offRows[0];
    }

    if (!office) {
      throw new DomainRuleError('Konfigurasi lokasi kantor tidak ditemukan.', 400, 'NO_OFFICE');
    }

    const geoEval = evaluateGeofenceCheck({
      employeeLat: params.latitude,
      employeeLon: params.longitude,
      accuracy: params.accuracy,
      capturedAtMs: params.capturedAtMs,
      serverNowMs: serverNow.getTime(),
      office,
      isCheckOut: true,
    });

    if (!geoEval.allowed) {
      await recordAuditLog({
        actorId: params.profileId,
        action: 'CHECK_OUT_REJECTED',
        entityType: 'attendance',
        entityId: session.id,
        metadata: {
          officeName: office.name,
          distanceMeters: geoEval.distanceMeters,
          radiusMeters: office.radiusMeters,
          reason: geoEval.rejectionReason,
        },
      });
      throw new DomainRuleError(
        geoEval.rejectionReason || 'Validasi lokasi Check-out gagal.',
        422,
        'GEOFENCE_CHECKOUT_REJECTED'
      );
    }

    const duration = calculateWorkDuration(new Date(session.checkInAt!), serverNow, schedule);
    if (!duration.valid) {
      throw new DomainRuleError(duration.error || 'Durasi kerja tidak valid.', 400, 'INVALID_DURATION');
    }

    const finalStatus = session.isLate ? 'late' : 'present';
    const combinedSuspicious = session.isSuspicious || geoEval.isSuspicious;
    const combinedReasons = [
      session.suspiciousReason,
      ...geoEval.suspiciousReasons.map((r) => `Check-out: ${r}`),
    ]
      .filter(Boolean)
      .join('; ');

    const appendedNotes = [session.notes, params.notes?.trim()].filter(Boolean).join(' | ');

    const updated = await db
      .update(attendance)
      .set({
        checkOutAt: serverNow,
        checkOutLatitude: params.latitude,
        checkOutLongitude: params.longitude,
        checkOutAccuracy: params.accuracy,
        checkOutCapturedAt: params.capturedAtMs ? new Date(params.capturedAtMs) : serverNow,
        checkOutDistanceMeters: geoEval.distanceMeters,
        status: finalStatus,
        workDurationMinutes: duration.workDurationMinutes,
        overtimeMinutes: duration.overtimeMinutes,
        isSuspicious: combinedSuspicious,
        suspiciousReason: combinedReasons || null,
        notes: appendedNotes || null,
        updatedAt: serverNow,
      })
      .where(eq(attendance.id, session.id))
      .returning();

    await recordAuditLog({
      actorId: params.profileId,
      action: 'CHECK_OUT_SUCCESS',
      entityType: 'attendance',
      entityId: session.id,
      metadata: {
        distanceMeters: geoEval.distanceMeters,
        workDurationMinutes: duration.workDurationMinutes,
        overtimeMinutes: duration.overtimeMinutes,
        finalStatus,
      },
    });

    return {
      attendance: updated[0],
      distanceMeters: geoEval.distanceMeters,
      officeName: office.name,
      lowAccuracyWarning: geoEval.lowAccuracyWarning || null,
      workDurationMinutes: duration.workDurationMinutes,
      overtimeMinutes: duration.overtimeMinutes,
    };
  } catch (error) {
    handleRepoError('performEmployeeCheckOut', error);
  }
}

export async function listEmployeeOwnAttendance(
  employeeId: string,
  filters: { startDate?: string; endDate?: string; status?: string }
) {
  try {
    const conditions = [eq(attendance.employeeId, employeeId)];
    if (filters.startDate) conditions.push(gte(attendance.attendanceDate, filters.startDate));
    if (filters.endDate) conditions.push(lte(attendance.attendanceDate, filters.endDate));
    if (filters.status && filters.status !== 'all') {
      conditions.push(eq(attendance.status, filters.status));
    }

    const rows = await db
      .select({
        attendance: attendance,
        officeName: officeLocations.name,
      })
      .from(attendance)
      .leftJoin(officeLocations, eq(attendance.officeLocationId, officeLocations.id))
      .where(and(...conditions))
      .orderBy(desc(attendance.attendanceDate));

    return rows.map((r) => ({
      ...r.attendance,
      officeName: r.officeName || 'Kantor Utama',
    }));
  } catch (error) {
    handleRepoError('listEmployeeOwnAttendance', error);
  }
}

// =============================================================================
// Leave Requests & Attendance Corrections
// =============================================================================

function enumerateDatesInclusive(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const curr = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  let safety = 0;
  while (curr <= end && safety < 60) {
    dates.push(curr.toISOString().slice(0, 10));
    curr.setUTCDate(curr.getUTCDate() + 1);
    safety++;
  }
  return dates;
}

export async function createEmployeeLeaveRequest(
  employeeId: string,
  payload: {
    leaveType: 'izin' | 'cuti' | 'sakit';
    startDate: string;
    endDate: string;
    reason: string;
    attachmentUrl?: string;
  }
) {
  try {
    const dates = enumerateDatesInclusive(payload.startDate, payload.endDate);
    if (dates.length === 0) {
      throw new DomainRuleError('Rentang tanggal pengajuan tidak valid.', 400);
    }

    if (payload.leaveType === 'cuti') {
      const empRows = await db.select().from(profiles).where(eq(profiles.id, employeeId)).limit(1);
      if (empRows.length > 0 && empRows[0].annualLeaveQuota < dates.length) {
        throw new DomainRuleError(
          `Sisa kuota cuti tahunan Anda (${empRows[0].annualLeaveQuota} hari) tidak mencukupi untuk pengajuan ${dates.length} hari.`,
          400,
          'INSUFFICIENT_LEAVE_QUOTA'
        );
      }
    }

    const inserted = await db
      .insert(leaveRequests)
      .values({
        employeeId,
        leaveType: payload.leaveType,
        startDate: payload.startDate,
        endDate: payload.endDate,
        totalDays: dates.length,
        reason: payload.reason.trim(),
        attachmentUrl: payload.attachmentUrl?.trim() || null,
        status: 'pending',
      })
      .returning();

    await recordAuditLog({
      actorId: employeeId,
      action: 'CREATE_LEAVE_REQUEST',
      entityType: 'leave_requests',
      entityId: inserted[0].id,
      metadata: {
        leaveType: payload.leaveType,
        startDate: payload.startDate,
        endDate: payload.endDate,
        totalDays: dates.length,
      },
    });

    return inserted[0];
  } catch (error) {
    handleRepoError('createEmployeeLeaveRequest', error);
  }
}

export async function listLeaveRequestsForActor(
  actor: { id: string; role: string },
  filters: { status?: string; scope?: 'mine' | 'all' }
) {
  try {
    const conditions = [];
    if (actor.role !== 'hrd' || filters.scope === 'mine') {
      conditions.push(eq(leaveRequests.employeeId, actor.id));
    }
    if (filters.status && filters.status !== 'all') {
      conditions.push(eq(leaveRequests.status, filters.status));
    }

    const rows = await db
      .select({
        request: leaveRequests,
        employeeName: profiles.fullName,
        employeeCode: profiles.employeeId,
        departmentId: profiles.departmentId,
      })
      .from(leaveRequests)
      .innerJoin(profiles, eq(leaveRequests.employeeId, profiles.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(leaveRequests.createdAt));

    const reviewerIds = Array.from(
      new Set(rows.map((r) => r.request.reviewedBy).filter((id): id is string => Boolean(id)))
    );

    const reviewers =
      reviewerIds.length > 0
        ? await db
            .select({ id: profiles.id, fullName: profiles.fullName })
            .from(profiles)
            .where(inArray(profiles.id, reviewerIds))
        : [];
    const reviewerMap = new Map(reviewers.map((r) => [r.id, r.fullName]));

    return rows.map((r) => ({
      ...r.request,
      employeeName: r.employeeName,
      employeeCode: r.employeeCode,
      reviewerName: r.request.reviewedBy ? reviewerMap.get(r.request.reviewedBy) || 'HRD' : null,
    }));
  } catch (error) {
    handleRepoError('listLeaveRequestsForActor', error);
  }
}

export async function reviewLeaveRequestByHrd(
  actor: { id: string; role: string; employmentStatus: string },
  requestId: string,
  decision: { status: 'approved' | 'rejected'; reviewNotes?: string }
) {
  try {
    const reqRows = await db
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.id, requestId))
      .limit(1);

    if (reqRows.length === 0) {
      throw new DomainRuleError('Data pengajuan izin/cuti tidak ditemukan.', 404);
    }

    const target = reqRows[0];
    if (target.status !== 'pending') {
      throw new DomainRuleError('Pengajuan ini sudah diproses sebelumnya.', 409);
    }

    const activeHrdRows = await db
      .select({ total: count() })
      .from(profiles)
      .where(and(eq(profiles.role, 'hrd'), eq(profiles.employmentStatus, 'active')));
    const totalActiveHrd = Number(activeHrdRows[0]?.total ?? 1);

    const approvalGuard = canApproveRequest(actor, target.employeeId, totalActiveHrd);
    if (!approvalGuard.allowed) {
      throw new DomainRuleError(approvalGuard.reason || 'Akses ditolak.', 403, 'SELF_APPROVAL_DENIED');
    }

    const reviewedAt = new Date();
    const updatedReq = await db
      .update(leaveRequests)
      .set({
        status: decision.status,
        reviewedBy: actor.id,
        reviewedAt,
        reviewNotes: decision.reviewNotes?.trim() || null,
      })
      .where(eq(leaveRequests.id, requestId))
      .returning();

    if (decision.status === 'approved') {
      const dates = enumerateDatesInclusive(target.startDate, target.endDate);
      for (const dateStr of dates) {
        await db
          .insert(attendance)
          .values({
            employeeId: target.employeeId,
            attendanceDate: dateStr,
            status: target.leaveType, // 'izin' | 'cuti' | 'sakit'
            notes: `Disetujui HRD (${target.leaveType.toUpperCase()}): ${target.reason}`,
            verificationMethod: 'hrd_leave_approval',
          })
          .onConflictDoUpdate({
            target: [attendance.employeeId, attendance.attendanceDate],
            set: {
              status: target.leaveType,
              notes: `Disetujui HRD (${target.leaveType.toUpperCase()}): ${target.reason}`,
              updatedAt: reviewedAt,
            },
          });
      }

      if (target.leaveType === 'cuti') {
        const empRows = await db
          .select()
          .from(profiles)
          .where(eq(profiles.id, target.employeeId))
          .limit(1);
        if (empRows.length > 0) {
          const nextQuota = Math.max(0, empRows[0].annualLeaveQuota - target.totalDays);
          await db
            .update(profiles)
            .set({ annualLeaveQuota: nextQuota, updatedAt: reviewedAt })
            .where(eq(profiles.id, target.employeeId));
        }
      }
    }

    await recordAuditLog({
      actorId: actor.id,
      action: decision.status === 'approved' ? 'APPROVE_LEAVE_REQUEST' : 'REJECT_LEAVE_REQUEST',
      entityType: 'leave_requests',
      entityId: requestId,
      metadata: {
        employeeId: target.employeeId,
        leaveType: target.leaveType,
        startDate: target.startDate,
        endDate: target.endDate,
        reviewNotes: decision.reviewNotes || null,
        selfReviewedBootstrapHrd: actor.id === target.employeeId,
      },
    });

    return updatedReq[0];
  } catch (error) {
    handleRepoError('reviewLeaveRequestByHrd', error);
  }
}

export async function createEmployeeAttendanceCorrection(
  employeeId: string,
  payload: {
    correctionDate: string;
    attendanceId?: string | null;
    requestedCheckInTime?: string;
    requestedCheckOutTime?: string;
    reason: string;
    attachmentUrl?: string;
  }
) {
  try {
    const reqCheckIn = payload.requestedCheckInTime
      ? new Date(`${payload.correctionDate}T${payload.requestedCheckInTime}:00+07:00`)
      : null;
    const reqCheckOut = payload.requestedCheckOutTime
      ? new Date(`${payload.correctionDate}T${payload.requestedCheckOutTime}:00+07:00`)
      : null;

    if (reqCheckIn && reqCheckOut && reqCheckOut <= reqCheckIn) {
      throw new DomainRuleError(
        'Jam koreksi Check-out harus lebih besar setelah jam koreksi Check-in.',
        400
      );
    }

    let matchedAttendanceId = payload.attendanceId || null;
    if (!matchedAttendanceId) {
      const existingAtt = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.employeeId, employeeId),
            eq(attendance.attendanceDate, payload.correctionDate)
          )
        )
        .limit(1);
      if (existingAtt.length > 0) {
        matchedAttendanceId = existingAtt[0].id;
      }
    }

    const inserted = await db
      .insert(attendanceCorrections)
      .values({
        employeeId,
        attendanceId: matchedAttendanceId,
        correctionDate: payload.correctionDate,
        requestedCheckIn: reqCheckIn,
        requestedCheckOut: reqCheckOut,
        reason: payload.reason.trim(),
        attachmentUrl: payload.attachmentUrl?.trim() || null,
        status: 'pending',
      })
      .returning();

    await recordAuditLog({
      actorId: employeeId,
      action: 'CREATE_ATTENDANCE_CORRECTION',
      entityType: 'attendance_corrections',
      entityId: inserted[0].id,
      metadata: {
        correctionDate: payload.correctionDate,
        requestedCheckIn: reqCheckIn?.toISOString() ?? null,
        requestedCheckOut: reqCheckOut?.toISOString() ?? null,
      },
    });

    return inserted[0];
  } catch (error) {
    handleRepoError('createEmployeeAttendanceCorrection', error);
  }
}

export async function listAttendanceCorrectionsForActor(
  actor: { id: string; role: string },
  filters: { status?: string; scope?: 'mine' | 'all' }
) {
  try {
    const conditions = [];
    if (actor.role !== 'hrd' || filters.scope === 'mine') {
      conditions.push(eq(attendanceCorrections.employeeId, actor.id));
    }
    if (filters.status && filters.status !== 'all') {
      conditions.push(eq(attendanceCorrections.status, filters.status));
    }

    const rows = await db
      .select({
        correction: attendanceCorrections,
        employeeName: profiles.fullName,
        employeeCode: profiles.employeeId,
      })
      .from(attendanceCorrections)
      .innerJoin(profiles, eq(attendanceCorrections.employeeId, profiles.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(attendanceCorrections.createdAt));

    const reviewerIds = Array.from(
      new Set(rows.map((r) => r.correction.reviewedBy).filter((id): id is string => Boolean(id)))
    );

    const reviewers =
      reviewerIds.length > 0
        ? await db
            .select({ id: profiles.id, fullName: profiles.fullName })
            .from(profiles)
            .where(inArray(profiles.id, reviewerIds))
        : [];
    const reviewerMap = new Map(reviewers.map((r) => [r.id, r.fullName]));

    return rows.map((r) => ({
      ...r.correction,
      employeeName: r.employeeName,
      employeeCode: r.employeeCode,
      reviewerName: r.correction.reviewedBy
        ? reviewerMap.get(r.correction.reviewedBy) || 'HRD'
        : null,
    }));
  } catch (error) {
    handleRepoError('listAttendanceCorrectionsForActor', error);
  }
}

export async function reviewAttendanceCorrectionByHrd(
  actor: { id: string; role: string; employmentStatus: string },
  correctionId: string,
  decision: { status: 'approved' | 'rejected'; reviewNotes?: string }
) {
  try {
    const corrRows = await db
      .select()
      .from(attendanceCorrections)
      .where(eq(attendanceCorrections.id, correctionId))
      .limit(1);

    if (corrRows.length === 0) {
      throw new DomainRuleError('Pengajuan koreksi absensi tidak ditemukan.', 404);
    }

    const target = corrRows[0];
    if (target.status !== 'pending') {
      throw new DomainRuleError('Pengajuan koreksi ini sudah diproses sebelumnya.', 409);
    }

    const activeHrdRows = await db
      .select({ total: count() })
      .from(profiles)
      .where(and(eq(profiles.role, 'hrd'), eq(profiles.employmentStatus, 'active')));
    const totalActiveHrd = Number(activeHrdRows[0]?.total ?? 1);

    const guard = canApproveRequest(actor, target.employeeId, totalActiveHrd);
    if (!guard.allowed) {
      throw new DomainRuleError(guard.reason || 'Akses ditolak.', 403, 'SELF_APPROVAL_DENIED');
    }

    const reviewedAt = new Date();
    const updatedCorr = await db
      .update(attendanceCorrections)
      .set({
        status: decision.status,
        reviewedBy: actor.id,
        reviewedAt,
        reviewNotes: decision.reviewNotes?.trim() || null,
      })
      .where(eq(attendanceCorrections.id, correctionId))
      .returning();

    let beforeSnapshot: Record<string, unknown> | null = null;
    let afterSnapshot: Record<string, unknown> | null = null;

    if (decision.status === 'approved') {
      const enrichedEmp = await getEnrichedProfileById(target.employeeId);
      const existingAttRows = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.employeeId, target.employeeId),
            eq(attendance.attendanceDate, target.correctionDate)
          )
        )
        .limit(1);

      const existingAtt = existingAttRows[0] ?? null;
      if (existingAtt) {
        beforeSnapshot = {
          checkInAt: existingAtt.checkInAt,
          checkOutAt: existingAtt.checkOutAt,
          status: existingAtt.status,
          workDurationMinutes: existingAtt.workDurationMinutes,
        };
      }

      const nextCheckIn = target.requestedCheckIn || existingAtt?.checkInAt || null;
      const nextCheckOut = target.requestedCheckOut || existingAtt?.checkOutAt || null;

      const holidayRows = await db
        .select()
        .from(holidays)
        .where(eq(holidays.holidayDate, target.correctionDate))
        .limit(1);

      const tardiness = nextCheckIn
        ? calculateTardiness(new Date(nextCheckIn), enrichedEmp?.workSchedule, holidayRows.length > 0)
        : { isLate: false, lateMinutes: 0 };

      const duration =
        nextCheckIn && nextCheckOut
          ? calculateWorkDuration(
              new Date(nextCheckIn),
              new Date(nextCheckOut),
              enrichedEmp?.workSchedule
            )
          : {
              valid: true,
              grossMinutes: 0,
              workDurationMinutes: 0,
              overtimeMinutes: 0,
              error: undefined,
            };

      if (!duration.valid) {
        throw new DomainRuleError(
          duration.error || 'Rentang jam koreksi menghasilkan durasi tidak valid.',
          400
        );
      }

      const nextStatus = nextCheckOut
        ? tardiness.isLate
          ? 'late'
          : 'present'
        : nextCheckIn
          ? 'working'
          : 'absent';

      const noteEntry = `Koreksi Disetujui HRD: ${target.reason}`;

      const upserted = await db
        .insert(attendance)
        .values({
          employeeId: target.employeeId,
          officeLocationId: enrichedEmp?.officeLocation?.id ?? null,
          workScheduleId: enrichedEmp?.workSchedule?.id ?? null,
          attendanceDate: target.correctionDate,
          checkInAt: nextCheckIn ? new Date(nextCheckIn) : null,
          checkOutAt: nextCheckOut ? new Date(nextCheckOut) : null,
          status: nextStatus,
          isLate: tardiness.isLate,
          lateMinutes: tardiness.lateMinutes,
          workDurationMinutes: duration.workDurationMinutes,
          overtimeMinutes: duration.overtimeMinutes,
          verificationMethod: 'manual_correction',
          notes: noteEntry,
          updatedAt: reviewedAt,
        })
        .onConflictDoUpdate({
          target: [attendance.employeeId, attendance.attendanceDate],
          set: {
            checkInAt: nextCheckIn ? new Date(nextCheckIn) : null,
            checkOutAt: nextCheckOut ? new Date(nextCheckOut) : null,
            status: nextStatus,
            isLate: tardiness.isLate,
            lateMinutes: tardiness.lateMinutes,
            workDurationMinutes: duration.workDurationMinutes,
            overtimeMinutes: duration.overtimeMinutes,
            verificationMethod: 'manual_correction',
            notes: existingAtt?.notes ? `${existingAtt.notes} | ${noteEntry}` : noteEntry,
            updatedAt: reviewedAt,
          },
        })
        .returning();

      afterSnapshot = {
        attendanceId: upserted[0].id,
        checkInAt: upserted[0].checkInAt,
        checkOutAt: upserted[0].checkOutAt,
        status: upserted[0].status,
        workDurationMinutes: upserted[0].workDurationMinutes,
      };
    }

    await recordAuditLog({
      actorId: actor.id,
      action:
        decision.status === 'approved'
          ? 'APPROVE_ATTENDANCE_CORRECTION'
          : 'REJECT_ATTENDANCE_CORRECTION',
      entityType: 'attendance_corrections',
      entityId: correctionId,
      metadata: {
        employeeId: target.employeeId,
        correctionDate: target.correctionDate,
        reviewNotes: decision.reviewNotes || null,
        before: beforeSnapshot,
        after: afterSnapshot,
      },
    });

    return updatedCorr[0];
  } catch (error) {
    handleRepoError('reviewAttendanceCorrectionByHrd', error);
  }
}

// =============================================================================
// HRD Analytics, Employees CRUD, Master Settings, Reports & Audit Logs
// =============================================================================

export async function getHrdDashboardAnalytics(filters: {
  date?: string;
  departmentId?: string;
  officeLocationId?: string;
  search?: string;
}) {
  try {
    const serverNow = new Date();
    const targetDate =
      filters.date || getZonedDateTimeParts(serverNow, DEFAULT_COMPANY_TIMEZONE).dateStr;
    const monthPrefix = targetDate.slice(0, 7);

    // Filtered active employees
    const empConditions = [inArray(profiles.employmentStatus, ['active', 'probation'])];
    if (filters.departmentId && filters.departmentId !== 'all') {
      empConditions.push(eq(profiles.departmentId, filters.departmentId));
    }
    if (filters.officeLocationId && filters.officeLocationId !== 'all') {
      empConditions.push(eq(profiles.officeLocationId, filters.officeLocationId));
    }
    if (filters.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      empConditions.push(or(ilike(profiles.fullName, q), ilike(profiles.employeeId, q))!);
    }

    const [activeEmployees, allDepts, allOffices, pendingLeaveRows, pendingCorrRows] =
      await Promise.all([
        db
          .select()
          .from(profiles)
          .where(and(...empConditions)),
        db.select().from(departments).orderBy(asc(departments.name)),
        db.select().from(officeLocations).orderBy(asc(officeLocations.name)),
        db
          .select({ total: count() })
          .from(leaveRequests)
          .where(eq(leaveRequests.status, 'pending')),
        db
          .select({ total: count() })
          .from(attendanceCorrections)
          .where(eq(attendanceCorrections.status, 'pending')),
      ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));
    const officeMap = new Map(allOffices.map((o) => [o.id, o.name]));
    const empMap = new Map(activeEmployees.map((e) => [e.id, e]));
    const activeEmpIds = activeEmployees.map((e) => e.id);

    const startWindowDate = getZonedDateTimeParts(
      new Date(new Date(`${targetDate}T12:00:00Z`).getTime() - 29 * 24 * 60 * 60 * 1000),
      DEFAULT_COMPANY_TIMEZONE
    ).dateStr;

    const rangeAttendance =
      activeEmpIds.length > 0
        ? await db
            .select()
            .from(attendance)
            .where(
              and(
                inArray(attendance.employeeId, activeEmpIds),
                gte(attendance.attendanceDate, startWindowDate),
                lte(attendance.attendanceDate, targetDate)
              )
            )
            .orderBy(desc(attendance.checkInAt))
        : [];

    const todayRecords = rangeAttendance.filter((r) => r.attendanceDate === targetDate);

    const totalActiveEmployees = activeEmployees.length;
    const presentToday = todayRecords.filter((r) =>
      ['working', 'present', 'late'].includes(r.status)
    ).length;
    const lateToday = todayRecords.filter((r) => r.isLate).length;
    const onLeaveToday = todayRecords.filter((r) =>
      ['izin', 'cuti', 'sakit'].includes(r.status)
    ).length;
    const notCheckedInYet = Math.max(0, totalActiveEmployees - presentToday - onLeaveToday);
    const attendanceRate =
      totalActiveEmployees > 0
        ? Math.round((presentToday / totalActiveEmployees) * 1000) / 10
        : 0;

    // 14-day daily trend chart
    const dailyChart: Array<{
      date: string;
      label: string;
      hadir: number;
      terlambat: number;
      izinCuti: number;
    }> = [];

    for (let i = 13; i >= 0; i--) {
      const d = new Date(new Date(`${targetDate}T12:00:00Z`).getTime() - i * 24 * 60 * 60 * 1000);
      const dStr = getZonedDateTimeParts(d, DEFAULT_COMPANY_TIMEZONE).dateStr;
      const dayRows = rangeAttendance.filter((r) => r.attendanceDate === dStr);
      dailyChart.push({
        date: dStr,
        label: dStr.slice(5),
        hadir: dayRows.filter((r) => ['working', 'present', 'late'].includes(r.status)).length,
        terlambat: dayRows.filter((r) => r.isLate).length,
        izinCuti: dayRows.filter((r) => ['izin', 'cuti', 'sakit'].includes(r.status)).length,
      });
    }

    // Monthly breakdown by department
    const monthlyRows = rangeAttendance.filter((r) => r.attendanceDate.startsWith(monthPrefix));
    const deptBreakdown = allDepts.map((dept) => {
      const deptEmpIds = new Set(
        activeEmployees.filter((e) => e.departmentId === dept.id).map((e) => e.id)
      );
      const deptAtt = monthlyRows.filter((r) => deptEmpIds.has(r.employeeId));
      return {
        department: dept.name,
        hadir: deptAtt.filter((r) => ['working', 'present', 'late'].includes(r.status)).length,
        terlambat: deptAtt.filter((r) => r.isLate).length,
        izinCuti: deptAtt.filter((r) => ['izin', 'cuti', 'sakit'].includes(r.status)).length,
      };
    });

    const enrichRecord = (r: typeof attendance.$inferSelect) => {
      const emp = empMap.get(r.employeeId);
      return {
        ...r,
        employeeName: emp?.fullName || 'Karyawan',
        employeeCode: emp?.employeeId || '-',
        departmentName: emp?.departmentId ? deptMap.get(emp.departmentId) || '-' : '-',
        officeName: r.officeLocationId ? officeMap.get(r.officeLocationId) || '-' : '-',
      };
    };

    const todayEnriched = todayRecords.map(enrichRecord);
    const suspiciousRecords = rangeAttendance
      .filter((r) => r.isSuspicious)
      .slice(0, 12)
      .map(enrichRecord);

    const mapPins = todayEnriched
      .filter((r) => r.checkInLatitude !== null && r.checkInLongitude !== null)
      .map((r) => ({
        id: r.id,
        employeeName: r.employeeName,
        employeeCode: r.employeeCode,
        departmentName: r.departmentName,
        status: r.status,
        isLate: r.isLate,
        isSuspicious: r.isSuspicious,
        checkInAt: r.checkInAt,
        checkInLat: r.checkInLatitude!,
        checkInLon: r.checkInLongitude!,
        checkInDistanceMeters: r.checkInDistanceMeters,
        checkOutAt: r.checkOutAt,
        checkOutLat: r.checkOutLatitude,
        checkOutLon: r.checkOutLongitude,
        checkOutDistanceMeters: r.checkOutDistanceMeters,
      }));

    return {
      targetDate,
      serverTimeIso: serverNow.toISOString(),
      kpis: {
        totalActiveEmployees,
        presentToday,
        lateToday,
        onLeaveToday,
        notCheckedInYet,
        attendanceRate,
        pendingLeaves: Number(pendingLeaveRows[0]?.total ?? 0),
        pendingCorrections: Number(pendingCorrRows[0]?.total ?? 0),
      },
      dailyChart,
      deptBreakdown,
      todayAttendance: todayEnriched,
      suspiciousRecords,
      mapPins,
      offices: allOffices,
    };
  } catch (error) {
    handleRepoError('getHrdDashboardAnalytics', error);
  }
}

export async function listEmployeesPaginated(params: {
  search?: string;
  departmentId?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}) {
  try {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(5, params.pageSize || 10));
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (params.search?.trim()) {
      const q = `%${params.search.trim()}%`;
      conditions.push(
        or(
          ilike(profiles.fullName, q),
          ilike(profiles.employeeId, q),
          ilike(profiles.email, q)
        )!
      );
    }
    if (params.departmentId && params.departmentId !== 'all') {
      conditions.push(eq(profiles.departmentId, params.departmentId));
    }
    if (params.status && params.status !== 'all') {
      conditions.push(eq(profiles.employmentStatus, params.status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, items, allDepts, allOffices, allSchedules] = await Promise.all([
      db.select({ total: count() }).from(profiles).where(whereClause),
      db
        .select()
        .from(profiles)
        .where(whereClause)
        .orderBy(asc(profiles.employeeId))
        .limit(pageSize)
        .offset(offset),
      db.select().from(departments),
      db.select().from(officeLocations),
      db.select().from(workSchedules),
    ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));
    const officeMap = new Map(allOffices.map((o) => [o.id, o.name]));
    const scheduleMap = new Map(allSchedules.map((s) => [s.id, s.name]));

    const total = Number(totalRows[0]?.total ?? 0);

    return {
      items: items.map((e) => ({
        ...sanitizeProfile(e),
        departmentName: e.departmentId ? deptMap.get(e.departmentId) || '-' : '-',
        officeName: e.officeLocationId ? officeMap.get(e.officeLocationId) || '-' : '-',
        scheduleName: e.workScheduleId ? scheduleMap.get(e.workScheduleId) || '-' : '-',
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  } catch (error) {
    handleRepoError('listEmployeesPaginated', error);
  }
}

export async function createEmployeeByHrd(
  actorId: string,
  payload: {
    employeeId: string;
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    departmentId?: string | null;
    officeLocationId?: string | null;
    workScheduleId?: string | null;
    position: string;
    role: 'employee' | 'hrd';
    employmentStatus: 'active' | 'inactive' | 'probation';
    joinDate: string;
    annualLeaveQuota: number;
  }
) {
  try {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const normalizedCode = payload.employeeId.trim().toUpperCase();

    const dupCheck = await db
      .select()
      .from(profiles)
      .where(or(eq(profiles.email, normalizedEmail), eq(profiles.employeeId, normalizedCode)))
      .limit(1);

    if (dupCheck.length > 0) {
      throw new DomainRuleError(
        `Email (${normalizedEmail}) atau ID Karyawan (${normalizedCode}) sudah terdaftar.`,
        409,
        'DUPLICATE_EMPLOYEE'
      );
    }

    const passwordHash = hashPassword(payload.password);

    const inserted = await db
      .insert(profiles)
      .values({
        employeeId: normalizedCode,
        fullName: payload.fullName.trim(),
        email: normalizedEmail,
        passwordHash,
        phone: payload.phone?.trim() || null,
        departmentId: payload.departmentId || null,
        officeLocationId: payload.officeLocationId || null,
        workScheduleId: payload.workScheduleId || null,
        position: payload.position.trim(),
        role: payload.role,
        employmentStatus: payload.employmentStatus,
        joinDate: payload.joinDate,
        annualLeaveQuota: payload.annualLeaveQuota,
      })
      .returning();

    await recordAuditLog({
      actorId,
      action: 'CREATE_EMPLOYEE',
      entityType: 'profiles',
      entityId: inserted[0].id,
      metadata: {
        employeeId: normalizedCode,
        email: normalizedEmail,
        role: payload.role,
      },
    });

    return sanitizeProfile(inserted[0]);
  } catch (error) {
    handleRepoError('createEmployeeByHrd', error);
  }
}

export async function updateEmployeeByHrd(
  actorId: string,
  targetId: string,
  payload: {
    employeeId: string;
    fullName: string;
    email: string;
    password?: string;
    phone?: string;
    departmentId?: string | null;
    officeLocationId?: string | null;
    workScheduleId?: string | null;
    position: string;
    role: 'employee' | 'hrd';
    employmentStatus: 'active' | 'inactive' | 'probation';
    joinDate: string;
    annualLeaveQuota: number;
  }
) {
  try {
    const existingRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, targetId))
      .limit(1);

    if (existingRows.length === 0) {
      throw new DomainRuleError('Data karyawan tidak ditemukan.', 404);
    }

    const before = existingRows[0];

    // Prevent locking out the last active HRD
    if (
      before.role === 'hrd' &&
      (payload.role !== 'hrd' || payload.employmentStatus !== 'active')
    ) {
      const activeHrdCountRows = await db
        .select({ total: count() })
        .from(profiles)
        .where(and(eq(profiles.role, 'hrd'), eq(profiles.employmentStatus, 'active')));
      if (Number(activeHrdCountRows[0]?.total ?? 0) <= 1) {
        throw new DomainRuleError(
          'Tidak dapat menonaktifkan atau menurunkan role satu-satunya akun HRD aktif di perusahaan.',
          400,
          'LAST_HRD_PROTECTED'
        );
      }
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    const normalizedCode = payload.employeeId.trim().toUpperCase();

    if (normalizedEmail !== before.email || normalizedCode !== before.employeeId) {
      const dupRows = await db
        .select()
        .from(profiles)
        .where(or(eq(profiles.email, normalizedEmail), eq(profiles.employeeId, normalizedCode)));
      const conflict = dupRows.find((r) => r.id !== targetId);
      if (conflict) {
        throw new DomainRuleError(
          `Email (${normalizedEmail}) atau ID Karyawan (${normalizedCode}) sudah digunakan karyawan lain.`,
          409,
          'DUPLICATE_EMPLOYEE'
        );
      }
    }

    const shouldResetPassword = Boolean(payload.password && payload.password.trim().length >= 6);

    const updateValues: Partial<typeof profiles.$inferInsert> = {
      employeeId: normalizedCode,
      fullName: payload.fullName.trim(),
      email: normalizedEmail,
      phone: payload.phone?.trim() || null,
      departmentId: payload.departmentId || null,
      officeLocationId: payload.officeLocationId || null,
      workScheduleId: payload.workScheduleId || null,
      position: payload.position.trim(),
      role: payload.role,
      employmentStatus: payload.employmentStatus,
      joinDate: payload.joinDate,
      annualLeaveQuota: payload.annualLeaveQuota,
      updatedAt: new Date(),
    };

    if (shouldResetPassword && payload.password) {
      updateValues.passwordHash = hashPassword(payload.password);
    }

    const updated = await db
      .update(profiles)
      .set(updateValues)
      .where(eq(profiles.id, targetId))
      .returning();

    if (shouldResetPassword || payload.employmentStatus === 'inactive') {
      await revokeAllSessionsForProfile(targetId);
    }

    await recordAuditLog({
      actorId,
      action: shouldResetPassword
        ? 'RESET_EMPLOYEE_PASSWORD'
        : before.role !== payload.role
          ? 'CHANGE_EMPLOYEE_ROLE'
          : payload.employmentStatus === 'inactive' && before.employmentStatus !== 'inactive'
            ? 'DEACTIVATE_EMPLOYEE'
            : 'UPDATE_EMPLOYEE',
      entityType: 'profiles',
      entityId: targetId,
      metadata: {
        employeeId: updated[0].employeeId,
        previousRole: before.role,
        newRole: payload.role,
        previousStatus: before.employmentStatus,
        newStatus: payload.employmentStatus,
        passwordReset: shouldResetPassword,
      },
    });

    return sanitizeProfile(updated[0]);
  } catch (error) {
    handleRepoError('updateEmployeeByHrd', error);
  }
}

export async function deleteEmployeeByHrd(
  actor: { id: string; role: string; employmentStatus: string },
  targetId: string
) {
  try {
    const existingRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, targetId))
      .limit(1);

    if (existingRows.length === 0) {
      throw new DomainRuleError('Akun pengguna tidak ditemukan.', 404, 'USER_NOT_FOUND');
    }

    const target = existingRows[0];

    const activeHrdCountRows = await db
      .select({ total: count() })
      .from(profiles)
      .where(and(eq(profiles.role, 'hrd'), eq(profiles.employmentStatus, 'active')));
    const totalActiveHrd = Number(activeHrdCountRows[0]?.total ?? 0);

    const check = canDeleteEmployeeAccount(
      actor,
      {
        id: target.id,
        role: target.role,
        employmentStatus: target.employmentStatus,
      },
      totalActiveHrd
    );

    if (!check.allowed) {
      throw new DomainRuleError(
        check.reason || 'Penghapusan akun ditolak.',
        check.code === 'FORBIDDEN_HRD_ONLY' ? 403 : 400,
        check.code || 'DELETE_NOT_ALLOWED'
      );
    }

    await db.delete(profiles).where(eq(profiles.id, targetId));

    await recordAuditLog({
      actorId: actor.id,
      action: 'DELETE_EMPLOYEE',
      entityType: 'profiles',
      entityId: targetId,
      metadata: {
        employeeId: target.employeeId,
        fullName: target.fullName,
        email: target.email,
        role: target.role,
      },
    });

    return {
      id: target.id,
      employeeId: target.employeeId,
      fullName: target.fullName,
      email: target.email,
    };
  } catch (error) {
    handleRepoError('deleteEmployeeByHrd', error);
  }
}

export async function importEmployeesBatchByHrd(
  actorId: string,
  rows: Array<{
    employeeId: string;
    fullName: string;
    email: string;
    password?: string;
    phone?: string;
    departmentName?: string;
    position?: string;
    role?: string;
    joinDate?: string;
  }>
) {
  try {
    const [allDepts, allOffices, allSchedules] = await Promise.all([
      db.select().from(departments),
      db.select().from(officeLocations).where(eq(officeLocations.isActive, true)).limit(1),
      db.select().from(workSchedules).where(eq(workSchedules.isActive, true)).limit(1),
    ]);

    const deptByName = new Map(allDepts.map((d) => [d.name.toLowerCase(), d.id]));
    const todayWib = getZonedDateTimeParts(new Date(), DEFAULT_COMPANY_TIMEZONE).dateStr;

    let importedCount = 0;
    let skippedCount = 0;

    for (const r of rows) {
      const email = r.email?.trim().toLowerCase();
      const empCode = r.employeeId?.trim().toUpperCase();
      const rawPassword = r.password ? String(r.password).trim() : '';
      if (!email || !empCode || !r.fullName?.trim() || rawPassword.length < 6) {
        skippedCount++;
        continue;
      }

      const deptId = r.departmentName
        ? deptByName.get(r.departmentName.trim().toLowerCase()) || allDepts[0]?.id || null
        : allDepts[0]?.id || null;

      const res = await db
        .insert(profiles)
        .values({
          employeeId: empCode,
          fullName: r.fullName.trim(),
          email,
          passwordHash: hashPassword(rawPassword),
          phone: r.phone?.trim() || null,
          departmentId: deptId,
          officeLocationId: allOffices[0]?.id ?? null,
          workScheduleId: allSchedules[0]?.id ?? null,
          position: r.position?.trim() || 'Staff',
          role: r.role === 'hrd' ? 'hrd' : 'employee',
          employmentStatus: 'active',
          joinDate:
            r.joinDate && /^\d{4}-\d{2}-\d{2}$/.test(r.joinDate.trim())
              ? r.joinDate.trim()
              : todayWib,
          annualLeaveQuota: 12,
        })
        .onConflictDoNothing()
        .returning();

      if (res.length > 0) importedCount++;
      else skippedCount++;
    }

    await recordAuditLog({
      actorId,
      action: 'IMPORT_EMPLOYEES_CSV',
      entityType: 'profiles',
      entityId: actorId,
      metadata: { importedCount, skippedCount, totalSubmitted: rows.length },
    });

    return { importedCount, skippedCount };
  } catch (error) {
    handleRepoError('importEmployeesBatchByHrd', error);
  }
}

export async function getAllMasterSettings(includeSecretsForHrd: boolean) {
  try {
    const [depts, offices, schedules, hols] = await Promise.all([
      db.select().from(departments).orderBy(asc(departments.name)),
      db.select().from(officeLocations).orderBy(asc(officeLocations.createdAt)),
      db.select().from(workSchedules).orderBy(asc(workSchedules.createdAt)),
      db.select().from(holidays).orderBy(asc(holidays.holidayDate)),
    ]);

    const nowMs = Date.now();

    return {
      departments: depts,
      officeLocations: offices.map((o) => ({
        ...o,
        qrSecret: includeSecretsForHrd ? o.qrSecret : undefined,
        currentDynamicQrCode: includeSecretsForHrd
          ? generateDynamicOfficeQrCode(o.qrSecret || o.id, nowMs)
          : undefined,
      })),
      workSchedules: schedules,
      holidays: hols,
    };
  } catch (error) {
    handleRepoError('getAllMasterSettings', error);
  }
}

export async function saveOfficeLocationByHrd(
  actorId: string,
  id: string | null,
  payload: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    maxGpsAccuracyMeters: number;
    requireCheckoutInRadius: boolean;
    requireSelfie: boolean;
    requireDynamicQr: boolean;
    isActive: boolean;
  }
) {
  try {
    if (id) {
      const updated = await db
        .update(officeLocations)
        .set({
          name: payload.name.trim(),
          address: payload.address.trim(),
          latitude: payload.latitude,
          longitude: payload.longitude,
          radiusMeters: payload.radiusMeters,
          maxGpsAccuracyMeters: payload.maxGpsAccuracyMeters,
          requireCheckoutInRadius: payload.requireCheckoutInRadius,
          requireSelfie: payload.requireSelfie,
          requireDynamicQr: payload.requireDynamicQr,
          isActive: payload.isActive,
        })
        .where(eq(officeLocations.id, id))
        .returning();

      await recordAuditLog({
        actorId,
        action: 'UPDATE_OFFICE_LOCATION',
        entityType: 'office_locations',
        entityId: id,
        metadata: payload,
      });

      return updated[0];
    }

    const randomSecret = `GEOHADIR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const inserted = await db
      .insert(officeLocations)
      .values({
        name: payload.name.trim(),
        address: payload.address.trim(),
        latitude: payload.latitude,
        longitude: payload.longitude,
        radiusMeters: payload.radiusMeters,
        maxGpsAccuracyMeters: payload.maxGpsAccuracyMeters,
        requireCheckoutInRadius: payload.requireCheckoutInRadius,
        requireSelfie: payload.requireSelfie,
        requireDynamicQr: payload.requireDynamicQr,
        qrSecret: randomSecret,
        isActive: payload.isActive,
      })
      .returning();

    await recordAuditLog({
      actorId,
      action: 'CREATE_OFFICE_LOCATION',
      entityType: 'office_locations',
      entityId: inserted[0].id,
      metadata: payload,
    });

    return inserted[0];
  } catch (error) {
    handleRepoError('saveOfficeLocationByHrd', error);
  }
}

export async function saveWorkScheduleByHrd(
  actorId: string,
  id: string | null,
  payload: {
    name: string;
    startTime: string;
    endTime: string;
    gracePeriodMinutes: number;
    breakDurationMinutes: number;
    overtimeAfterMinutes: number;
    crossesMidnight: boolean;
    workingDays: number[];
    timezone: string;
    locationRetentionDays: number;
    isActive: boolean;
  }
) {
  try {
    if (id) {
      const updated = await db
        .update(workSchedules)
        .set(payload)
        .where(eq(workSchedules.id, id))
        .returning();

      await recordAuditLog({
        actorId,
        action: 'UPDATE_WORK_SCHEDULE',
        entityType: 'work_schedules',
        entityId: id,
        metadata: payload,
      });
      return updated[0];
    }

    const inserted = await db.insert(workSchedules).values(payload).returning();
    await recordAuditLog({
      actorId,
      action: 'CREATE_WORK_SCHEDULE',
      entityType: 'work_schedules',
      entityId: inserted[0].id,
      metadata: payload,
    });
    return inserted[0];
  } catch (error) {
    handleRepoError('saveWorkScheduleByHrd', error);
  }
}

export async function createDepartmentByHrd(
  actorId: string,
  payload: { name: string; description?: string }
) {
  try {
    const inserted = await db
      .insert(departments)
      .values({
        name: payload.name.trim(),
        description: payload.description?.trim() || null,
      })
      .returning();

    await recordAuditLog({
      actorId,
      action: 'CREATE_DEPARTMENT',
      entityType: 'departments',
      entityId: inserted[0].id,
      metadata: payload,
    });
    return inserted[0];
  } catch (error) {
    handleRepoError('createDepartmentByHrd', error);
  }
}

export async function createHolidayByHrd(
  actorId: string,
  payload: { holidayDate: string; name: string; isNationalHoliday: boolean }
) {
  try {
    const inserted = await db
      .insert(holidays)
      .values({
        holidayDate: payload.holidayDate,
        name: payload.name.trim(),
        isNationalHoliday: payload.isNationalHoliday,
      })
      .onConflictDoUpdate({
        target: holidays.holidayDate,
        set: {
          name: payload.name.trim(),
          isNationalHoliday: payload.isNationalHoliday,
        },
      })
      .returning();

    await recordAuditLog({
      actorId,
      action: 'UPSERT_HOLIDAY',
      entityType: 'holidays',
      entityId: inserted[0].id,
      metadata: payload,
    });
    return inserted[0];
  } catch (error) {
    handleRepoError('createHolidayByHrd', error);
  }
}

export async function deleteHolidayByHrd(actorId: string, holidayId: string) {
  try {
    await db.delete(holidays).where(eq(holidays.id, holidayId));
    await recordAuditLog({
      actorId,
      action: 'DELETE_HOLIDAY',
      entityType: 'holidays',
      entityId: holidayId,
    });
  } catch (error) {
    handleRepoError('deleteHolidayByHrd', error);
  }
}

/**
 * Privacy & Retention Policy: Purges raw GPS latitude/longitude coordinates older than retention days
 * while preserving verified attendance status, timestamps, and distance records.
 */
export async function purgeExpiredGpsCoordinatesByHrd(actorId: string, retentionDays: number) {
  try {
    const cutoffDate = getZonedDateTimeParts(
      new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000),
      DEFAULT_COMPANY_TIMEZONE
    ).dateStr;

    const purged = await db
      .update(attendance)
      .set({
        checkInLatitude: null,
        checkInLongitude: null,
        checkOutLatitude: null,
        checkOutLongitude: null,
        selfieDataUrl: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          lte(attendance.attendanceDate, cutoffDate),
          or(isNotNull(attendance.checkInLatitude), isNotNull(attendance.checkOutLatitude))!
        )
      )
      .returning({ id: attendance.id });

    await recordAuditLog({
      actorId,
      action: 'PURGE_EXPIRED_GPS_COORDINATES',
      entityType: 'attendance',
      entityId: actorId,
      metadata: { retentionDays, cutoffDate, purgedRecordsCount: purged.length },
    });

    return { cutoffDate, purgedRecordsCount: purged.length };
  } catch (error) {
    handleRepoError('purgeExpiredGpsCoordinatesByHrd', error);
  }
}

export async function queryAttendanceReports(params: {
  startDate?: string;
  endDate?: string;
  employeeId?: string;
  departmentId?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
}) {
  try {
    const conditions = [];
    if (params.startDate) conditions.push(gte(attendance.attendanceDate, params.startDate));
    if (params.endDate) conditions.push(lte(attendance.attendanceDate, params.endDate));
    if (params.employeeId && params.employeeId !== 'all') {
      conditions.push(eq(attendance.employeeId, params.employeeId));
    }
    if (params.departmentId && params.departmentId !== 'all') {
      conditions.push(eq(profiles.departmentId, params.departmentId));
    }
    if (params.status && params.status !== 'all') {
      if (params.status === 'late') {
        conditions.push(eq(attendance.isLate, true));
      } else {
        conditions.push(eq(attendance.status, params.status));
      }
    }
    if (params.search?.trim()) {
      const q = `%${params.search.trim()}%`;
      conditions.push(
        or(ilike(profiles.fullName, q), ilike(profiles.employeeId, q))!
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const baseQuery = db
      .select({
        att: attendance,
        employeeCode: profiles.employeeId,
        employeeName: profiles.fullName,
        departmentId: profiles.departmentId,
        position: profiles.position,
        officeName: officeLocations.name,
      })
      .from(attendance)
      .innerJoin(profiles, eq(attendance.employeeId, profiles.id))
      .leftJoin(officeLocations, eq(attendance.officeLocationId, officeLocations.id))
      .where(whereClause)
      .orderBy(desc(attendance.attendanceDate), desc(attendance.checkInAt));

    const allDepts = await db.select().from(departments);
    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));

    if (params.exportAll) {
      const allRows = await baseQuery.limit(5000);
      return {
        items: allRows.map((r) => ({
          ...r.att,
          employeeCode: r.employeeCode,
          employeeName: r.employeeName,
          departmentName: r.departmentId ? deptMap.get(r.departmentId) || '-' : '-',
          position: r.position,
          officeName: r.officeName || '-',
        })),
        pagination: { page: 1, pageSize: allRows.length, total: allRows.length, totalPages: 1 },
      };
    }

    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(5, params.pageSize || 15));
    const offset = (page - 1) * pageSize;

    const [totalRows, pagedRows] = await Promise.all([
      db
        .select({ total: count() })
        .from(attendance)
        .innerJoin(profiles, eq(attendance.employeeId, profiles.id))
        .where(whereClause),
      baseQuery.limit(pageSize).offset(offset),
    ]);

    const total = Number(totalRows[0]?.total ?? 0);

    return {
      items: pagedRows.map((r) => ({
        ...r.att,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        departmentName: r.departmentId ? deptMap.get(r.departmentId) || '-' : '-',
        position: r.position,
        officeName: r.officeName || '-',
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  } catch (error) {
    handleRepoError('queryAttendanceReports', error);
  }
}

export async function listAuditLogsByHrd(limitCount = 100) {
  try {
    const rows = await db
      .select({
        log: auditLogs,
        actorName: profiles.fullName,
        actorCode: profiles.employeeId,
        actorRole: profiles.role,
      })
      .from(auditLogs)
      .leftJoin(profiles, eq(auditLogs.actorId, profiles.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(250, limitCount));

    return rows.map((r) => ({
      ...r.log,
      actorName: r.actorName || 'Sistem Otomatis',
      actorCode: r.actorCode || 'SYSTEM',
      actorRole: r.actorRole || 'system',
    }));
  } catch (error) {
    handleRepoError('listAuditLogsByHrd', error);
  }
}
