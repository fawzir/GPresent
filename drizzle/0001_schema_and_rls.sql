-- =============================================================================
-- GeoHadir — PostgreSQL Migration & Row Level Security (RLS) Policies
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Departments
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Office Locations
CREATE TABLE IF NOT EXISTS public.office_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_meters integer NOT NULL DEFAULT 150 CHECK (radius_meters >= 10 AND radius_meters <= 10000),
  max_gps_accuracy_meters integer NOT NULL DEFAULT 100 CHECK (max_gps_accuracy_meters >= 10),
  require_checkout_in_radius boolean NOT NULL DEFAULT true,
  require_selfie boolean NOT NULL DEFAULT false,
  require_dynamic_qr boolean NOT NULL DEFAULT false,
  qr_secret text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Work Schedules
CREATE TABLE IF NOT EXISTS public.work_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  grace_period_minutes integer NOT NULL DEFAULT 15 CHECK (grace_period_minutes >= 0),
  break_duration_minutes integer NOT NULL DEFAULT 60 CHECK (break_duration_minutes >= 0),
  overtime_after_minutes integer NOT NULL DEFAULT 480 CHECK (overtime_after_minutes >= 0),
  crosses_midnight boolean NOT NULL DEFAULT false,
  working_days jsonb NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  location_retention_days integer NOT NULL DEFAULT 90 CHECK (location_retention_days >= 7),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Profiles (HRD-Managed Credentials)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid text UNIQUE,
  employee_id text NOT NULL UNIQUE,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text,
  phone text,
  avatar_url text,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  office_location_id uuid REFERENCES public.office_locations(id) ON DELETE SET NULL,
  work_schedule_id uuid REFERENCES public.work_schedules(id) ON DELETE SET NULL,
  position text NOT NULL DEFAULT 'Staff',
  role text NOT NULL DEFAULT 'employee' CHECK (role IN ('employee', 'hrd')),
  employment_status text NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'inactive', 'probation')),
  join_date text NOT NULL,
  annual_leave_quota integer NOT NULL DEFAULT 12 CHECK (annual_leave_quota >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4b. Auth Sessions (Server-Side Opaque Session Tokens)
CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  office_location_id uuid REFERENCES public.office_locations(id) ON DELETE SET NULL,
  work_schedule_id uuid REFERENCES public.work_schedules(id) ON DELETE SET NULL,
  attendance_date text NOT NULL,
  check_in_at timestamptz,
  check_in_latitude double precision,
  check_in_longitude double precision,
  check_in_accuracy double precision,
  check_in_captured_at timestamptz,
  check_in_distance_meters double precision,
  check_out_at timestamptz,
  check_out_latitude double precision,
  check_out_longitude double precision,
  check_out_accuracy double precision,
  check_out_captured_at timestamptz,
  check_out_distance_meters double precision,
  status text NOT NULL DEFAULT 'working' CHECK (status IN ('working', 'present', 'late', 'izin', 'cuti', 'sakit', 'absent')),
  is_late boolean NOT NULL DEFAULT false,
  late_minutes integer NOT NULL DEFAULT 0,
  work_duration_minutes integer NOT NULL DEFAULT 0,
  overtime_minutes integer NOT NULL DEFAULT 0,
  is_suspicious boolean NOT NULL DEFAULT false,
  suspicious_reason text,
  verification_method text NOT NULL DEFAULT 'gps',
  selfie_data_url text,
  device_info text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_employee_date_unique UNIQUE (employee_id, attendance_date),
  CONSTRAINT check_out_after_check_in CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
);

-- 6. Leave Requests
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  leave_type text NOT NULL CHECK (leave_type IN ('izin', 'cuti', 'sakit')),
  start_date text NOT NULL,
  end_date text NOT NULL,
  total_days integer NOT NULL DEFAULT 1 CHECK (total_days >= 1),
  reason text NOT NULL,
  attachment_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Attendance Corrections
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attendance_id uuid REFERENCES public.attendance(id) ON DELETE SET NULL,
  correction_date text NOT NULL,
  requested_check_in timestamptz,
  requested_check_out timestamptz,
  reason text NOT NULL,
  attachment_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Holidays
CREATE TABLE IF NOT EXISTS public.holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date text NOT NULL UNIQUE,
  name text NOT NULL,
  is_national_holiday boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Row Level Security (RLS) Helper Functions & Policies
-- Compatible with PostgreSQL session claims (app.current_auth_uid) & Supabase auth.uid()
-- =============================================================================

CREATE OR REPLACE FUNCTION public.current_app_auth_uid()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_auth_uid', true), ''),
    NULLIF(current_setting('request.jwt.claim.sub', true), '')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_hrd_user()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE auth_uid = public.current_app_auth_uid()
      AND role = 'hrd'
      AND employment_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT id FROM public.profiles
  WHERE auth_uid = public.current_app_auth_uid()
  LIMIT 1;
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles RLS: Employees read/update own non-role fields; HRD full operational access
CREATE POLICY profiles_select_own_or_hrd ON public.profiles
  FOR SELECT USING (id = public.current_profile_id() OR public.is_hrd_user());

CREATE POLICY profiles_insert_hrd_only ON public.profiles
  FOR INSERT WITH CHECK (public.is_hrd_user());

CREATE POLICY profiles_update_own_safe_or_hrd ON public.profiles
  FOR UPDATE
  USING (id = public.current_profile_id() OR public.is_hrd_user())
  WITH CHECK (
    public.is_hrd_user() OR (
      id = public.current_profile_id()
      AND role = (SELECT p.role FROM public.profiles p WHERE p.id = public.current_profile_id())
    )
  );

-- Master Data RLS: Readable by authenticated employees, mutable strictly by HRD
CREATE POLICY departments_read_all ON public.departments FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY departments_write_hrd ON public.departments FOR ALL USING (public.is_hrd_user()) WITH CHECK (public.is_hrd_user());

CREATE POLICY offices_read_all ON public.office_locations FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY offices_write_hrd ON public.office_locations FOR ALL USING (public.is_hrd_user()) WITH CHECK (public.is_hrd_user());

CREATE POLICY schedules_read_all ON public.work_schedules FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY schedules_write_hrd ON public.work_schedules FOR ALL USING (public.is_hrd_user()) WITH CHECK (public.is_hrd_user());

CREATE POLICY holidays_read_all ON public.holidays FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY holidays_write_hrd ON public.holidays FOR ALL USING (public.is_hrd_user()) WITH CHECK (public.is_hrd_user());

-- Attendance RLS: Employees read & insert/checkout own session; HRD reads/audits all
CREATE POLICY attendance_select_own_or_hrd ON public.attendance
  FOR SELECT USING (employee_id = public.current_profile_id() OR public.is_hrd_user());

CREATE POLICY attendance_insert_own_or_hrd ON public.attendance
  FOR INSERT WITH CHECK (employee_id = public.current_profile_id() OR public.is_hrd_user());

CREATE POLICY attendance_update_own_or_hrd ON public.attendance
  FOR UPDATE USING (employee_id = public.current_profile_id() OR public.is_hrd_user());

-- Leave Requests RLS: Employees create/read own ONLY; HRD reviews (cannot self-approve)
CREATE POLICY leave_select_own_or_hrd ON public.leave_requests
  FOR SELECT USING (employee_id = public.current_profile_id() OR public.is_hrd_user());

CREATE POLICY leave_insert_own ON public.leave_requests
  FOR INSERT WITH CHECK (employee_id = public.current_profile_id() AND status = 'pending');

CREATE POLICY leave_review_hrd_no_self_approve ON public.leave_requests
  FOR UPDATE USING (public.is_hrd_user() AND employee_id <> public.current_profile_id())
  WITH CHECK (public.is_hrd_user() AND employee_id <> public.current_profile_id());

-- Attendance Corrections RLS: Employees submit own pending; HRD reviews
CREATE POLICY corrections_select_own_or_hrd ON public.attendance_corrections
  FOR SELECT USING (employee_id = public.current_profile_id() OR public.is_hrd_user());

CREATE POLICY corrections_insert_own ON public.attendance_corrections
  FOR INSERT WITH CHECK (employee_id = public.current_profile_id() AND status = 'pending');

CREATE POLICY corrections_review_hrd_no_self_approve ON public.attendance_corrections
  FOR UPDATE USING (public.is_hrd_user() AND employee_id <> public.current_profile_id())
  WITH CHECK (public.is_hrd_user() AND employee_id <> public.current_profile_id());

-- Audit Logs RLS: Read-only for HRD, append-only via server/HRD
CREATE POLICY audit_logs_select_hrd ON public.audit_logs
  FOR SELECT USING (public.is_hrd_user());

CREATE POLICY audit_logs_insert_authenticated ON public.audit_logs
  FOR INSERT WITH CHECK (public.current_profile_id() IS NOT NULL);
