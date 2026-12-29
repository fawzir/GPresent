# GPresent — Aplikasi Absensi Karyawan Berbasis Geolocation

Aplikasi manajemen kehadiran (HRIS Attendance) modern kelas perusahaan dengan validasi lokasi GPS menggunakan rumus **Haversine** di sisi server, pemisahan hak akses **Role-Based Access Control (RBAC)** antara **Karyawan** dan **HRD**, peta interaktif OpenStreetMap, pengajuan izin/cuti/koreksi, serta pelaporan Excel & CSV.

---

## 1. Arsitektur & Teknologi

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + komponen aksesibel bergaya `shadcn/ui`.
- **Backend**: Express + TypeScript (`server.ts`) untuk validasi server-side, perhitungan Haversine, penetapan waktu server (`Asia/Jakarta`), dan otorisasi berbasis role.
- **Database**: PostgreSQL (Cloud SQL) dengan **Drizzle ORM** (`src/db/schema.ts`) serta dukungan skrip migrasi SQL & kebijakan **Row Level Security (RLS)** (`drizzle/0001_schema_and_rls.sql`).
- **Autentikasi Terpusat HRD**: Email & Password internal perusahaan tanpa Google Sign-In maupun registrasi publik. Password di-hash menggunakan `scrypt` + random salt (`src/lib/password-security.ts`) dan sesi dikelola melalui token kriptografis (`HttpOnly` cookie + in-memory token di tabel `auth_sessions`, tanpa `localStorage`).
- **Peta Interaktif**: Leaflet + OpenStreetMap (`src/components/map/GeoMap.tsx`).
- **Validasi & Form**: Zod + React Hook Form (`src/shared/validation.ts`).
- **Visualisasi & Ekspor**: Recharts + SheetJS (`xlsx` untuk `.xlsx` dan `.csv`).
- **Pengujian Otomatis**: Vitest (`src/__tests__/attendance-security.test.ts`).

---

## 2. Struktur Direktori Utama

```text
├── drizzle/
│   └── 0001_schema_and_rls.sql       # Skema SQL PostgreSQL & kebijakan Row Level Security (RLS)
├── src/
│   ├── __tests__/
│   │   └── attendance-security.test.ts # Pengujian unit & keamanan (RBAC, Password Hash, Haversine, GPS)
│   ├── components/
│   │   ├── auth/LoginPage.tsx        # Halaman login Email/Password & aktivasi awal HRD utama
│   │   ├── common/StateScreens.tsx   # Halaman khusus 403 Akses Ditolak, 404, Sesi Berakhir
│   │   ├── employee/                 # Portal Karyawan (Dashboard GPS, Riwayat, Izin/Koreksi, Profil)
│   │   ├── hrd/                      # Panel HRD (Analitik, Akun & Password Karyawan, Persetujuan, Lokasi, Laporan, Audit)
│   │   ├── map/GeoMap.tsx            # Komponen peta geofence OpenStreetMap
│   │   └── ui/primitives.tsx         # Komponen UI dasar
│   ├── context/AuthContext.tsx       # State sesi autentikasi in-memory + HttpOnly cookie (tanpa localStorage)
│   ├── db/
│   │   ├── drizzle.config.ts         # Konfigurasi migrasi Drizzle Kit
│   │   ├── index.ts                  # Connection pool PostgreSQL (Object Method)
│   │   ├── repository.ts             # Layer query & aturan bisnis terproteksi
│   │   └── schema.ts                 # Definisi 10 tabel relasional utama (termasuk auth_sessions)
│   ├── lib/
│   │   └── password-security.ts      # Hashing password scrypt & token sesi SHA-256
│   ├── middleware/auth.ts            # Verifikasi sesi & otorisasi RBAC server-side
│   └── shared/
│       ├── geo-rules.ts              # Rumus Haversine, validasi koordinat, keterlambatan, shift malam
│       └── validation.ts             # Skema validasi Zod bersama
└── server.ts                         # Entry point server full-stack (Port 3000)
```

---

## 3. Panduan Instalasi & Konfigurasi Lokal

1. **Instalasi Dependensi**
   ```bash
   npm install
   ```

2. **Konfigurasi Variabel Lingkungan**
   Salin `.env.example` menjadi `.env` dan sesuaikan variabel koneksi PostgreSQL:
   ```bash
   cp .env.example .env
   ```
   Variabel utama yang digunakan:
   - `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (koneksi aplikasi runtime)
   - `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (kredensial admin untuk migrasi skema)
   - `INITIAL_HRD_EMAIL` (opsional: email akun pertama yang diizinkan diinisialisasi otomatis menjadi HRD)
   - `DEFAULT_TIMEZONE="Asia/Jakarta"`

3. **Migrasi Skema Database**
   - Menggunakan Drizzle Kit:
     ```bash
     npx drizzle-kit push --config=./src/db/drizzle.config.ts
     ```
   - Untuk lingkungan PostgreSQL mandiri / Supabase yang menerapkan RLS langsung di level sesi SQL, jalankan juga `drizzle/0001_schema_and_rls.sql`.

4. **Menjalankan Aplikasi**
   ```bash
   npm run dev
   ```
   Aplikasi berjalan pada `http://localhost:3000`.

---

## 4. Manajemen Kredensial oleh HRD & Aktivasi HRD Pertama

Sistem tidak memiliki tombol Login Google maupun registrasi mandiri oleh karyawan:

1. **Aktivasi Satu Kali Akun HRD Pertama**:
   Ketika belum ada akun `hrd` aktif yang memiliki password di database, halaman awal menampilkan formulir **Aktivasi Akun Administrator HRD** (`POST /api/auth/setup-initial-hrd`). Segera setelah satu akun HRD aktif memiliki password, endpoint ini otomatis tertutup (`403 SETUP_ALREADY_COMPLETED`) dan dicatat ke `audit_logs` (`INITIALIZE_HRD_PASSWORD`).
2. **Pembuatan Akun & Password Karyawan oleh HRD**:
   Seluruh akun karyawan beserta password login dibuat oleh HRD melalui menu **Panel HRD -> Data Karyawan** (mendukung pembuatan manual, generator password otomatis, salin kredensial, maupun impor massal CSV dengan kolom `password`).
3. **Reset Password & Pencabutan Sesi Instan**:
   HRD dapat mereset password atau menonaktifkan karyawan kapan saja. Setiap reset password atau penonaktifan otomatis mencabut seluruh sesi aktif pengguna tersebut di tabel `auth_sessions` serta mencegah penghapusan akun HRD aktif terakhir (`LAST_HRD_PROTECTED`).

---

## 5. Catatan Keamanan Geolocation & Privasi

- **Validasi Server-Side**: Seluruh perhitungan jarak Haversine, pengecekan batas radius kantor (`radius_meters`), jam absensi resmi (`Asia/Jakarta`), dan status keterlambatan dihitung di backend.
- **Keterbatasan GPS Browser & Mitigasi Tambahan**: Geolocation API browser bergantung pada sensor perangkat dan tidak dapat diklaim 100% kebal terhadap rekayasa GPS tingkat sistem operasi. Untuk memitigasi risiko tersebut, aplikasi menyediakan:
  - Deteksi akurasi tidak wajar & peringatan akurasi rendah (`max_gps_accuracy_meters`).
  - Deteksi selisih waktu perangkat vs waktu server (`> 5 menit`).
  - Opsi kebijakan **Wajib Foto Selfie** saat check-in.
  - Opsi kebijakan **Kode QR Dinamis Kantor** (`GP-XXXXXX` yang berganti setiap 5 menit).
  - Panel khusus **Indikator Aktivitas Mencurigakan** di Dashboard HRD.
- **Privasi & Retensi Lokasi**: Aplikasi tidak melacak lokasi latar belakang secara terus-menerus. Koordinat hanya diambil saat tombol Check-in/Check-out ditekan, dan HRD dapat menjalankan pembersihan koordinat lama sesuai masa retensi (`location_retention_days`).

---

## 6. Menjalankan Pengujian & Deployment

- **Menjalankan Unit & Security Tests**:
  ```bash
  npm test
  ```
- **Pemeriksaan Tipe TypeScript**:
  ```bash
  npm run lint
  ```
- **Build & Menjalankan Server Produksi**:
  ```bash
  npm run build
  npm start
  ```
