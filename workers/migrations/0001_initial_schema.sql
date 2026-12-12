-- ============================================================================
-- GENERASI PUTRA RIMBA - SKEMA DATABASE CLOUDFLARE D1 (TAHAP 1 - LENGKAP 14 TABEL)
-- Catatan: Tidak terdapat tabel absensi atau kehadiran sesuai ketentuan.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Tabel Akun Pengguna (Tanpa kolom email sesuai ketentuan login username + password)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ketua', 'pengurus', 'bendahara', 'anggota')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- 2. Tabel Data Anggota Karang Taruna
CREATE TABLE IF NOT EXISTS anggota (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  nama_lengkap TEXT NOT NULL,
  nama_panggilan TEXT,
  no_hp TEXT,
  alamat_rt TEXT,
  tempat_lahir TEXT,
  tanggal_lahir TEXT,
  jenis_kelamin TEXT CHECK (jenis_kelamin IN ('Laki-laki', 'Perempuan') OR jenis_kelamin IS NULL),
  jabatan TEXT NOT NULL DEFAULT 'Anggota',
  tahun_bergabung INTEGER,
  status_keanggotaan TEXT NOT NULL DEFAULT 'Aktif' CHECK (status_keanggotaan IN ('Aktif', 'Nonaktif')),
  foto_url TEXT,
  drive_file_id TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_anggota_nama ON anggota(nama_lengkap);
CREATE INDEX IF NOT EXISTS idx_anggota_jabatan ON anggota(jabatan);
CREATE INDEX IF NOT EXISTS idx_anggota_status ON anggota(status_keanggotaan);

-- 3. Tabel Agenda dan Kegiatan (Tahap 2)
CREATE TABLE IF NOT EXISTS agenda (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  deskripsi TEXT,
  tanggal_mulai TEXT NOT NULL,
  jam_mulai TEXT,
  jam_selesai TEXT,
  lokasi TEXT,
  penanggung_jawab TEXT,
  kategori TEXT,
  foto_url TEXT,
  drive_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'Akan datang' CHECK (status IN ('Akan datang', 'Berlangsung', 'Selesai', 'Dibatalkan')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_agenda_tanggal ON agenda(tanggal_mulai);
CREATE INDEX IF NOT EXISTS idx_agenda_status ON agenda(status);

-- 4. Tabel Pengumuman dan Informasi (Tahap 2)
CREATE TABLE IF NOT EXISTS pengumuman (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  is_penting INTEGER NOT NULL DEFAULT 0 CHECK (is_penting IN (0, 1)),
  lampiran_url TEXT,
  drive_file_id TEXT,
  tanggal_publikasi TEXT NOT NULL DEFAULT (datetime('now')),
  penulis_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_pengumuman_tanggal ON pengumuman(tanggal_publikasi);

-- 5. Tabel Kas Organisasi (Tahap 3)
CREATE TABLE IF NOT EXISTS kas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL CHECK (jenis IN ('masuk', 'keluar', 'penyesuaian')),
  kategori TEXT NOT NULL,
  tanggal_transaksi TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal >= 0),
  keterangan TEXT NOT NULL,
  sumber_atau_tujuan TEXT,
  referensi_koreksi_id INTEGER REFERENCES kas(id) ON DELETE SET NULL,
  bukti_url TEXT,
  drive_file_id TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_kas_tanggal ON kas(tanggal_transaksi);
CREATE INDEX IF NOT EXISTS idx_kas_jenis ON kas(jenis);

-- 6. Tabel Galeri Kegiatan (Tahap 2)
CREATE TABLE IF NOT EXISTS galeri (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul_album TEXT NOT NULL,
  deskripsi TEXT,
  tanggal_dokumentasi TEXT NOT NULL,
  tahun INTEGER NOT NULL,
  media_tipe TEXT NOT NULL DEFAULT 'foto' CHECK (media_tipe IN ('foto', 'video')),
  media_url TEXT,
  drive_file_id TEXT,
  keterangan_foto TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_galeri_tahun ON galeri(tahun);

-- 7. Tabel Struktur Organisasi (Tahap 2)
CREATE TABLE IF NOT EXISTS struktur_organisasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  anggota_id INTEGER REFERENCES anggota(id) ON DELETE SET NULL,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  bidang TEXT,
  deskripsi_tugas TEXT,
  periode TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 0,
  foto_url TEXT,
  drive_file_id TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8. Tabel Dokumen dan Arsip Surat (Tahap 4)
CREATE TABLE IF NOT EXISTS dokumen (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (kategori IN ('surat_masuk', 'surat_keluar', 'ad_art', 'sk_kepengurusan', 'laporan', 'lainnya')),
  nomor_dokumen TEXT,
  tanggal_dokumen TEXT,
  deskripsi TEXT,
  visibilitas TEXT NOT NULL DEFAULT 'semua' CHECK (visibilitas IN ('semua', 'pengurus', 'ketua')),
  file_url TEXT,
  drive_file_id TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 9. Tabel Inventaris Barang (Tahap 4)
CREATE TABLE IF NOT EXISTS inventaris (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_barang TEXT UNIQUE,
  nama_barang TEXT NOT NULL,
  kategori TEXT,
  jumlah_total INTEGER NOT NULL DEFAULT 1 CHECK (jumlah_total >= 0),
  jumlah_tersedia INTEGER NOT NULL DEFAULT 1 CHECK (jumlah_tersedia >= 0),
  kondisi TEXT NOT NULL DEFAULT 'Baik' CHECK (kondisi IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
  lokasi_simpan TEXT,
  keterangan TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 10. Tabel Peminjaman Barang (Tahap 4)
CREATE TABLE IF NOT EXISTS peminjaman (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventaris_id INTEGER NOT NULL REFERENCES inventaris(id) ON DELETE RESTRICT,
  peminjam_nama TEXT NOT NULL,
  peminjam_anggota_id INTEGER REFERENCES anggota(id) ON DELETE SET NULL,
  jumlah INTEGER NOT NULL DEFAULT 1 CHECK (jumlah > 0),
  tanggal_pinjam TEXT NOT NULL,
  tanggal_rencana_kembali TEXT,
  tanggal_kembali TEXT,
  status TEXT NOT NULL DEFAULT 'Dipinjam' CHECK (status IN ('Dipinjam', 'Dikembalikan', 'Terlambat')),
  catatan TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 11. Tabel Program Kerja (Tahap 4)
CREATE TABLE IF NOT EXISTS program_kerja (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_program TEXT NOT NULL,
  bidang TEXT,
  deskripsi TEXT,
  target_waktu TEXT,
  penanggung_jawab TEXT,
  progres_persen INTEGER NOT NULL DEFAULT 0 CHECK (progres_persen >= 0 AND progres_persen <= 100),
  status TEXT NOT NULL DEFAULT 'Direncanakan' CHECK (status IN ('Direncanakan', 'Berjalan', 'Selesai', 'Ditunda')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- (Tidak terdapat tabel absensi, kehadiran, maupun aspirasi sesuai ketentuan sistem)

-- 13. Tabel Pengaturan Organisasi & Integrasi
CREATE TABLE IF NOT EXISTS pengaturan (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 14. Tabel Log Aktivitas (Audit Trail)
CREATE TABLE IF NOT EXISTS log_aktivitas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT,
  role TEXT,
  aksi TEXT NOT NULL,
  modul TEXT NOT NULL,
  detail TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_log_created_at ON log_aktivitas(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_log_modul ON log_aktivitas(modul);

-- Tabel Sesi Autentikasi Aman (Token di-hash, tidak pernah disimpan polos)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- Tabel Pembatasan Percobaan Login (Rate Limiting)
CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pengaturan awal organisasi (non-rahasia)
INSERT OR IGNORE INTO pengaturan (key, value) VALUES
  ('nama_organisasi', 'GENERASI PUTRA RIMBA'),
  ('tingkat_organisasi', 'Karang Taruna Tingkat Dusun'),
  ('status_drive', 'BELUM_TERHUBUNG'),
  ('tahap_aktif', 'TAHAP_1');
