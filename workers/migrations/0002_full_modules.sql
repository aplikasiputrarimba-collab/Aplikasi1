-- ============================================================================
-- GENERASI PUTRA RIMBA - MIGRASI LENGKAP SELURUH MODUL (TAHAP FINAL)
-- Catatan: Tidak terdapat tabel absensi, kehadiran, maupun aspirasi.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- Hapus tabel aspirasi jika pernah dibuat pada tahap awal
DROP TABLE IF EXISTS aspirasi;

-- 1. Pembaruan Tabel Anggota (Nomor Identitas & Tanggal Bergabung)
ALTER TABLE anggota ADD COLUMN nomor_identitas TEXT;
ALTER TABLE anggota ADD COLUMN tanggal_bergabung TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_anggota_nomor_identitas ON anggota(nomor_identitas);

-- 2. Riwayat Perubahan Pengurus / Struktur Organisasi
CREATE TABLE IF NOT EXISTS struktur_riwayat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  struktur_id INTEGER REFERENCES struktur_organisasi(id) ON DELETE SET NULL,
  anggota_id_lama INTEGER REFERENCES anggota(id) ON DELETE SET NULL,
  nama_lama TEXT,
  anggota_id_baru INTEGER REFERENCES anggota(id) ON DELETE SET NULL,
  nama_baru TEXT,
  jabatan TEXT NOT NULL,
  periode TEXT NOT NULL,
  alasan_perubahan TEXT,
  diubah_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Pembaruan Tabel Agenda (Dokumentasi)
ALTER TABLE agenda ADD COLUMN dokumentasi_url TEXT;
ALTER TABLE agenda ADD COLUMN dokumentasi_drive_id TEXT;

-- 4. Pembaruan Tabel Program Kerja (Target, Anggaran, Hasil, Dokumentasi)
ALTER TABLE program_kerja ADD COLUMN target TEXT;
ALTER TABLE program_kerja ADD COLUMN anggaran_rencana INTEGER NOT NULL DEFAULT 0;
ALTER TABLE program_kerja ADD COLUMN laporan_hasil TEXT;
ALTER TABLE program_kerja ADD COLUMN dokumentasi_url TEXT;
ALTER TABLE program_kerja ADD COLUMN dokumentasi_drive_id TEXT;

-- 5. Pembaruan Tabel Pengumuman (Status Draft/Diterbitkan, Nama Lampiran)
ALTER TABLE pengumuman ADD COLUMN status TEXT NOT NULL DEFAULT 'diterbitkan';
ALTER TABLE pengumuman ADD COLUMN lampiran_nama TEXT;
ALTER TABLE pengumuman ADD COLUMN updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- 6. Kategori Kas Organisasi
CREATE TABLE IF NOT EXISTS kategori_kas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('masuk', 'keluar')),
  is_default INTEGER NOT NULL DEFAULT 1 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(nama, jenis)
);

INSERT OR IGNORE INTO kategori_kas (nama, jenis, is_default) VALUES
  ('Iuran anggota', 'masuk', 1),
  ('Sumbangan', 'masuk', 1),
  ('Bantuan', 'masuk', 1),
  ('Pendapatan kegiatan', 'masuk', 1),
  ('Sumber pemasukan lainnya', 'masuk', 1),
  ('Operasional organisasi', 'keluar', 1),
  ('Kegiatan', 'keluar', 1),
  ('Pembelian perlengkapan', 'keluar', 1),
  ('Konsumsi', 'keluar', 1),
  ('Pengeluaran lainnya', 'keluar', 1);

-- 7. Pembaruan Tabel Kas & Log Perubahan Kas
ALTER TABLE kas ADD COLUMN nomor_transaksi TEXT;
ALTER TABLE kas ADD COLUMN kategori_id INTEGER REFERENCES kategori_kas(id) ON DELETE SET NULL;
ALTER TABLE kas ADD COLUMN penanggung_jawab TEXT;
ALTER TABLE kas ADD COLUMN status TEXT NOT NULL DEFAULT 'sah';
ALTER TABLE kas ADD COLUMN transaksi_asal_id INTEGER REFERENCES kas(id) ON DELETE SET NULL;
ALTER TABLE kas ADD COLUMN idempotency_key TEXT;
ALTER TABLE kas ADD COLUMN updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_kas_nomor_transaksi ON kas(nomor_transaksi);
CREATE UNIQUE INDEX IF NOT EXISTS idx_kas_idempotency ON kas(idempotency_key);

CREATE TABLE IF NOT EXISTS kas_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kas_id INTEGER NOT NULL REFERENCES kas(id) ON DELETE CASCADE,
  aksi TEXT NOT NULL,
  ringkasan_sebelum TEXT,
  ringkasan_sesudah TEXT,
  alasan TEXT,
  diubah_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8. Pembaruan Tabel Galeri
ALTER TABLE galeri ADD COLUMN kategori TEXT DEFAULT 'Kegiatan';
ALTER TABLE galeri ADD COLUMN updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- 9. Pembaruan Tabel Dokumen Organisasi (Versi, Metadata File, Kategori Lengkap)
DROP TABLE IF EXISTS dokumen;
CREATE TABLE IF NOT EXISTS dokumen (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (
    kategori IN (
      'AD/ART',
      'SK Kepengurusan',
      'Peraturan Organisasi',
      'Proposal',
      'Laporan Kegiatan',
      'Lainnya'
    )
  ),
  nomor_dokumen TEXT,
  tanggal_dokumen TEXT,
  versi TEXT NOT NULL DEFAULT 'v1.0',
  deskripsi TEXT,
  visibilitas TEXT NOT NULL DEFAULT 'semua' CHECK (visibilitas IN ('semua', 'pengurus', 'ketua')),
  file_name TEXT,
  mime_type TEXT,
  file_size INTEGER,
  file_url TEXT,
  drive_file_id TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dokumen_kategori ON dokumen(kategori);

-- 10. Tabel Surat Masuk & Surat Keluar
CREATE TABLE IF NOT EXISTS surat_masuk (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor_surat TEXT NOT NULL,
  tanggal_surat TEXT NOT NULL,
  tanggal_diterima TEXT NOT NULL,
  pengirim TEXT NOT NULL,
  perihal TEXT NOT NULL,
  ringkasan TEXT,
  lampiran_nama TEXT,
  lampiran_url TEXT,
  drive_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'Diterima' CHECK (status IN ('Diterima', 'Ditindaklanjuti', 'Diarsipkan')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_surat_masuk_tanggal ON surat_masuk(tanggal_diterima DESC);

CREATE TABLE IF NOT EXISTS surat_keluar (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor_surat TEXT NOT NULL,
  tanggal_surat TEXT NOT NULL,
  tujuan TEXT NOT NULL,
  perihal TEXT NOT NULL,
  ringkasan TEXT,
  penanggung_jawab TEXT,
  lampiran_nama TEXT,
  lampiran_url TEXT,
  drive_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'Terkirim' CHECK (status IN ('Draft', 'Terkirim', 'Diarsipkan')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_surat_keluar_tanggal ON surat_keluar(tanggal_surat DESC);

-- 11. Pembaruan Tabel Inventaris & Log Inventaris
ALTER TABLE inventaris ADD COLUMN tanggal_pembelian TEXT;
ALTER TABLE inventaris ADD COLUMN status_arsip TEXT NOT NULL DEFAULT 'aktif';

CREATE TABLE IF NOT EXISTS inventaris_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventaris_id INTEGER NOT NULL REFERENCES inventaris(id) ON DELETE CASCADE,
  aksi TEXT NOT NULL,
  catatan TEXT,
  diubah_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 12. Pembaruan Tabel Peminjaman Barang (Persetujuan & Kondisi Kembali)
DROP TABLE IF EXISTS peminjaman;
CREATE TABLE IF NOT EXISTS peminjaman (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventaris_id INTEGER NOT NULL REFERENCES inventaris(id) ON DELETE RESTRICT,
  peminjam_nama TEXT NOT NULL,
  peminjam_kontak TEXT,
  peminjam_anggota_id INTEGER REFERENCES anggota(id) ON DELETE SET NULL,
  jumlah INTEGER NOT NULL DEFAULT 1 CHECK (jumlah > 0),
  tanggal_pinjam TEXT NOT NULL,
  tanggal_rencana_kembali TEXT,
  tanggal_kembali TEXT,
  status TEXT NOT NULL DEFAULT 'Diajukan' CHECK (
    status IN ('Diajukan', 'Disetujui', 'Dipinjam', 'Dikembalikan', 'Ditolak', 'Terlambat')
  ),
  kondisi_kembali TEXT,
  catatan TEXT,
  disetujui_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL,
  waktu_persetujuan TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peminjaman_status ON peminjaman(status);

-- 13. Tabel Riwayat Backup Database (Maksimal 30 Snapshot Dikelola Aplikasi)
CREATE TABLE IF NOT EXISTS backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  storage_mode TEXT NOT NULL CHECK (storage_mode IN ('google_drive', 'local_preview', 'd1_snapshot')),
  drive_file_id TEXT,
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  record_counts_json TEXT,
  snapshot_json TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'cron_24h')),
  status TEXT NOT NULL DEFAULT 'berhasil' CHECK (status IN ('berhasil', 'gagal')),
  catatan TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 14. Pengaturan Lengkap Organisasi
INSERT OR IGNORE INTO pengaturan (key, value) VALUES
  ('alamat_organisasi', 'Dusun Rimba, Desa Makmur'),
  ('kontak_organisasi', '-'),
  ('periode_kepengurusan', '2025–2028'),
  ('logo_url', ''),
  ('logo_drive_file_id', ''),
  ('akses_kas_anggota', 'ringkasan'),
  ('drive_folder_ids', '{}'),
  ('backup_terakhir', '');

UPDATE pengaturan SET value = 'LENGKAP' WHERE key = 'tahap_aktif';
