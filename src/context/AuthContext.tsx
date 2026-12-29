import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  ApiClientError,
  registerSessionExpiredHandler,
  setInMemorySessionToken,
} from '../lib/api';

export interface OfficeLocationDto {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
  requireCheckoutInRadius: boolean;
  requireSelfie: boolean;
  requireDynamicQr: boolean;
  qrSecret?: string;
  currentDynamicQrCode?: string;
  isActive: boolean;
}

export interface WorkScheduleDto {
  id: string;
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

export interface DepartmentDto {
  id: string;
  name: string;
  description: string | null;
}

export interface EnrichedProfile {
  id: string;
  authUid: string | null;
  employeeId: string;
  fullName: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  departmentId: string | null;
  officeLocationId: string | null;
  workScheduleId: string | null;
  position: string;
  role: 'employee' | 'hrd';
  employmentStatus: 'active' | 'inactive' | 'probation';
  joinDate: string;
  annualLeaveQuota: number;
  hasPassword?: boolean;
  department: DepartmentDto | null;
  officeLocation: OfficeLocationDto | null;
  workSchedule: WorkScheduleDto | null;
  availableOffices: OfficeLocationDto[];
}

export interface InitialHrdSetupStatus {
  needsInitialHrdSetup: boolean;
  existingHrdEmail: string | null;
  existingHrdName: string | null;
}

interface AuthContextValue {
  profile: EnrichedProfile | null;
  setupStatus: InitialHrdSetupStatus | null;
  loading: boolean;
  authError: string | null;
  accountInactive: boolean;
  sessionExpired: boolean;
  establishSession: (token: string, nextProfile: EnrichedProfile) => void;
  refreshProfile: () => Promise<void>;
  refreshSetupStatus: () => Promise<void>;
  logout: () => Promise<void>;
  clearSessionExpired: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<EnrichedProfile | null>(null);
  const [setupStatus, setSetupStatus] = useState<InitialHrdSetupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountInactive, setAccountInactive] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  const refreshSetupStatus = useCallback(async () => {
    try {
      const status = await apiRequest<InitialHrdSetupStatus>('/api/auth/setup-status', {
        suppressSessionExpired: true,
      });
      setSetupStatus(status);
    } catch {
      setSetupStatus({
        needsInitialHrdSetup: false,
        existingHrdEmail: null,
        existingHrdName: null,
      });
    }
  }, []);

  const fetchServerProfile = useCallback(async (isInitialBoot = false) => {
    try {
      setAuthError(null);
      const res = await apiRequest<{ profile: EnrichedProfile }>('/api/me', {
        suppressSessionExpired: isInitialBoot,
      });
      setProfile(res.profile);
      setAccountInactive(res.profile.employmentStatus === 'inactive');
      setSessionExpired(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ACCOUNT_INACTIVE') {
        setAccountInactive(true);
      } else if (err instanceof ApiClientError && err.status === 401) {
        setProfile(null);
        if (!isInitialBoot) {
          setSessionExpired(true);
        }
      } else if (!isInitialBoot) {
        setAuthError(err instanceof Error ? err.message : 'Gagal memuat profil akun.');
      }
    }
  }, []);

  useEffect(() => {
    registerSessionExpiredHandler(() => {
      setProfile(null);
      setSessionExpired(true);
    });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      await Promise.all([refreshSetupStatus(), fetchServerProfile(true)]);
      if (active) {
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchServerProfile, refreshSetupStatus]);

  const establishSession = useCallback((token: string, nextProfile: EnrichedProfile) => {
    setInMemorySessionToken(token);
    setProfile(nextProfile);
    setAccountInactive(nextProfile.employmentStatus === 'inactive');
    setSessionExpired(false);
    setSetupStatus({
      needsInitialHrdSetup: false,
      existingHrdEmail: null,
      existingHrdName: null,
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        suppressSessionExpired: true,
      });
    } catch {
      // Ignore network errors on logout
    } finally {
      setInMemorySessionToken(null);
      setProfile(null);
      setAccountInactive(false);
      setSessionExpired(false);
    }
  }, []);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        profile,
        setupStatus,
        loading,
        authError,
        accountInactive,
        sessionExpired,
        establishSession,
        refreshProfile: () => fetchServerProfile(false),
        refreshSetupStatus,
        logout,
        clearSessionExpired,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
