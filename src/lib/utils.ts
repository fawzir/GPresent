import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTimeWib(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatDateTimeWib(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatDateId(dateYmd: string | null | undefined): string {
  if (!dateYmd) return '—';
  const d = new Date(`${dateYmd}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return dateYmd;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '0j 0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}j ${m}m`;
}

export function getTodayWibYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function getMonthStartWibYmd(): string {
  return `${getTodayWibYmd().slice(0, 7)}-01`;
}

export type AttendanceSemanticKey =
  | 'present'
  | 'late'
  | 'unrecorded'
  | 'working'
  | 'checked_out'
  | 'izin'
  | 'cuti'
  | 'sakit'
  | 'absent';

export function resolveAttendanceDisplayStatus(
  record: {
    status: string;
    isLate?: boolean;
    checkInAt?: string | null;
    checkOutAt?: string | null;
  } | null
): {
  key: AttendanceSemanticKey;
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
} {
  if (!record) {
    return { key: 'unrecorded', label: 'Belum Absen', tone: 'neutral' };
  }
  if (record.status === 'working' && !record.checkOutAt) {
    return {
      key: 'working',
      label: record.isLate ? 'Sedang Bekerja (Terlambat)' : 'Sedang Bekerja',
      tone: record.isLate ? 'warning' : 'info',
    };
  }
  if (record.status === 'izin') {
    return { key: 'izin', label: 'Izin', tone: 'info' };
  }
  if (record.status === 'cuti') {
    return { key: 'cuti', label: 'Cuti', tone: 'info' };
  }
  if (record.status === 'sakit') {
    return { key: 'sakit', label: 'Sakit', tone: 'warning' };
  }
  if (record.status === 'absent') {
    return { key: 'absent', label: 'Tidak Hadir', tone: 'danger' };
  }
  if (record.isLate || record.status === 'late') {
    return { key: 'late', label: 'Terlambat', tone: 'warning' };
  }
  if (record.checkOutAt) {
    return { key: 'present', label: 'Hadir (Sudah Check-out)', tone: 'success' };
  }
  return { key: 'present', label: 'Hadir', tone: 'success' };
}

export const DAY_LABELS_ID: Record<number, string> = {
  0: 'Minggu',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
};
