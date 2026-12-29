/**
 * Core Geolocation, Timezone, Tardiness, Duration, Dynamic QR, and RBAC Rules.
 * Shared across Server API enforcement and Client previews/unit tests.
 */

export const EARTH_RADIUS_METERS = 6_371_000;
export const DEFAULT_COMPANY_TIMEZONE = 'Asia/Jakarta';
export const HARD_MAX_UNUSABLE_ACCURACY_METERS = 2000;
export const CLOCK_SKEW_SUSPICIOUS_MS = 5 * 60 * 1000; // 5 minutes

export interface OfficeGeofenceConfig {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
  requireCheckoutInRadius: boolean;
  requireSelfie: boolean;
  requireDynamicQr: boolean;
  qrSecret?: string | null;
  isActive: boolean;
}

export interface ScheduleRuleConfig {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  gracePeriodMinutes: number;
  breakDurationMinutes: number;
  overtimeAfterMinutes: number;
  crossesMidnight: boolean;
  workingDays: number[]; // 0 = Sun .. 6 = Sat
  timezone: string;
  isActive: boolean;
}

export interface CoordinateValidationResult {
  valid: boolean;
  error?: string;
}

export function validateCoordinates(
  latitude: unknown,
  longitude: unknown,
  accuracy?: unknown
): CoordinateValidationResult {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return { valid: false, error: 'Koordinat lokasi GPS tidak tersedia atau format tidak valid.' };
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { valid: false, error: 'Koordinat latitude/longitude bernilai NaN atau tidak terdefinisi.' };
  }
  if (latitude < -90 || latitude > 90) {
    return { valid: false, error: 'Nilai latitude harus berada di rentang -90 hingga 90 derajat.' };
  }
  if (longitude < -180 || longitude > 180) {
    return { valid: false, error: 'Nilai longitude harus berada di rentang -180 hingga 180 derajat.' };
  }
  if (latitude === 0 && longitude === 0) {
    return { valid: false, error: 'Titik koordinat (0, 0) ditolak karena indikasi sensor lokasi belum aktif.' };
  }
  if (accuracy !== undefined && accuracy !== null) {
    if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0) {
      return { valid: false, error: 'Nilai akurasi GPS tidak valid.' };
    }
  }
  return { valid: true };
}

/**
 * Calculates great-circle distance between two coordinates in meters using the Haversine formula.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 100) / 100;
}

export interface GeofenceEvaluationInput {
  employeeLat: number;
  employeeLon: number;
  accuracy: number;
  capturedAtMs?: number;
  serverNowMs: number;
  office: OfficeGeofenceConfig;
  isCheckOut?: boolean;
  selfieDataUrl?: string | null;
  dynamicQrCode?: string | null;
}

export interface GeofenceEvaluationResult {
  allowed: boolean;
  distanceMeters: number;
  rejectionReason?: string;
  lowAccuracyWarning?: string;
  isSuspicious: boolean;
  suspiciousReasons: string[];
}

export function generateDynamicOfficeQrCode(secret: string, timestampMs: number): string {
  const bucket = Math.floor(timestampMs / (5 * 60 * 1000)); // 5-minute window
  const raw = `${secret}:${bucket}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = Math.abs(hash >>> 0)
    .toString(36)
    .toUpperCase()
    .padStart(6, '0')
    .slice(0, 6);
  return `GP-${code}`;
}

export function verifyDynamicOfficeQrCode(
  secret: string,
  submittedCode: string,
  serverNowMs: number
): boolean {
  const normalized = submittedCode.trim().toUpperCase();
  const currentCode = generateDynamicOfficeQrCode(secret, serverNowMs);
  const previousBucketCode = generateDynamicOfficeQrCode(secret, serverNowMs - 5 * 60 * 1000);
  return normalized === currentCode || normalized === previousBucketCode;
}

export function evaluateGeofenceCheck(input: GeofenceEvaluationInput): GeofenceEvaluationResult {
  const coordCheck = validateCoordinates(input.employeeLat, input.employeeLon, input.accuracy);
  if (!coordCheck.valid) {
    return {
      allowed: false,
      distanceMeters: -1,
      rejectionReason: coordCheck.error,
      isSuspicious: false,
      suspiciousReasons: [],
    };
  }

  if (!input.office.isActive) {
    return {
      allowed: false,
      distanceMeters: 0,
      rejectionReason: `Lokasi kantor "${input.office.name}" sedang dinonaktifkan oleh HRD.`,
      isSuspicious: false,
      suspiciousReasons: [],
    };
  }

  const distanceMeters = calculateHaversineDistanceMeters(
    input.employeeLat,
    input.employeeLon,
    input.office.latitude,
    input.office.longitude
  );

  if (input.accuracy > HARD_MAX_UNUSABLE_ACCURACY_METERS) {
    return {
      allowed: false,
      distanceMeters,
      rejectionReason: `Akurasi sinyal GPS terlalu rendah (±${Math.round(input.accuracy)}m). Aktifkan High Accuracy GPS perangkat dan coba kembali di area terbuka.`,
      isSuspicious: true,
      suspiciousReasons: [`Akurasi ekstrem rendah (±${Math.round(input.accuracy)}m)`],
    };
  }

  const mustBeInRadius = input.isCheckOut ? input.office.requireCheckoutInRadius : true;
  if (mustBeInRadius && distanceMeters > input.office.radiusMeters) {
    return {
      allowed: false,
      distanceMeters,
      rejectionReason: `Lokasi Anda berjarak ${Math.round(distanceMeters)}m dari ${input.office.name}, melebihi batas radius absensi ${input.office.radiusMeters}m.`,
      isSuspicious: false,
      suspiciousReasons: [],
    };
  }

  if (!input.isCheckOut && input.office.requireSelfie && !input.selfieDataUrl) {
    return {
      allowed: false,
      distanceMeters,
      rejectionReason: `Kebijakan kantor ${input.office.name} mewajibkan foto selfie verifikasi saat check-in.`,
      isSuspicious: false,
      suspiciousReasons: [],
    };
  }

  if (!input.isCheckOut && input.office.requireDynamicQr) {
    const secret = input.office.qrSecret || input.office.id;
    if (!input.dynamicQrCode || !verifyDynamicOfficeQrCode(secret, input.dynamicQrCode, input.serverNowMs)) {
      return {
        allowed: false,
        distanceMeters,
        rejectionReason: `Kode QR dinamis kantor tidak valid atau sudah kedaluwarsa. Periksa kode terbaru pada layar kantor.`,
        isSuspicious: false,
        suspiciousReasons: [],
      };
    }
  }

  const suspiciousReasons: string[] = [];
  let lowAccuracyWarning: string | undefined;

  if (input.accuracy > input.office.maxGpsAccuracyMeters) {
    lowAccuracyWarning = `Akurasi GPS rendah (±${Math.round(input.accuracy)}m > batas ideal ${input.office.maxGpsAccuracyMeters}m). Absensi dicatat dengan penanda tinjauan HRD.`;
    suspiciousReasons.push(`Akurasi GPS rendah (±${Math.round(input.accuracy)}m)`);
  }

  if (input.capturedAtMs && Math.abs(input.serverNowMs - input.capturedAtMs) > CLOCK_SKEW_SUSPICIOUS_MS) {
    const diffMin = Math.round(Math.abs(input.serverNowMs - input.capturedAtMs) / 60000);
    suspiciousReasons.push(`Selisih jam perangkat vs server ${diffMin} menit`);
  }

  if (input.accuracy > 0 && input.accuracy < 1.2) {
    suspiciousReasons.push(`Akurasi terlalu presisi tidak wajar (±${input.accuracy.toFixed(2)}m)`);
  }

  return {
    allowed: true,
    distanceMeters,
    lowAccuracyWarning,
    isSuspicious: suspiciousReasons.length > 0,
    suspiciousReasons,
  };
}

export interface ZonedParts {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
}

export function getZonedDateTimeParts(date: Date, timeZone = DEFAULT_COMPANY_TIMEZONE): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = map.year;
  const month = map.month;
  const day = map.day;
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayOfWeek = weekdayMap[map.weekday] ?? 1;

  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute,
    dayOfWeek,
  };
}

export function parseTimeMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return h * 60 + m;
}

/**
 * Resolves effective attendance_date for shifts that cross midnight.
 * E.g. 22:00 - 06:00 shift: checking out at 05:45 on Tuesday belongs to Monday's shift session.
 */
export function resolveEffectiveAttendanceDate(
  serverNow: Date,
  schedule?: ScheduleRuleConfig | null
): string {
  const tz = schedule?.timezone || DEFAULT_COMPANY_TIMEZONE;
  const parts = getZonedDateTimeParts(serverNow, tz);

  if (schedule?.crossesMidnight) {
    const endMinutes = parseTimeMinutes(schedule.endTime);
    if (parts.minutesSinceMidnight <= endMinutes + 240) {
      const prevDay = new Date(serverNow.getTime() - 24 * 60 * 60 * 1000);
      return getZonedDateTimeParts(prevDay, tz).dateStr;
    }
  }

  return parts.dateStr;
}

export interface TardinessResult {
  isLate: boolean;
  lateMinutes: number;
  isNonWorkingOrHoliday: boolean;
}

export function calculateTardiness(
  checkInAt: Date,
  schedule: ScheduleRuleConfig | null | undefined,
  isHoliday: boolean
): TardinessResult {
  if (!schedule || !schedule.isActive) {
    return { isLate: false, lateMinutes: 0, isNonWorkingOrHoliday: true };
  }

  const zoned = getZonedDateTimeParts(checkInAt, schedule.timezone || DEFAULT_COMPANY_TIMEZONE);
  const isWorkingDay = schedule.workingDays.includes(zoned.dayOfWeek);

  if (isHoliday || !isWorkingDay) {
    return { isLate: false, lateMinutes: 0, isNonWorkingOrHoliday: true };
  }

  const startMinutes = parseTimeMinutes(schedule.startTime);
  const deadlineMinutes = startMinutes + (schedule.gracePeriodMinutes || 0);

  let checkInMinutes = zoned.minutesSinceMidnight;
  if (schedule.crossesMidnight && checkInMinutes < 12 * 60 && startMinutes >= 12 * 60) {
    checkInMinutes += 24 * 60;
  }

  if (checkInMinutes > deadlineMinutes) {
    return {
      isLate: true,
      lateMinutes: checkInMinutes - startMinutes,
      isNonWorkingOrHoliday: false,
    };
  }

  return { isLate: false, lateMinutes: 0, isNonWorkingOrHoliday: false };
}

export interface DurationCalculationResult {
  valid: boolean;
  error?: string;
  grossMinutes: number;
  workDurationMinutes: number;
  overtimeMinutes: number;
}

export function calculateWorkDuration(
  checkInAt: Date,
  checkOutAt: Date,
  schedule?: ScheduleRuleConfig | null
): DurationCalculationResult {
  const diffMs = checkOutAt.getTime() - checkInAt.getTime();
  if (diffMs < 0) {
    return {
      valid: false,
      error: 'Waktu check-out tidak boleh lebih awal dari waktu check-in.',
      grossMinutes: 0,
      workDurationMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const grossMinutes = Math.floor(diffMs / 60000);
  const breakDeduction =
    schedule && grossMinutes > 300 ? Math.min(schedule.breakDurationMinutes || 0, 120) : 0;
  const workDurationMinutes = Math.max(0, grossMinutes - breakDeduction);

  const overtimeThreshold = schedule?.overtimeAfterMinutes || 480;
  const overtimeMinutes =
    workDurationMinutes > overtimeThreshold ? workDurationMinutes - overtimeThreshold : 0;

  return {
    valid: true,
    grossMinutes,
    workDurationMinutes,
    overtimeMinutes,
  };
}

/**
 * RBAC & Authorization policy helpers (used on backend & tested in Vitest)
 */
export function canAccessHrdEndpoint(role: string, employmentStatus: string): boolean {
  return role === 'hrd' && employmentStatus === 'active';
}

export function canReadEmployeeData(
  actor: { id: string; role: string; employmentStatus: string },
  targetEmployeeId: string
): boolean {
  if (actor.employmentStatus !== 'active' && actor.employmentStatus !== 'probation') {
    return false;
  }
  if (actor.role === 'hrd') return true;
  return actor.id === targetEmployeeId;
}

export function canApproveRequest(
  actor: { id: string; role: string; employmentStatus: string },
  requestOwnerEmployeeId: string,
  totalActiveHrdCount: number
): { allowed: boolean; reason?: string } {
  if (actor.role !== 'hrd' || actor.employmentStatus !== 'active') {
    return { allowed: false, reason: 'Hanya HRD aktif yang berwenang memproses persetujuan.' };
  }
  if (actor.id === requestOwnerEmployeeId && totalActiveHrdCount > 1) {
    return {
      allowed: false,
      reason: 'Karyawan/HRD tidak diperbolehkan menyetujui pengajuannya sendiri. Harap ditinjau oleh rekan HRD lainnya.',
    };
  }
  return { allowed: true };
}

export function canDeleteEmployeeAccount(
  actor: { id: string; role: string; employmentStatus: string },
  target: { id: string; role: string; employmentStatus: string },
  totalActiveHrdCount: number
): { allowed: boolean; code?: string; reason?: string } {
  if (actor.role !== 'hrd' || actor.employmentStatus !== 'active') {
    return {
      allowed: false,
      code: 'FORBIDDEN_HRD_ONLY',
      reason: 'Hanya pengguna HRD aktif yang berwenang menghapus akun karyawan.',
    };
  }
  if (actor.id === target.id) {
    return {
      allowed: false,
      code: 'CANNOT_DELETE_SELF',
      reason: 'Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif digunakan.',
    };
  }
  if (target.role === 'hrd' && target.employmentStatus === 'active' && totalActiveHrdCount <= 1) {
    return {
      allowed: false,
      code: 'LAST_HRD_PROTECTED',
      reason: 'Tidak dapat menghapus satu-satunya akun HRD aktif di perusahaan.',
    };
  }
  return { allowed: true };
}

