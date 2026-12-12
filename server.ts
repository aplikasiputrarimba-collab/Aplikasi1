import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type { UserRole } from './src/types/app.ts';
import { getPublicOrgInfo, registerModuleRoutes } from './server-lib/routes-modules.ts';
import { deleteFromStorage, isGoogleDriveConfigured } from './server-lib/storage.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'gpr_session';
const SESSION_TTL_HOURS = 24 * 7; // 7 hari
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const VALID_ROLES: UserRole[] = ['ketua', 'pengurus', 'bendahara', 'anggota'];
const PENGURUS_JABATAN = new Set([
  'Ketua',
  'Wakil Ketua',
  'Sekretaris',
  'Bendahara',
  'Koordinator Bidang Sosial & Lingkungan',
  'Koordinator Bidang Olahraga & Kepemudaan',
  'Koordinator Bidang Humas & Dokumentasi',
  'Koordinator Bidang Perlengkapan',
  'Pengurus',
]);

// ============================================================================
// INISIALISASI DATABASE PRATINJAU LOKAL (MENGGUNAKAN SKEMA IDENTIK CLOUDFLARE D1)
// ============================================================================
const dataDir = path.resolve(process.cwd(), '.data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'preview.db');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

function runIdempotentMigrations() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);

  // Jika database sudah pernah diinisialisasi sebelum tabel schema_migrations ada
  const hasUsersTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
    .get();
  if (hasUsersTable) {
    db.prepare("INSERT OR IGNORE INTO schema_migrations (name) VALUES ('0001_initial_schema.sql')").run();
  }

  const migrationsDir = path.resolve(process.cwd(), 'workers/migrations');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    const applied = db
      .prepare('SELECT 1 FROM schema_migrations WHERE name = ?')
      .get(file);
    if (applied) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
  }
}

runIdempotentMigrations();

function generateNomorIdentitas(): string {
  const year = new Date().getFullYear();
  const countRow = db.prepare('SELECT COUNT(*) AS c FROM anggota').get() as { c: number };
  const seq = String(countRow.c + 1).padStart(4, '0');
  const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `GPR-${year}-${seq}${suffix}`;
}

// ============================================================================
// UTILITAS KEAMANAN: HASHING PASSWORD, TOKEN SESI, COOKIE & CSRF
// ============================================================================
function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { hash: derived.toString('hex'), salt };
}

function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const { hash } = hashPassword(password, storedSalt);
  const bufA = Buffer.from(hash, 'hex');
  const bufB = Buffer.from(storedHash, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRequestHttps(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim() === 'https';
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const maxAgeSeconds = SESSION_TTL_HOURS * 3600;
  const isHttps = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function sanitizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function validateUsername(username: string): string | null {
  if (username.length < 3 || username.length > 32) {
    return 'Username harus terdiri dari 3 hingga 32 karakter.';
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return 'Username hanya boleh berisi huruf kecil, angka, titik, garis bawah (_), atau tanda hubung (-).';
  }
  return null;
}

function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password minimal 6 karakter.';
  }
  if (password.length > 128) {
    return 'Password maksimal 128 karakter.';
  }
  return null;
}

function cleanOptionalText(val: unknown, maxLen = 200): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function logActivity(params: {
  userId: number | null;
  username: string | null;
  role: string | null;
  aksi: string;
  modul: string;
  detail: string | null;
  ipAddress: string;
}): void {
  db.prepare(
    `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId,
    params.username,
    params.role,
    params.aksi,
    params.modul,
    params.detail,
    params.ipAddress
  );
}

function createSessionForUser(req: Request, res: Response, userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(rawToken);
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  const ip = getClientIp(req);
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 250) : '';

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, csrf_token, expires_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, tokenHash, userId, csrfToken, expiresAt, ip, ua);

  setSessionCookie(req, res, rawToken);
  return csrfToken;
}

function getFullUserById(userId: number) {
  const userRow = db
    .prepare(
      `SELECT id, username, role, is_active, must_change_password, created_at, updated_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: number;
        username: string;
        role: UserRole;
        is_active: number;
        must_change_password: number;
      }
    | undefined;

  if (!userRow) return null;

  const anggotaRow = db
    .prepare(
      `SELECT a.*, u.username, u.role
       FROM anggota a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.user_id = ?`
    )
    .get(userId);

  return {
    id: userRow.id,
    username: userRow.username,
    role: userRow.role,
    is_active: userRow.is_active === 1,
    must_change_password: userRow.must_change_password === 1,
    anggota: anggotaRow || null,
  };
}

interface AuthedRequest extends Request {
  auth?: {
    userId: number;
    username: string;
    role: UserRole;
    sessionId: string;
    csrfToken: string;
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
    return;
  }

  const tokenHash = sha256Hex(rawToken);
  const session = db
    .prepare(
      `SELECT s.id AS session_id, s.user_id, s.csrf_token, s.expires_at,
              u.username, u.role, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        session_id: string;
        user_id: number;
        csrf_token: string;
        expires_at: string;
        username: string;
        role: UserRole;
        is_active: number;
      }
    | undefined;

  if (!session) {
    clearSessionCookie(req, res);
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir.' });
    return;
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.session_id);
    clearSessionCookie(req, res);
    res.status(401).json({ error: 'Sesi Anda telah kedaluwarsa. Silakan login kembali.' });
    return;
  }

  if (session.is_active !== 1) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.session_id);
    clearSessionCookie(req, res);
    res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi Ketua organisasi.' });
    return;
  }

  // Validasi CSRF & Origin pada method perubahan data
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const headerCsrf = req.headers['x-csrf-token'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          res.status(403).json({ error: 'Permintaan lintas asal tidak diizinkan.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Header Origin tidak valid.' });
        return;
      }
    }
    if (typeof headerCsrf !== 'string' || headerCsrf !== session.csrf_token) {
      res.status(403).json({ error: 'Token keamanan sesi (CSRF) tidak valid. Muat ulang halaman.' });
      return;
    }
  }

  req.auth = {
    userId: session.user_id,
    username: session.username,
    role: session.role,
    sessionId: session.session_id,
    csrfToken: session.csrf_token,
  };
  next();
}

function requireRoles(...allowed: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowed.includes(req.auth.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    next();
  };
}

// ============================================================================
// KONFIGURASI EXPRESS SERVER
// ============================================================================
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  // Header keamanan dasar
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 1. Health & Status Setup Pertama
  app.get('/api/health', (_req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS total FROM users').get() as { total: number };
    const settingRow = db
      .prepare("SELECT value FROM pengaturan WHERE key = 'tahap_aktif'")
      .get() as { value: string } | undefined;
    res.json({
      ok: true,
      needsSetup: countRow.total === 0,
      environmentMode: 'local_preview',
      databaseName: 'SQLite Pratinjau Lokal (Skema D1)',
      activeStage: settingRow?.value || 'LENGKAP',
      googleDriveConnected: isGoogleDriveConfigured(),
      orgInfo: getPublicOrgInfo(db),
    });
  });

  // 2. Aktivasi Akun Ketua Pertama (Terkunci otomatis setelah ada 1 pengguna)
  app.post('/api/auth/setup-ketua', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS total FROM users').get() as { total: number };
    if (countRow.total > 0) {
      res.status(403).json({ error: 'Akun Ketua sudah diaktifkan sebelumnya. Silakan login.' });
      return;
    }

    const username = sanitizeUsername(req.body?.username);
    const password = req.body?.password;
    const namaLengkap = cleanOptionalText(req.body?.nama_lengkap, 100);
    const noHp = cleanOptionalText(req.body?.no_hp, 25);
    const alamatRt = cleanOptionalText(req.body?.alamat_rt, 120);

    const usernameErr = validateUsername(username);
    if (usernameErr) {
      res.status(400).json({ error: usernameErr });
      return;
    }
    const passErr = validatePasswordStrength(password);
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }
    if (!namaLengkap || namaLengkap.length < 2) {
      res.status(400).json({ error: 'Nama lengkap Ketua wajib diisi (minimal 2 karakter).' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const ip = getClientIp(req);
    const currentYear = new Date().getFullYear();

    let createdUserId = 0;
    try {
      db.exec('BEGIN IMMEDIATE');
      const recheck = db.prepare('SELECT COUNT(*) AS total FROM users').get() as { total: number };
      if (recheck.total > 0) {
        db.exec('ROLLBACK');
        res.status(403).json({ error: 'Akun Ketua sudah diaktifkan sebelumnya.' });
        return;
      }

      const userRes = db
        .prepare(
          `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password)
           VALUES (?, ?, ?, 'ketua', 1, 0)`
        )
        .run(username, hash, salt);
      createdUserId = Number(userRes.lastInsertRowid);

      db.prepare(
        `INSERT INTO anggota (
           user_id, nomor_identitas, nama_lengkap, nama_panggilan, no_hp, alamat_rt,
           jabatan, tahun_bergabung, tanggal_bergabung, status_keanggotaan, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, 'Ketua', ?, ?, 'Aktif', ?, ?)`
      ).run(
        createdUserId,
        generateNomorIdentitas(),
        namaLengkap,
        namaLengkap.split(' ')[0],
        noHp,
        alamatRt,
        currentYear,
        new Date().toISOString().slice(0, 10),
        createdUserId,
        createdUserId
      );

      logActivity({
        userId: createdUserId,
        username,
        role: 'ketua',
        aksi: 'Aktivasi Akun Ketua Pertama',
        modul: 'Autentikasi',
        detail: `Akun Ketua pertama (${username}) berhasil dibuat dan diaktifkan.`,
        ipAddress: ip,
      });

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan rollback error
      }
      console.error('Setup Ketua error:', err);
      res.status(500).json({ error: 'Gagal menyimpan akun Ketua pertama.' });
      return;
    }

    const csrfToken = createSessionForUser(req, res, createdUserId);
    const user = getFullUserById(createdUserId);
    res.status(201).json({ user, csrfToken });
  });

  // 3. Login Username & Password (dengan Rate Limiting)
  app.post('/api/auth/login', (req, res) => {
    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = getClientIp(req);

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const attemptKey = `${ip}:${username}`;
    const attemptRow = db
      .prepare('SELECT attempts, locked_until FROM login_attempts WHERE attempt_key = ?')
      .get(attemptKey) as { attempts: number; locked_until: string | null } | undefined;

    if (attemptRow?.locked_until) {
      const lockExpiry = new Date(attemptRow.locked_until).getTime();
      if (lockExpiry > Date.now()) {
        const sisaMenit = Math.ceil((lockExpiry - Date.now()) / 60000);
        res.status(429).json({
          error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${sisaMenit} menit.`,
        });
        return;
      }
      db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?').run(attemptKey);
    }

    const userRow = db
      .prepare(
        `SELECT id, username, password_hash, password_salt, role, is_active
         FROM users WHERE username = ?`
      )
      .get(username) as
      | {
          id: number;
          username: string;
          password_hash: string;
          password_salt: string;
          role: UserRole;
          is_active: number;
        }
      | undefined;

    const valid = userRow ? verifyPassword(password, userRow.password_hash, userRow.password_salt) : false;

    if (!userRow || !valid) {
      const currentAttempts = (attemptRow && !attemptRow.locked_until ? attemptRow.attempts : 0) + 1;
      let lockedUntil: string | null = null;
      if (currentAttempts >= MAX_LOGIN_ATTEMPTS) {
        lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
      }
      db.prepare(
        `INSERT INTO login_attempts (attempt_key, attempts, locked_until, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(attempt_key) DO UPDATE SET
           attempts = excluded.attempts,
           locked_until = excluded.locked_until,
           updated_at = datetime('now')`
      ).run(attemptKey, currentAttempts, lockedUntil);

      logActivity({
        userId: userRow?.id || null,
        username,
        role: userRow?.role || null,
        aksi: 'Login Gagal',
        modul: 'Autentikasi',
        detail: lockedUntil
          ? `Akun dikunci sementara ${LOCK_MINUTES} menit setelah ${currentAttempts} kali gagal.`
          : `Percobaan login gagal ke-${currentAttempts}.`,
        ipAddress: ip,
      });

      if (lockedUntil) {
        res.status(429).json({
          error: `Terlalu banyak percobaan gagal. Login ditangguhkan selama ${LOCK_MINUTES} menit.`,
        });
        return;
      }

      const sisaPercobaan = MAX_LOGIN_ATTEMPTS - currentAttempts;
      res.status(401).json({
        error: `Username atau password tidak sesuai. Sisa percobaan: ${sisaPercobaan} kali.`,
      });
      return;
    }

    if (userRow.is_active !== 1) {
      res.status(403).json({
        error: 'Akun Anda sedang dinonaktifkan. Silakan hubungi Ketua Karang Taruna.',
      });
      return;
    }

    db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?').run(attemptKey);
    const csrfToken = createSessionForUser(req, res, userRow.id);
    logActivity({
      userId: userRow.id,
      username: userRow.username,
      role: userRow.role,
      aksi: 'Login Berhasil',
      modul: 'Autentikasi',
      detail: 'Pengguna berhasil masuk ke sistem.',
      ipAddress: ip,
    });

    const user = getFullUserById(userRow.id);
    res.json({ user, csrfToken });
  });

  // 4. Logout
  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    db.prepare('DELETE FROM sessions WHERE id = ?').run(auth.sessionId);
    clearSessionCookie(req, res);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Logout',
      modul: 'Autentikasi',
      detail: 'Pengguna keluar dari sesi aktif.',
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // 5. Cek Sesi Aktif
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = getFullUserById(req.auth!.userId);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    res.json({ user, csrfToken: req.auth!.csrfToken });
  });

  // 6. Ubah Password Sendiri
  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = req.body?.newPassword;

    if (!currentPassword) {
      res.status(400).json({ error: 'Password saat ini wajib diisi.' });
      return;
    }
    const passErr = validatePasswordStrength(newPassword);
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Password baru tidak boleh sama dengan password lama.' });
      return;
    }

    const userRow = db
      .prepare('SELECT password_hash, password_salt FROM users WHERE id = ?')
      .get(auth.userId) as { password_hash: string; password_salt: string } | undefined;

    if (!userRow || !verifyPassword(currentPassword, userRow.password_hash, userRow.password_salt)) {
      res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    db.prepare(
      `UPDATE users
       SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = datetime('now')
       WHERE id = ?`
    ).run(hash, salt, auth.userId);

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Password',
      modul: 'Profil',
      detail: 'Pengguna memperbarui password pribadi.',
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, message: 'Password berhasil diperbarui.' });
  });

  // 7. Update Profil Pribadi (Field yang diizinkan untuk semua role)
  app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const existing = db.prepare('SELECT id FROM anggota WHERE user_id = ?').get(auth.userId) as
      | { id: number }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Data profil anggota belum tertaut pada akun ini.' });
      return;
    }

    const namaPanggilan = cleanOptionalText(req.body?.nama_panggilan, 60);
    const noHp = cleanOptionalText(req.body?.no_hp, 25);
    const alamatRt = cleanOptionalText(req.body?.alamat_rt, 120);
    const tempatLahir = cleanOptionalText(req.body?.tempat_lahir, 80);
    const tanggalLahir = cleanOptionalText(req.body?.tanggal_lahir, 20);
    const rawGender = req.body?.jenis_kelamin;
    const jenisKelamin =
      rawGender === 'Laki-laki' || rawGender === 'Perempuan' ? rawGender : null;
    const fotoUrl = cleanOptionalText(req.body?.foto_url, 400);
    const driveFileId = cleanOptionalText(req.body?.drive_file_id, 150);

    db.prepare(
      `UPDATE anggota
       SET nama_panggilan = ?, no_hp = ?, alamat_rt = ?, tempat_lahir = ?,
           tanggal_lahir = ?, jenis_kelamin = ?,
           foto_url = COALESCE(?, foto_url),
           drive_file_id = COALESCE(?, drive_file_id),
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      namaPanggilan,
      noHp,
      alamatRt,
      tempatLahir,
      tanggalLahir,
      jenisKelamin,
      fotoUrl,
      driveFileId,
      auth.userId,
      existing.id
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Perbarui Profil Pribadi',
      modul: 'Profil',
      detail: 'Pengguna memperbarui data kontak/biodata pribadi.',
      ipAddress: getClientIp(req),
    });

    res.json({ user: getFullUserById(auth.userId) });
  });

  // 8. Dashboard Ringkasan (Disesuaikan dengan Role di Backend)
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const orgInfo = getPublicOrgInfo(db);
    const kasVisibleToUser = auth.role !== 'anggota' || orgInfo.akses_kas_anggota !== 'tertutup';

    const aktifCount = (
      db
        .prepare("SELECT COUNT(*) AS c FROM anggota WHERE status_keanggotaan = 'Aktif'")
        .get() as { c: number }
    ).c;
    const nonaktifCount = (
      db
        .prepare("SELECT COUNT(*) AS c FROM anggota WHERE status_keanggotaan = 'Nonaktif'")
        .get() as { c: number }
    ).c;

    const allActiveMembers = db
      .prepare("SELECT jabatan FROM anggota WHERE status_keanggotaan = 'Aktif'")
      .all() as { jabatan: string }[];
    const pengurusCount = allActiveMembers.filter((m) => {
      const normalized = m.jabatan.trim().toLowerCase();
      return PENGURUS_JABATAN.has(m.jabatan) || (Boolean(normalized) && normalized !== 'anggota');
    }).length;

    const akunAktifCount = (
      db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_active = 1').get() as { c: number }
    ).c;

    const agendaCount = (
      db
        .prepare("SELECT COUNT(*) AS c FROM agenda WHERE status IN ('Akan datang', 'Berlangsung')")
        .get() as { c: number }
    ).c;
    const prokerBerjalanCount = (
      db
        .prepare("SELECT COUNT(*) AS c FROM program_kerja WHERE status IN ('Direncanakan', 'Berjalan')")
        .get() as { c: number }
    ).c;
    const pengumumanCount = (
      db
        .prepare(
          auth.role === 'ketua' || auth.role === 'pengurus'
            ? 'SELECT COUNT(*) AS c FROM pengumuman'
            : "SELECT COUNT(*) AS c FROM pengumuman WHERE status = 'diterbitkan'"
        )
        .get() as { c: number }
    ).c;
    const inventarisTersedia = (
      db
        .prepare("SELECT COALESCE(SUM(jumlah_tersedia), 0) AS c FROM inventaris WHERE status_arsip = 'aktif'")
        .get() as { c: number }
    ).c;
    const peminjamanAktif = (
      db
        .prepare("SELECT COUNT(*) AS c FROM peminjaman WHERE status IN ('Diajukan', 'Disetujui', 'Dipinjam', 'Terlambat')")
        .get() as { c: number }
    ).c;

    const kasTotals = db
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

    const upcomingAgendas = db
      .prepare(
        `SELECT * FROM agenda
         WHERE status IN ('Akan datang', 'Berlangsung')
         ORDER BY tanggal_mulai ASC, id DESC
         LIMIT 4`
      )
      .all();

    const latestAnnouncements = db
      .prepare(
        `SELECT p.*, u.username AS penulis_username
         FROM pengumuman p
         LEFT JOIN users u ON u.id = p.penulis_id
         WHERE p.status = 'diterbitkan'
         ORDER BY p.is_penting DESC, p.tanggal_publikasi DESC, p.id DESC
         LIMIT 4`
      )
      .all()
      .map((row: Record<string, unknown>) => ({ ...row, is_penting: row.is_penting === 1 }));

    const recentKas =
      auth.role === 'ketua' ||
      auth.role === 'bendahara' ||
      (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'semua')
        ? db
            .prepare(
              `SELECT k.*, u.username AS created_by_username
               FROM kas k LEFT JOIN users u ON u.id = k.created_by
               ORDER BY k.tanggal_transaksi DESC, k.id DESC LIMIT 5`
            )
            .all()
        : [];

    const recentMembers = db
      .prepare(
        `SELECT a.id, a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.alamat_rt,
                a.jabatan, a.tahun_bergabung, a.status_keanggotaan, a.foto_url, u.username, u.role
         FROM anggota a
         LEFT JOIN users u ON u.id = a.user_id
         ORDER BY a.created_at DESC
         LIMIT 5`
      )
      .all();

    const recentLogs =
      auth.role === 'ketua'
        ? db
            .prepare(
              `SELECT id, user_id, username, role, aksi, modul, detail, ip_address, created_at
               FROM log_aktivitas
               ORDER BY id DESC
               LIMIT 8`
            )
            .all()
        : [];

    res.json({
      stats: {
        totalAnggotaAktif: aktifCount,
        totalAnggotaNonaktif: nonaktifCount,
        totalPengurus: pengurusCount,
        totalAkunAktif: akunAktifCount,
        agendaMendatang: agendaCount,
        programKerjaBerjalan: prokerBerjalanCount,
        pengumumanTerbaru: pengumumanCount,
        inventarisTersedia,
        peminjamanAktif,
        saldoKas: kasVisibleToUser ? kasTotals.total_masuk - kasTotals.total_keluar : 0,
        pemasukanBulanIni: kasVisibleToUser ? kasTotals.bulan_masuk : 0,
        pengeluaranBulanIni: kasVisibleToUser ? kasTotals.bulan_keluar : 0,
      },
      upcomingAgendas,
      latestAnnouncements,
      recentKas,
      recentMembers,
      recentLogs,
      kasVisibleToUser,
      backendStatus: {
        environmentMode: 'local_preview',
        databaseConnected: true,
        googleDriveConnected: isGoogleDriveConfigured(),
        activeStage: 'LENGKAP',
      },
    });
  });

  // 9. Data Anggota - Daftar, Pencarian, Filter, Paginasi & Ekspor CSV
  app.get('/api/anggota', requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const jabatan = typeof req.query.jabatan === 'string' ? req.query.jabatan.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const offset = (page - 1) * limit;

    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (q) {
      const pattern = `%${q}%`;
      clauses.push(
        `(a.nama_lengkap LIKE ? OR COALESCE(a.nama_panggilan, '') LIKE ? OR COALESCE(a.nomor_identitas, '') LIKE ? OR COALESCE(u.username, '') LIKE ? OR COALESCE(a.alamat_rt, '') LIKE ? OR COALESCE(a.no_hp, '') LIKE ?)`
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    if (jabatan && jabatan !== 'Semua') {
      clauses.push('a.jabatan = ?');
      params.push(jabatan);
    }

    if (status === 'Aktif' || status === 'Nonaktif') {
      clauses.push('a.status_keanggotaan = ?');
      params.push(status);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS total FROM anggota a LEFT JOIN users u ON u.id = a.user_id ${whereSql}`)
      .get(...params) as { total: number };

    const canSeeFullBiodata = auth.role === 'ketua' || auth.role === 'pengurus';
    const selectFields = canSeeFullBiodata
      ? 'a.*, u.username, u.role'
      : `a.id, a.user_id, a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.no_hp,
         a.alamat_rt, NULL AS tempat_lahir, NULL AS tanggal_lahir, a.jenis_kelamin,
         a.jabatan, a.tahun_bergabung, a.tanggal_bergabung, a.status_keanggotaan,
         a.foto_url, a.created_at, a.updated_at, u.username, u.role`;

    const rows = db
      .prepare(
        `SELECT ${selectFields}
         FROM anggota a
         LEFT JOIN users u ON u.id = a.user_id
         ${whereSql}
         ORDER BY
           CASE a.status_keanggotaan WHEN 'Aktif' THEN 0 ELSE 1 END,
           a.nama_lengkap ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      members: rows,
      pagination: {
        page,
        limit,
        total: totalRow.total,
        totalPages: Math.max(1, Math.ceil(totalRow.total / limit)),
      },
    });
  });

  app.get('/api/anggota/export', requireAuth, requireRoles('ketua', 'pengurus'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.jabatan,
                a.status_keanggotaan, a.no_hp, a.alamat_rt, a.jenis_kelamin,
                a.tahun_bergabung, a.tanggal_bergabung, u.username
         FROM anggota a
         LEFT JOIN users u ON u.id = a.user_id
         ORDER BY a.nama_lengkap ASC`
      )
      .all() as Record<string, unknown>[];

    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Nomor Identitas',
      'Nama Lengkap',
      'Nama Panggilan',
      'Jabatan',
      'Status',
      'No HP',
      'Alamat/RT',
      'Jenis Kelamin',
      'Tahun Bergabung',
      'Tanggal Bergabung',
      'Username',
    ];
    const lines = [headers.map(esc).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.nomor_identitas,
          r.nama_lengkap,
          r.nama_panggilan,
          r.jabatan,
          r.status_keanggotaan,
          r.no_hp,
          r.alamat_rt,
          r.jenis_kelamin,
          r.tahun_bergabung,
          r.tanggal_bergabung,
          r.username,
        ]
          .map(esc)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="data-anggota-generasi-putra-rimba.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  // 10. Tambah Anggota (Hanya Ketua & Pengurus; Pembuatan Akun Login Hanya Ketua)
  app.post('/api/anggota', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const namaLengkap = cleanOptionalText(req.body?.nama_lengkap, 100);
    if (!namaLengkap || namaLengkap.length < 2) {
      res.status(400).json({ error: 'Nama lengkap anggota wajib diisi (minimal 2 karakter).' });
      return;
    }

    const namaPanggilan = cleanOptionalText(req.body?.nama_panggilan, 60);
    const noHp = cleanOptionalText(req.body?.no_hp, 25);
    const alamatRt = cleanOptionalText(req.body?.alamat_rt, 120);
    const tempatLahir = cleanOptionalText(req.body?.tempat_lahir, 80);
    const tanggalLahir = cleanOptionalText(req.body?.tanggal_lahir, 20);
    const rawGender = req.body?.jenis_kelamin;
    const jenisKelamin =
      rawGender === 'Laki-laki' || rawGender === 'Perempuan' ? rawGender : null;
    const jabatan = cleanOptionalText(req.body?.jabatan, 80) || 'Anggota';
    const tahunBergabungRaw = Number(req.body?.tahun_bergabung);
    const tahunBergabung =
      Number.isInteger(tahunBergabungRaw) && tahunBergabungRaw >= 1980 && tahunBergabungRaw <= 2100
        ? tahunBergabungRaw
        : new Date().getFullYear();

    const createAccount = Boolean(req.body?.create_account);
    let accountUsername = '';
    let accountPassword = '';
    let accountRole: UserRole = 'anggota';

    if (createAccount) {
      if (auth.role !== 'ketua') {
        res.status(403).json({ error: 'Hanya Ketua yang berwenang membuat akun login pengguna.' });
        return;
      }
      accountUsername = sanitizeUsername(req.body?.username);
      accountPassword = typeof req.body?.initial_password === 'string' ? req.body.initial_password : '';
      const requestedRole = req.body?.role as UserRole;
      accountRole = VALID_ROLES.includes(requestedRole) ? requestedRole : 'anggota';

      const uErr = validateUsername(accountUsername);
      if (uErr) {
        res.status(400).json({ error: uErr });
        return;
      }
      const pErr = validatePasswordStrength(accountPassword);
      if (pErr) {
        res.status(400).json({ error: pErr });
        return;
      }

      const duplicate = db
        .prepare('SELECT id FROM users WHERE username = ?')
        .get(accountUsername) as { id: number } | undefined;
      if (duplicate) {
        res.status(409).json({ error: `Username "${accountUsername}" sudah digunakan.` });
        return;
      }
    }

    let createdMemberId = 0;
    try {
      db.exec('BEGIN IMMEDIATE');
      let linkedUserId: number | null = null;
      if (createAccount) {
        const { hash, salt } = hashPassword(accountPassword);
        const uRes = db
          .prepare(
            `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password, created_by)
             VALUES (?, ?, ?, ?, 1, 1, ?)`
          )
          .run(accountUsername, hash, salt, accountRole, auth.userId);
        linkedUserId = Number(uRes.lastInsertRowid);
      }

      const mRes = db
        .prepare(
          `INSERT INTO anggota (
             user_id, nomor_identitas, nama_lengkap, nama_panggilan, no_hp, alamat_rt, tempat_lahir,
             tanggal_lahir, jenis_kelamin, jabatan, tahun_bergabung, tanggal_bergabung,
             foto_url, drive_file_id, status_keanggotaan, created_by, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)`
        )
        .run(
          linkedUserId,
          cleanOptionalText(req.body?.nomor_identitas, 40) || generateNomorIdentitas(),
          namaLengkap,
          namaPanggilan,
          noHp,
          alamatRt,
          tempatLahir,
          tanggalLahir,
          jenisKelamin,
          jabatan,
          tahunBergabung,
          cleanOptionalText(req.body?.tanggal_bergabung, 30) || new Date().toISOString().slice(0, 10),
          cleanOptionalText(req.body?.foto_url, 400),
          cleanOptionalText(req.body?.drive_file_id, 150),
          auth.userId,
          auth.userId
        );
      createdMemberId = Number(mRes.lastInsertRowid);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Tambah Anggota',
        modul: 'Data Anggota',
        detail: createAccount
          ? `Menambahkan anggota "${namaLengkap}" (${jabatan}) sekaligus akun "${accountUsername}".`
          : `Menambahkan anggota "${namaLengkap}" (${jabatan}).`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      console.error('Create member error:', err);
      res.status(500).json({ error: 'Gagal menyimpan data anggota.' });
      return;
    }

    const member = db
      .prepare(
        `SELECT a.*, u.username, u.role
         FROM anggota a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.id = ?`
      )
      .get(createdMemberId);

    res.status(201).json({ member });
  });

  // 11. Edit Data Anggota (Hanya Ketua & Pengurus)
  app.put('/api/anggota/:id', requireAuth, requireRoles('ketua', 'pengurus'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({ error: 'ID anggota tidak valid.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, nama_lengkap FROM anggota WHERE id = ?')
      .get(memberId) as { id: number; nama_lengkap: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Data anggota tidak ditemukan.' });
      return;
    }

    const namaLengkap = cleanOptionalText(req.body?.nama_lengkap, 100);
    if (!namaLengkap || namaLengkap.length < 2) {
      res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
      return;
    }

    const namaPanggilan = cleanOptionalText(req.body?.nama_panggilan, 60);
    const noHp = cleanOptionalText(req.body?.no_hp, 25);
    const alamatRt = cleanOptionalText(req.body?.alamat_rt, 120);
    const tempatLahir = cleanOptionalText(req.body?.tempat_lahir, 80);
    const tanggalLahir = cleanOptionalText(req.body?.tanggal_lahir, 20);
    const rawGender = req.body?.jenis_kelamin;
    const jenisKelamin =
      rawGender === 'Laki-laki' || rawGender === 'Perempuan' ? rawGender : null;
    const jabatan = cleanOptionalText(req.body?.jabatan, 80) || 'Anggota';
    const tahunBergabungRaw = Number(req.body?.tahun_bergabung);
    const tahunBergabung =
      Number.isInteger(tahunBergabungRaw) && tahunBergabungRaw >= 1980 && tahunBergabungRaw <= 2100
        ? tahunBergabungRaw
        : null;
    const statusKeanggotaan =
      req.body?.status_keanggotaan === 'Nonaktif' ? 'Nonaktif' : 'Aktif';

    db.prepare(
      `UPDATE anggota
       SET nama_lengkap = ?, nama_panggilan = ?, no_hp = ?, alamat_rt = ?,
           tempat_lahir = ?, tanggal_lahir = ?, jenis_kelamin = ?, jabatan = ?,
           tahun_bergabung = ?, tanggal_bergabung = COALESCE(?, tanggal_bergabung),
           foto_url = COALESCE(?, foto_url), drive_file_id = COALESCE(?, drive_file_id),
           status_keanggotaan = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      namaLengkap,
      namaPanggilan,
      noHp,
      alamatRt,
      tempatLahir,
      tanggalLahir,
      jenisKelamin,
      jabatan,
      tahunBergabung,
      cleanOptionalText(req.body?.tanggal_bergabung, 30),
      cleanOptionalText(req.body?.foto_url, 400),
      cleanOptionalText(req.body?.drive_file_id, 150),
      statusKeanggotaan,
      auth.userId,
      memberId
    );

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Ubah Data Anggota',
      modul: 'Data Anggota',
      detail: `Memperbarui data anggota "${namaLengkap}" (${jabatan}, ${statusKeanggotaan}).`,
      ipAddress: getClientIp(req),
    });

    const member = db
      .prepare(
        `SELECT a.*, u.username, u.role
         FROM anggota a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.id = ?`
      )
      .get(memberId);

    res.json({ member });
  });

  // 12. Nonaktifkan / Aktifkan Anggota (Tidak menghapus data historis)
  app.patch(
    '/api/anggota/:id/status',
    requireAuth,
    requireRoles('ketua', 'pengurus'),
    (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const memberId = Number(req.params.id);
      if (!Number.isInteger(memberId) || memberId <= 0) {
        res.status(400).json({ error: 'ID anggota tidak valid.' });
        return;
      }

      const nextStatus = req.body?.status_keanggotaan === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
      const existing = db
        .prepare('SELECT id, user_id, nama_lengkap FROM anggota WHERE id = ?')
        .get(memberId) as { id: number; user_id: number | null; nama_lengkap: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }

      if (existing.user_id === auth.userId && nextStatus === 'Nonaktif') {
        res.status(400).json({ error: 'Anda tidak dapat menonaktifkan keanggotaan Anda sendiri.' });
        return;
      }

      db.prepare(
        `UPDATE anggota
         SET status_keanggotaan = ?, updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextStatus, auth.userId, memberId);

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: nextStatus === 'Nonaktif' ? 'Nonaktifkan Anggota' : 'Aktifkan Anggota',
        modul: 'Data Anggota',
        detail: `Mengubah status "${existing.nama_lengkap}" menjadi ${nextStatus}.`,
        ipAddress: getClientIp(req),
      });

      const member = db
        .prepare(
          `SELECT a.*, u.username, u.role
           FROM anggota a
           LEFT JOIN users u ON u.id = a.user_id
           WHERE a.id = ?`
        )
        .get(memberId);

      res.json({ member });
    }
  );

  // 12b. Hapus Anggota (Hanya Ketua; ditolak jika terkait akun aktif atau pinjaman aktif)
  app.delete('/api/anggota/:id', requireAuth, requireRoles('ketua'), async (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const memberId = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, user_id, nama_lengkap, foto_url, drive_file_id FROM anggota WHERE id = ?')
      .get(memberId) as
      | { id: number; user_id: number | null; nama_lengkap: string; foto_url: string | null; drive_file_id: string | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Data anggota tidak ditemukan.' });
      return;
    }
    if (existing.user_id === auth.userId) {
      res.status(400).json({ error: 'Anda tidak dapat menghapus data anggota akun Anda sendiri.' });
      return;
    }
    if (existing.user_id) {
      res.status(400).json({
        error: 'Anggota masih terhubung ke akun login. Nonaktifkan status keanggotaan atau akun terlebih dahulu.',
      });
      return;
    }
    await deleteFromStorage(existing.foto_url, existing.drive_file_id);
    db.prepare('DELETE FROM anggota WHERE id = ?').run(memberId);
    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Hapus Anggota',
      modul: 'Data Anggota',
      detail: `Menghapus data anggota "${existing.nama_lengkap}".`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // 13. Manajemen Akun Pengguna (Hanya Ketua)
  app.get('/api/users', requireAuth, requireRoles('ketua'), (_req, res) => {
    const accounts = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.is_active, u.must_change_password,
                u.created_at, u.updated_at,
                a.id AS anggota_id, a.nama_lengkap, a.jabatan, a.status_keanggotaan
         FROM users u
         LEFT JOIN anggota a ON a.user_id = u.id
         ORDER BY u.id ASC`
      )
      .all()
      .map((row: Record<string, unknown>) => ({
        ...row,
        is_active: row.is_active === 1,
        must_change_password: row.must_change_password === 1,
      }));

    const unlinkedMembers = db
      .prepare(
        `SELECT id, nama_lengkap, jabatan
         FROM anggota
         WHERE user_id IS NULL
         ORDER BY nama_lengkap ASC`
      )
      .all();

    res.json({ accounts, unlinkedMembers });
  });

  app.post('/api/users', requireAuth, requireRoles('ketua'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const username = sanitizeUsername(req.body?.username);
    const password = req.body?.initial_password;
    const role = req.body?.role as UserRole;
    const existingMemberId = req.body?.anggota_id ? Number(req.body.anggota_id) : null;
    const namaLengkap = cleanOptionalText(req.body?.nama_lengkap, 100);
    const jabatan = cleanOptionalText(req.body?.jabatan, 80) || (role === 'ketua' ? 'Ketua' : role === 'bendahara' ? 'Bendahara' : role === 'pengurus' ? 'Pengurus' : 'Anggota');

    const uErr = validateUsername(username);
    if (uErr) {
      res.status(400).json({ error: uErr });
      return;
    }
    const pErr = validatePasswordStrength(password);
    if (pErr) {
      res.status(400).json({ error: pErr });
      return;
    }
    if (!VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Role pengguna tidak valid.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (dup) {
      res.status(409).json({ error: `Username "${username}" sudah terdaftar.` });
      return;
    }

    if (existingMemberId) {
      const mRow = db
        .prepare('SELECT id, user_id FROM anggota WHERE id = ?')
        .get(existingMemberId) as { id: number; user_id: number | null } | undefined;
      if (!mRow) {
        res.status(404).json({ error: 'Data anggota yang dipilih tidak ditemukan.' });
        return;
      }
      if (mRow.user_id !== null) {
        res.status(409).json({ error: 'Anggota tersebut sudah memiliki akun login.' });
        return;
      }
    } else if (!namaLengkap || namaLengkap.length < 2) {
      res.status(400).json({
        error: 'Pilih anggota yang sudah ada atau isi Nama Lengkap untuk anggota baru.',
      });
      return;
    }

    const { hash, salt } = hashPassword(password);
    try {
      db.exec('BEGIN IMMEDIATE');
      const uRes = db
        .prepare(
          `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password, created_by)
           VALUES (?, ?, ?, ?, 1, 1, ?)`
        )
        .run(username, hash, salt, role, auth.userId);
      const newUserId = Number(uRes.lastInsertRowid);

      if (existingMemberId) {
        db.prepare(
          `UPDATE anggota SET user_id = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newUserId, auth.userId, existingMemberId);
      } else {
        db.prepare(
          `INSERT INTO anggota (user_id, nomor_identitas, nama_lengkap, nama_panggilan, jabatan, tahun_bergabung, tanggal_bergabung, status_keanggotaan, created_by, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)`
        ).run(
          newUserId,
          generateNomorIdentitas(),
          namaLengkap,
          namaLengkap!.split(' ')[0],
          jabatan,
          new Date().getFullYear(),
          new Date().toISOString().slice(0, 10),
          auth.userId,
          auth.userId
        );
      }

      logActivity({
        userId: auth.userId,
        username: auth.username,
        role: auth.role,
        aksi: 'Buat Akun Pengguna',
        modul: 'Pengelolaan Akun',
        detail: `Membuat akun "${username}" dengan peran ${role}.`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // abaikan
      }
      console.error('Create user error:', err);
      res.status(500).json({ error: 'Gagal membuat akun pengguna.' });
      return;
    }

    res.status(201).json({ ok: true });
  });

  app.patch('/api/users/:id', requireAuth, requireRoles('ketua'), (req: AuthedRequest, res) => {
    const auth = req.auth!;
    const targetUserId = Number(req.params.id);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }

    const target = db
      .prepare('SELECT id, username, role, is_active FROM users WHERE id = ?')
      .get(targetUserId) as
      | { id: number; username: string; role: UserRole; is_active: number }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }

    const nextRole = req.body?.role ? (req.body.role as UserRole) : target.role;
    if (!VALID_ROLES.includes(nextRole)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }

    const nextActive =
      typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : target.is_active;

    if (target.id === auth.userId && (nextActive === 0 || nextRole !== 'ketua')) {
      res.status(400).json({
        error: 'Demi keamanan, Ketua tidak dapat menonaktifkan atau menurunkan perannya sendiri.',
      });
      return;
    }

    const resetPassword = req.body?.reset_password;
    if (typeof resetPassword === 'string' && resetPassword.length > 0) {
      const pErr = validatePasswordStrength(resetPassword);
      if (pErr) {
        res.status(400).json({ error: pErr });
        return;
      }
      const { hash, salt } = hashPassword(resetPassword);
      db.prepare(
        `UPDATE users
         SET role = ?, is_active = ?, password_hash = ?, password_salt = ?,
             must_change_password = 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextRole, nextActive, hash, salt, targetUserId);
    } else {
      db.prepare(
        `UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextRole, nextActive, targetUserId);
    }

    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUserId);
    }

    logActivity({
      userId: auth.userId,
      username: auth.username,
      role: auth.role,
      aksi: 'Perbarui Akun Pengguna',
      modul: 'Pengelolaan Akun',
      detail: `Memperbarui akun "${target.username}" (Role: ${nextRole}, Aktif: ${nextActive === 1 ? 'Ya' : 'Tidak'}).`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  });

  // 14. Log Aktivitas (Hanya Ketua)
  app.get('/api/logs', requireAuth, requireRoles('ketua'), (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const logs = db
      .prepare(
        `SELECT id, user_id, username, role, aksi, modul, detail, ip_address, created_at
         FROM log_aktivitas
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(limit);
    res.json({ logs });
  });

  // 15. Seluruh Modul Lanjutan (Struktur, Agenda, Proker, Pengumuman, Kas, Galeri, Surat, Dokumen, Inventaris, Peminjaman, Pengaturan, Backup/Restore, Upload)
  registerModuleRoutes({
    app,
    db,
    requireAuth,
    requireRoles,
    cleanOptionalText,
    getClientIp,
    logActivity,
  });

  // Fallback 404 untuk /api/* yang belum diimplementasikan
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // ============================================================================
  // VITE MIDDLEWARE (DEV) / STATIC DIST (PROD)
  // ============================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server pratinjau GENERASI PUTRA RIMBA berjalan pada port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
