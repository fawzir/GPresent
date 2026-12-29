import { describe, expect, it } from 'vitest';
import {
  calculateHaversineDistanceMeters,
  calculateTardiness,
  calculateWorkDuration,
  canAccessHrdEndpoint,
  canApproveRequest,
  canDeleteEmployeeAccount,
  canReadEmployeeData,
  evaluateGeofenceCheck,
  generateDynamicOfficeQrCode,
  OfficeGeofenceConfig,
  resolveEffectiveAttendanceDate,
  ScheduleRuleConfig,
  validateCoordinates,
  verifyDynamicOfficeQrCode,
} from '../shared/geo-rules';
import {
  attendanceCorrectionFormSchema,
  checkInPayloadSchema,
  employeeCreateFormSchema,
  employeeUpdateFormSchema,
  initialHrdSetupSchema,
  leaveRequestFormSchema,
  loginFormSchema,
  reviewDecisionSchema,
} from '../shared/validation';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../lib/password-security';

const sampleOffice: OfficeGeofenceConfig = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Kantor Pusat Jakarta — SCBD',
  latitude: -6.2249,
  longitude: 106.8096,
  radiusMeters: 150,
  maxGpsAccuracyMeters: 100,
  requireCheckoutInRadius: true,
  requireSelfie: false,
  requireDynamicQr: false,
  qrSecret: 'GEOHADIR-TEST-SECRET',
  isActive: true,
};

const regularSchedule: ScheduleRuleConfig = {
  startTime: '08:30',
  endTime: '17:30',
  gracePeriodMinutes: 15,
  breakDurationMinutes: 60,
  overtimeAfterMinutes: 480,
  crossesMidnight: false,
  workingDays: [1, 2, 3, 4, 5],
  timezone: 'Asia/Jakarta',
  isActive: true,
};

describe('1. Login & Input Validation Schemas', () => {
  it('validates login email & password constraints properly', () => {
    expect(loginFormSchema.safeParse({ email: 'invalid-email', password: '123' }).success).toBe(
      false
    );
    expect(
      loginFormSchema.safeParse({ email: 'karyawan@perusahaan.co.id', password: 'password123' })
        .success
    ).toBe(true);
  });

  it('rejects malformed check-in coordinate payloads', () => {
    expect(
      checkInPayloadSchema.safeParse({ latitude: 125, longitude: 106.8, accuracy: 20 }).success
    ).toBe(false);
    expect(
      checkInPayloadSchema.safeParse({ latitude: -6.2249, longitude: 106.8096, accuracy: 18 })
        .success
    ).toBe(true);
  });

  it('hashes and verifies employee passwords securely with scrypt and timingSafeEqual', () => {
    const hash = hashPassword('GP-Rahasia2026');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('GP-Rahasia2026', hash)).toBe(true);
    expect(verifyPassword('SalahPassword', hash)).toBe(false);
    expect(verifyPassword('GP-Rahasia2026', null)).toBe(false);
  });

  it('generates opaque 256-bit session tokens and deterministic SHA-256 hashes', () => {
    const { rawToken, tokenHash } = generateSessionToken();
    expect(rawToken).toHaveLength(64);
    expect(hashSessionToken(rawToken)).toBe(tokenHash);
  });

  it('requires HRD-assigned password on employee creation and allows optional reset on update', () => {
    const baseEmp = {
      employeeId: 'EMP-2026-0050',
      fullName: 'Andi Pratama',
      email: 'andi@perusahaan.co.id',
      phone: '08123456789',
      departmentId: '',
      officeLocationId: '',
      workScheduleId: '',
      position: 'Engineer',
      role: 'employee' as const,
      employmentStatus: 'active' as const,
      joinDate: '2026-03-01',
      annualLeaveQuota: 12,
    };

    expect(employeeCreateFormSchema.safeParse({ ...baseEmp, password: '' }).success).toBe(false);
    expect(employeeCreateFormSchema.safeParse({ ...baseEmp, password: 'GP-Andi99' }).success).toBe(
      true
    );
    expect(employeeUpdateFormSchema.safeParse({ ...baseEmp, password: '' }).success).toBe(true);
    expect(employeeUpdateFormSchema.safeParse({ ...baseEmp, password: '123' }).success).toBe(false);
    expect(
      initialHrdSetupSchema.safeParse({
        fullName: 'HRD Utama',
        email: 'hrd@perusahaan.co.id',
        password: 'PasswordKuat123',
        confirmPassword: 'PasswordBeda123',
      }).success
    ).toBe(false);
  });
});

describe('2. RBAC & Data Isolation Security Policies', () => {
  it('enforces HRD endpoint authorization strictly for active HRD accounts', () => {
    expect(canAccessHrdEndpoint('hrd', 'active')).toBe(true);
    expect(canAccessHrdEndpoint('hrd', 'inactive')).toBe(false);
    expect(canAccessHrdEndpoint('employee', 'active')).toBe(false);
  });

  it('prevents an employee from reading another employee record (IDOR protection)', () => {
    const empA = { id: 'emp-a', role: 'employee', employmentStatus: 'active' };
    expect(canReadEmployeeData(empA, 'emp-a')).toBe(true);
    expect(canReadEmployeeData(empA, 'emp-b')).toBe(false);

    const hrd = { id: 'hrd-1', role: 'hrd', employmentStatus: 'active' };
    expect(canReadEmployeeData(hrd, 'emp-b')).toBe(true);
  });

  it('prevents employees and multi-HRD users from approving their own requests', () => {
    const emp = { id: 'emp-1', role: 'employee', employmentStatus: 'active' };
    expect(canApproveRequest(emp, 'emp-1', 2).allowed).toBe(false);

    const hrd = { id: 'hrd-1', role: 'hrd', employmentStatus: 'active' };
    expect(canApproveRequest(hrd, 'hrd-1', 2).allowed).toBe(false);
    expect(canApproveRequest(hrd, 'emp-1', 2).allowed).toBe(true);
  });

  it('enforces safe user deletion rules (blocks non-HRD, self-delete, and last active HRD)', () => {
    const hrd1 = { id: 'hrd-1', role: 'hrd', employmentStatus: 'active' };
    const hrd2 = { id: 'hrd-2', role: 'hrd', employmentStatus: 'active' };
    const emp1 = { id: 'emp-1', role: 'employee', employmentStatus: 'active' };

    expect(canDeleteEmployeeAccount(emp1, hrd2, 2).allowed).toBe(false);
    expect(canDeleteEmployeeAccount(hrd1, hrd1, 2)).toMatchObject({
      allowed: false,
      code: 'CANNOT_DELETE_SELF',
    });
    expect(canDeleteEmployeeAccount(hrd1, hrd2, 1)).toMatchObject({
      allowed: false,
      code: 'LAST_HRD_PROTECTED',
    });
    expect(canDeleteEmployeeAccount(hrd1, emp1, 1).allowed).toBe(true);
    expect(canDeleteEmployeeAccount(hrd1, hrd2, 2).allowed).toBe(true);
  });
});

describe('3. Haversine Distance & Geofence Radius Validation', () => {
  it('accepts coordinates within allowed office radius', () => {
    // ~45 meters away from office
    const res = evaluateGeofenceCheck({
      employeeLat: -6.2245,
      employeeLon: 106.8096,
      accuracy: 20,
      serverNowMs: Date.now(),
      office: sampleOffice,
    });
    expect(res.allowed).toBe(true);
    expect(res.distanceMeters).toBeLessThanOrEqual(sampleOffice.radiusMeters);
    expect(res.isSuspicious).toBe(false);
  });

  it('rejects coordinates outside allowed office radius with explicit distance message', () => {
    // ~1.5 km away
    const res = evaluateGeofenceCheck({
      employeeLat: -6.211,
      employeeLon: 106.8096,
      accuracy: 15,
      serverNowMs: Date.now(),
      office: sampleOffice,
    });
    expect(res.allowed).toBe(false);
    expect(res.distanceMeters).toBeGreaterThan(1000);
    expect(res.rejectionReason).toContain('melebihi batas radius absensi');
  });

  it('calculates Haversine distance accurately', () => {
    const dist = calculateHaversineDistanceMeters(-6.2249, 106.8096, -6.2249, 106.8096);
    expect(dist).toBe(0);
  });
});

describe('4. Invalid Coordinates & Low GPS Accuracy Handling', () => {
  it('rejects NaN, null island (0,0), and out-of-range coordinates', () => {
    expect(validateCoordinates(NaN, 106.8).valid).toBe(false);
    expect(validateCoordinates(0, 0).valid).toBe(false);
    expect(validateCoordinates(-95, 106.8).valid).toBe(false);
    expect(validateCoordinates(-6.2, 190).valid).toBe(false);
  });

  it('flags low GPS accuracy with warning & HRD review marker, and blocks extreme inaccuracy', () => {
    const lowAcc = evaluateGeofenceCheck({
      employeeLat: -6.2248,
      employeeLon: 106.8096,
      accuracy: 180, // > 100m ideal threshold
      serverNowMs: Date.now(),
      office: sampleOffice,
    });
    expect(lowAcc.allowed).toBe(true);
    expect(lowAcc.lowAccuracyWarning).toBeTruthy();
    expect(lowAcc.isSuspicious).toBe(true);

    const unusableAcc = evaluateGeofenceCheck({
      employeeLat: -6.2248,
      employeeLon: 106.8096,
      accuracy: 3500, // > 2000m hard limit
      serverNowMs: Date.now(),
      office: sampleOffice,
    });
    expect(unusableAcc.allowed).toBe(false);
  });

  it('validates dynamic office QR code rotation accurately', () => {
    const now = Date.now();
    const token = generateDynamicOfficeQrCode('SECRET-1', now);
    expect(verifyDynamicOfficeQrCode('SECRET-1', token, now)).toBe(true);
    expect(verifyDynamicOfficeQrCode('SECRET-1', 'GP-000000', now)).toBe(false);
  });
});

describe('5. Tardiness, Holidays, Overnight Shifts & Work Duration', () => {
  it('marks check-in within grace period as on-time and beyond grace period as late', () => {
    // 2026-10-29 is Thursday (working day). 08:40 WIB = 01:40 UTC (within 08:30 + 15m = 08:45)
    const withinGrace = new Date('2026-10-29T01:40:00Z');
    const r1 = calculateTardiness(withinGrace, regularSchedule, false);
    expect(r1.isLate).toBe(false);
    expect(r1.lateMinutes).toBe(0);

    // 09:05 WIB = 02:05 UTC -> 35 minutes late from 08:30
    const lateCheckIn = new Date('2026-10-29T02:05:00Z');
    const r2 = calculateTardiness(lateCheckIn, regularSchedule, false);
    expect(r2.isLate).toBe(true);
    expect(r2.lateMinutes).toBe(35);
  });

  it('exempts national holidays and non-working weekends from tardiness', () => {
    const holidayCheckIn = new Date('2026-10-29T03:30:00Z');
    expect(calculateTardiness(holidayCheckIn, regularSchedule, true).isLate).toBe(false);

    // Sunday 2026-11-01
    const sundayCheckIn = new Date('2026-11-01T03:30:00Z');
    expect(calculateTardiness(sundayCheckIn, regularSchedule, false).isLate).toBe(false);
  });

  it('calculates work duration, deducts break, computes overtime, and blocks reverse checkout', () => {
    const checkIn = new Date('2026-10-29T01:30:00Z'); // 08:30 WIB
    const checkOut = new Date('2026-10-29T11:30:00Z'); // 18:30 WIB (10h gross = 600m - 60m break = 540m net, 60m OT)
    const dur = calculateWorkDuration(checkIn, checkOut, regularSchedule);
    expect(dur.valid).toBe(true);
    expect(dur.workDurationMinutes).toBe(540);
    expect(dur.overtimeMinutes).toBe(60);

    const invalidReverse = calculateWorkDuration(checkOut, checkIn, regularSchedule);
    expect(invalidReverse.valid).toBe(false);
  });

  it('resolves overnight shift attendance date across midnight', () => {
    const nightShift: ScheduleRuleConfig = {
      ...regularSchedule,
      startTime: '22:00',
      endTime: '06:00',
      crossesMidnight: true,
    };
    // 05:30 WIB on 2026-10-30 = 2026-10-29T22:30:00Z -> belongs to 2026-10-29 shift
    const earlyMorningCheckout = new Date('2026-10-29T22:30:00Z');
    expect(resolveEffectiveAttendanceDate(earlyMorningCheckout, nightShift)).toBe('2026-10-29');
  });
});

describe('6. Leave Requests & Attendance Corrections Validation', () => {
  it('enforces valid date ranges on leave requests and mandatory reason on HRD rejection', () => {
    expect(
      leaveRequestFormSchema.safeParse({
        leaveType: 'cuti',
        startDate: '2026-11-10',
        endDate: '2026-11-08', // invalid end before start
        reason: 'Liburan keluarga',
      }).success
    ).toBe(false);

    expect(
      reviewDecisionSchema.safeParse({
        status: 'rejected',
        reviewNotes: '', // missing rejection reason
      }).success
    ).toBe(false);

    expect(
      reviewDecisionSchema.safeParse({
        status: 'rejected',
        reviewNotes: 'Kuota tim pada tanggal tersebut sudah penuh.',
      }).success
    ).toBe(true);

    expect(
      attendanceCorrectionFormSchema.safeParse({
        correctionDate: '2026-10-28',
        requestedCheckInTime: '08:25',
        requestedCheckOutTime: '17:35',
        reason: 'Kendala jaringan seluler di basement saat jam pulang.',
      }).success
    ).toBe(true);
  });
});
