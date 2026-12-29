import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const officeLocations = pgTable('office_locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  radiusMeters: integer('radius_meters').notNull().default(150),
  maxGpsAccuracyMeters: integer('max_gps_accuracy_meters').notNull().default(100),
  requireCheckoutInRadius: boolean('require_checkout_in_radius').notNull().default(true),
  requireSelfie: boolean('require_selfie').notNull().default(false),
  requireDynamicQr: boolean('require_dynamic_qr').notNull().default(false),
  qrSecret: text('qr_secret'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workSchedules = pgTable('work_schedules', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  startTime: text('start_time').notNull(), // HH:mm
  endTime: text('end_time').notNull(), // HH:mm
  gracePeriodMinutes: integer('grace_period_minutes').notNull().default(15),
  breakDurationMinutes: integer('break_duration_minutes').notNull().default(60),
  overtimeAfterMinutes: integer('overtime_after_minutes').notNull().default(480),
  crossesMidnight: boolean('crosses_midnight').notNull().default(false),
  workingDays: jsonb('working_days').$type<number[]>().notNull().default([1, 2, 3, 4, 5]), // 0=Sun..6=Sat
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  locationRetentionDays: integer('location_retention_days').notNull().default(90),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    authUid: text('auth_uid').unique(),
    passwordHash: text('password_hash'),
    employeeId: text('employee_id').notNull().unique(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    departmentId: uuid('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    officeLocationId: uuid('office_location_id').references(() => officeLocations.id, {
      onDelete: 'set null',
    }),
    workScheduleId: uuid('work_schedule_id').references(() => workSchedules.id, {
      onDelete: 'set null',
    }),
    position: text('position').notNull().default('Staff'),
    role: text('role').notNull().default('employee'), // 'employee' | 'hrd'
    employmentStatus: text('employment_status').notNull().default('active'), // 'active' | 'inactive' | 'probation'
    joinDate: text('join_date').notNull(), // YYYY-MM-DD
    annualLeaveQuota: integer('annual_leave_quota').notNull().default(12),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('profiles_department_idx').on(table.departmentId),
    index('profiles_role_idx').on(table.role),
    index('profiles_status_idx').on(table.employmentStatus),
  ]
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('auth_sessions_profile_idx').on(table.profileId),
    index('auth_sessions_expires_idx').on(table.expiresAt),
  ]
);

export const attendance = pgTable(
  'attendance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    officeLocationId: uuid('office_location_id').references(() => officeLocations.id, {
      onDelete: 'set null',
    }),
    workScheduleId: uuid('work_schedule_id').references(() => workSchedules.id, {
      onDelete: 'set null',
    }),
    attendanceDate: text('attendance_date').notNull(), // YYYY-MM-DD in company timezone
    checkInAt: timestamp('check_in_at', { withTimezone: true }),
    checkInLatitude: doublePrecision('check_in_latitude'),
    checkInLongitude: doublePrecision('check_in_longitude'),
    checkInAccuracy: doublePrecision('check_in_accuracy'),
    checkInCapturedAt: timestamp('check_in_captured_at', { withTimezone: true }),
    checkInDistanceMeters: doublePrecision('check_in_distance_meters'),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
    checkOutLatitude: doublePrecision('check_out_latitude'),
    checkOutLongitude: doublePrecision('check_out_longitude'),
    checkOutAccuracy: doublePrecision('check_out_accuracy'),
    checkOutCapturedAt: timestamp('check_out_captured_at', { withTimezone: true }),
    checkOutDistanceMeters: doublePrecision('check_out_distance_meters'),
    status: text('status').notNull().default('working'), // 'working' | 'present' | 'late' | 'izin' | 'cuti' | 'sakit' | 'absent'
    isLate: boolean('is_late').notNull().default(false),
    lateMinutes: integer('late_minutes').notNull().default(0),
    workDurationMinutes: integer('work_duration_minutes').notNull().default(0),
    overtimeMinutes: integer('overtime_minutes').notNull().default(0),
    isSuspicious: boolean('is_suspicious').notNull().default(false),
    suspiciousReason: text('suspicious_reason'),
    verificationMethod: text('verification_method').notNull().default('gps'),
    selfieDataUrl: text('selfie_data_url'),
    deviceInfo: text('device_info'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attendance_employee_date_unique').on(table.employeeId, table.attendanceDate),
    index('attendance_date_idx').on(table.attendanceDate),
    index('attendance_employee_idx').on(table.employeeId),
    index('attendance_status_idx').on(table.status),
  ]
);

export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    leaveType: text('leave_type').notNull(), // 'izin' | 'cuti' | 'sakit'
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date').notNull(), // YYYY-MM-DD
    totalDays: integer('total_days').notNull().default(1),
    reason: text('reason').notNull(),
    attachmentUrl: text('attachment_url'),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    reviewedBy: uuid('reviewed_by').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('leave_requests_employee_idx').on(table.employeeId),
    index('leave_requests_status_idx').on(table.status),
  ]
);

export const attendanceCorrections = pgTable(
  'attendance_corrections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    attendanceId: uuid('attendance_id').references(() => attendance.id, {
      onDelete: 'set null',
    }),
    correctionDate: text('correction_date').notNull(), // YYYY-MM-DD
    requestedCheckIn: timestamp('requested_check_in', { withTimezone: true }),
    requestedCheckOut: timestamp('requested_check_out', { withTimezone: true }),
    reason: text('reason').notNull(),
    attachmentUrl: text('attachment_url'),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    reviewedBy: uuid('reviewed_by').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('attendance_corrections_employee_idx').on(table.employeeId),
    index('attendance_corrections_status_idx').on(table.status),
  ]
);

export const holidays = pgTable('holidays', {
  id: uuid('id').defaultRandom().primaryKey(),
  holidayDate: text('holiday_date').notNull().unique(), // YYYY-MM-DD
  name: text('name').notNull(),
  isNationalHoliday: boolean('is_national_holiday').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: uuid('actor_id').references(() => profiles.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_actor_idx').on(table.actorId),
    index('audit_logs_created_idx').on(table.createdAt),
  ]
);

// Relations
export const departmentsRelations = relations(departments, ({ many }) => ({
  employees: many(profiles),
}));

export const officeLocationsRelations = relations(officeLocations, ({ many }) => ({
  employees: many(profiles),
  attendances: many(attendance),
}));

export const workSchedulesRelations = relations(workSchedules, ({ many }) => ({
  employees: many(profiles),
  attendances: many(attendance),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  department: one(departments, {
    fields: [profiles.departmentId],
    references: [departments.id],
  }),
  officeLocation: one(officeLocations, {
    fields: [profiles.officeLocationId],
    references: [officeLocations.id],
  }),
  workSchedule: one(workSchedules, {
    fields: [profiles.workScheduleId],
    references: [workSchedules.id],
  }),
  attendances: many(attendance),
  leaveRequests: many(leaveRequests),
  corrections: many(attendanceCorrections),
}));

export const attendanceRelations = relations(attendance, ({ one }) => ({
  employee: one(profiles, {
    fields: [attendance.employeeId],
    references: [profiles.id],
  }),
  officeLocation: one(officeLocations, {
    fields: [attendance.officeLocationId],
    references: [officeLocations.id],
  }),
  workSchedule: one(workSchedules, {
    fields: [attendance.workScheduleId],
    references: [workSchedules.id],
  }),
}));

export const leaveRequestsRelations = relations(leaveRequests, ({ one }) => ({
  employee: one(profiles, {
    fields: [leaveRequests.employeeId],
    references: [profiles.id],
  }),
  reviewer: one(profiles, {
    fields: [leaveRequests.reviewedBy],
    references: [profiles.id],
  }),
}));

export const attendanceCorrectionsRelations = relations(attendanceCorrections, ({ one }) => ({
  employee: one(profiles, {
    fields: [attendanceCorrections.employeeId],
    references: [profiles.id],
  }),
  attendanceRecord: one(attendance, {
    fields: [attendanceCorrections.attendanceId],
    references: [attendance.id],
  }),
  reviewer: one(profiles, {
    fields: [attendanceCorrections.reviewedBy],
    references: [profiles.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(profiles, {
    fields: [auditLogs.actorId],
    references: [profiles.id],
  }),
}));
