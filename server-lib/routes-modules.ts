import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Express, NextFunction, Request, Response } from 'express';
import type { UserRole } from '../src/types/app.ts';
import {
  BACKUP_ROOT,
  UPLOAD_ROOT,
  deleteFromStorage,
  isGoogleDriveConfigured,
  parseValidatedUpload,
  streamDriveFile,
  uploadToStorage,
  type UploadFolderKey,
} from './storage.ts';

export interface AuthContext {
  userId: number;
  username: string;
  role: UserRole;
  sessionId: string;
  csrfToken: string;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
}

interface ModuleRouterDeps {
  app: Express;
  db: DatabaseSync;
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireRoles: (...roles: UserRole[]) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  cleanOptionalText: (val: unknown, maxLen?: number) => string | null;
  getClientIp: (req: Request) => string;
  logActivity: (params: {
    userId: number | null;
    username: string | null;
    role: string | null;
    aksi: string;
    modul: string;
    detail: string | null;
    ipAddress: string;
  }) => void;
}

const VALID_UPLOAD_FOLDERS = new Set<UploadFolderKey>([
  'foto_profil',
  'galeri',
  'dokumen',
  'bukti_kas',
  'backup',
  'agenda',
  'surat',
  'logo',
]);

const VALID_DOKUMEN_KATEGORI = new Set([
  'AD/ART',
  'SK Kepengurusan',
  'Peraturan Organisasi',
  'Proposal',
  'Laporan Kegiatan',
  'Lainnya',
]);

export function getOrgSettingsMap(db: DatabaseSync): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM pengaturan').all() as { key: string; value: string }[];
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export function getPublicOrgInfo(db: DatabaseSync) {
  const s = getOrgSettingsMap(db);
  const aksesRaw = s.akses_kas_anggota;
  const akses = aksesRaw === 'semua' || aksesRaw === 'tertutup' ? aksesRaw : 'ringkasan';
  return {
    nama_organisasi: s.nama_organisasi || 'GENERASI PUTRA RIMBA',
    tingkat_organisasi: s.tingkat_organisasi || 'Karang Taruna Tingkat Dusun',
    alamat_organisasi: s.alamat_organisasi || 'Dusun Rimba, Desa Makmur',
    kontak_organisasi: s.kontak_organisasi || '-',
    periode_kepengurusan: s.periode_kepengurusan || '2025–2028',
    logo_url: s.logo_url || '',
    akses_kas_anggota: akses as 'semua' | 'ringkasan' | 'tertutup',
  };
}

function generateNomorTransaksi(db: DatabaseSync, jenis: 'masuk' | 'keluar' | 'penyesuaian'): string {
  const prefix = jenis === 'masuk' ? 'IN' : jenis === 'keluar' ? 'OUT' : 'ADJ';
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const countRow = db.prepare('SELECT COUNT(*) AS c FROM kas').get() as { c: number };
  const seq = String(countRow.c + 1).padStart(4, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `KAS-${prefix}-${ym}-${seq}-${rand}`;
}

function computeKasSummary(db: DatabaseSync) {
  const totals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' THEN nominal ELSE 0 END), 0) AS total_masuk,
         COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' THEN nominal ELSE 0 END), 0) AS total_keluar,
         COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' AND strftime('%Y-%m', tanggal_transaksi) = strftime('%Y-%m', 'now') THEN nominal ELSE 0 END), 0) AS bulan_masuk,
         COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' AND strftime('%Y-%m', tanggal_transaksi) = strftime('%Y-%m', 'now') THEN nominal ELSE 0 END), 0) AS bulan_keluar
       FROM kas`
    )
    .get() as {
    total_masuk: number;
    total_keluar: number;
    bulan_masuk: number;
    bulan_keluar: number;
  };
  return {
    totalMasuk: totals.total_masuk,
    totalKeluar: totals.total_keluar,
    bulanMasuk: totals.bulan_masuk,
    bulanKeluar: totals.bulan_keluar,
    saldo: totals.total_masuk - totals.total_keluar,
  };
}

function buildCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  // Cegah formula CSV injection di Excel
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createDatabaseBackupSnapshot(
  db: DatabaseSync,
  params: { userId: number | null; username: string | null; triggerType: 'manual' | 'cron_24h' }
) {
  const tables = [
    'users',
    'anggota',
    'struktur_organisasi',
    'struktur_riwayat',
    'agenda',
    'program_kerja',
    'pengumuman',
    'kategori_kas',
    'kas',
    'kas_log',
    'galeri',
    'dokumen',
    'surat_masuk',
    'surat_keluar',
    'inventaris',
    'inventaris_log',
    'peminjaman',
    'pengaturan',
    'log_aktivitas',
  ] as const;

  const data: Record<string, unknown[]> = {};
  const recordCounts: Record<string, number> = {};

  for (const table of tables) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as unknown[];
    data[table] = rows;
    recordCounts[table] = rows.length;
  }

  const payloadObj = {
    app: 'GENERASI PUTRA RIMBA',
    schema_version: '2.0',
    created_at: new Date().toISOString(),
    trigger_type: params.triggerType,
    created_by: params.username || 'system',
    record_counts: recordCounts,
    data,
  };

  const snapshotJson = JSON.stringify(payloadObj);
  const checksum = crypto.createHash('sha256').update(snapshotJson).digest('hex');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `backup-gpr-${stamp}.json`;
  const fileSize = Buffer.byteLength(snapshotJson, 'utf8');

  return {
    fileName,
    snapshotJson,
    checksum,
    fileSize,
    recordCountsJson: JSON.stringify(recordCounts),
  };
}

export function registerModuleRoutes(deps: ModuleRouterDeps): void {
  const { app, db, requireAuth, requireRoles, cleanOptionalText, getClientIp, logActivity } = deps;

  // ============================================================================
  // 1. UNGGAH & AKSES FILE AMAN (TERAUTENTIKASI + PEMBATASAN EKSTENSI)
  // ============================================================================
  app.post('/api/uploads', requireAuth, async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const folderRaw = String(req.body?.folder || 'dokumen') as UploadFolderKey;
    if (!VALID_UPLOAD_FOLDERS.has(folderRaw)) {
      res.status(400).json({ error: 'Folder tujuan unggahan tidak valid.' });
      return;
    }

    // Cek hak akses folder unggah
    if (folderRaw === 'logo' && auth.role !== 'ketua') {
      res.status(403).json({ error: 'Hanya Ketua yang dapat mengubah logo organisasi.' });
      return;
    }
    if (folderRaw === 'bukti_kas' && auth.role !== 'ketua' && auth.role !== 'bendahara') {
      res.status(403).json({ error: 'Hanya Ketua dan Bendahara yang dapat mengunggah bukti kas.' });
      return;
    }
    if (
      (folderRaw === 'galeri' ||
        folderRaw === 'agenda' ||
        folderRaw === 'dokumen' ||
        folderRaw === 'surat') &&
      auth.role !== 'ketua' &&
      auth.role !== 'pengurus'
    ) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengunggah file pada modul ini.' });
      return;
    }

    const imageOnly =
      folderRaw === 'foto_profil' ||
      folderRaw === 'galeri' ||
      folderRaw === 'agenda' ||
      folderRaw === 'logo';

    try {
      const parsed = parseValidatedUpload({
        fileName: req.body?.fileName,
        mimeType: req.body?.mimeType,
        dataBase64: req.body?.dataBase64,
        imageOnly,
      });

      const uploaded = await uploadToStorage({
        db,
        folder: folderRaw,
        buffer: parsed.buffer,
        fileName: parsed.safeOriginalName,
        mimeType: parsed.mime,
      });

      res.status(201).json({
        file_url: uploaded.fileUrl,
        drive_file_id: uploaded.driveFileId,
        file_name: parsed.safeOriginalName,
        mime_type: parsed.mime,
        file_size: uploaded.fileSize,
        storage_mode: uploaded.storageMode,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memproses file unggahan.',
      });
    }
  });

  // Akses file lokal aman (dengan path confinement & cek hak akses dokumen)
  app.get('/api/files/local/:folder/:filename', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const folder = String(req.params.folder || '') as UploadFolderKey;
    const filename = String(req.params.filename || '');

    if (!VALID_UPLOAD_FOLDERS.has(folder) || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parameter file tidak valid.' });
      return;
    }

    const fileUrlPrefix = `/api/files/local/${folder}/${filename}`;
    if (folder === 'dokumen') {
      const doc = db
        .prepare('SELECT visibilitas FROM dokumen WHERE file_url LIKE ?')
        .get(`${fileUrlPrefix}%`) as { visibilitas: string } | undefined;
      if (doc) {
        if (doc.visibilitas === 'ketua' && auth.role !== 'ketua') {
          res.status(403).json({ error: 'Dokumen ini khusus untuk Ketua.' });
          return;
        }
        if (doc.visibilitas === 'pengurus' && auth.role !== 'ketua' && auth.role !== 'pengurus') {
          res.status(403).json({ error: 'Dokumen ini khusus untuk Ketua dan Pengurus.' });
          return;
        }
      }
    }

    const folderDir = path.resolve(UPLOAD_ROOT, folder);
    const targetPath = path.resolve(folderDir, filename);
    if (!targetPath.startsWith(folderDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'File tidak ditemukan.' });
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    const isInline = ext === '.jpg' || ext === '.png' || ext === '.webp' || ext === '.pdf';
    const rawName = typeof req.query.name === 'string' ? req.query.name : filename;
    const safeDispName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${safeDispName}"`
    );
    res.sendFile(targetPath);
  });

  // Akses file Google Drive via proxy terautentikasi
  app.get('/api/files/drive/:fileId', requireAuth, async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const fileId = String(req.params.fileId || '');
    if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
      res.status(400).json({ error: 'ID file Google Drive tidak valid.' });
      return;
    }

    const doc = db
      .prepare('SELECT visibilitas FROM dokumen WHERE drive_file_id = ?')
      .get(fileId) as { visibilitas: string } | undefined;
    if (doc) {
      if (doc.visibilitas === 'ketua' && auth.role !== 'ketua') {
        res.status(403).json({ error: 'Dokumen ini khusus untuk Ketua.' });
        return;
      }
      if (doc.visibilitas === 'pengurus' && auth.role !== 'ketua' && auth.role !== 'pengurus') {
        res.status(403).json({ error: 'Dokumen ini khusus untuk Ketua dan Pengurus.' });
        return;
      }
    }

    if (!isGoogleDriveConfigured()) {
      res.status(503).json({ error: 'Koneksi Google Drive belum dikonfigurasi pada server.' });
      return;
    }

    try {
      const streamed = await streamDriveFile(fileId);
      if (streamed.status !== 200) {
        res.status(streamed.status).json({ error: 'File tidak ditemukan di Google Drive.' });
        return;
      }
      const rawName = typeof req.query.name === 'string' ? req.query.name : fileId;
      const safeDispName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const isInline =
        streamed.contentType.startsWith('image/') || streamed.contentType === 'application/pdf';
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', streamed.contentType);
      res.setHeader(
        'Content-Disposition',
        `${isInline ? 'inline' : 'attachment'}; filename="${safeDispName}"`
      );
      res.send(streamed.body);
    } catch {
      res.status(502).json({ error: 'Gagal mengambil file dari Google Drive.' });
    }
  });

  // ============================================================================
  // 2. STRUKTUR ORGANISASI & RIWAYAT PENGURUS
  // ============================================================================
  app.get('/api/struktur', requireAuth, (_req, res) => {
    const positions = db
      .prepare(
        `SELECT s.*, a.no_hp AS anggota_no_hp, a.foto_url AS anggota_foto_url
         FROM struktur_organisasi s
         LEFT JOIN anggota a ON a.id = s.anggota_id
         ORDER BY s.urutan ASC, s.id ASC`
      )
      .all()
      .map((row: Record<string, unknown>) => ({
        ...row,
        foto_url: row.foto_url || row.anggota_foto_url || null,
      }));

    const history = db
      .prepare(
        `SELECT r.*, u.username AS diubah_oleh_username
         FROM struktur_riwayat r
         LEFT JOIN users u ON u.id = r.diubah_oleh
         ORDER BY r.id DESC
         LIMIT 50`
      )
      .all();

    res.json({ positions, history });
  });

  app.post('/api/struktur', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const jabatan = cleanOptionalText(req.body?.jabatan, 100);
    const namaManual = cleanOptionalText(req.body?.nama, 100);
    const anggotaId = req.body?.anggota_id ? Number(req.body.anggota_id) : null;
    const bidang = cleanOptionalText(req.body?.bidang, 100);
    const deskripsiTugas = cleanOptionalText(req.body?.deskripsi_tugas, 600);
    const periode = cleanOptionalText(req.body?.periode, 40) || getPublicOrgInfo(db).periode_kepengurusan;
    const urutan = Number.isFinite(Number(req.body?.urutan)) ? Number(req.body.urutan) : 10;

    if (!jabatan) {
      res.status(400).json({ error: 'Nama jabatan wajib diisi.' });
      return;
    }

    let resolvedNama = namaManual || '';
    let resolvedFoto: string | null = null;
    if (anggotaId) {
      const m = db
        .prepare('SELECT id, nama_lengkap, foto_url FROM anggota WHERE id = ?')
        .get(anggotaId) as { id: number; nama_lengkap: string; foto_url: string | null } | undefined;
      if (!m) {
        res.status(404).json({ error: 'Anggota yang dipilih tidak ditemukan.' });
        return;
      }
      resolvedNama = m.nama_lengkap;
      resolvedFoto = m.foto_url;
    }
    if (!resolvedNama) {
      res.status(400).json({ error: 'Pilih anggota atau masukkan nama pejabat.' });
      return;
    }

    const r = db
      .prepare(
        `INSERT INTO struktur_organisasi (anggota_id, nama, jabatan, bidang, deskripsi_tugas, periode, urutan, foto_url, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(anggotaId, resolvedNama, jabatan, bidang, deskripsiTugas, periode, urutan, resolvedFoto, auth.userId, auth.userId);

    const createdId = Number(r.lastInsertRowid);
    db.prepare(
      `INSERT INTO struktur_riwayat (struktur_id, anggota_id_baru, nama_baru, jabatan, periode, alasan_perubahan, diubah_oleh)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(createdId, anggotaId, resolvedNama, jabatan, periode, 'Penetapan jabatan baru', auth.userId);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Tambah Struktur Jabatan',
      modul: 'Struktur Organisasi',
      detail: `Menetapkan ${resolvedNama} sebagai ${jabatan} (${periode}).`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ id: createdId });
  });

  app.put('/api/struktur/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM struktur_organisasi WHERE id = ?').get(id) as
      | { id: number; anggota_id: number | null; nama: string; jabatan: string; periode: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Jabatan struktur tidak ditemukan.' });
      return;
    }

    const jabatan = cleanOptionalText(req.body?.jabatan, 100) || existing.jabatan;
    const anggotaId = req.body?.anggota_id ? Number(req.body.anggota_id) : null;
    const namaManual = cleanOptionalText(req.body?.nama, 100);
    const bidang = cleanOptionalText(req.body?.bidang, 100);
    const deskripsiTugas = cleanOptionalText(req.body?.deskripsi_tugas, 600);
    const periode = cleanOptionalText(req.body?.periode, 40) || existing.periode;
    const urutan = Number.isFinite(Number(req.body?.urutan)) ? Number(req.body.urutan) : 10;
    const alasan = cleanOptionalText(req.body?.alasan_perubahan, 250) || 'Pembaruan struktur pengurus';

    let resolvedNama = namaManual || existing.nama;
    let resolvedFoto: string | null = null;
    if (anggotaId) {
      const m = db
        .prepare('SELECT id, nama_lengkap, foto_url FROM anggota WHERE id = ?')
        .get(anggotaId) as { id: number; nama_lengkap: string; foto_url: string | null } | undefined;
      if (!m) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }
      resolvedNama = m.nama_lengkap;
      resolvedFoto = m.foto_url;
    }

    db.prepare(
      `UPDATE struktur_organisasi
       SET anggota_id = ?, nama = ?, jabatan = ?, bidang = ?, deskripsi_tugas = ?,
           periode = ?, urutan = ?, foto_url = COALESCE(?, foto_url), updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(anggotaId, resolvedNama, jabatan, bidang, deskripsiTugas, periode, urutan, resolvedFoto, auth.userId, id);

    if (existing.nama !== resolvedNama || existing.anggota_id !== anggotaId || existing.jabatan !== jabatan) {
      db.prepare(
        `INSERT INTO struktur_riwayat (struktur_id, anggota_id_lama, nama_lama, anggota_id_baru, nama_baru, jabatan, periode, alasan_perubahan, diubah_oleh)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, existing.anggota_id, existing.nama, anggotaId, resolvedNama, jabatan, periode, alasan, auth.userId);
    }

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Struktur Jabatan',
      modul: 'Struktur Organisasi',
      detail: `Memperbarui ${jabatan}: ${resolvedNama}.`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  });

  app.delete('/api/struktur/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, nama, jabatan, anggota_id, periode FROM struktur_organisasi WHERE id = ?').get(id) as
      | { id: number; nama: string; jabatan: string; anggota_id: number | null; periode: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Posisi struktur tidak ditemukan.' });
      return;
    }

    db.prepare(
      `INSERT INTO struktur_riwayat (struktur_id, anggota_id_lama, nama_lama, jabatan, periode, alasan_perubahan, diubah_oleh)
       VALUES (?, ?, ?, ?, ?, 'Jabatan dihapus dari struktur aktif', ?)`
    ).run(id, existing.anggota_id, existing.nama, existing.jabatan, existing.periode, auth.userId);

    db.prepare('DELETE FROM struktur_organisasi WHERE id = ?').run(id);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Struktur Jabatan',
      modul: 'Struktur Organisasi',
      detail: `Menghapus posisi ${existing.jabatan} (${existing.nama}).`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 3. AGENDA & KEGIATAN
  // ============================================================================
  app.get('/api/agenda', requireAuth, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (q) {
      const p = `%${q}%`;
      clauses.push("(judul LIKE ? OR COALESCE(lokasi, '') LIKE ? OR COALESCE(penanggung_jawab, '') LIKE ?)");
      params.push(p, p, p);
    }
    if (status && status !== 'Semua') {
      clauses.push('status = ?');
      params.push(status);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM agenda ${whereSql} ORDER BY tanggal_mulai DESC, id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/agenda', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const judul = cleanOptionalText(req.body?.judul, 140);
    const tanggalMulai = cleanOptionalText(req.body?.tanggal_mulai, 30);
    if (!judul || !tanggalMulai) {
      res.status(400).json({ error: 'Judul agenda dan tanggal pelaksanaan wajib diisi.' });
      return;
    }

    const allowedStatus = new Set(['Akan datang', 'Berlangsung', 'Selesai', 'Dibatalkan']);
    const status = allowedStatus.has(String(req.body?.status)) ? String(req.body.status) : 'Akan datang';

    const r = db
      .prepare(
        `INSERT INTO agenda (
           judul, deskripsi, tanggal_mulai, jam_mulai, jam_selesai, lokasi,
           penanggung_jawab, kategori, dokumentasi_url, dokumentasi_drive_id, status,
           created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        judul,
        cleanOptionalText(req.body?.deskripsi, 1500),
        tanggalMulai,
        cleanOptionalText(req.body?.jam_mulai, 15),
        cleanOptionalText(req.body?.jam_selesai, 15),
        cleanOptionalText(req.body?.lokasi, 150),
        cleanOptionalText(req.body?.penanggung_jawab, 100),
        cleanOptionalText(req.body?.kategori, 60) || 'Kegiatan Dusun',
        cleanOptionalText(req.body?.dokumentasi_url, 400),
        cleanOptionalText(req.body?.dokumentasi_drive_id, 150),
        status,
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Tambah Agenda',
      modul: 'Agenda & Kegiatan',
      detail: `Menambahkan agenda "${judul}" (${tanggalMulai}).`,
      ipAddress: getClientIp(req),
    });

    const item = db.prepare('SELECT * FROM agenda WHERE id = ?').get(Number(r.lastInsertRowid));
    res.status(201).json({ item });
  });

  app.put('/api/agenda/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, dokumentasi_url, dokumentasi_drive_id FROM agenda WHERE id = ?').get(id) as
      | { id: number; dokumentasi_url: string | null; dokumentasi_drive_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Agenda tidak ditemukan.' });
      return;
    }

    const judul = cleanOptionalText(req.body?.judul, 140);
    const tanggalMulai = cleanOptionalText(req.body?.tanggal_mulai, 30);
    if (!judul || !tanggalMulai) {
      res.status(400).json({ error: 'Judul dan tanggal pelaksanaan wajib diisi.' });
      return;
    }
    const allowedStatus = new Set(['Akan datang', 'Berlangsung', 'Selesai', 'Dibatalkan']);
    const status = allowedStatus.has(String(req.body?.status)) ? String(req.body.status) : 'Akan datang';
    const nextDocUrl = cleanOptionalText(req.body?.dokumentasi_url, 400) ?? existing.dokumentasi_url;
    const nextDocDrive = cleanOptionalText(req.body?.dokumentasi_drive_id, 150) ?? existing.dokumentasi_drive_id;

    db.prepare(
      `UPDATE agenda
       SET judul = ?, deskripsi = ?, tanggal_mulai = ?, jam_mulai = ?, jam_selesai = ?,
           lokasi = ?, penanggung_jawab = ?, kategori = ?, dokumentasi_url = ?, dokumentasi_drive_id = ?,
           status = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      judul,
      cleanOptionalText(req.body?.deskripsi, 1500),
      tanggalMulai,
      cleanOptionalText(req.body?.jam_mulai, 15),
      cleanOptionalText(req.body?.jam_selesai, 15),
      cleanOptionalText(req.body?.lokasi, 150),
      cleanOptionalText(req.body?.penanggung_jawab, 100),
      cleanOptionalText(req.body?.kategori, 60) || 'Kegiatan Dusun',
      nextDocUrl,
      nextDocDrive,
      status,
      auth.userId,
      id
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Agenda',
      modul: 'Agenda & Kegiatan',
      detail: `Memperbarui agenda "${judul}" (${status}).`,
      ipAddress: getClientIp(req),
    });

    const item = db.prepare('SELECT * FROM agenda WHERE id = ?').get(id);
    res.json({ item });
  });

  app.delete('/api/agenda/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, judul, dokumentasi_url, dokumentasi_drive_id FROM agenda WHERE id = ?').get(id) as
      | { id: number; judul: string; dokumentasi_url: string | null; dokumentasi_drive_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Agenda tidak ditemukan.' });
      return;
    }

    await deleteFromStorage(existing.dokumentasi_url, existing.dokumentasi_drive_id);
    db.prepare('DELETE FROM agenda WHERE id = ?').run(id);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Agenda',
      modul: 'Agenda & Kegiatan',
      detail: `Menghapus agenda "${existing.judul}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 4. PROGRAM KERJA ORGANISASI
  // ============================================================================
  app.get('/api/program-kerja', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (q) {
      const p = `%${q}%`;
      clauses.push("(nama_program LIKE ? OR COALESCE(bidang, '') LIKE ? OR COALESCE(penanggung_jawab, '') LIKE ?)");
      params.push(p, p, p);
    }
    if (status && status !== 'Semua') {
      clauses.push('status = ?');
      params.push(status);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM program_kerja ${whereSql} ORDER BY id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/program-kerja', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const namaProgram = cleanOptionalText(req.body?.nama_program, 160);
    if (!namaProgram) {
      res.status(400).json({ error: 'Nama program kerja wajib diisi.' });
      return;
    }
    const anggaran = Math.max(0, Math.round(Number(req.body?.anggaran_rencana) || 0));
    const progres = Math.min(100, Math.max(0, Math.round(Number(req.body?.progres_persen) || 0)));
    const allowedStatus = new Set(['Direncanakan', 'Berjalan', 'Selesai', 'Ditunda']);
    const status = allowedStatus.has(String(req.body?.status)) ? String(req.body.status) : 'Direncanakan';

    const r = db
      .prepare(
        `INSERT INTO program_kerja (
           nama_program, bidang, deskripsi, target, target_waktu, penanggung_jawab,
           anggaran_rencana, progres_persen, status, laporan_hasil, dokumentasi_url, dokumentasi_drive_id,
           created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        namaProgram,
        cleanOptionalText(req.body?.bidang, 100),
        cleanOptionalText(req.body?.deskripsi, 1500),
        cleanOptionalText(req.body?.target, 400),
        cleanOptionalText(req.body?.target_waktu, 80),
        cleanOptionalText(req.body?.penanggung_jawab, 100),
        anggaran,
        progres,
        status,
        cleanOptionalText(req.body?.laporan_hasil, 1500),
        cleanOptionalText(req.body?.dokumentasi_url, 400),
        cleanOptionalText(req.body?.dokumentasi_drive_id, 150),
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Tambah Program Kerja',
      modul: 'Program Kerja',
      detail: `Menambahkan program kerja "${namaProgram}".`,
      ipAddress: getClientIp(req),
    });

    const item = db.prepare('SELECT * FROM program_kerja WHERE id = ?').get(Number(r.lastInsertRowid));
    res.status(201).json({ item });
  });

  app.put('/api/program-kerja/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM program_kerja WHERE id = ?').get(id) as
      | { dokumentasi_url: string | null; dokumentasi_drive_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Program kerja tidak ditemukan.' });
      return;
    }

    const namaProgram = cleanOptionalText(req.body?.nama_program, 160);
    if (!namaProgram) {
      res.status(400).json({ error: 'Nama program kerja wajib diisi.' });
      return;
    }
    const anggaran = Math.max(0, Math.round(Number(req.body?.anggaran_rencana) || 0));
    const progres = Math.min(100, Math.max(0, Math.round(Number(req.body?.progres_persen) || 0)));
    const allowedStatus = new Set(['Direncanakan', 'Berjalan', 'Selesai', 'Ditunda']);
    const status = allowedStatus.has(String(req.body?.status)) ? String(req.body.status) : 'Direncanakan';

    db.prepare(
      `UPDATE program_kerja
       SET nama_program = ?, bidang = ?, deskripsi = ?, target = ?, target_waktu = ?,
           penanggung_jawab = ?, anggaran_rencana = ?, progres_persen = ?, status = ?,
           laporan_hasil = ?, dokumentasi_url = ?, dokumentasi_drive_id = ?,
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      namaProgram,
      cleanOptionalText(req.body?.bidang, 100),
      cleanOptionalText(req.body?.deskripsi, 1500),
      cleanOptionalText(req.body?.target, 400),
      cleanOptionalText(req.body?.target_waktu, 80),
      cleanOptionalText(req.body?.penanggung_jawab, 100),
      anggaran,
      progres,
      status,
      cleanOptionalText(req.body?.laporan_hasil, 1500),
      cleanOptionalText(req.body?.dokumentasi_url, 400) ?? existing.dokumentasi_url,
      cleanOptionalText(req.body?.dokumentasi_drive_id, 150) ?? existing.dokumentasi_drive_id,
      auth.userId,
      id
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Program Kerja',
      modul: 'Program Kerja',
      detail: `Memperbarui "${namaProgram}" (${status}, ${progres}%).`,
      ipAddress: getClientIp(req),
    });

    const item = db.prepare('SELECT * FROM program_kerja WHERE id = ?').get(id);
    res.json({ item });
  });

  app.delete('/api/program-kerja/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, nama_program, dokumentasi_url, dokumentasi_drive_id FROM program_kerja WHERE id = ?').get(id) as
      | { id: number; nama_program: string; dokumentasi_url: string | null; dokumentasi_drive_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Program kerja tidak ditemukan.' });
      return;
    }

    await deleteFromStorage(existing.dokumentasi_url, existing.dokumentasi_drive_id);
    db.prepare('DELETE FROM program_kerja WHERE id = ?').run(id);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Program Kerja',
      modul: 'Program Kerja',
      detail: `Menghapus program kerja "${existing.nama_program}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 5. PENGUMUMAN & INFORMASI
  // ============================================================================
  app.get('/api/pengumuman', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      clauses.push("p.status = 'diterbitkan'");
    }
    if (q) {
      const pattern = `%${q}%`;
      clauses.push('(p.judul LIKE ? OR p.isi LIKE ?)');
      params.push(pattern, pattern);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(
        `SELECT p.*, u.username AS penulis_username
         FROM pengumuman p
         LEFT JOIN users u ON u.id = p.penulis_id
         ${whereSql}
         ORDER BY p.is_penting DESC, p.tanggal_publikasi DESC, p.id DESC`
      )
      .all(...params)
      .map((row: Record<string, unknown>) => ({
        ...row,
        is_penting: row.is_penting === 1,
      }));

    res.json({ items });
  });

  app.post('/api/pengumuman', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const judul = cleanOptionalText(req.body?.judul, 160);
    const isi = cleanOptionalText(req.body?.isi, 5000);
    if (!judul || !isi) {
      res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
      return;
    }

    const status = req.body?.status === 'draft' ? 'draft' : 'diterbitkan';
    const isPenting = req.body?.is_penting ? 1 : 0;
    const tglPub = cleanOptionalText(req.body?.tanggal_publikasi, 30) || new Date().toISOString();

    const r = db
      .prepare(
        `INSERT INTO pengumuman (
           judul, isi, is_penting, status, lampiran_nama, lampiran_url, drive_file_id,
           tanggal_publikasi, penulis_id, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        judul,
        isi,
        isPenting,
        status,
        cleanOptionalText(req.body?.lampiran_nama, 120),
        cleanOptionalText(req.body?.lampiran_url, 400),
        cleanOptionalText(req.body?.drive_file_id, 150),
        tglPub,
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Tambah Pengumuman',
      modul: 'Pengumuman',
      detail: `Membuat pengumuman "${judul}" (${status}).`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  app.put('/api/pengumuman/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, lampiran_nama, lampiran_url, drive_file_id FROM pengumuman WHERE id = ?').get(id) as
      | { id: number; lampiran_nama: string | null; lampiran_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
      return;
    }

    const judul = cleanOptionalText(req.body?.judul, 160);
    const isi = cleanOptionalText(req.body?.isi, 5000);
    if (!judul || !isi) {
      res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
      return;
    }

    const status = req.body?.status === 'draft' ? 'draft' : 'diterbitkan';
    const isPenting = req.body?.is_penting ? 1 : 0;

    db.prepare(
      `UPDATE pengumuman
       SET judul = ?, isi = ?, is_penting = ?, status = ?,
           lampiran_nama = COALESCE(?, lampiran_nama),
           lampiran_url = COALESCE(?, lampiran_url),
           drive_file_id = COALESCE(?, drive_file_id),
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      judul,
      isi,
      isPenting,
      status,
      cleanOptionalText(req.body?.lampiran_nama, 120),
      cleanOptionalText(req.body?.lampiran_url, 400),
      cleanOptionalText(req.body?.drive_file_id, 150),
      auth.userId,
      id
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Pengumuman',
      modul: 'Pengumuman',
      detail: `Memperbarui pengumuman "${judul}" (${status}).`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  });

  app.delete('/api/pengumuman/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, judul, lampiran_url, drive_file_id FROM pengumuman WHERE id = ?').get(id) as
      | { id: number; judul: string; lampiran_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
      return;
    }

    await deleteFromStorage(existing.lampiran_url, existing.drive_file_id);
    db.prepare('DELETE FROM pengumuman WHERE id = ?').run(id);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Pengumuman',
      modul: 'Pengumuman',
      detail: `Menghapus pengumuman "${existing.judul}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 6. KAS ORGANISASI & LAPORAN KEUANGAN (TRANSAKSI ATOMIK + LOG + PEMBALIKAN)
  // ============================================================================
  app.get('/api/kas/kategori', requireAuth, (_req, res) => {
    const categories = db
      .prepare('SELECT * FROM kategori_kas ORDER BY jenis ASC, is_default DESC, nama ASC')
      .all()
      .map((r: Record<string, unknown>) => ({ ...r, is_default: r.is_default === 1 }));
    res.json({ categories });
  });

  app.post('/api/kas/kategori', requireAuth, requireRoles('ketua', 'bendahara'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const nama = cleanOptionalText(req.body?.nama, 80);
    const jenis = req.body?.jenis === 'keluar' ? 'keluar' : req.body?.jenis === 'masuk' ? 'masuk' : null;
    if (!nama || !jenis) {
      res.status(400).json({ error: 'Nama kategori dan jenis kas (masuk/keluar) wajib diisi.' });
      return;
    }
    try {
      const r = db
        .prepare('INSERT INTO kategori_kas (nama, jenis, is_default) VALUES (?, ?, 0)')
        .run(nama, jenis);
      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Tambah Kategori Kas',
        modul: 'Kas Organisasi',
        detail: `Menambahkan kategori kas "${nama}" (${jenis}).`,
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: `Kategori "${nama}" pada jenis ${jenis} sudah ada.` });
    }
  });

  app.get('/api/kas', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const orgInfo = getPublicOrgInfo(db);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'tertutup') {
      res.status(403).json({ error: 'Akses rincian kas dibatasi oleh kebijakan organisasi.' });
      return;
    }

    const summary = computeKasSummary(db);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'ringkasan') {
      res.json({
        items: [],
        summary,
        aksesMode: 'ringkasan',
      });
      return;
    }

    const jenis = typeof req.query.jenis === 'string' ? req.query.jenis.trim() : '';
    const kategori = typeof req.query.kategori === 'string' ? req.query.kategori.trim() : '';
    const start = typeof req.query.start === 'string' ? req.query.start.trim() : '';
    const end = typeof req.query.end === 'string' ? req.query.end.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (jenis === 'masuk' || jenis === 'keluar' || jenis === 'penyesuaian') {
      clauses.push('k.jenis = ?');
      params.push(jenis);
    }
    if (kategori && kategori !== 'Semua') {
      clauses.push('k.kategori = ?');
      params.push(kategori);
    }
    if (start) {
      clauses.push('k.tanggal_transaksi >= ?');
      params.push(start);
    }
    if (end) {
      clauses.push('k.tanggal_transaksi <= ?');
      params.push(end);
    }
    if (q) {
      const p = `%${q}%`;
      clauses.push(
        "(k.keterangan LIKE ? OR k.kategori LIKE ? OR COALESCE(k.nomor_transaksi, '') LIKE ? OR COALESCE(k.sumber_atau_tujuan, '') LIKE ?)"
      );
      params.push(p, p, p, p);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(
        `SELECT k.*, u.username AS created_by_username
         FROM kas k
         LEFT JOIN users u ON u.id = k.created_by
         ${whereSql}
         ORDER BY k.tanggal_transaksi DESC, k.id DESC
         LIMIT 200`
      )
      .all(...params);

    res.json({ items, summary, aksesMode: 'semua' });
  });

  app.post('/api/kas', requireAuth, requireRoles('ketua', 'bendahara'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const jenis = req.body?.jenis === 'keluar' ? 'keluar' : req.body?.jenis === 'masuk' ? 'masuk' : null;
    const nominal = Math.round(Number(req.body?.nominal) || 0);
    const tanggal = cleanOptionalText(req.body?.tanggal_transaksi, 30);
    const keterangan = cleanOptionalText(req.body?.keterangan, 500);
    const kategori = cleanOptionalText(req.body?.kategori, 100);
    const kategoriId = req.body?.kategori_id ? Number(req.body.kategori_id) : null;
    const idempotencyKey = cleanOptionalText(req.body?.idempotency_key, 100);

    if (!jenis || nominal <= 0 || !tanggal || !keterangan || !kategori) {
      res.status(400).json({ error: 'Jenis, kategori, tanggal, nominal (> 0), dan keterangan wajib diisi.' });
      return;
    }

    if (idempotencyKey) {
      const existingDup = db
        .prepare('SELECT id FROM kas WHERE idempotency_key = ?')
        .get(idempotencyKey) as { id: number } | undefined;
      if (existingDup) {
        const item = db.prepare('SELECT * FROM kas WHERE id = ?').get(existingDup.id);
        res.status(200).json({ item, deduplicated: true });
        return;
      }
    }

    let createdId = 0;
    try {
      db.exec('BEGIN IMMEDIATE');
      const currentSummary = computeKasSummary(db);
      if (jenis === 'keluar' && nominal > currentSummary.saldo) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: `Saldo kas saat ini (Rp ${currentSummary.saldo.toLocaleString('id-ID')}) tidak mencukupi untuk pengeluaran Rp ${nominal.toLocaleString('id-ID')}.`,
        });
        return;
      }

      const nomor = generateNomorTransaksi(db, jenis);
      const r = db
        .prepare(
          `INSERT INTO kas (
             nomor_transaksi, jenis, kategori_id, kategori, tanggal_transaksi, nominal,
             keterangan, sumber_atau_tujuan, penanggung_jawab, status, bukti_url,
             drive_file_id, idempotency_key, created_by, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sah', ?, ?, ?, ?, ?)`
        )
        .run(
          nomor,
          jenis,
          kategoriId,
          kategori,
          tanggal,
          nominal,
          keterangan,
          cleanOptionalText(req.body?.sumber_atau_tujuan, 160),
          cleanOptionalText(req.body?.penanggung_jawab, 100) || auth.username,
          cleanOptionalText(req.body?.bukti_url, 400),
          cleanOptionalText(req.body?.drive_file_id, 150),
          idempotencyKey,
          auth.userId,
          auth.userId
        );
      createdId = Number(r.lastInsertRowid);

      db.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sesudah, alasan, diubah_oleh)
         VALUES (?, 'Catat Transaksi', ?, 'Pencatatan transaksi awal', ?)`
      ).run(createdId, `${nomor} | ${jenis.toUpperCase()} | Rp ${nominal} | ${kategori}`, auth.userId);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: jenis === 'masuk' ? 'Catat Kas Masuk' : 'Catat Kas Keluar',
        modul: 'Kas Organisasi',
        detail: `${nomor}: ${kategori} Rp ${nominal.toLocaleString('id-ID')} - ${keterangan}`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      console.error('Create kas error:', err);
      res.status(500).json({ error: 'Gagal mencatat transaksi kas.' });
      return;
    }

    const item = db.prepare('SELECT * FROM kas WHERE id = ?').get(createdId);
    res.status(201).json({ item, summary: computeKasSummary(db) });
  });

  app.put('/api/kas/:id', requireAuth, requireRoles('ketua', 'bendahara'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM kas WHERE id = ?').get(id) as
      | {
          id: number;
          nomor_transaksi: string | null;
          jenis: 'masuk' | 'keluar' | 'penyesuaian';
          kategori: string;
          tanggal_transaksi: string;
          nominal: number;
          keterangan: string;
          status: string;
          bukti_url: string | null;
          drive_file_id: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Transaksi kas tidak ditemukan.' });
      return;
    }
    if (existing.status === 'dibatalkan' || existing.jenis === 'penyesuaian') {
      res.status(400).json({ error: 'Transaksi yang telah dibatalkan atau jurnal pembalikan tidak dapat diubah.' });
      return;
    }

    const nominal = Math.round(Number(req.body?.nominal) || 0);
    const tanggal = cleanOptionalText(req.body?.tanggal_transaksi, 30);
    const keterangan = cleanOptionalText(req.body?.keterangan, 500);
    const kategori = cleanOptionalText(req.body?.kategori, 100);
    const alasanEdit = cleanOptionalText(req.body?.alasan, 250) || 'Koreksi rincian transaksi';

    if (nominal <= 0 || !tanggal || !keterangan || !kategori) {
      res.status(400).json({ error: 'Kategori, tanggal, nominal (> 0), dan keterangan wajib diisi.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const current = computeKasSummary(db);
      const delta =
        existing.jenis === 'masuk' ? nominal - existing.nominal : existing.nominal - nominal;
      if (current.saldo + delta < 0) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: 'Perubahan nominal akan menyebabkan saldo kas menjadi negatif.',
        });
        return;
      }

      const sebelum = `${existing.kategori} | Rp ${existing.nominal} | ${existing.tanggal_transaksi} | ${existing.keterangan}`;
      const sesudah = `${kategori} | Rp ${nominal} | ${tanggal} | ${keterangan}`;

      db.prepare(
        `UPDATE kas
         SET kategori = ?, kategori_id = ?, tanggal_transaksi = ?, nominal = ?, keterangan = ?,
             sumber_atau_tujuan = ?, penanggung_jawab = ?,
             bukti_url = COALESCE(?, bukti_url), drive_file_id = COALESCE(?, drive_file_id),
             updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        kategori,
        req.body?.kategori_id ? Number(req.body.kategori_id) : null,
        tanggal,
        nominal,
        keterangan,
        cleanOptionalText(req.body?.sumber_atau_tujuan, 160),
        cleanOptionalText(req.body?.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(req.body?.bukti_url, 400),
        cleanOptionalText(req.body?.drive_file_id, 150),
        auth.userId,
        id
      );

      db.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sebelum, ringkasan_sesudah, alasan, diubah_oleh)
         VALUES (?, 'Ubah Transaksi', ?, ?, ?, ?)`
      ).run(id, sebelum, sesudah, alasanEdit, auth.userId);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Ubah Transaksi Kas',
        modul: 'Kas Organisasi',
        detail: `Mengubah ${existing.nomor_transaksi || `#${id}`}: ${alasanEdit}`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      res.status(500).json({ error: 'Gagal memperbarui transaksi kas.' });
      return;
    }

    res.json({ item: db.prepare('SELECT * FROM kas WHERE id = ?').get(id), summary: computeKasSummary(db) });
  });

  // Pembalikan Transaksi (Tidak pernah menghapus riwayat kas)
  app.post('/api/kas/:id/reverse', requireAuth, requireRoles('ketua', 'bendahara'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const alasan = cleanOptionalText(req.body?.alasan, 300);
    if (!alasan || alasan.length < 4) {
      res.status(400).json({ error: 'Alasan pembatalan/pembalikan transaksi wajib diisi.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM kas WHERE id = ?').get(id) as
      | {
          id: number;
          nomor_transaksi: string | null;
          jenis: 'masuk' | 'keluar' | 'penyesuaian';
          kategori: string;
          nominal: number;
          keterangan: string;
          status: string;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      return;
    }
    if (existing.status === 'dibatalkan' || existing.jenis === 'penyesuaian') {
      res.status(400).json({ error: 'Transaksi ini sudah dibatalkan atau merupakan jurnal pembalikan.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const current = computeKasSummary(db);
      if (existing.jenis === 'masuk' && current.saldo - existing.nominal < 0) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: 'Saldo kas tidak mencukupi untuk membalikkan pemasukan ini karena dana sudah terpakai.',
        });
        return;
      }

      db.prepare("UPDATE kas SET status = 'dibatalkan', updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
        auth.userId,
        id
      );

      const nomorReversal = generateNomorTransaksi(db, 'penyesuaian');
      const today = new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO kas (
           nomor_transaksi, jenis, kategori, tanggal_transaksi, nominal, keterangan,
           penanggung_jawab, status, referensi_koreksi_id, transaksi_asal_id, created_by, updated_by
         ) VALUES (?, 'penyesuaian', ?, ?, ?, ?, ?, 'sah', ?, ?, ?, ?)`
      ).run(
        nomorReversal,
        existing.kategori,
        today,
        existing.nominal,
        `Pembalikan ${existing.nomor_transaksi || `#${existing.id}`}: ${alasan}`,
        auth.username,
        existing.id,
        existing.id,
        auth.userId,
        auth.userId
      );

      db.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sebelum, ringkasan_sesudah, alasan, diubah_oleh)
         VALUES (?, 'Pembalikan Transaksi', ?, ?, ?, ?)`
      ).run(
        id,
        `Status sah (${existing.jenis} Rp ${existing.nominal})`,
        `Dibatalkan via ${nomorReversal}`,
        alasan,
        auth.userId
      );

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Pembalikan Transaksi Kas',
        modul: 'Kas Organisasi',
        detail: `Membatalkan ${existing.nomor_transaksi || `#${id}`} via ${nomorReversal}. Alasan: ${alasan}`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      res.status(500).json({ error: 'Gagal memproses pembalikan transaksi.' });
      return;
    }

    res.json({ ok: true, summary: computeKasSummary(db) });
  });

  app.get('/api/kas/:id/logs', requireAuth, requireRoles('ketua', 'bendahara'), (req, res) => {
    const id = Number(req.params.id);
    const logs = db
      .prepare(
        `SELECT l.*, u.username AS diubah_oleh_username
         FROM kas_log l
         LEFT JOIN users u ON u.id = l.diubah_oleh
         WHERE l.kas_id = ?
         ORDER BY l.id DESC`
      )
      .all(id);
    res.json({ logs });
  });

  app.get('/api/kas/laporan', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const orgInfo = getPublicOrgInfo(db);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'tertutup') {
      res.status(403).json({ error: 'Laporan kas ditutup untuk anggota sesuai kebijakan organisasi.' });
      return;
    }

    const tahun = String(req.query.tahun || new Date().getFullYear()).slice(0, 4);
    const summary = computeKasSummary(db);

    const perBulan = db
      .prepare(
        `SELECT strftime('%Y-%m', tanggal_transaksi) AS bulan,
                COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' THEN nominal ELSE 0 END), 0) AS masuk,
                COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' THEN nominal ELSE 0 END), 0) AS keluar
         FROM kas
         WHERE strftime('%Y', tanggal_transaksi) = ?
         GROUP BY strftime('%Y-%m', tanggal_transaksi)
         ORDER BY bulan ASC`
      )
      .all(tahun);

    const perKategori = db
      .prepare(
        `SELECT kategori, jenis, COALESCE(SUM(nominal), 0) AS total
         FROM kas
         WHERE status = 'sah' AND jenis IN ('masuk', 'keluar') AND strftime('%Y', tanggal_transaksi) = ?
         GROUP BY kategori, jenis
         ORDER BY jenis ASC, total DESC`
      )
      .all(tahun);

    res.json({
      saldoSaatIni: summary.saldo,
      totalMasuk: summary.totalMasuk,
      totalKeluar: summary.totalKeluar,
      perBulan,
      perKategori,
      aksesTerbuka: auth.role !== 'anggota' || orgInfo.akses_kas_anggota === 'semua',
    });
  });

  app.get('/api/kas/export', requireAuth, requireRoles('ketua', 'bendahara'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT nomor_transaksi, tanggal_transaksi, jenis, kategori, nominal, keterangan,
                sumber_atau_tujuan, penanggung_jawab, status
         FROM kas
         ORDER BY tanggal_transaksi DESC, id DESC`
      )
      .all() as Record<string, unknown>[];

    const headers = [
      'Nomor Transaksi',
      'Tanggal',
      'Jenis',
      'Kategori',
      'Nominal (IDR)',
      'Keterangan',
      'Sumber/Tujuan',
      'Penanggung Jawab',
      'Status',
    ];
    const csvLines = [headers.map(buildCsvCell).join(',')];
    for (const r of rows) {
      csvLines.push(
        [
          r.nomor_transaksi,
          r.tanggal_transaksi,
          r.jenis,
          r.kategori,
          r.nominal,
          r.keterangan,
          r.sumber_atau_tujuan,
          r.penanggung_jawab,
          r.status,
        ]
          .map(buildCsvCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="laporan-kas-generasi-putra-rimba.csv"');
    res.send(`\uFEFF${csvLines.join('\r\n')}`);
  });

  // ============================================================================
  // 7. GALERI KEGIATAN
  // ============================================================================
  app.get('/api/galeri', requireAuth, (req, res) => {
    const tahun = req.query.tahun ? Number(req.query.tahun) : null;
    const kategori = typeof req.query.kategori === 'string' ? req.query.kategori.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (tahun && Number.isInteger(tahun)) {
      clauses.push('tahun = ?');
      params.push(tahun);
    }
    if (kategori && kategori !== 'Semua') {
      clauses.push('kategori = ?');
      params.push(kategori);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM galeri ${whereSql} ORDER BY tanggal_dokumentasi DESC, id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/galeri', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const judulAlbum = cleanOptionalText(req.body?.judul_album, 140);
    const tanggal = cleanOptionalText(req.body?.tanggal_dokumentasi, 30);
    const mediaUrl = cleanOptionalText(req.body?.media_url, 400);
    if (!judulAlbum || !tanggal || !mediaUrl) {
      res.status(400).json({ error: 'Judul album, tanggal dokumentasi, dan foto wajib diisi.' });
      return;
    }
    const tahun = Number(tanggal.slice(0, 4)) || new Date().getFullYear();

    const r = db
      .prepare(
        `INSERT INTO galeri (
           judul_album, kategori, deskripsi, tanggal_dokumentasi, tahun, media_tipe,
           media_url, drive_file_id, keterangan_foto, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, 'foto', ?, ?, ?, ?, ?)`
      )
      .run(
        judulAlbum,
        cleanOptionalText(req.body?.kategori, 60) || 'Kegiatan',
        cleanOptionalText(req.body?.deskripsi, 800),
        tanggal,
        tahun,
        mediaUrl,
        cleanOptionalText(req.body?.drive_file_id, 150),
        cleanOptionalText(req.body?.keterangan_foto, 250),
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Tambah Galeri Foto',
      modul: 'Galeri Kegiatan',
      detail: `Mengunggah foto ke album "${judulAlbum}".`,
      ipAddress: getClientIp(req),
    });

    const item = db.prepare('SELECT * FROM galeri WHERE id = ?').get(Number(r.lastInsertRowid));
    res.status(201).json({ item });
  });

  app.put('/api/galeri/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM galeri WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Item galeri tidak ditemukan.' });
      return;
    }

    const judulAlbum = cleanOptionalText(req.body?.judul_album, 140);
    const tanggal = cleanOptionalText(req.body?.tanggal_dokumentasi, 30);
    if (!judulAlbum || !tanggal) {
      res.status(400).json({ error: 'Judul album dan tanggal wajib diisi.' });
      return;
    }
    const tahun = Number(tanggal.slice(0, 4)) || new Date().getFullYear();

    db.prepare(
      `UPDATE galeri
       SET judul_album = ?, kategori = ?, deskripsi = ?, tanggal_dokumentasi = ?, tahun = ?,
           keterangan_foto = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      judulAlbum,
      cleanOptionalText(req.body?.kategori, 60) || 'Kegiatan',
      cleanOptionalText(req.body?.deskripsi, 800),
      tanggal,
      tahun,
      cleanOptionalText(req.body?.keterangan_foto, 250),
      auth.userId,
      id
    );

    res.json({ item: db.prepare('SELECT * FROM galeri WHERE id = ?').get(id) });
  });

  app.delete('/api/galeri/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, judul_album, media_url, drive_file_id FROM galeri WHERE id = ?').get(id) as
      | { id: number; judul_album: string; media_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item galeri tidak ditemukan.' });
      return;
    }

    await deleteFromStorage(existing.media_url, existing.drive_file_id);
    db.prepare('DELETE FROM galeri WHERE id = ?').run(id);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Galeri Foto',
      modul: 'Galeri Kegiatan',
      detail: `Menghapus foto dari album "${existing.judul_album}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 8. ADMINISTRASI SURAT MASUK & SURAT KELUAR (KETUA & PENGURUS)
  // ============================================================================
  app.get('/api/surat-masuk', requireAuth, requireRoles('ketua', 'pengurus'), (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];
    if (q) {
      const p = `%${q}%`;
      clauses.push('(nomor_surat LIKE ? OR pengirim LIKE ? OR perihal LIKE ?)');
      params.push(p, p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM surat_masuk ${whereSql} ORDER BY tanggal_diterima DESC, id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/surat-masuk', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const nomorSurat = cleanOptionalText(req.body?.nomor_surat, 100);
    const tanggalSurat = cleanOptionalText(req.body?.tanggal_surat, 30);
    const tanggalDiterima = cleanOptionalText(req.body?.tanggal_diterima, 30) || tanggalSurat;
    const pengirim = cleanOptionalText(req.body?.pengirim, 140);
    const perihal = cleanOptionalText(req.body?.perihal, 200);
    if (!nomorSurat || !tanggalSurat || !tanggalDiterima || !pengirim || !perihal) {
      res.status(400).json({ error: 'Nomor surat, tanggal, pengirim, dan perihal wajib diisi.' });
      return;
    }

    const r = db
      .prepare(
        `INSERT INTO surat_masuk (
           nomor_surat, tanggal_surat, tanggal_diterima, pengirim, perihal, ringkasan,
           lampiran_nama, lampiran_url, drive_file_id, status, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nomorSurat,
        tanggalSurat,
        tanggalDiterima,
        pengirim,
        perihal,
        cleanOptionalText(req.body?.ringkasan, 1200),
        cleanOptionalText(req.body?.lampiran_nama, 120),
        cleanOptionalText(req.body?.lampiran_url, 400),
        cleanOptionalText(req.body?.drive_file_id, 150),
        req.body?.status === 'Ditindaklanjuti' || req.body?.status === 'Diarsipkan'
          ? req.body.status
          : 'Diterima',
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Catat Surat Masuk',
      modul: 'Administrasi',
      detail: `Surat masuk ${nomorSurat} dari ${pengirim}: ${perihal}.`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ item: db.prepare('SELECT * FROM surat_masuk WHERE id = ?').get(Number(r.lastInsertRowid)) });
  });

  app.put('/api/surat-masuk/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, lampiran_nama, lampiran_url, drive_file_id FROM surat_masuk WHERE id = ?').get(id) as
      | { id: number; lampiran_nama: string | null; lampiran_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Surat masuk tidak ditemukan.' });
      return;
    }

    const nomorSurat = cleanOptionalText(req.body?.nomor_surat, 100);
    const tanggalSurat = cleanOptionalText(req.body?.tanggal_surat, 30);
    const tanggalDiterima = cleanOptionalText(req.body?.tanggal_diterima, 30) || tanggalSurat;
    const pengirim = cleanOptionalText(req.body?.pengirim, 140);
    const perihal = cleanOptionalText(req.body?.perihal, 200);
    if (!nomorSurat || !tanggalSurat || !tanggalDiterima || !pengirim || !perihal) {
      res.status(400).json({ error: 'Data wajib surat masuk harus lengkap.' });
      return;
    }

    db.prepare(
      `UPDATE surat_masuk
       SET nomor_surat = ?, tanggal_surat = ?, tanggal_diterima = ?, pengirim = ?, perihal = ?,
           ringkasan = ?, lampiran_nama = COALESCE(?, lampiran_nama),
           lampiran_url = COALESCE(?, lampiran_url), drive_file_id = COALESCE(?, drive_file_id),
           status = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nomorSurat,
      tanggalSurat,
      tanggalDiterima,
      pengirim,
      perihal,
      cleanOptionalText(req.body?.ringkasan, 1200),
      cleanOptionalText(req.body?.lampiran_nama, 120),
      cleanOptionalText(req.body?.lampiran_url, 400),
      cleanOptionalText(req.body?.drive_file_id, 150),
      req.body?.status === 'Ditindaklanjuti' || req.body?.status === 'Diarsipkan'
        ? req.body.status
        : 'Diterima',
      auth.userId,
      id
    );

    res.json({ item: db.prepare('SELECT * FROM surat_masuk WHERE id = ?').get(id) });
  });

  app.delete('/api/surat-masuk/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, nomor_surat, lampiran_url, drive_file_id FROM surat_masuk WHERE id = ?').get(id) as
      | { id: number; nomor_surat: string; lampiran_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Surat masuk tidak ditemukan.' });
      return;
    }
    await deleteFromStorage(existing.lampiran_url, existing.drive_file_id);
    db.prepare('DELETE FROM surat_masuk WHERE id = ?').run(id);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Surat Masuk',
      modul: 'Administrasi',
      detail: `Menghapus arsip surat masuk ${existing.nomor_surat}.`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.get('/api/surat-keluar', requireAuth, requireRoles('ketua', 'pengurus'), (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];
    if (q) {
      const p = `%${q}%`;
      clauses.push('(nomor_surat LIKE ? OR tujuan LIKE ? OR perihal LIKE ?)');
      params.push(p, p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM surat_keluar ${whereSql} ORDER BY tanggal_surat DESC, id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/surat-keluar', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const countRow = db.prepare('SELECT COUNT(*) AS c FROM surat_keluar').get() as { c: number };
    const defaultNo = `${String(countRow.c + 1).padStart(3, '0')}/GPR-KT/${new Date().getFullYear()}`;
    const nomorSurat = cleanOptionalText(req.body?.nomor_surat, 100) || defaultNo;
    const tanggalSurat = cleanOptionalText(req.body?.tanggal_surat, 30);
    const tujuan = cleanOptionalText(req.body?.tujuan, 140);
    const perihal = cleanOptionalText(req.body?.perihal, 200);
    if (!tanggalSurat || !tujuan || !perihal) {
      res.status(400).json({ error: 'Tanggal surat, tujuan, dan perihal wajib diisi.' });
      return;
    }

    const r = db
      .prepare(
        `INSERT INTO surat_keluar (
           nomor_surat, tanggal_surat, tujuan, perihal, ringkasan, penanggung_jawab,
           lampiran_nama, lampiran_url, drive_file_id, status, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nomorSurat,
        tanggalSurat,
        tujuan,
        perihal,
        cleanOptionalText(req.body?.ringkasan, 1200),
        cleanOptionalText(req.body?.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(req.body?.lampiran_nama, 120),
        cleanOptionalText(req.body?.lampiran_url, 400),
        cleanOptionalText(req.body?.drive_file_id, 150),
        req.body?.status === 'Draft' || req.body?.status === 'Diarsipkan' ? req.body.status : 'Terkirim',
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Catat Surat Keluar',
      modul: 'Administrasi',
      detail: `Surat keluar ${nomorSurat} ke ${tujuan}: ${perihal}.`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ item: db.prepare('SELECT * FROM surat_keluar WHERE id = ?').get(Number(r.lastInsertRowid)) });
  });

  app.put('/api/surat-keluar/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM surat_keluar WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Surat keluar tidak ditemukan.' });
      return;
    }

    const nomorSurat = cleanOptionalText(req.body?.nomor_surat, 100);
    const tanggalSurat = cleanOptionalText(req.body?.tanggal_surat, 30);
    const tujuan = cleanOptionalText(req.body?.tujuan, 140);
    const perihal = cleanOptionalText(req.body?.perihal, 200);
    if (!nomorSurat || !tanggalSurat || !tujuan || !perihal) {
      res.status(400).json({ error: 'Data wajib surat keluar harus lengkap.' });
      return;
    }

    db.prepare(
      `UPDATE surat_keluar
       SET nomor_surat = ?, tanggal_surat = ?, tujuan = ?, perihal = ?, ringkasan = ?,
           penanggung_jawab = ?, lampiran_nama = COALESCE(?, lampiran_nama),
           lampiran_url = COALESCE(?, lampiran_url), drive_file_id = COALESCE(?, drive_file_id),
           status = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nomorSurat,
      tanggalSurat,
      tujuan,
      perihal,
      cleanOptionalText(req.body?.ringkasan, 1200),
      cleanOptionalText(req.body?.penanggung_jawab, 100) || auth.username,
      cleanOptionalText(req.body?.lampiran_nama, 120),
      cleanOptionalText(req.body?.lampiran_url, 400),
      cleanOptionalText(req.body?.drive_file_id, 150),
      req.body?.status === 'Draft' || req.body?.status === 'Diarsipkan' ? req.body.status : 'Terkirim',
      auth.userId,
      id
    );

    res.json({ item: db.prepare('SELECT * FROM surat_keluar WHERE id = ?').get(id) });
  });

  app.delete('/api/surat-keluar/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, nomor_surat, lampiran_url, drive_file_id FROM surat_keluar WHERE id = ?').get(id) as
      | { id: number; nomor_surat: string; lampiran_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Surat keluar tidak ditemukan.' });
      return;
    }
    await deleteFromStorage(existing.lampiran_url, existing.drive_file_id);
    db.prepare('DELETE FROM surat_keluar WHERE id = ?').run(id);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Surat Keluar',
      modul: 'Administrasi',
      detail: `Menghapus arsip surat keluar ${existing.nomor_surat}.`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 9. DOKUMEN ORGANISASI (AD/ART, SK, PERATURAN, PROPOSAL, LAPORAN)
  // ============================================================================
  app.get('/api/dokumen', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const kategori = typeof req.query.kategori === 'string' ? req.query.kategori.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (auth.role === 'ketua') {
      // Semua dokumen terlihat
    } else if (auth.role === 'pengurus') {
      clauses.push("visibilitas IN ('semua', 'pengurus')");
    } else {
      clauses.push("visibilitas = 'semua'");
    }

    if (kategori && kategori !== 'Semua') {
      clauses.push('kategori = ?');
      params.push(kategori);
    }
    if (q) {
      const p = `%${q}%`;
      clauses.push("(judul LIKE ? OR COALESCE(nomor_dokumen, '') LIKE ? OR COALESCE(deskripsi, '') LIKE ?)");
      params.push(p, p, p);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(`SELECT * FROM dokumen ${whereSql} ORDER BY updated_at DESC, id DESC`)
      .all(...params);
    res.json({ items });
  });

  app.post('/api/dokumen', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const judul = cleanOptionalText(req.body?.judul, 160);
    const kategori = String(req.body?.kategori || 'Lainnya');
    if (!judul || !VALID_DOKUMEN_KATEGORI.has(kategori)) {
      res.status(400).json({ error: 'Judul dan kategori dokumen yang valid wajib diisi.' });
      return;
    }

    const visRaw = String(req.body?.visibilitas || 'semua');
    const visibilitas =
      visRaw === 'ketua' && auth.role === 'ketua'
        ? 'ketua'
        : visRaw === 'pengurus'
          ? 'pengurus'
          : 'semua';

    const r = db
      .prepare(
        `INSERT INTO dokumen (
           judul, kategori, nomor_dokumen, tanggal_dokumen, versi, deskripsi, visibilitas,
           file_name, mime_type, file_size, file_url, drive_file_id, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        judul,
        kategori,
        cleanOptionalText(req.body?.nomor_dokumen, 80),
        cleanOptionalText(req.body?.tanggal_dokumen, 30) || new Date().toISOString().slice(0, 10),
        cleanOptionalText(req.body?.versi, 20) || 'v1.0',
        cleanOptionalText(req.body?.deskripsi, 1000),
        visibilitas,
        cleanOptionalText(req.body?.file_name, 120),
        cleanOptionalText(req.body?.mime_type, 120),
        req.body?.file_size ? Number(req.body.file_size) : null,
        cleanOptionalText(req.body?.file_url, 400),
        cleanOptionalText(req.body?.drive_file_id, 150),
        auth.userId,
        auth.userId
      );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Unggah Dokumen',
      modul: 'Dokumen Organisasi',
      detail: `Mengarsipkan dokumen "${judul}" (${kategori}).`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ item: db.prepare('SELECT * FROM dokumen WHERE id = ?').get(Number(r.lastInsertRowid)) });
  });

  app.put('/api/dokumen/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM dokumen WHERE id = ?').get(id) as
      | { visibilitas: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      return;
    }
    if (existing.visibilitas === 'ketua' && auth.role !== 'ketua') {
      res.status(403).json({ error: 'Hanya Ketua yang dapat mengubah dokumen khusus Ketua.' });
      return;
    }

    const judul = cleanOptionalText(req.body?.judul, 160);
    const kategori = String(req.body?.kategori || 'Lainnya');
    if (!judul || !VALID_DOKUMEN_KATEGORI.has(kategori)) {
      res.status(400).json({ error: 'Judul dan kategori dokumen wajib valid.' });
      return;
    }
    const visRaw = String(req.body?.visibilitas || 'semua');
    const visibilitas =
      visRaw === 'ketua' && auth.role === 'ketua'
        ? 'ketua'
        : visRaw === 'pengurus'
          ? 'pengurus'
          : 'semua';

    db.prepare(
      `UPDATE dokumen
       SET judul = ?, kategori = ?, nomor_dokumen = ?, tanggal_dokumen = ?, versi = ?,
           deskripsi = ?, visibilitas = ?,
           file_name = COALESCE(?, file_name), mime_type = COALESCE(?, mime_type),
           file_size = COALESCE(?, file_size), file_url = COALESCE(?, file_url),
           drive_file_id = COALESCE(?, drive_file_id),
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      judul,
      kategori,
      cleanOptionalText(req.body?.nomor_dokumen, 80),
      cleanOptionalText(req.body?.tanggal_dokumen, 30),
      cleanOptionalText(req.body?.versi, 20) || 'v1.0',
      cleanOptionalText(req.body?.deskripsi, 1000),
      visibilitas,
      cleanOptionalText(req.body?.file_name, 120),
      cleanOptionalText(req.body?.mime_type, 120),
      req.body?.file_size ? Number(req.body.file_size) : null,
      cleanOptionalText(req.body?.file_url, 400),
      cleanOptionalText(req.body?.drive_file_id, 150),
      auth.userId,
      id
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Dokumen',
      modul: 'Dokumen Organisasi',
      detail: `Memperbarui metadata/versi dokumen "${judul}".`,
      ipAddress: getClientIp(req),
    });

    res.json({ item: db.prepare('SELECT * FROM dokumen WHERE id = ?').get(id) });
  });

  app.delete('/api/dokumen/:id', requireAuth, requireRoles('ketua', 'pengurus'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, judul, visibilitas, file_url, drive_file_id FROM dokumen WHERE id = ?').get(id) as
      | { id: number; judul: string; visibilitas: string; file_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      return;
    }
    if (existing.visibilitas === 'ketua' && auth.role !== 'ketua') {
      res.status(403).json({ error: 'Hanya Ketua yang dapat menghapus dokumen khusus Ketua.' });
      return;
    }

    await deleteFromStorage(existing.file_url, existing.drive_file_id);
    db.prepare('DELETE FROM dokumen WHERE id = ?').run(id);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Dokumen',
      modul: 'Dokumen Organisasi',
      detail: `Menghapus dokumen "${existing.judul}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // ============================================================================
  // 10. INVENTARIS BARANG & PEMINJAMAN BARANG (TRANSAKSI ATOMIK STOK)
  // ============================================================================
  app.get('/api/inventaris', requireAuth, (req, res) => {
    const includeArchived = req.query.archived === '1';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (!includeArchived) {
      clauses.push("status_arsip = 'aktif'");
    }
    if (q) {
      const p = `%${q}%`;
      clauses.push("(nama_barang LIKE ? OR COALESCE(kode_barang, '') LIKE ? OR COALESCE(kategori, '') LIKE ?)");
      params.push(p, p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db.prepare(`SELECT * FROM inventaris ${whereSql} ORDER BY nama_barang ASC`).all(...params);
    res.json({ items });
  });

  app.get('/api/inventaris/:id/logs', requireAuth, requireRoles('ketua', 'pengurus'), (req, res) => {
    const id = Number(req.params.id);
    const logs = db
      .prepare(
        `SELECT l.*, u.username AS diubah_oleh_username
         FROM inventaris_log l
         LEFT JOIN users u ON u.id = l.diubah_oleh
         WHERE l.inventaris_id = ?
         ORDER BY l.id DESC`
      )
      .all(id);
    res.json({ logs });
  });

  app.post('/api/inventaris', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const namaBarang = cleanOptionalText(req.body?.nama_barang, 140);
    const jumlahTotal = Math.max(1, Math.round(Number(req.body?.jumlah_total) || 1));
    if (!namaBarang) {
      res.status(400).json({ error: 'Nama barang inventaris wajib diisi.' });
      return;
    }

    const countRow = db.prepare('SELECT COUNT(*) AS c FROM inventaris').get() as { c: number };
    const kodeBarang =
      cleanOptionalText(req.body?.kode_barang, 40) ||
      `INV-GPR-${String(countRow.c + 1).padStart(4, '0')}`;
    const kondisi =
      req.body?.kondisi === 'Rusak Ringan' || req.body?.kondisi === 'Rusak Berat'
        ? req.body.kondisi
        : 'Baik';

    try {
      const r = db
        .prepare(
          `INSERT INTO inventaris (
             kode_barang, nama_barang, kategori, jumlah_total, jumlah_tersedia, kondisi,
             lokasi_simpan, tanggal_pembelian, status_arsip, keterangan, created_by, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?, ?)`
        )
        .run(
          kodeBarang,
          namaBarang,
          cleanOptionalText(req.body?.kategori, 80) || 'Perlengkapan Umum',
          jumlahTotal,
          jumlahTotal,
          kondisi,
          cleanOptionalText(req.body?.lokasi_simpan, 120),
          cleanOptionalText(req.body?.tanggal_pembelian, 30),
          cleanOptionalText(req.body?.keterangan, 500),
          auth.userId,
          auth.userId
        );
      const id = Number(r.lastInsertRowid);
      db.prepare(
        `INSERT INTO inventaris_log (inventaris_id, aksi, catatan, diubah_oleh)
         VALUES (?, 'Tambah Barang', ?, ?)`
      ).run(id, `Barang baru (${jumlahTotal} unit, kondisi ${kondisi})`, auth.userId);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Tambah Inventaris',
        modul: 'Inventaris',
        detail: `Menambahkan ${kodeBarang} - ${namaBarang} (${jumlahTotal} unit).`,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ item: db.prepare('SELECT * FROM inventaris WHERE id = ?').get(id) });
    } catch {
      res.status(409).json({ error: `Kode barang "${kodeBarang}" sudah digunakan.` });
    }
  });

  app.put('/api/inventaris/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM inventaris WHERE id = ?').get(id) as
      | { id: number; nama_barang: string; jumlah_total: number; jumlah_tersedia: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Barang inventaris tidak ditemukan.' });
      return;
    }

    const namaBarang = cleanOptionalText(req.body?.nama_barang, 140);
    const jumlahTotal = Math.max(0, Math.round(Number(req.body?.jumlah_total) || 0));
    if (!namaBarang) {
      res.status(400).json({ error: 'Nama barang wajib diisi.' });
      return;
    }

    const sedangDipinjam = existing.jumlah_total - existing.jumlah_tersedia;
    if (jumlahTotal < sedangDipinjam) {
      res.status(400).json({
        error: `Jumlah total tidak dapat kurang dari jumlah barang yang sedang dipinjam (${sedangDipinjam} unit).`,
      });
      return;
    }

    const nextTersedia = jumlahTotal - sedangDipinjam;
    const kondisi =
      req.body?.kondisi === 'Rusak Ringan' || req.body?.kondisi === 'Rusak Berat'
        ? req.body.kondisi
        : 'Baik';
    const statusArsip = req.body?.status_arsip === 'diarsipkan' ? 'diarsipkan' : 'aktif';

    db.prepare(
      `UPDATE inventaris
       SET nama_barang = ?, kategori = ?, jumlah_total = ?, jumlah_tersedia = ?, kondisi = ?,
           lokasi_simpan = ?, tanggal_pembelian = ?, status_arsip = ?, keterangan = ?,
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      namaBarang,
      cleanOptionalText(req.body?.kategori, 80) || 'Perlengkapan Umum',
      jumlahTotal,
      nextTersedia,
      kondisi,
      cleanOptionalText(req.body?.lokasi_simpan, 120),
      cleanOptionalText(req.body?.tanggal_pembelian, 30),
      statusArsip,
      cleanOptionalText(req.body?.keterangan, 500),
      auth.userId,
      id
    );

    db.prepare(
      `INSERT INTO inventaris_log (inventaris_id, aksi, catatan, diubah_oleh)
       VALUES (?, 'Ubah Data Barang', ?, ?)`
    ).run(id, `Total: ${jumlahTotal}, Tersedia: ${nextTersedia}, Kondisi: ${kondisi}, Status: ${statusArsip}`, auth.userId);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Inventaris',
      modul: 'Inventaris',
      detail: `Memperbarui barang "${namaBarang}".`,
      ipAddress: getClientIp(req),
    });

    res.json({ item: db.prepare('SELECT * FROM inventaris WHERE id = ?').get(id) });
  });

  app.delete('/api/inventaris/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, nama_barang FROM inventaris WHERE id = ?').get(id) as
      | { id: number; nama_barang: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Barang inventaris tidak ditemukan.' });
      return;
    }

    const activeLoan = db
      .prepare("SELECT COUNT(*) AS c FROM peminjaman WHERE inventaris_id = ? AND status IN ('Diajukan', 'Disetujui', 'Dipinjam', 'Terlambat')")
      .get(id) as { c: number };
    if (activeLoan.c > 0) {
      res.status(400).json({
        error: 'Barang tidak dapat dihapus karena masih memiliki catatan peminjaman aktif. Arsipkan barang atau selesaikan peminjaman terlebih dahulu.',
      });
      return;
    }

    const totalLoans = db.prepare('SELECT COUNT(*) AS c FROM peminjaman WHERE inventaris_id = ?').get(id) as { c: number };
    if (totalLoans.c > 0) {
      db.prepare("UPDATE inventaris SET status_arsip = 'diarsipkan', updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
        auth.userId,
        id
      );
      res.json({ ok: true, archived: true });
      return;
    }

    db.prepare('DELETE FROM inventaris WHERE id = ?').run(id);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Inventaris',
      modul: 'Inventaris',
      detail: `Menghapus barang "${existing.nama_barang}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // Peminjaman Barang
  app.get('/api/peminjaman', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const clauses: string[] = [];
    const params: (string | number | null)[] = [];

    if (auth.role === 'anggota' || auth.role === 'bendahara') {
      clauses.push('p.created_by = ?');
      params.push(auth.userId);
    }
    if (status && status !== 'Semua') {
      clauses.push('p.status = ?');
      params.push(status);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const items = db
      .prepare(
        `SELECT p.*, i.nama_barang, i.kode_barang, u.username AS disetujui_oleh_username
         FROM peminjaman p
         JOIN inventaris i ON i.id = p.inventaris_id
         LEFT JOIN users u ON u.id = p.disetujui_oleh
         ${whereSql}
         ORDER BY p.id DESC`
      )
      .all(...params);
    res.json({ items });
  });

  app.post('/api/peminjaman', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const inventarisId = Number(req.body?.inventaris_id);
    const peminjamNama = cleanOptionalText(req.body?.peminjam_nama, 120);
    const jumlah = Math.max(1, Math.round(Number(req.body?.jumlah) || 1));
    const tanggalPinjam = cleanOptionalText(req.body?.tanggal_pinjam, 30);

    if (!inventarisId || !peminjamNama || !tanggalPinjam) {
      res.status(400).json({ error: 'Barang, nama peminjam, jumlah, dan tanggal pinjam wajib diisi.' });
      return;
    }

    const canDirectBorrow = auth.role === 'ketua' || auth.role === 'pengurus';
    const initialStatus =
      canDirectBorrow && req.body?.status === 'Dipinjam' ? 'Dipinjam' : 'Diajukan';

    let createdId = 0;
    try {
      db.exec('BEGIN IMMEDIATE');
      const item = db
        .prepare("SELECT id, nama_barang, jumlah_tersedia, status_arsip FROM inventaris WHERE id = ?")
        .get(inventarisId) as
        | { id: number; nama_barang: string; jumlah_tersedia: number; status_arsip: string }
        | undefined;
      if (!item || item.status_arsip !== 'aktif') {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Barang inventaris tidak ditemukan atau tidak aktif.' });
        return;
      }
      if (item.jumlah_tersedia < jumlah) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: `Stok tersedia "${item.nama_barang}" hanya ${item.jumlah_tersedia} unit.`,
        });
        return;
      }

      if (initialStatus === 'Dipinjam') {
        db.prepare(
          `UPDATE inventaris SET jumlah_tersedia = jumlah_tersedia - ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(jumlah, auth.userId, inventarisId);
      }

      const r = db
        .prepare(
          `INSERT INTO peminjaman (
             inventaris_id, peminjam_nama, peminjam_kontak, jumlah, tanggal_pinjam,
             tanggal_rencana_kembali, status, catatan, disetujui_oleh, waktu_persetujuan,
             created_by, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          inventarisId,
          peminjamNama,
          cleanOptionalText(req.body?.peminjam_kontak, 60),
          jumlah,
          tanggalPinjam,
          cleanOptionalText(req.body?.tanggal_rencana_kembali, 30),
          initialStatus,
          cleanOptionalText(req.body?.catatan, 500),
          initialStatus === 'Dipinjam' ? auth.userId : null,
          initialStatus === 'Dipinjam' ? new Date().toISOString() : null,
          auth.userId,
          auth.userId
        );
      createdId = Number(r.lastInsertRowid);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: initialStatus === 'Dipinjam' ? 'Catat Peminjaman Barang' : 'Ajukan Peminjaman Barang',
        modul: 'Peminjaman Barang',
        detail: `${peminjamNama} meminjam ${jumlah}x ${item.nama_barang} (${initialStatus}).`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      res.status(500).json({ error: 'Gagal mencatat peminjaman barang.' });
      return;
    }

    res.status(201).json({ id: createdId });
  });

  app.patch('/api/peminjaman/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    const nextStatus = String(req.body?.status || '');
    const allowed = new Set(['Disetujui', 'Dipinjam', 'Dikembalikan', 'Ditolak', 'Terlambat']);
    if (!allowed.has(nextStatus)) {
      res.status(400).json({ error: 'Status peminjaman tidak valid.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const loan = db
        .prepare('SELECT * FROM peminjaman WHERE id = ?')
        .get(id) as
        | {
            id: number;
            inventaris_id: number;
            peminjam_nama: string;
            jumlah: number;
            status: string;
          }
        | undefined;
      if (!loan) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Data peminjaman tidak ditemukan.' });
        return;
      }

      const item = db
        .prepare('SELECT id, nama_barang, jumlah_total, jumlah_tersedia FROM inventaris WHERE id = ?')
        .get(loan.inventaris_id) as
        | { id: number; nama_barang: string; jumlah_total: number; jumlah_tersedia: number }
        | undefined;
      if (!item) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Barang inventaris terkait tidak ditemukan.' });
        return;
      }

      const deductsStock = new Set(['Disetujui', 'Dipinjam', 'Terlambat']);
      const wasDeducted = deductsStock.has(loan.status);
      const willBeDeducted = deductsStock.has(nextStatus);

      if (!wasDeducted && willBeDeducted) {
        if (item.jumlah_tersedia < loan.jumlah) {
          db.exec('ROLLBACK');
          res.status(400).json({
            error: `Stok tersedia "${item.nama_barang}" tidak mencukupi (tersisa ${item.jumlah_tersedia} unit).`,
          });
          return;
        }
        db.prepare(
          `UPDATE inventaris SET jumlah_tersedia = jumlah_tersedia - ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(loan.jumlah, auth.userId, item.id);
      } else if (wasDeducted && !willBeDeducted) {
        const restored = Math.min(item.jumlah_total, item.jumlah_tersedia + loan.jumlah);
        db.prepare(
          `UPDATE inventaris SET jumlah_tersedia = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(restored, auth.userId, item.id);
      }

      const tanggalKembali =
        nextStatus === 'Dikembalikan'
          ? cleanOptionalText(req.body?.tanggal_kembali, 30) || new Date().toISOString().slice(0, 10)
          : null;

      db.prepare(
        `UPDATE peminjaman
         SET status = ?, tanggal_kembali = COALESCE(?, tanggal_kembali),
             kondisi_kembali = COALESCE(?, kondisi_kembali),
             disetujui_oleh = COALESCE(disetujui_oleh, ?),
             waktu_persetujuan = COALESCE(waktu_persetujuan, datetime('now')),
             updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nextStatus,
        tanggalKembali,
        cleanOptionalText(req.body?.kondisi_kembali, 120),
        auth.userId,
        auth.userId,
        id
      );

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: `Status Peminjaman: ${nextStatus}`,
        modul: 'Peminjaman Barang',
        detail: `${loan.peminjam_nama} · ${loan.jumlah}x ${item.nama_barang} -> ${nextStatus}.`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      res.status(500).json({ error: 'Gagal memperbarui status peminjaman.' });
      return;
    }

    res.json({ ok: true });
  });

  // ============================================================================
  // 11. PENGATURAN ORGANISASI (HANYA KETUA MENGUBAH; PUBLIC INFO AMAN UNTUK SEMUA)
  // ============================================================================
  app.get('/api/pengaturan', requireAuth, requireRoles('ketua'), (_req, res) => {
    const info = getPublicOrgInfo(db);
    const settings = getOrgSettingsMap(db);
    res.json({
      orgInfo: info,
      googleDriveConfigured: isGoogleDriveConfigured(),
      driveStatus: isGoogleDriveConfigured() ? 'TERHUBUNG' : 'BELUM_TERHUBUNG',
      lastBackup: settings.backup_terakhir || null,
    });
  });

  app.put('/api/pengaturan', requireAuth, requireRoles('ketua'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const namaOrg = cleanOptionalText(req.body?.nama_organisasi, 120) || 'GENERASI PUTRA RIMBA';
    const tingkatOrg = cleanOptionalText(req.body?.tingkat_organisasi, 120) || 'Karang Taruna Tingkat Dusun';
    const alamatOrg = cleanOptionalText(req.body?.alamat_organisasi, 240) || '-';
    const kontakOrg = cleanOptionalText(req.body?.kontak_organisasi, 120) || '-';
    const periodeOrg = cleanOptionalText(req.body?.periode_kepengurusan, 60) || '2025–2028';
    const aksesRaw = String(req.body?.akses_kas_anggota || 'ringkasan');
    const aksesKas = aksesRaw === 'semua' || aksesRaw === 'tertutup' ? aksesRaw : 'ringkasan';

    const updates: [string, string][] = [
      ['nama_organisasi', namaOrg],
      ['tingkat_organisasi', tingkatOrg],
      ['alamat_organisasi', alamatOrg],
      ['kontak_organisasi', kontakOrg],
      ['periode_kepengurusan', periodeOrg],
      ['akses_kas_anggota', aksesKas],
    ];
    if (typeof req.body?.logo_url === 'string') {
      updates.push(['logo_url', req.body.logo_url.slice(0, 400)]);
    }
    if (typeof req.body?.logo_drive_file_id === 'string') {
      updates.push(['logo_drive_file_id', req.body.logo_drive_file_id.slice(0, 150)]);
    }

    const stmt = db.prepare(
      `INSERT INTO pengaturan (key, value, updated_by, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`
    );
    for (const [k, v] of updates) {
      stmt.run(k, v, auth.userId);
    }

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Pengaturan Organisasi',
      modul: 'Pengaturan',
      detail: `Memperbarui profil organisasi (${namaOrg}, periode ${periodeOrg}, akses kas anggota: ${aksesKas}).`,
      ipAddress: getClientIp(req),
    });

    res.json({ orgInfo: getPublicOrgInfo(db) });
  });

  // ============================================================================
  // 12. BACKUP & RESTORE DATABASE (HANYA KETUA, MAKS 30 BACKUP)
  // ============================================================================
  app.get('/api/backup', requireAuth, requireRoles('ketua'), (_req, res) => {
    const history = db
      .prepare(
        `SELECT b.id, b.file_name, b.storage_mode, b.drive_file_id, b.file_size, b.checksum_sha256,
                b.record_counts_json, b.trigger_type, b.status, b.catatan, b.created_at,
                u.username AS created_by_username
         FROM backup_history b
         LEFT JOIN users u ON u.id = b.created_by
         ORDER BY b.id DESC
         LIMIT 30`
      )
      .all();

    res.json({
      history,
      googleDriveConfigured: isGoogleDriveConfigured(),
      cronConfigured: false, // Pada pratinjau lokal tidak ada Cloudflare Cron; aktif di Cloudflare Workers
      maxRetention: 30,
    });
  });

  app.post('/api/backup', requireAuth, requireRoles('ketua'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const snap = createDatabaseBackupSnapshot(db, {
      userId: auth.userId,
      username: auth.username,
      triggerType: 'manual',
    });

    let storageMode: 'google_drive' | 'local_preview' = 'local_preview';
    let driveFileId: string | null = null;
    let catatan = 'Snapshot JSON tersimpan lokal di server pratinjau (Google Drive belum dikonfigurasi).';

    if (isGoogleDriveConfigured()) {
      try {
        const uploaded = await uploadToStorage({
          db,
          folder: 'backup',
          buffer: Buffer.from(snap.snapshotJson, 'utf8'),
          fileName: snap.fileName,
          mimeType: 'application/json',
        });
        storageMode = 'google_drive';
        driveFileId = uploaded.driveFileId;
        catatan = 'Backup berhasil diunggah ke folder BACKUP DATABASE di Google Drive.';
      } catch (err) {
        catatan = `Gagal mengunggah ke Google Drive (${err instanceof Error ? err.message : 'Error'}), disimpan lokal sebagai cadangan.`;
      }
    }

    // Simpan file cadangan lokal terkurung untuk mode pratinjau
    const targetPath = path.resolve(BACKUP_ROOT, snap.fileName);
    if (targetPath.startsWith(BACKUP_ROOT + path.sep)) {
      fs.writeFileSync(targetPath, snap.snapshotJson, 'utf8');
    }

    const r = db
      .prepare(
        `INSERT INTO backup_history (
           file_name, storage_mode, drive_file_id, file_size, checksum_sha256,
           record_counts_json, snapshot_json, trigger_type, status, catatan, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', 'berhasil', ?, ?)`
      )
      .run(
        snap.fileName,
        storageMode,
        driveFileId,
        snap.fileSize,
        snap.checksum,
        snap.recordCountsJson,
        snap.snapshotJson,
        catatan,
        auth.userId
      );

    // Pertahankan maksimal 30 riwayat backup
    const oldRows = db
      .prepare('SELECT id, file_name, drive_file_id FROM backup_history ORDER BY id DESC LIMIT -1 OFFSET 30')
      .all() as { id: number; file_name: string; drive_file_id: string | null }[];
    for (const old of oldRows) {
      await deleteFromStorage(null, old.drive_file_id);
      const oldLocal = path.resolve(BACKUP_ROOT, old.file_name);
      if (oldLocal.startsWith(BACKUP_ROOT + path.sep) && fs.existsSync(oldLocal)) {
        try {
          fs.unlinkSync(oldLocal);
        } catch {
          // abaikan
        }
      }
      db.prepare('DELETE FROM backup_history WHERE id = ?').run(old.id);
    }

    db.prepare(
      `INSERT INTO pengaturan (key, value, updated_by, updated_at) VALUES ('backup_terakhir', ?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`
    ).run(new Date().toISOString(), auth.userId);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Backup Database',
      modul: 'Backup & Restore',
      detail: `Membuat backup ${snap.fileName} (${storageMode}, ${(snap.fileSize / 1024).toFixed(1)} KB).`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ id: Number(r.lastInsertRowid), fileName: snap.fileName, storageMode, catatan });
  });

  app.get('/api/backup/:id/download', requireAuth, requireRoles('ketua'), (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT file_name, snapshot_json FROM backup_history WHERE id = ?')
      .get(id) as { file_name: string; snapshot_json: string | null } | undefined;
    if (!row || !row.snapshot_json) {
      res.status(404).json({ error: 'Snapshot backup tidak ditemukan.' });
      return;
    }
    const safeName = row.file_name.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(row.snapshot_json);
  });

  function restoreFromSnapshotObject(
    parsed: Record<string, unknown>,
    auth: AuthContext,
    ipAddress: string,
    sourceLabel: string
  ) {
    const data = parsed.data as Record<string, Record<string, unknown>[]> | undefined;
    if (!data || !Array.isArray(data.users) || !Array.isArray(data.anggota)) {
      throw new Error('Struktur file backup tidak valid atau tidak berisi tabel inti organisasi.');
    }

    const restoreOrder = [
      'users',
      'anggota',
      'struktur_organisasi',
      'struktur_riwayat',
      'agenda',
      'program_kerja',
      'pengumuman',
      'kategori_kas',
      'kas',
      'kas_log',
      'galeri',
      'dokumen',
      'surat_masuk',
      'surat_keluar',
      'inventaris',
      'inventaris_log',
      'peminjaman',
      'pengaturan',
    ] as const;

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const tbl of [...restoreOrder].reverse()) {
        db.exec(`DELETE FROM ${tbl};`);
      }

      for (const tbl of restoreOrder) {
        const rows = data[tbl];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        const tableColsInfo = db.prepare(`PRAGMA table_info(${tbl})`).all() as { name: string }[];
        const validColSet = new Set(tableColsInfo.map((c) => c.name));

        for (const row of rows) {
          const cols = Object.keys(row).filter((k) => validColSet.has(k));
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const sql = `INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`;
          const vals = cols.map((c) => {
            const v = row[c];
            if (v === undefined) return null;
            return v as string | number | null;
          });
          db.prepare(sql).run(...vals);
        }
      }

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Restore Database',
        modul: 'Backup & Restore',
        detail: `Memulihkan database dari backup (${sourceLabel}).`,
        ipAddress,
      });

      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // abaikan
      }
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  app.post('/api/backup/:id/restore', requireAuth, requireRoles('ketua'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const id = Number(req.params.id);
    if (req.body?.confirmation !== 'PULIHKAN DATA') {
      res.status(400).json({ error: 'Ketik persis "PULIHKAN DATA" untuk mengonfirmasi pemulihan database.' });
      return;
    }

    const row = db
      .prepare('SELECT file_name, checksum_sha256, snapshot_json FROM backup_history WHERE id = ?')
      .get(id) as
      | { file_name: string; checksum_sha256: string; snapshot_json: string | null }
      | undefined;
    if (!row || !row.snapshot_json) {
      res.status(404).json({ error: 'Data snapshot backup tidak ditemukan.' });
      return;
    }

    const actualChecksum = crypto.createHash('sha256').update(row.snapshot_json).digest('hex');
    if (actualChecksum !== row.checksum_sha256) {
      res.status(400).json({ error: 'Checksum SHA-256 backup tidak cocok. Pemulihan dibatalkan demi integritas data.' });
      return;
    }

    try {
      const parsed = JSON.parse(row.snapshot_json) as Record<string, unknown>;
      restoreFromSnapshotObject(parsed, auth, getClientIp(req), row.file_name);
      res.json({ ok: true, message: `Database berhasil dipulihkan dari ${row.file_name}.` });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memulihkan database dari snapshot.',
      });
    }
  });

  app.post('/api/backup/restore-upload', requireAuth, requireRoles('ketua'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    if (req.body?.confirmation !== 'PULIHKAN DATA') {
      res.status(400).json({ error: 'Ketik persis "PULIHKAN DATA" untuk mengonfirmasi pemulihan.' });
      return;
    }
    const rawJson = req.body?.snapshotJson;
    if (typeof rawJson !== 'string' || rawJson.length < 20 || rawJson.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'File JSON backup tidak valid atau melebihi 10 MB.' });
      return;
    }

    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      restoreFromSnapshotObject(parsed, auth, getClientIp(req), 'Unggahan File JSON');
      res.json({ ok: true, message: 'Database berhasil dipulihkan dari file backup JSON.' });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Format JSON backup tidak valid.',
      });
    }
  });
}
