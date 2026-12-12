import type { AuthSession, D1PreparedStatement, Env, WorkerHelpers } from './types';
import {
  deleteDriveFileIfConfigured,
  fetchDriveFileResponse,
  isWorkerDriveConfigured,
  parseWorkerUpload,
  uploadBytesToDrive,
  type WorkerUploadFolderKey,
} from './drive';

const VALID_UPLOAD_FOLDERS = new Set<WorkerUploadFolderKey>([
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

export async function getWorkerPublicOrgInfo(env: Env) {
  const rows = await env.DB.prepare('SELECT key, value FROM pengaturan').all<{
    key: string;
    value: string;
  }>();
  const s: Record<string, string> = {};
  for (const r of rows.results) s[r.key] = r.value;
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

async function computeWorkerKasSummary(env: Env) {
  const row = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' THEN nominal ELSE 0 END), 0) AS total_masuk,
       COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' THEN nominal ELSE 0 END), 0) AS total_keluar,
       COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' AND strftime('%Y-%m', tanggal_transaksi) = strftime('%Y-%m', 'now') THEN nominal ELSE 0 END), 0) AS bulan_masuk,
       COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' AND strftime('%Y-%m', tanggal_transaksi) = strftime('%Y-%m', 'now') THEN nominal ELSE 0 END), 0) AS bulan_keluar
     FROM kas`
  ).first<{
    total_masuk: number;
    total_keluar: number;
    bulan_masuk: number;
    bulan_keluar: number;
  }>();
  const totalMasuk = row?.total_masuk || 0;
  const totalKeluar = row?.total_keluar || 0;
  return {
    totalMasuk,
    totalKeluar,
    bulanMasuk: row?.bulan_masuk || 0,
    bulanKeluar: row?.bulan_keluar || 0,
    saldo: totalMasuk - totalKeluar,
  };
}

function buildCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function runWorkerBackup(
  env: Env,
  params: { userId: number | null; username: string | null; triggerType: 'manual' | 'cron_24h'; sha256Hex: (v: string) => Promise<string> }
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
  for (const t of tables) {
    const res = await env.DB.prepare(`SELECT * FROM ${t}`).all();
    data[t] = res.results;
    recordCounts[t] = res.results.length;
  }

  const snapshotObj = {
    app: 'GENERASI PUTRA RIMBA',
    schema_version: '2.0',
    created_at: new Date().toISOString(),
    trigger_type: params.triggerType,
    created_by: params.username || 'cron_24h',
    record_counts: recordCounts,
    data,
  };

  const snapshotJson = JSON.stringify(snapshotObj);
  const checksum = await params.sha256Hex(snapshotJson);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `backup-gpr-${stamp}.json`;
  const encBytes = new TextEncoder().encode(snapshotJson);
  const bytesBuf = new ArrayBuffer(encBytes.length);
  const bytes = new Uint8Array(bytesBuf);
  bytes.set(encBytes);

  let storageMode: 'google_drive' | 'd1_snapshot' = 'd1_snapshot';
  let driveFileId: string | null = null;
  let catatan = 'Snapshot tersimpan di D1 (Google Drive OAuth belum dikonfigurasi pada Cloudflare Secrets).';

  if (isWorkerDriveConfigured(env)) {
    try {
      const up = await uploadBytesToDrive(env, {
        folder: 'backup',
        bytes,
        fileName,
        mimeType: 'application/json',
      });
      storageMode = 'google_drive';
      driveFileId = up.driveFileId;
      catatan = 'Backup otomatis/manual tersimpan di Google Drive folder BACKUP DATABASE.';
    } catch (err) {
      catatan = `Gagal unggah Drive (${err instanceof Error ? err.message : 'Error'}), disimpan di snapshot D1.`;
    }
  }

  const ins = await env.DB.prepare(
    `INSERT INTO backup_history (
       file_name, storage_mode, drive_file_id, file_size, checksum_sha256,
       record_counts_json, snapshot_json, trigger_type, status, catatan, created_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'berhasil', ?, ?)`
  )
    .bind(
      fileName,
      storageMode,
      driveFileId,
      bytes.length,
      checksum,
      JSON.stringify(recordCounts),
      snapshotJson,
      params.triggerType,
      catatan,
      params.userId
    )
    .run();

  const oldRows = await env.DB.prepare(
    'SELECT id, drive_file_id FROM backup_history ORDER BY id DESC LIMIT -1 OFFSET 30'
  ).all<{ id: number; drive_file_id: string | null }>();
  for (const old of oldRows.results) {
    await deleteDriveFileIfConfigured(env, old.drive_file_id);
    await env.DB.prepare('DELETE FROM backup_history WHERE id = ?').bind(old.id).run();
  }

  await env.DB.prepare(
    `INSERT INTO pengaturan (key, value, updated_by, updated_at) VALUES ('backup_terakhir', ?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`
  )
    .bind(new Date().toISOString(), params.userId)
    .run();

  return {
    id: Number(ins.meta.last_row_id),
    fileName,
    storageMode,
    catatan,
    fileSize: bytes.length,
  };
}

export async function handleWorkerModuleRoutes(
  request: Request,
  env: Env,
  auth: AuthSession,
  path: string,
  method: string,
  url: URL,
  helpers: WorkerHelpers
): Promise<Response | null> {
  const { jsonResponse, cleanOptionalText, getClientIp, logActivity, sha256Hex } = helpers;

  // 1. Upload File ke Google Drive
  if (path === '/api/uploads' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const folder = String(body.folder || 'dokumen') as WorkerUploadFolderKey;
    if (!VALID_UPLOAD_FOLDERS.has(folder)) {
      return jsonResponse({ error: 'Folder unggahan tidak valid.' }, 400, request, env);
    }
    if (folder === 'logo' && auth.role !== 'ketua') {
      return jsonResponse({ error: 'Hanya Ketua yang dapat mengubah logo.' }, 403, request, env);
    }
    if (folder === 'bukti_kas' && auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses unggah bukti kas ditolak.' }, 403, request, env);
    }
    if (
      (folder === 'galeri' || folder === 'agenda' || folder === 'dokumen' || folder === 'surat') &&
      auth.role !== 'ketua' &&
      auth.role !== 'pengurus'
    ) {
      return jsonResponse({ error: 'Hak akses unggah ditolak.' }, 403, request, env);
    }

    if (!isWorkerDriveConfigured(env)) {
      return jsonResponse(
        {
          error:
            'Google Drive OAuth belum dikonfigurasi di Cloudflare Workers Secrets (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN).',
        },
        503,
        request,
        env
      );
    }

    try {
      const imageOnly =
        folder === 'foto_profil' || folder === 'galeri' || folder === 'agenda' || folder === 'logo';
      const parsed = parseWorkerUpload({
        fileName: body.fileName,
        mimeType: body.mimeType,
        dataBase64: body.dataBase64,
        imageOnly,
      });
      const uploaded = await uploadBytesToDrive(env, {
        folder,
        bytes: parsed.bytes,
        fileName: parsed.safeOriginalName,
        mimeType: parsed.mime,
      });
      return jsonResponse(
        {
          file_url: uploaded.fileUrl,
          drive_file_id: uploaded.driveFileId,
          file_name: parsed.safeOriginalName,
          mime_type: parsed.mime,
          file_size: parsed.bytes.length,
          storage_mode: 'google_drive',
        },
        201,
        request,
        env
      );
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal mengunggah file.' },
        400,
        request,
        env
      );
    }
  }

  // Proxy Download File Google Drive
  const driveMatch = path.match(/^\/api\/files\/drive\/([a-zA-Z0-9_-]+)$/);
  if (driveMatch && method === 'GET') {
    const fileId = driveMatch[1];
    const doc = await env.DB.prepare('SELECT visibilitas FROM dokumen WHERE drive_file_id = ?')
      .bind(fileId)
      .first<{ visibilitas: string }>();
    if (doc) {
      if (doc.visibilitas === 'ketua' && auth.role !== 'ketua') {
        return jsonResponse({ error: 'Dokumen khusus Ketua.' }, 403, request, env);
      }
      if (doc.visibilitas === 'pengurus' && auth.role !== 'ketua' && auth.role !== 'pengurus') {
        return jsonResponse({ error: 'Dokumen khusus Pengurus.' }, 403, request, env);
      }
    }
    if (!isWorkerDriveConfigured(env)) {
      return jsonResponse({ error: 'Google Drive belum dikonfigurasi.' }, 503, request, env);
    }
    const dispName = url.searchParams.get('name') || fileId;
    return fetchDriveFileResponse(env, fileId, dispName);
  }

  // 2. Struktur Organisasi
  if (path === '/api/struktur' && method === 'GET') {
    const positions = await env.DB.prepare(
      `SELECT s.*, a.foto_url AS anggota_foto_url
       FROM struktur_organisasi s
       LEFT JOIN anggota a ON a.id = s.anggota_id
       ORDER BY s.urutan ASC, s.id ASC`
    ).all();
    const history = await env.DB.prepare(
      `SELECT r.*, u.username AS diubah_oleh_username
       FROM struktur_riwayat r
       LEFT JOIN users u ON u.id = r.diubah_oleh
       ORDER BY r.id DESC LIMIT 50`
    ).all();
    return jsonResponse(
      {
        positions: positions.results.map((r) => ({
          ...r,
          foto_url: r.foto_url || r.anggota_foto_url || null,
        })),
        history: history.results,
      },
      200,
      request,
      env
    );
  }

  if (path === '/api/struktur' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const jabatan = cleanOptionalText(body.jabatan, 100);
    const anggotaId = body.anggota_id ? Number(body.anggota_id) : null;
    const namaManual = cleanOptionalText(body.nama, 100);
    if (!jabatan) return jsonResponse({ error: 'Jabatan wajib diisi.' }, 400, request, env);

    let resolvedNama = namaManual || '';
    let resolvedFoto: string | null = null;
    if (anggotaId) {
      const m = await env.DB.prepare('SELECT nama_lengkap, foto_url FROM anggota WHERE id = ?')
        .bind(anggotaId)
        .first<{ nama_lengkap: string; foto_url: string | null }>();
      if (!m) return jsonResponse({ error: 'Anggota tidak ditemukan.' }, 404, request, env);
      resolvedNama = m.nama_lengkap;
      resolvedFoto = m.foto_url;
    }
    if (!resolvedNama) return jsonResponse({ error: 'Nama pejabat wajib diisi.' }, 400, request, env);
    const periode =
      cleanOptionalText(body.periode, 40) || (await getWorkerPublicOrgInfo(env)).periode_kepengurusan;

    const r = await env.DB.prepare(
      `INSERT INTO struktur_organisasi (anggota_id, nama, jabatan, bidang, deskripsi_tugas, periode, urutan, foto_url, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        anggotaId,
        resolvedNama,
        jabatan,
        cleanOptionalText(body.bidang, 100),
        cleanOptionalText(body.deskripsi_tugas, 600),
        periode,
        Number(body.urutan) || 10,
        resolvedFoto,
        auth.userId,
        auth.userId
      )
      .run();
    const id = Number(r.meta.last_row_id);
    await env.DB.prepare(
      `INSERT INTO struktur_riwayat (struktur_id, anggota_id_baru, nama_baru, jabatan, periode, alasan_perubahan, diubah_oleh)
       VALUES (?, ?, ?, ?, ?, 'Penetapan jabatan baru', ?)`
    )
      .bind(id, anggotaId, resolvedNama, jabatan, periode, auth.userId)
      .run();
    return jsonResponse({ id }, 201, request, env);
  }

  const strukturMatch = path.match(/^\/api\/struktur\/(\d+)$/);
  if (strukturMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(strukturMatch[1]);
    const existing = await env.DB.prepare('SELECT * FROM struktur_organisasi WHERE id = ?')
      .bind(id)
      .first<{ id: number; anggota_id: number | null; nama: string; jabatan: string; periode: string }>();
    if (!existing) return jsonResponse({ error: 'Posisi tidak ditemukan.' }, 404, request, env);

    if (method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO struktur_riwayat (struktur_id, anggota_id_lama, nama_lama, jabatan, periode, alasan_perubahan, diubah_oleh)
           VALUES (?, ?, ?, ?, ?, 'Jabatan dihapus dari struktur', ?)`
        ).bind(id, existing.anggota_id, existing.nama, existing.jabatan, existing.periode, auth.userId),
        env.DB.prepare('DELETE FROM struktur_organisasi WHERE id = ?').bind(id),
      ]);
      return jsonResponse({ ok: true }, 200, request, env);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const jabatan = cleanOptionalText(body.jabatan, 100) || existing.jabatan;
    const anggotaId = body.anggota_id ? Number(body.anggota_id) : null;
    let resolvedNama = cleanOptionalText(body.nama, 100) || existing.nama;
    let resolvedFoto: string | null = null;
    if (anggotaId) {
      const m = await env.DB.prepare('SELECT nama_lengkap, foto_url FROM anggota WHERE id = ?')
        .bind(anggotaId)
        .first<{ nama_lengkap: string; foto_url: string | null }>();
      if (!m) return jsonResponse({ error: 'Anggota tidak ditemukan.' }, 404, request, env);
      resolvedNama = m.nama_lengkap;
      resolvedFoto = m.foto_url;
    }
    const periode = cleanOptionalText(body.periode, 40) || existing.periode;
    await env.DB.prepare(
      `UPDATE struktur_organisasi
       SET anggota_id = ?, nama = ?, jabatan = ?, bidang = ?, deskripsi_tugas = ?,
           periode = ?, urutan = ?, foto_url = COALESCE(?, foto_url), updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        anggotaId,
        resolvedNama,
        jabatan,
        cleanOptionalText(body.bidang, 100),
        cleanOptionalText(body.deskripsi_tugas, 600),
        periode,
        Number(body.urutan) || 10,
        resolvedFoto,
        auth.userId,
        id
      )
      .run();

    if (existing.nama !== resolvedNama || existing.anggota_id !== anggotaId || existing.jabatan !== jabatan) {
      await env.DB.prepare(
        `INSERT INTO struktur_riwayat (struktur_id, anggota_id_lama, nama_lama, anggota_id_baru, nama_baru, jabatan, periode, alasan_perubahan, diubah_oleh)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          existing.anggota_id,
          existing.nama,
          anggotaId,
          resolvedNama,
          jabatan,
          periode,
          cleanOptionalText(body.alasan_perubahan, 250) || 'Pembaruan struktur pengurus',
          auth.userId
        )
        .run();
    }
    return jsonResponse({ ok: true }, 200, request, env);
  }

  // 3. Agenda & Kegiatan
  if (path === '/api/agenda' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    const status = (url.searchParams.get('status') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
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
    const rows = await env.DB.prepare(`SELECT * FROM agenda ${whereSql} ORDER BY tanggal_mulai DESC, id DESC`)
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/agenda' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 140);
    const tanggal = cleanOptionalText(body.tanggal_mulai, 30);
    if (!judul || !tanggal) return jsonResponse({ error: 'Judul dan tanggal wajib diisi.' }, 400, request, env);
    const r = await env.DB.prepare(
      `INSERT INTO agenda (judul, deskripsi, tanggal_mulai, jam_mulai, jam_selesai, lokasi, penanggung_jawab, kategori, dokumentasi_url, dokumentasi_drive_id, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        judul,
        cleanOptionalText(body.deskripsi, 1500),
        tanggal,
        cleanOptionalText(body.jam_mulai, 15),
        cleanOptionalText(body.jam_selesai, 15),
        cleanOptionalText(body.lokasi, 150),
        cleanOptionalText(body.penanggung_jawab, 100),
        cleanOptionalText(body.kategori, 60) || 'Kegiatan Dusun',
        cleanOptionalText(body.dokumentasi_url, 400),
        cleanOptionalText(body.dokumentasi_drive_id, 150),
        ['Akan datang', 'Berlangsung', 'Selesai', 'Dibatalkan'].includes(String(body.status))
          ? String(body.status)
          : 'Akan datang',
        auth.userId,
        auth.userId
      )
      .run();
    const item = await env.DB.prepare('SELECT * FROM agenda WHERE id = ?')
      .bind(Number(r.meta.last_row_id))
      .first();
    return jsonResponse({ item }, 201, request, env);
  }

  const agendaMatch = path.match(/^\/api\/agenda\/(\d+)$/);
  if (agendaMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(agendaMatch[1]);
    const existing = await env.DB.prepare('SELECT id, dokumentasi_drive_id FROM agenda WHERE id = ?')
      .bind(id)
      .first<{ id: number; dokumentasi_drive_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Agenda tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.dokumentasi_drive_id);
      await env.DB.prepare('DELETE FROM agenda WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 140);
    const tanggal = cleanOptionalText(body.tanggal_mulai, 30);
    if (!judul || !tanggal) return jsonResponse({ error: 'Judul dan tanggal wajib diisi.' }, 400, request, env);
    await env.DB.prepare(
      `UPDATE agenda SET judul = ?, deskripsi = ?, tanggal_mulai = ?, jam_mulai = ?, jam_selesai = ?,
         lokasi = ?, penanggung_jawab = ?, kategori = ?,
         dokumentasi_url = COALESCE(?, dokumentasi_url), dokumentasi_drive_id = COALESCE(?, dokumentasi_drive_id),
         status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        judul,
        cleanOptionalText(body.deskripsi, 1500),
        tanggal,
        cleanOptionalText(body.jam_mulai, 15),
        cleanOptionalText(body.jam_selesai, 15),
        cleanOptionalText(body.lokasi, 150),
        cleanOptionalText(body.penanggung_jawab, 100),
        cleanOptionalText(body.kategori, 60) || 'Kegiatan Dusun',
        cleanOptionalText(body.dokumentasi_url, 400),
        cleanOptionalText(body.dokumentasi_drive_id, 150),
        ['Akan datang', 'Berlangsung', 'Selesai', 'Dibatalkan'].includes(String(body.status))
          ? String(body.status)
          : 'Akan datang',
        auth.userId,
        id
      )
      .run();
    const item = await env.DB.prepare('SELECT * FROM agenda WHERE id = ?').bind(id).first();
    return jsonResponse({ item }, 200, request, env);
  }

  // 4. Program Kerja
  if (path === '/api/program-kerja' && method === 'GET') {
    const status = (url.searchParams.get('status') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q) {
      const p = `%${q}%`;
      clauses.push("(nama_program LIKE ? OR COALESCE(bidang, '') LIKE ?)");
      params.push(p, p);
    }
    if (status && status !== 'Semua') {
      clauses.push('status = ?');
      params.push(status);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(`SELECT * FROM program_kerja ${whereSql} ORDER BY id DESC`)
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/program-kerja' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const namaProgram = cleanOptionalText(body.nama_program, 160);
    if (!namaProgram) return jsonResponse({ error: 'Nama program kerja wajib diisi.' }, 400, request, env);
    const r = await env.DB.prepare(
      `INSERT INTO program_kerja (nama_program, bidang, deskripsi, target, target_waktu, penanggung_jawab, anggaran_rencana, progres_persen, status, laporan_hasil, dokumentasi_url, dokumentasi_drive_id, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        namaProgram,
        cleanOptionalText(body.bidang, 100),
        cleanOptionalText(body.deskripsi, 1500),
        cleanOptionalText(body.target, 400),
        cleanOptionalText(body.target_waktu, 80),
        cleanOptionalText(body.penanggung_jawab, 100),
        Math.max(0, Math.round(Number(body.anggaran_rencana) || 0)),
        Math.min(100, Math.max(0, Math.round(Number(body.progres_persen) || 0))),
        ['Direncanakan', 'Berjalan', 'Selesai', 'Ditunda'].includes(String(body.status))
          ? String(body.status)
          : 'Direncanakan',
        cleanOptionalText(body.laporan_hasil, 1500),
        cleanOptionalText(body.dokumentasi_url, 400),
        cleanOptionalText(body.dokumentasi_drive_id, 150),
        auth.userId,
        auth.userId
      )
      .run();
    const item = await env.DB.prepare('SELECT * FROM program_kerja WHERE id = ?')
      .bind(Number(r.meta.last_row_id))
      .first();
    return jsonResponse({ item }, 201, request, env);
  }

  const prokerMatch = path.match(/^\/api\/program-kerja\/(\d+)$/);
  if (prokerMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(prokerMatch[1]);
    const existing = await env.DB.prepare('SELECT id, dokumentasi_drive_id FROM program_kerja WHERE id = ?')
      .bind(id)
      .first<{ id: number; dokumentasi_drive_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Program kerja tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.dokumentasi_drive_id);
      await env.DB.prepare('DELETE FROM program_kerja WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const namaProgram = cleanOptionalText(body.nama_program, 160);
    if (!namaProgram) return jsonResponse({ error: 'Nama program wajib diisi.' }, 400, request, env);
    await env.DB.prepare(
      `UPDATE program_kerja SET nama_program = ?, bidang = ?, deskripsi = ?, target = ?, target_waktu = ?,
         penanggung_jawab = ?, anggaran_rencana = ?, progres_persen = ?, status = ?, laporan_hasil = ?,
         dokumentasi_url = COALESCE(?, dokumentasi_url), dokumentasi_drive_id = COALESCE(?, dokumentasi_drive_id),
         updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        namaProgram,
        cleanOptionalText(body.bidang, 100),
        cleanOptionalText(body.deskripsi, 1500),
        cleanOptionalText(body.target, 400),
        cleanOptionalText(body.target_waktu, 80),
        cleanOptionalText(body.penanggung_jawab, 100),
        Math.max(0, Math.round(Number(body.anggaran_rencana) || 0)),
        Math.min(100, Math.max(0, Math.round(Number(body.progres_persen) || 0))),
        ['Direncanakan', 'Berjalan', 'Selesai', 'Ditunda'].includes(String(body.status))
          ? String(body.status)
          : 'Direncanakan',
        cleanOptionalText(body.laporan_hasil, 1500),
        cleanOptionalText(body.dokumentasi_url, 400),
        cleanOptionalText(body.dokumentasi_drive_id, 150),
        auth.userId,
        id
      )
      .run();
    return jsonResponse(
      { item: await env.DB.prepare('SELECT * FROM program_kerja WHERE id = ?').bind(id).first() },
      200,
      request,
      env
    );
  }

  // 5. Pengumuman
  if (path === '/api/pengumuman' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      clauses.push("p.status = 'diterbitkan'");
    }
    if (q) {
      const p = `%${q}%`;
      clauses.push('(p.judul LIKE ? OR p.isi LIKE ?)');
      params.push(p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(
      `SELECT p.*, u.username AS penulis_username FROM pengumuman p LEFT JOIN users u ON u.id = p.penulis_id ${whereSql} ORDER BY p.is_penting DESC, p.tanggal_publikasi DESC, p.id DESC`
    )
      .bind(...params)
      .all();
    return jsonResponse(
      { items: rows.results.map((r) => ({ ...r, is_penting: r.is_penting === 1 })) },
      200,
      request,
      env
    );
  }

  if (path === '/api/pengumuman' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 160);
    const isi = cleanOptionalText(body.isi, 5000);
    if (!judul || !isi) return jsonResponse({ error: 'Judul dan isi wajib diisi.' }, 400, request, env);
    const r = await env.DB.prepare(
      `INSERT INTO pengumuman (judul, isi, is_penting, status, lampiran_nama, lampiran_url, drive_file_id, tanggal_publikasi, penulis_id, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        judul,
        isi,
        body.is_penting ? 1 : 0,
        body.status === 'draft' ? 'draft' : 'diterbitkan',
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        cleanOptionalText(body.tanggal_publikasi, 30) || new Date().toISOString(),
        auth.userId,
        auth.userId
      )
      .run();
    return jsonResponse({ id: Number(r.meta.last_row_id) }, 201, request, env);
  }

  const pengumumanMatch = path.match(/^\/api\/pengumuman\/(\d+)$/);
  if (pengumumanMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(pengumumanMatch[1]);
    const existing = await env.DB.prepare('SELECT id, drive_file_id FROM pengumuman WHERE id = ?')
      .bind(id)
      .first<{ id: number; drive_file_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Pengumuman tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.drive_file_id);
      await env.DB.prepare('DELETE FROM pengumuman WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 160);
    const isi = cleanOptionalText(body.isi, 5000);
    if (!judul || !isi) return jsonResponse({ error: 'Judul dan isi wajib diisi.' }, 400, request, env);
    await env.DB.prepare(
      `UPDATE pengumuman SET judul = ?, isi = ?, is_penting = ?, status = ?,
         lampiran_nama = COALESCE(?, lampiran_nama), lampiran_url = COALESCE(?, lampiran_url),
         drive_file_id = COALESCE(?, drive_file_id), updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        judul,
        isi,
        body.is_penting ? 1 : 0,
        body.status === 'draft' ? 'draft' : 'diterbitkan',
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        auth.userId,
        id
      )
      .run();
    return jsonResponse({ ok: true }, 200, request, env);
  }

  // 6. Kas Organisasi & Laporan
  if (path === '/api/kas/kategori' && method === 'GET') {
    const res = await env.DB.prepare(
      'SELECT * FROM kategori_kas ORDER BY jenis ASC, is_default DESC, nama ASC'
    ).all();
    return jsonResponse(
      { categories: res.results.map((r) => ({ ...r, is_default: r.is_default === 1 })) },
      200,
      request,
      env
    );
  }

  if (path === '/api/kas/kategori' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nama = cleanOptionalText(body.nama, 80);
    const jenis = body.jenis === 'keluar' ? 'keluar' : body.jenis === 'masuk' ? 'masuk' : null;
    if (!nama || !jenis) return jsonResponse({ error: 'Nama dan jenis wajib diisi.' }, 400, request, env);
    const r = await env.DB.prepare('INSERT INTO kategori_kas (nama, jenis, is_default) VALUES (?, ?, 0)')
      .bind(nama, jenis)
      .run();
    return jsonResponse({ id: Number(r.meta.last_row_id) }, 201, request, env);
  }

  if (path === '/api/kas' && method === 'GET') {
    const orgInfo = await getWorkerPublicOrgInfo(env);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'tertutup') {
      return jsonResponse({ error: 'Akses kas dibatasi kebijakan organisasi.' }, 403, request, env);
    }
    const summary = await computeWorkerKasSummary(env);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'ringkasan') {
      return jsonResponse({ items: [], summary, aksesMode: 'ringkasan' }, 200, request, env);
    }

    const jenis = (url.searchParams.get('jenis') || '').trim();
    const kategori = (url.searchParams.get('kategori') || '').trim();
    const start = (url.searchParams.get('start') || '').trim();
    const end = (url.searchParams.get('end') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];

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
      clauses.push("(k.keterangan LIKE ? OR k.kategori LIKE ? OR COALESCE(k.nomor_transaksi, '') LIKE ?)");
      params.push(p, p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(
      `SELECT k.*, u.username AS created_by_username FROM kas k LEFT JOIN users u ON u.id = k.created_by ${whereSql} ORDER BY k.tanggal_transaksi DESC, k.id DESC LIMIT 200`
    )
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results, summary, aksesMode: 'semua' }, 200, request, env);
  }

  if (path === '/api/kas' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const jenis = body.jenis === 'keluar' ? 'keluar' : body.jenis === 'masuk' ? 'masuk' : null;
    const nominal = Math.round(Number(body.nominal) || 0);
    const tanggal = cleanOptionalText(body.tanggal_transaksi, 30);
    const keterangan = cleanOptionalText(body.keterangan, 500);
    const kategori = cleanOptionalText(body.kategori, 100);
    const idempotencyKey = cleanOptionalText(body.idempotency_key, 100);
    if (!jenis || nominal <= 0 || !tanggal || !keterangan || !kategori) {
      return jsonResponse({ error: 'Semua field kas wajib diisi dan nominal > 0.' }, 400, request, env);
    }

    if (idempotencyKey) {
      const dup = await env.DB.prepare('SELECT id FROM kas WHERE idempotency_key = ?')
        .bind(idempotencyKey)
        .first<{ id: number }>();
      if (dup) {
        return jsonResponse(
          { item: await env.DB.prepare('SELECT * FROM kas WHERE id = ?').bind(dup.id).first(), deduplicated: true },
          200,
          request,
          env
        );
      }
    }

    const summary = await computeWorkerKasSummary(env);
    if (jenis === 'keluar' && nominal > summary.saldo) {
      return jsonResponse({ error: 'Saldo kas tidak mencukupi untuk pengeluaran ini.' }, 400, request, env);
    }

    const cnt = ((await env.DB.prepare('SELECT COUNT(*) AS c FROM kas').first<{ c: number }>())?.c || 0) + 1;
    const nomor = `KAS-${jenis === 'masuk' ? 'IN' : 'OUT'}-${new Date().toISOString().slice(0, 7).replace('-', '')}-${String(cnt).padStart(4, '0')}`;
    const ins = await env.DB.prepare(
      `INSERT INTO kas (nomor_transaksi, jenis, kategori_id, kategori, tanggal_transaksi, nominal, keterangan, sumber_atau_tujuan, penanggung_jawab, status, bukti_url, drive_file_id, idempotency_key, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sah', ?, ?, ?, ?, ?)`
    )
      .bind(
        nomor,
        jenis,
        body.kategori_id ? Number(body.kategori_id) : null,
        kategori,
        tanggal,
        nominal,
        keterangan,
        cleanOptionalText(body.sumber_atau_tujuan, 160),
        cleanOptionalText(body.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(body.bukti_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        idempotencyKey,
        auth.userId,
        auth.userId
      )
      .run();
    const id = Number(ins.meta.last_row_id);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sesudah, alasan, diubah_oleh) VALUES (?, 'Catat Transaksi', ?, 'Pencatatan awal', ?)`
      ).bind(id, `${nomor} | ${jenis.toUpperCase()} | Rp ${nominal}`, auth.userId),
      env.DB.prepare(
        `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address) VALUES (?, ?, ?, ?, 'Kas Organisasi', ?, ?)`
      ).bind(auth.userId, auth.username, auth.role, jenis === 'masuk' ? 'Catat Kas Masuk' : 'Catat Kas Keluar', `${nomor}: Rp ${nominal}`, getClientIp(request)),
    ]);

    return jsonResponse(
      {
        item: await env.DB.prepare('SELECT * FROM kas WHERE id = ?').bind(id).first(),
        summary: await computeWorkerKasSummary(env),
      },
      201,
      request,
      env
    );
  }

  const kasIdMatch = path.match(/^\/api\/kas\/(\d+)$/);
  if (kasIdMatch && method === 'PUT') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(kasIdMatch[1]);
    const existing = await env.DB.prepare('SELECT * FROM kas WHERE id = ?').bind(id).first<{
      id: number;
      jenis: 'masuk' | 'keluar' | 'penyesuaian';
      kategori: string;
      tanggal_transaksi: string;
      nominal: number;
      keterangan: string;
      status: string;
    }>();
    if (!existing) return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404, request, env);
    if (existing.status === 'dibatalkan' || existing.jenis === 'penyesuaian') {
      return jsonResponse({ error: 'Transaksi dibatalkan/pembalikan tidak dapat diubah.' }, 400, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nominal = Math.round(Number(body.nominal) || 0);
    const tanggal = cleanOptionalText(body.tanggal_transaksi, 30);
    const keterangan = cleanOptionalText(body.keterangan, 500);
    const kategori = cleanOptionalText(body.kategori, 100);
    if (nominal <= 0 || !tanggal || !keterangan || !kategori) {
      return jsonResponse({ error: 'Data transaksi wajib valid.' }, 400, request, env);
    }
    const cur = await computeWorkerKasSummary(env);
    const delta = existing.jenis === 'masuk' ? nominal - existing.nominal : existing.nominal - nominal;
    if (cur.saldo + delta < 0) {
      return jsonResponse({ error: 'Saldo kas tidak boleh negatif.' }, 400, request, env);
    }
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE kas SET kategori = ?, kategori_id = ?, tanggal_transaksi = ?, nominal = ?, keterangan = ?,
           sumber_atau_tujuan = ?, penanggung_jawab = ?, bukti_url = COALESCE(?, bukti_url), drive_file_id = COALESCE(?, drive_file_id),
           updated_by = ?, updated_at = datetime('now') WHERE id = ?`
      ).bind(
        kategori,
        body.kategori_id ? Number(body.kategori_id) : null,
        tanggal,
        nominal,
        keterangan,
        cleanOptionalText(body.sumber_atau_tujuan, 160),
        cleanOptionalText(body.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(body.bukti_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        auth.userId,
        id
      ),
      env.DB.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sebelum, ringkasan_sesudah, alasan, diubah_oleh) VALUES (?, 'Ubah Transaksi', ?, ?, ?, ?)`
      ).bind(
        id,
        `${existing.kategori} | Rp ${existing.nominal}`,
        `${kategori} | Rp ${nominal}`,
        cleanOptionalText(body.alasan, 250) || 'Koreksi rincian transaksi',
        auth.userId
      ),
    ]);
    return jsonResponse(
      {
        item: await env.DB.prepare('SELECT * FROM kas WHERE id = ?').bind(id).first(),
        summary: await computeWorkerKasSummary(env),
      },
      200,
      request,
      env
    );
  }

  const kasReverseMatch = path.match(/^\/api\/kas\/(\d+)\/reverse$/);
  if (kasReverseMatch && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(kasReverseMatch[1]);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const alasan = cleanOptionalText(body.alasan, 300);
    if (!alasan || alasan.length < 4) {
      return jsonResponse({ error: 'Alasan pembalikan wajib diisi.' }, 400, request, env);
    }
    const existing = await env.DB.prepare('SELECT * FROM kas WHERE id = ?').bind(id).first<{
      id: number;
      nomor_transaksi: string | null;
      jenis: 'masuk' | 'keluar' | 'penyesuaian';
      kategori: string;
      nominal: number;
      status: string;
    }>();
    if (!existing || existing.status === 'dibatalkan' || existing.jenis === 'penyesuaian') {
      return jsonResponse({ error: 'Transaksi tidak dapat dibalikkan.' }, 400, request, env);
    }
    const cur = await computeWorkerKasSummary(env);
    if (existing.jenis === 'masuk' && cur.saldo - existing.nominal < 0) {
      return jsonResponse({ error: 'Saldo tidak mencukupi untuk pembalikan pemasukan ini.' }, 400, request, env);
    }
    const cnt = ((await env.DB.prepare('SELECT COUNT(*) AS c FROM kas').first<{ c: number }>())?.c || 0) + 1;
    const revNo = `KAS-ADJ-${new Date().toISOString().slice(0, 7).replace('-', '')}-${String(cnt).padStart(4, '0')}`;
    await env.DB.batch([
      env.DB.prepare("UPDATE kas SET status = 'dibatalkan', updated_by = ?, updated_at = datetime('now') WHERE id = ?").bind(
        auth.userId,
        id
      ),
      env.DB.prepare(
        `INSERT INTO kas (nomor_transaksi, jenis, kategori, tanggal_transaksi, nominal, keterangan, penanggung_jawab, status, referensi_koreksi_id, transaksi_asal_id, created_by, updated_by)
         VALUES (?, 'penyesuaian', ?, ?, ?, ?, ?, 'sah', ?, ?, ?, ?)`
      ).bind(
        revNo,
        existing.kategori,
        new Date().toISOString().slice(0, 10),
        existing.nominal,
        `Pembalikan ${existing.nomor_transaksi || `#${id}`}: ${alasan}`,
        auth.username,
        id,
        id,
        auth.userId,
        auth.userId
      ),
      env.DB.prepare(
        `INSERT INTO kas_log (kas_id, aksi, ringkasan_sebelum, ringkasan_sesudah, alasan, diubah_oleh) VALUES (?, 'Pembalikan Transaksi', ?, ?, ?, ?)`
      ).bind(id, `Status sah (Rp ${existing.nominal})`, `Dibatalkan via ${revNo}`, alasan, auth.userId),
    ]);
    return jsonResponse({ ok: true, summary: await computeWorkerKasSummary(env) }, 200, request, env);
  }

  const kasLogsMatch = path.match(/^\/api\/kas\/(\d+)\/logs$/);
  if (kasLogsMatch && method === 'GET') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const rows = await env.DB.prepare(
      `SELECT l.*, u.username AS diubah_oleh_username FROM kas_log l LEFT JOIN users u ON u.id = l.diubah_oleh WHERE l.kas_id = ? ORDER BY l.id DESC`
    )
      .bind(Number(kasLogsMatch[1]))
      .all();
    return jsonResponse({ logs: rows.results }, 200, request, env);
  }

  if (path === '/api/kas/laporan' && method === 'GET') {
    const orgInfo = await getWorkerPublicOrgInfo(env);
    if (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'tertutup') {
      return jsonResponse({ error: 'Laporan kas ditutup untuk anggota.' }, 403, request, env);
    }
    const tahun = String(url.searchParams.get('tahun') || new Date().getFullYear()).slice(0, 4);
    const summary = await computeWorkerKasSummary(env);
    const perBulan = await env.DB.prepare(
      `SELECT strftime('%Y-%m', tanggal_transaksi) AS bulan,
              COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'masuk' THEN nominal ELSE 0 END), 0) AS masuk,
              COALESCE(SUM(CASE WHEN status = 'sah' AND jenis = 'keluar' THEN nominal ELSE 0 END), 0) AS keluar
       FROM kas WHERE strftime('%Y', tanggal_transaksi) = ?
       GROUP BY strftime('%Y-%m', tanggal_transaksi) ORDER BY bulan ASC`
    )
      .bind(tahun)
      .all();
    const perKategori = await env.DB.prepare(
      `SELECT kategori, jenis, COALESCE(SUM(nominal), 0) AS total
       FROM kas WHERE status = 'sah' AND jenis IN ('masuk', 'keluar') AND strftime('%Y', tanggal_transaksi) = ?
       GROUP BY kategori, jenis ORDER BY jenis ASC, total DESC`
    )
      .bind(tahun)
      .all();
    return jsonResponse(
      {
        saldoSaatIni: summary.saldo,
        totalMasuk: summary.totalMasuk,
        totalKeluar: summary.totalKeluar,
        perBulan: perBulan.results,
        perKategori: perKategori.results,
        aksesTerbuka: auth.role !== 'anggota' || orgInfo.akses_kas_anggota === 'semua',
      },
      200,
      request,
      env
    );
  }

  if (path === '/api/kas/export' && method === 'GET') {
    if (auth.role !== 'ketua' && auth.role !== 'bendahara') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const rows = await env.DB.prepare(
      `SELECT nomor_transaksi, tanggal_transaksi, jenis, kategori, nominal, keterangan, sumber_atau_tujuan, penanggung_jawab, status
       FROM kas ORDER BY tanggal_transaksi DESC, id DESC`
    ).all<Record<string, unknown>>();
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
    const lines = [headers.map(buildCsvCell).join(',')];
    for (const r of rows.results) {
      lines.push(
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
    return new Response(`\uFEFF${lines.join('\r\n')}`, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="laporan-kas-generasi-putra-rimba.csv"',
      },
    });
  }

  // 7. Galeri Kegiatan
  if (path === '/api/galeri' && method === 'GET') {
    const tahun = url.searchParams.get('tahun') ? Number(url.searchParams.get('tahun')) : null;
    const kategori = (url.searchParams.get('kategori') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (tahun && Number.isInteger(tahun)) {
      clauses.push('tahun = ?');
      params.push(tahun);
    }
    if (kategori && kategori !== 'Semua') {
      clauses.push('kategori = ?');
      params.push(kategori);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(`SELECT * FROM galeri ${whereSql} ORDER BY tanggal_dokumentasi DESC, id DESC`)
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/galeri' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judulAlbum = cleanOptionalText(body.judul_album, 140);
    const tanggal = cleanOptionalText(body.tanggal_dokumentasi, 30);
    const mediaUrl = cleanOptionalText(body.media_url, 400);
    if (!judulAlbum || !tanggal || !mediaUrl) {
      return jsonResponse({ error: 'Judul, tanggal, dan foto wajib diisi.' }, 400, request, env);
    }
    const tahun = Number(tanggal.slice(0, 4)) || new Date().getFullYear();
    const r = await env.DB.prepare(
      `INSERT INTO galeri (judul_album, kategori, deskripsi, tanggal_dokumentasi, tahun, media_tipe, media_url, drive_file_id, keterangan_foto, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, 'foto', ?, ?, ?, ?, ?)`
    )
      .bind(
        judulAlbum,
        cleanOptionalText(body.kategori, 60) || 'Kegiatan',
        cleanOptionalText(body.deskripsi, 800),
        tanggal,
        tahun,
        mediaUrl,
        cleanOptionalText(body.drive_file_id, 150),
        cleanOptionalText(body.keterangan_foto, 250),
        auth.userId,
        auth.userId
      )
      .run();
    const item = await env.DB.prepare('SELECT * FROM galeri WHERE id = ?')
      .bind(Number(r.meta.last_row_id))
      .first();
    return jsonResponse({ item }, 201, request, env);
  }

  const galeriMatch = path.match(/^\/api\/galeri\/(\d+)$/);
  if (galeriMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(galeriMatch[1]);
    const existing = await env.DB.prepare('SELECT id, drive_file_id FROM galeri WHERE id = ?')
      .bind(id)
      .first<{ id: number; drive_file_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Galeri tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.drive_file_id);
      await env.DB.prepare('DELETE FROM galeri WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judulAlbum = cleanOptionalText(body.judul_album, 140);
    const tanggal = cleanOptionalText(body.tanggal_dokumentasi, 30);
    if (!judulAlbum || !tanggal) return jsonResponse({ error: 'Judul dan tanggal wajib diisi.' }, 400, request, env);
    await env.DB.prepare(
      `UPDATE galeri SET judul_album = ?, kategori = ?, deskripsi = ?, tanggal_dokumentasi = ?, tahun = ?,
         keterangan_foto = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        judulAlbum,
        cleanOptionalText(body.kategori, 60) || 'Kegiatan',
        cleanOptionalText(body.deskripsi, 800),
        tanggal,
        Number(tanggal.slice(0, 4)) || new Date().getFullYear(),
        cleanOptionalText(body.keterangan_foto, 250),
        auth.userId,
        id
      )
      .run();
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM galeri WHERE id = ?').bind(id).first() }, 200, request, env);
  }

  // 8. Surat Masuk & Surat Keluar
  if ((path === '/api/surat-masuk' || path === '/api/surat-keluar') && method === 'GET') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const isMasuk = path === '/api/surat-masuk';
    const q = (url.searchParams.get('q') || '').trim();
    const tbl = isMasuk ? 'surat_masuk' : 'surat_keluar';
    const colParty = isMasuk ? 'pengirim' : 'tujuan';
    const orderCol = isMasuk ? 'tanggal_diterima' : 'tanggal_surat';
    const rows = q
      ? await env.DB.prepare(
          `SELECT * FROM ${tbl} WHERE nomor_surat LIKE ? OR ${colParty} LIKE ? OR perihal LIKE ? ORDER BY ${orderCol} DESC, id DESC`
        )
          .bind(`%${q}%`, `%${q}%`, `%${q}%`)
          .all()
      : await env.DB.prepare(`SELECT * FROM ${tbl} ORDER BY ${orderCol} DESC, id DESC`).all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/surat-masuk' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nomor = cleanOptionalText(body.nomor_surat, 100);
    const tgl = cleanOptionalText(body.tanggal_surat, 30);
    const tglTerima = cleanOptionalText(body.tanggal_diterima, 30) || tgl;
    const pengirim = cleanOptionalText(body.pengirim, 140);
    const perihal = cleanOptionalText(body.perihal, 200);
    if (!nomor || !tgl || !tglTerima || !pengirim || !perihal) {
      return jsonResponse({ error: 'Data surat masuk wajib lengkap.' }, 400, request, env);
    }
    const r = await env.DB.prepare(
      `INSERT INTO surat_masuk (nomor_surat, tanggal_surat, tanggal_diterima, pengirim, perihal, ringkasan, lampiran_nama, lampiran_url, drive_file_id, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        nomor,
        tgl,
        tglTerima,
        pengirim,
        perihal,
        cleanOptionalText(body.ringkasan, 1200),
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        body.status === 'Ditindaklanjuti' || body.status === 'Diarsipkan' ? body.status : 'Diterima',
        auth.userId,
        auth.userId
      )
      .run();
    return jsonResponse(
      { item: await env.DB.prepare('SELECT * FROM surat_masuk WHERE id = ?').bind(Number(r.meta.last_row_id)).first() },
      201,
      request,
      env
    );
  }

  const smMatch = path.match(/^\/api\/surat-masuk\/(\d+)$/);
  if (smMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(smMatch[1]);
    const existing = await env.DB.prepare('SELECT id, drive_file_id FROM surat_masuk WHERE id = ?')
      .bind(id)
      .first<{ id: number; drive_file_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Surat tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.drive_file_id);
      await env.DB.prepare('DELETE FROM surat_masuk WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    await env.DB.prepare(
      `UPDATE surat_masuk SET nomor_surat = ?, tanggal_surat = ?, tanggal_diterima = ?, pengirim = ?, perihal = ?,
         ringkasan = ?, lampiran_nama = COALESCE(?, lampiran_nama), lampiran_url = COALESCE(?, lampiran_url),
         drive_file_id = COALESCE(?, drive_file_id), status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        cleanOptionalText(body.nomor_surat, 100),
        cleanOptionalText(body.tanggal_surat, 30),
        cleanOptionalText(body.tanggal_diterima, 30),
        cleanOptionalText(body.pengirim, 140),
        cleanOptionalText(body.perihal, 200),
        cleanOptionalText(body.ringkasan, 1200),
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        body.status === 'Ditindaklanjuti' || body.status === 'Diarsipkan' ? body.status : 'Diterima',
        auth.userId,
        id
      )
      .run();
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM surat_masuk WHERE id = ?').bind(id).first() }, 200, request, env);
  }

  if (path === '/api/surat-keluar' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const cnt = ((await env.DB.prepare('SELECT COUNT(*) AS c FROM surat_keluar').first<{ c: number }>())?.c || 0) + 1;
    const nomor =
      cleanOptionalText(body.nomor_surat, 100) ||
      `${String(cnt).padStart(3, '0')}/GPR-KT/${new Date().getFullYear()}`;
    const tgl = cleanOptionalText(body.tanggal_surat, 30);
    const tujuan = cleanOptionalText(body.tujuan, 140);
    const perihal = cleanOptionalText(body.perihal, 200);
    if (!tgl || !tujuan || !perihal) {
      return jsonResponse({ error: 'Data surat keluar wajib lengkap.' }, 400, request, env);
    }
    const r = await env.DB.prepare(
      `INSERT INTO surat_keluar (nomor_surat, tanggal_surat, tujuan, perihal, ringkasan, penanggung_jawab, lampiran_nama, lampiran_url, drive_file_id, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        nomor,
        tgl,
        tujuan,
        perihal,
        cleanOptionalText(body.ringkasan, 1200),
        cleanOptionalText(body.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        body.status === 'Draft' || body.status === 'Diarsipkan' ? body.status : 'Terkirim',
        auth.userId,
        auth.userId
      )
      .run();
    return jsonResponse(
      { item: await env.DB.prepare('SELECT * FROM surat_keluar WHERE id = ?').bind(Number(r.meta.last_row_id)).first() },
      201,
      request,
      env
    );
  }

  const skMatch = path.match(/^\/api\/surat-keluar\/(\d+)$/);
  if (skMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(skMatch[1]);
    const existing = await env.DB.prepare('SELECT id, drive_file_id FROM surat_keluar WHERE id = ?')
      .bind(id)
      .first<{ id: number; drive_file_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Surat tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.drive_file_id);
      await env.DB.prepare('DELETE FROM surat_keluar WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    await env.DB.prepare(
      `UPDATE surat_keluar SET nomor_surat = ?, tanggal_surat = ?, tujuan = ?, perihal = ?, ringkasan = ?,
         penanggung_jawab = ?, lampiran_nama = COALESCE(?, lampiran_nama), lampiran_url = COALESCE(?, lampiran_url),
         drive_file_id = COALESCE(?, drive_file_id), status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        cleanOptionalText(body.nomor_surat, 100),
        cleanOptionalText(body.tanggal_surat, 30),
        cleanOptionalText(body.tujuan, 140),
        cleanOptionalText(body.perihal, 200),
        cleanOptionalText(body.ringkasan, 1200),
        cleanOptionalText(body.penanggung_jawab, 100) || auth.username,
        cleanOptionalText(body.lampiran_nama, 120),
        cleanOptionalText(body.lampiran_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        body.status === 'Draft' || body.status === 'Diarsipkan' ? body.status : 'Terkirim',
        auth.userId,
        id
      )
      .run();
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM surat_keluar WHERE id = ?').bind(id).first() }, 200, request, env);
  }

  // 9. Dokumen Organisasi
  if (path === '/api/dokumen' && method === 'GET') {
    const kategori = (url.searchParams.get('kategori') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (auth.role === 'pengurus') clauses.push("visibilitas IN ('semua', 'pengurus')");
    else if (auth.role !== 'ketua') clauses.push("visibilitas = 'semua'");
    if (kategori && kategori !== 'Semua') {
      clauses.push('kategori = ?');
      params.push(kategori);
    }
    if (q) {
      const p = `%${q}%`;
      clauses.push("(judul LIKE ? OR COALESCE(nomor_dokumen, '') LIKE ?)");
      params.push(p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(`SELECT * FROM dokumen ${whereSql} ORDER BY updated_at DESC, id DESC`)
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/dokumen' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 160);
    const kategori = String(body.kategori || 'Lainnya');
    if (!judul || !VALID_DOKUMEN_KATEGORI.has(kategori)) {
      return jsonResponse({ error: 'Judul dan kategori dokumen wajib valid.' }, 400, request, env);
    }
    const visRaw = String(body.visibilitas || 'semua');
    const vis = visRaw === 'ketua' && auth.role === 'ketua' ? 'ketua' : visRaw === 'pengurus' ? 'pengurus' : 'semua';
    const r = await env.DB.prepare(
      `INSERT INTO dokumen (judul, kategori, nomor_dokumen, tanggal_dokumen, versi, deskripsi, visibilitas, file_name, mime_type, file_size, file_url, drive_file_id, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        judul,
        kategori,
        cleanOptionalText(body.nomor_dokumen, 80),
        cleanOptionalText(body.tanggal_dokumen, 30) || new Date().toISOString().slice(0, 10),
        cleanOptionalText(body.versi, 20) || 'v1.0',
        cleanOptionalText(body.deskripsi, 1000),
        vis,
        cleanOptionalText(body.file_name, 120),
        cleanOptionalText(body.mime_type, 120),
        body.file_size ? Number(body.file_size) : null,
        cleanOptionalText(body.file_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        auth.userId,
        auth.userId
      )
      .run();
    return jsonResponse(
      { item: await env.DB.prepare('SELECT * FROM dokumen WHERE id = ?').bind(Number(r.meta.last_row_id)).first() },
      201,
      request,
      env
    );
  }

  const dokMatch = path.match(/^\/api\/dokumen\/(\d+)$/);
  if (dokMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(dokMatch[1]);
    const existing = await env.DB.prepare('SELECT id, visibilitas, drive_file_id FROM dokumen WHERE id = ?')
      .bind(id)
      .first<{ id: number; visibilitas: string; drive_file_id: string | null }>();
    if (!existing) return jsonResponse({ error: 'Dokumen tidak ditemukan.' }, 404, request, env);
    if (existing.visibilitas === 'ketua' && auth.role !== 'ketua') {
      return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    }
    if (method === 'DELETE') {
      await deleteDriveFileIfConfigured(env, existing.drive_file_id);
      await env.DB.prepare('DELETE FROM dokumen WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const judul = cleanOptionalText(body.judul, 160);
    const kategori = String(body.kategori || 'Lainnya');
    if (!judul || !VALID_DOKUMEN_KATEGORI.has(kategori)) {
      return jsonResponse({ error: 'Judul dan kategori dokumen wajib valid.' }, 400, request, env);
    }
    const visRaw = String(body.visibilitas || 'semua');
    const vis = visRaw === 'ketua' && auth.role === 'ketua' ? 'ketua' : visRaw === 'pengurus' ? 'pengurus' : 'semua';
    await env.DB.prepare(
      `UPDATE dokumen SET judul = ?, kategori = ?, nomor_dokumen = ?, tanggal_dokumen = ?, versi = ?, deskripsi = ?, visibilitas = ?,
         file_name = COALESCE(?, file_name), mime_type = COALESCE(?, mime_type), file_size = COALESCE(?, file_size),
         file_url = COALESCE(?, file_url), drive_file_id = COALESCE(?, drive_file_id), updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(
        judul,
        kategori,
        cleanOptionalText(body.nomor_dokumen, 80),
        cleanOptionalText(body.tanggal_dokumen, 30),
        cleanOptionalText(body.versi, 20) || 'v1.0',
        cleanOptionalText(body.deskripsi, 1000),
        vis,
        cleanOptionalText(body.file_name, 120),
        cleanOptionalText(body.mime_type, 120),
        body.file_size ? Number(body.file_size) : null,
        cleanOptionalText(body.file_url, 400),
        cleanOptionalText(body.drive_file_id, 150),
        auth.userId,
        id
      )
      .run();
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM dokumen WHERE id = ?').bind(id).first() }, 200, request, env);
  }

  // 10. Inventaris & Peminjaman
  if (path === '/api/inventaris' && method === 'GET') {
    const includeArchived = url.searchParams.get('archived') === '1';
    const q = (url.searchParams.get('q') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (!includeArchived) clauses.push("status_arsip = 'aktif'");
    if (q) {
      const p = `%${q}%`;
      clauses.push("(nama_barang LIKE ? OR COALESCE(kode_barang, '') LIKE ?)");
      params.push(p, p);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(`SELECT * FROM inventaris ${whereSql} ORDER BY nama_barang ASC`)
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  const invLogsMatch = path.match(/^\/api\/inventaris\/(\d+)\/logs$/);
  if (invLogsMatch && method === 'GET') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const rows = await env.DB.prepare(
      `SELECT l.*, u.username AS diubah_oleh_username FROM inventaris_log l LEFT JOIN users u ON u.id = l.diubah_oleh WHERE l.inventaris_id = ? ORDER BY l.id DESC`
    )
      .bind(Number(invLogsMatch[1]))
      .all();
    return jsonResponse({ logs: rows.results }, 200, request, env);
  }

  if (path === '/api/inventaris' && method === 'POST') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nama = cleanOptionalText(body.nama_barang, 140);
    const total = Math.max(1, Math.round(Number(body.jumlah_total) || 1));
    if (!nama) return jsonResponse({ error: 'Nama barang wajib diisi.' }, 400, request, env);
    const cnt = ((await env.DB.prepare('SELECT COUNT(*) AS c FROM inventaris').first<{ c: number }>())?.c || 0) + 1;
    const kode = cleanOptionalText(body.kode_barang, 40) || `INV-GPR-${String(cnt).padStart(4, '0')}`;
    const kondisi = body.kondisi === 'Rusak Ringan' || body.kondisi === 'Rusak Berat' ? body.kondisi : 'Baik';
    const r = await env.DB.prepare(
      `INSERT INTO inventaris (kode_barang, nama_barang, kategori, jumlah_total, jumlah_tersedia, kondisi, lokasi_simpan, tanggal_pembelian, status_arsip, keterangan, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?, ?)`
    )
      .bind(
        kode,
        nama,
        cleanOptionalText(body.kategori, 80) || 'Perlengkapan Umum',
        total,
        total,
        kondisi,
        cleanOptionalText(body.lokasi_simpan, 120),
        cleanOptionalText(body.tanggal_pembelian, 30),
        cleanOptionalText(body.keterangan, 500),
        auth.userId,
        auth.userId
      )
      .run();
    const id = Number(r.meta.last_row_id);
    await env.DB.prepare(
      `INSERT INTO inventaris_log (inventaris_id, aksi, catatan, diubah_oleh) VALUES (?, 'Tambah Barang', ?, ?)`
    )
      .bind(id, `Barang baru (${total} unit, ${kondisi})`, auth.userId)
      .run();
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM inventaris WHERE id = ?').bind(id).first() }, 201, request, env);
  }

  const invMatch = path.match(/^\/api\/inventaris\/(\d+)$/);
  if (invMatch && (method === 'PUT' || method === 'DELETE')) {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(invMatch[1]);
    const existing = await env.DB.prepare('SELECT * FROM inventaris WHERE id = ?')
      .bind(id)
      .first<{ id: number; nama_barang: string; jumlah_total: number; jumlah_tersedia: number }>();
    if (!existing) return jsonResponse({ error: 'Barang tidak ditemukan.' }, 404, request, env);
    if (method === 'DELETE') {
      const act = await env.DB.prepare(
        "SELECT COUNT(*) AS c FROM peminjaman WHERE inventaris_id = ? AND status IN ('Diajukan', 'Disetujui', 'Dipinjam', 'Terlambat')"
      )
        .bind(id)
        .first<{ c: number }>();
      if ((act?.c || 0) > 0) {
        return jsonResponse({ error: 'Barang masih memiliki peminjaman aktif.' }, 400, request, env);
      }
      await env.DB.prepare('DELETE FROM inventaris WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true }, 200, request, env);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nama = cleanOptionalText(body.nama_barang, 140);
    const total = Math.max(0, Math.round(Number(body.jumlah_total) || 0));
    const borrowed = existing.jumlah_total - existing.jumlah_tersedia;
    if (!nama || total < borrowed) {
      return jsonResponse({ error: `Jumlah total minimal ${borrowed} unit.` }, 400, request, env);
    }
    const nextTersedia = total - borrowed;
    const kondisi = body.kondisi === 'Rusak Ringan' || body.kondisi === 'Rusak Berat' ? body.kondisi : 'Baik';
    const statusArsip = body.status_arsip === 'diarsipkan' ? 'diarsipkan' : 'aktif';
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE inventaris SET nama_barang = ?, kategori = ?, jumlah_total = ?, jumlah_tersedia = ?, kondisi = ?,
           lokasi_simpan = ?, tanggal_pembelian = ?, status_arsip = ?, keterangan = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
      ).bind(
        nama,
        cleanOptionalText(body.kategori, 80) || 'Perlengkapan Umum',
        total,
        nextTersedia,
        kondisi,
        cleanOptionalText(body.lokasi_simpan, 120),
        cleanOptionalText(body.tanggal_pembelian, 30),
        statusArsip,
        cleanOptionalText(body.keterangan, 500),
        auth.userId,
        id
      ),
      env.DB.prepare(
        `INSERT INTO inventaris_log (inventaris_id, aksi, catatan, diubah_oleh) VALUES (?, 'Ubah Data Barang', ?, ?)`
      ).bind(id, `Total: ${total}, Tersedia: ${nextTersedia}, Kondisi: ${kondisi}`, auth.userId),
    ]);
    return jsonResponse({ item: await env.DB.prepare('SELECT * FROM inventaris WHERE id = ?').bind(id).first() }, 200, request, env);
  }

  if (path === '/api/peminjaman' && method === 'GET') {
    const status = (url.searchParams.get('status') || '').trim();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (auth.role === 'anggota' || auth.role === 'bendahara') {
      clauses.push('p.created_by = ?');
      params.push(auth.userId);
    }
    if (status && status !== 'Semua') {
      clauses.push('p.status = ?');
      params.push(status);
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(
      `SELECT p.*, i.nama_barang, i.kode_barang, u.username AS disetujui_oleh_username
       FROM peminjaman p JOIN inventaris i ON i.id = p.inventaris_id LEFT JOIN users u ON u.id = p.disetujui_oleh
       ${whereSql} ORDER BY p.id DESC`
    )
      .bind(...params)
      .all();
    return jsonResponse({ items: rows.results }, 200, request, env);
  }

  if (path === '/api/peminjaman' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const invId = Number(body.inventaris_id);
    const peminjamNama = cleanOptionalText(body.peminjam_nama, 120);
    const jumlah = Math.max(1, Math.round(Number(body.jumlah) || 1));
    const tanggalPinjam = cleanOptionalText(body.tanggal_pinjam, 30);
    if (!invId || !peminjamNama || !tanggalPinjam) {
      return jsonResponse({ error: 'Data peminjaman wajib lengkap.' }, 400, request, env);
    }
    const item = await env.DB.prepare("SELECT id, nama_barang, jumlah_tersedia, status_arsip FROM inventaris WHERE id = ?")
      .bind(invId)
      .first<{ id: number; nama_barang: string; jumlah_tersedia: number; status_arsip: string }>();
    if (!item || item.status_arsip !== 'aktif') {
      return jsonResponse({ error: 'Barang inventaris tidak aktif.' }, 404, request, env);
    }
    if (item.jumlah_tersedia < jumlah) {
      return jsonResponse({ error: `Stok tersedia hanya ${item.jumlah_tersedia} unit.` }, 400, request, env);
    }
    const canDirect = auth.role === 'ketua' || auth.role === 'pengurus';
    const initialStatus = canDirect && body.status === 'Dipinjam' ? 'Dipinjam' : 'Diajukan';
    const stmts: D1PreparedStatement[] = [];
    if (initialStatus === 'Dipinjam') {
      stmts.push(
        env.DB.prepare(
          `UPDATE inventaris SET jumlah_tersedia = jumlah_tersedia - ?, updated_by = ?, updated_at = datetime('now')
           WHERE id = ? AND jumlah_tersedia >= ?`
        ).bind(jumlah, auth.userId, invId, jumlah)
      );
    }
    stmts.push(
      env.DB.prepare(
        `INSERT INTO peminjaman (inventaris_id, peminjam_nama, peminjam_kontak, jumlah, tanggal_pinjam, tanggal_rencana_kembali, status, catatan, disetujui_oleh, waktu_persetujuan, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        invId,
        peminjamNama,
        cleanOptionalText(body.peminjam_kontak, 60),
        jumlah,
        tanggalPinjam,
        cleanOptionalText(body.tanggal_rencana_kembali, 30),
        initialStatus,
        cleanOptionalText(body.catatan, 500),
        initialStatus === 'Dipinjam' ? auth.userId : null,
        initialStatus === 'Dipinjam' ? new Date().toISOString() : null,
        auth.userId,
        auth.userId
      )
    );
    const resArr = await env.DB.batch(stmts);
    const lastRes = resArr[resArr.length - 1];
    return jsonResponse({ id: Number(lastRes.meta.last_row_id) }, 201, request, env);
  }

  const loanMatch = path.match(/^\/api\/peminjaman\/(\d+)$/);
  if (loanMatch && method === 'PATCH') {
    if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
      return jsonResponse({ error: 'Hak akses ditolak.' }, 403, request, env);
    }
    const id = Number(loanMatch[1]);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nextStatus = String(body.status || '');
    if (!['Disetujui', 'Dipinjam', 'Dikembalikan', 'Ditolak', 'Terlambat'].includes(nextStatus)) {
      return jsonResponse({ error: 'Status peminjaman tidak valid.' }, 400, request, env);
    }
    const loan = await env.DB.prepare('SELECT * FROM peminjaman WHERE id = ?')
      .bind(id)
      .first<{ id: number; inventaris_id: number; jumlah: number; status: string }>();
    if (!loan) return jsonResponse({ error: 'Data peminjaman tidak ditemukan.' }, 404, request, env);
    const item = await env.DB.prepare('SELECT id, jumlah_total, jumlah_tersedia FROM inventaris WHERE id = ?')
      .bind(loan.inventaris_id)
      .first<{ id: number; jumlah_total: number; jumlah_tersedia: number }>();
    if (!item) return jsonResponse({ error: 'Barang tidak ditemukan.' }, 404, request, env);

    const deducts = new Set(['Disetujui', 'Dipinjam', 'Terlambat']);
    const wasDeducted = deducts.has(loan.status);
    const willDeduct = deducts.has(nextStatus);
    const stmts: D1PreparedStatement[] = [];
    if (!wasDeducted && willDeduct) {
      if (item.jumlah_tersedia < loan.jumlah) {
        return jsonResponse({ error: `Stok tersisa ${item.jumlah_tersedia} unit.` }, 400, request, env);
      }
      stmts.push(
        env.DB.prepare(
          `UPDATE inventaris SET jumlah_tersedia = jumlah_tersedia - ?, updated_by = ?, updated_at = datetime('now') WHERE id = ? AND jumlah_tersedia >= ?`
        ).bind(loan.jumlah, auth.userId, item.id, loan.jumlah)
      );
    } else if (wasDeducted && !willDeduct) {
      const restored = Math.min(item.jumlah_total, item.jumlah_tersedia + loan.jumlah);
      stmts.push(
        env.DB.prepare(
          `UPDATE inventaris SET jumlah_tersedia = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(restored, auth.userId, item.id)
      );
    }

    const tglKembali =
      nextStatus === 'Dikembalikan'
        ? cleanOptionalText(body.tanggal_kembali, 30) || new Date().toISOString().slice(0, 10)
        : null;
    stmts.push(
      env.DB.prepare(
        `UPDATE peminjaman SET status = ?, tanggal_kembali = COALESCE(?, tanggal_kembali),
           kondisi_kembali = COALESCE(?, kondisi_kembali), disetujui_oleh = COALESCE(disetujui_oleh, ?),
           waktu_persetujuan = COALESCE(waktu_persetujuan, datetime('now')), updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).bind(nextStatus, tglKembali, cleanOptionalText(body.kondisi_kembali, 120), auth.userId, auth.userId, id)
    );
    await env.DB.batch(stmts);
    return jsonResponse({ ok: true }, 200, request, env);
  }

  // 11. Pengaturan Organisasi
  if (path === '/api/pengaturan' && method === 'GET') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const info = await getWorkerPublicOrgInfo(env);
    const lastBackup = await env.DB.prepare("SELECT value FROM pengaturan WHERE key = 'backup_terakhir'")
      .first<{ value: string }>();
    return jsonResponse(
      {
        orgInfo: info,
        googleDriveConfigured: isWorkerDriveConfigured(env),
        driveStatus: isWorkerDriveConfigured(env) ? 'TERHUBUNG' : 'BELUM_TERHUBUNG',
        lastBackup: lastBackup?.value || null,
      },
      200,
      request,
      env
    );
  }

  if (path === '/api/pengaturan' && method === 'PUT') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const aksesRaw = String(body.akses_kas_anggota || 'ringkasan');
    const akses = aksesRaw === 'semua' || aksesRaw === 'tertutup' ? aksesRaw : 'ringkasan';
    const pairs: [string, string][] = [
      ['nama_organisasi', cleanOptionalText(body.nama_organisasi, 120) || 'GENERASI PUTRA RIMBA'],
      ['tingkat_organisasi', cleanOptionalText(body.tingkat_organisasi, 120) || 'Karang Taruna Tingkat Dusun'],
      ['alamat_organisasi', cleanOptionalText(body.alamat_organisasi, 240) || '-'],
      ['kontak_organisasi', cleanOptionalText(body.kontak_organisasi, 120) || '-'],
      ['periode_kepengurusan', cleanOptionalText(body.periode_kepengurusan, 60) || '2025–2028'],
      ['akses_kas_anggota', akses],
    ];
    if (typeof body.logo_url === 'string') pairs.push(['logo_url', body.logo_url.slice(0, 400)]);
    if (typeof body.logo_drive_file_id === 'string') {
      pairs.push(['logo_drive_file_id', body.logo_drive_file_id.slice(0, 150)]);
    }
    await env.DB.batch(
      pairs.map(([k, v]) =>
        env.DB.prepare(
          `INSERT INTO pengaturan (key, value, updated_by, updated_at) VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`
        ).bind(k, v, auth.userId)
      )
    );
    return jsonResponse({ orgInfo: await getWorkerPublicOrgInfo(env) }, 200, request, env);
  }

  // 12. Backup & Restore
  if (path === '/api/backup' && method === 'GET') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const history = await env.DB.prepare(
      `SELECT b.id, b.file_name, b.storage_mode, b.drive_file_id, b.file_size, b.checksum_sha256,
              b.record_counts_json, b.trigger_type, b.status, b.catatan, b.created_at,
              u.username AS created_by_username
       FROM backup_history b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.id DESC LIMIT 30`
    ).all();
    return jsonResponse(
      {
        history: history.results,
        googleDriveConfigured: isWorkerDriveConfigured(env),
        cronConfigured: true,
        maxRetention: 30,
      },
      200,
      request,
      env
    );
  }

  if (path === '/api/backup' && method === 'POST') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const result = await runWorkerBackup(env, {
      userId: auth.userId,
      username: auth.username,
      triggerType: 'manual',
      sha256Hex,
    });
    await logActivity(env, {
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Backup Database',
      modul: 'Backup & Restore',
      detail: `Backup ${result.fileName} (${result.storageMode}).`,
      ipAddress: getClientIp(request),
    });
    return jsonResponse(result, 201, request, env);
  }

  const backupDlMatch = path.match(/^\/api\/backup\/(\d+)\/download$/);
  if (backupDlMatch && method === 'GET') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const row = await env.DB.prepare('SELECT file_name, snapshot_json FROM backup_history WHERE id = ?')
      .bind(Number(backupDlMatch[1]))
      .first<{ file_name: string; snapshot_json: string | null }>();
    if (!row || !row.snapshot_json) {
      return jsonResponse({ error: 'Snapshot tidak ditemukan.' }, 404, request, env);
    }
    return new Response(row.snapshot_json, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${row.file_name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
      },
    });
  }

  const backupRestoreMatch = path.match(/^\/api\/backup\/(\d+)\/restore$/);
  if ((backupRestoreMatch || path === '/api/backup/restore-upload') && method === 'POST') {
    if (auth.role !== 'ketua') return jsonResponse({ error: 'Khusus Ketua.' }, 403, request, env);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.confirmation !== 'PULIHKAN DATA') {
      return jsonResponse({ error: 'Ketik persis "PULIHKAN DATA" untuk konfirmasi.' }, 400, request, env);
    }

    let rawSnapshot = '';
    if (backupRestoreMatch) {
      const row = await env.DB.prepare('SELECT checksum_sha256, snapshot_json FROM backup_history WHERE id = ?')
        .bind(Number(backupRestoreMatch[1]))
        .first<{ checksum_sha256: string; snapshot_json: string | null }>();
      if (!row || !row.snapshot_json) {
        return jsonResponse({ error: 'Snapshot tidak ditemukan.' }, 404, request, env);
      }
      if ((await sha256Hex(row.snapshot_json)) !== row.checksum_sha256) {
        return jsonResponse({ error: 'Checksum backup tidak valid.' }, 400, request, env);
      }
      rawSnapshot = row.snapshot_json;
    } else {
      if (typeof body.snapshotJson !== 'string') {
        return jsonResponse({ error: 'JSON snapshot tidak valid.' }, 400, request, env);
      }
      rawSnapshot = body.snapshotJson;
    }

    const parsed = JSON.parse(rawSnapshot) as { data?: Record<string, Record<string, unknown>[]> };
    if (!parsed.data || !Array.isArray(parsed.data.users) || !Array.isArray(parsed.data.anggota)) {
      return jsonResponse({ error: 'Struktur snapshot tidak valid.' }, 400, request, env);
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

    const stmts: D1PreparedStatement[] = [];
    for (const tbl of [...restoreOrder].reverse()) {
      stmts.push(env.DB.prepare(`DELETE FROM ${tbl}`));
    }
    for (const tbl of restoreOrder) {
      const rows = parsed.data[tbl];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const info = await env.DB.prepare(`PRAGMA table_info(${tbl})`).all<{ name: string }>();
      const validCols = new Set(info.results.map((c) => c.name));
      for (const r of rows) {
        const cols = Object.keys(r).filter((k) => validCols.has(k));
        if (cols.length === 0) continue;
        stmts.push(
          env.DB.prepare(
            `INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
          ).bind(...cols.map((c) => (r[c] === undefined ? null : r[c])))
        );
      }
    }
    await env.DB.batch(stmts);
    await logActivity(env, {
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Restore Database',
      modul: 'Backup & Restore',
      detail: 'Memulihkan database dari snapshot backup.',
      ipAddress: getClientIp(request),
    });
    return jsonResponse({ ok: true, message: 'Database berhasil dipulihkan.' }, 200, request, env);
  }

  return null;
}
