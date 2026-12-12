// ============================================================================
// GENERASI PUTRA RIMBA — BACKEND CLOUDFLARE WORKERS + D1 (TAHAP 1)
// Menggunakan Web Crypto API (PBKDF2-SHA256 + Salt Unik), Cookie HttpOnly,
// Proteksi CSRF, Pembatasan Percobaan Login, dan Verifikasi Role di Backend.
// ============================================================================

import type { AuthSession, Env, UserRole } from './types';
import { deleteDriveFileIfConfigured, isWorkerDriveConfigured } from './drive';
import { getWorkerPublicOrgInfo, handleWorkerModuleRoutes, runWorkerBackup } from './routes-modules';

function generateWorkerNomorIdentitas(): string {
  const year = new Date().getFullYear();
  const rnd = crypto.getRandomValues(new Uint8Array(3));
  const code = Array.from(rnd)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `GPR-${year}-${code}`;
}

const SESSION_COOKIE_NAME = 'gpr_session';
const SESSION_TTL_HOURS = 24 * 7;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const PBKDF2_ITERATIONS = 100_000;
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
// UTILITAS KRIPTOGRAFI WEB CRYPTO (KOMPATIBEL CLOUDFLARE WORKERS)
// ============================================================================
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(hex.length / 2);
  const arr = new Uint8Array(buf);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

async function hashPassword(password: string, existingSaltHex?: string): Promise<{ hash: string; salt: string }> {
  const saltHex = existingSaltHex || randomHex(16);
  const saltBytes = fromHex(saltHex);
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return {
    hash: toHex(new Uint8Array(derivedBits)),
    salt: saltHex,
  };
}

function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i++) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  const { hash } = await hashPassword(password, storedSalt);
  return constantTimeEqualHex(hash, storedHash);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

// ============================================================================
// UTILITAS HTTP, COOKIE & CORS KETAT
// ============================================================================
function getAllowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = getAllowedOrigins(env);
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-CSRF-Token';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  request: Request,
  env: Env,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    ...buildCorsHeaders(request, env),
    ...(extraHeaders || {}),
  });
  return new Response(JSON.stringify(data), { status, headers });
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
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

function buildSessionCookie(rawToken: string, maxAgeSeconds: number): string {
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${maxAgeSeconds}`,
  ].join('; ');
}

function sanitizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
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
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function getClientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

async function logActivity(
  env: Env,
  params: {
    userId: number | null;
    username: string | null;
    role: string | null;
    aksi: string;
    modul: string;
    detail: string | null;
    ipAddress: string;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      params.userId,
      params.username,
      params.role,
      params.aksi,
      params.modul,
      params.detail,
      params.ipAddress
    )
    .run();
}

async function getFullUserById(env: Env, userId: number) {
  const userRow = await env.DB.prepare(
    `SELECT id, username, role, is_active, must_change_password
     FROM users WHERE id = ?`
  )
    .bind(userId)
    .first<{
      id: number;
      username: string;
      role: UserRole;
      is_active: number;
      must_change_password: number;
    }>();

  if (!userRow) return null;

  const anggotaRow = await env.DB.prepare(
    `SELECT a.*, u.username, u.role
     FROM anggota a
     LEFT JOIN users u ON u.id = a.user_id
     WHERE a.user_id = ?`
  )
    .bind(userId)
    .first();

  return {
    id: userRow.id,
    username: userRow.username,
    role: userRow.role,
    is_active: userRow.is_active === 1,
    must_change_password: userRow.must_change_password === 1,
    anggota: anggotaRow || null,
  };
}

async function authenticateRequest(
  request: Request,
  env: Env
): Promise<{ session?: AuthSession; errorResponse?: Response }> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return {
      errorResponse: jsonResponse(
        { error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' },
        401,
        request,
        env
      ),
    };
  }

  const tokenHash = await sha256Hex(rawToken);
  const sessionRow = await env.DB.prepare(
    `SELECT s.id AS session_id, s.user_id, s.csrf_token, s.expires_at,
            u.username, u.role, u.is_active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<{
      session_id: string;
      user_id: number;
      csrf_token: string;
      expires_at: string;
      username: string;
      role: UserRole;
      is_active: number;
    }>();

  if (!sessionRow) {
    return {
      errorResponse: jsonResponse(
        { error: 'Sesi tidak valid atau telah berakhir.' },
        401,
        request,
        env,
        { 'Set-Cookie': buildSessionCookie('', 0) }
      ),
    };
  }

  if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionRow.session_id).run();
    return {
      errorResponse: jsonResponse(
        { error: 'Sesi Anda telah kedaluwarsa. Silakan login kembali.' },
        401,
        request,
        env,
        { 'Set-Cookie': buildSessionCookie('', 0) }
      ),
    };
  }

  if (sessionRow.is_active !== 1) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionRow.session_id).run();
    return {
      errorResponse: jsonResponse(
        { error: 'Akun Anda dinonaktifkan. Hubungi Ketua organisasi.' },
        403,
        request,
        env,
        { 'Set-Cookie': buildSessionCookie('', 0) }
      ),
    };
  }

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const origin = request.headers.get('Origin');
    const allowed = getAllowedOrigins(env);
    if (origin && allowed.length > 0 && !allowed.includes(origin)) {
      return {
        errorResponse: jsonResponse({ error: 'Origin permintaan tidak diizinkan.' }, 403, request, env),
      };
    }
    const headerCsrf = request.headers.get('X-CSRF-Token');
    if (!headerCsrf || headerCsrf !== sessionRow.csrf_token) {
      return {
        errorResponse: jsonResponse(
          { error: 'Token keamanan sesi (CSRF) tidak valid.' },
          403,
          request,
          env
        ),
      };
    }
  }

  return {
    session: {
      userId: sessionRow.user_id,
      username: sessionRow.username,
      role: sessionRow.role,
      sessionId: sessionRow.session_id,
      csrfToken: sessionRow.csrf_token,
    },
  };
}

// ============================================================================
// WORKER ROUTER UTAMA
// ============================================================================
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    try {
      // 1. Health check & status setup awal
      if (path === '/api/health' && method === 'GET') {
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS total FROM users').first<{
          total: number;
        }>();
        const settingRow = await env.DB.prepare(
          "SELECT value FROM pengaturan WHERE key = 'tahap_aktif'"
        ).first<{ value: string }>();
        const orgInfo = await getWorkerPublicOrgInfo(env);

        return jsonResponse(
          {
            ok: true,
            needsSetup: (countRow?.total ?? 0) === 0,
            environmentMode: 'cloudflare_d1',
            databaseName: 'Cloudflare D1 Online',
            activeStage: settingRow?.value || 'LENGKAP',
            googleDriveConnected: isWorkerDriveConfigured(env),
            orgInfo,
          },
          200,
          request,
          env
        );
      }

      // 2. Setup akun Ketua pertama
      if (path === '/api/auth/setup-ketua' && method === 'POST') {
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS total FROM users').first<{
          total: number;
        }>();
        if ((countRow?.total ?? 0) > 0) {
          return jsonResponse(
            { error: 'Akun Ketua sudah diaktifkan sebelumnya. Silakan login.' },
            403,
            request,
            env
          );
        }

        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const username = sanitizeUsername(body.username);
        const password = body.password;
        const namaLengkap = cleanOptionalText(body.nama_lengkap, 100);
        const noHp = cleanOptionalText(body.no_hp, 25);
        const alamatRt = cleanOptionalText(body.alamat_rt, 120);

        const uErr = validateUsername(username);
        if (uErr) return jsonResponse({ error: uErr }, 400, request, env);
        const pErr = validatePasswordStrength(password);
        if (pErr) return jsonResponse({ error: pErr }, 400, request, env);
        if (!namaLengkap || namaLengkap.length < 2) {
          return jsonResponse({ error: 'Nama lengkap Ketua wajib diisi.' }, 400, request, env);
        }

        const { hash, salt } = await hashPassword(password as string);
        const userInsert = await env.DB.prepare(
          `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password)
           VALUES (?, ?, ?, 'ketua', 1, 0)`
        )
          .bind(username, hash, salt)
          .run();

        const userId = Number(userInsert.meta.last_row_id);
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO anggota (
               user_id, nomor_identitas, nama_lengkap, nama_panggilan, no_hp, alamat_rt,
               jabatan, tahun_bergabung, tanggal_bergabung, status_keanggotaan, created_by, updated_by
             ) VALUES (?, ?, ?, ?, ?, ?, 'Ketua', ?, ?, 'Aktif', ?, ?)`
          ).bind(
            userId,
            generateWorkerNomorIdentitas(),
            namaLengkap,
            namaLengkap.split(' ')[0],
            noHp,
            alamatRt,
            new Date().getFullYear(),
            new Date().toISOString().slice(0, 10),
            userId,
            userId
          ),
          env.DB.prepare(
            `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address)
             VALUES (?, ?, 'ketua', 'Aktivasi Akun Ketua Pertama', 'Autentikasi', ?, ?)`
          ).bind(userId, username, `Akun Ketua (${username}) diaktifkan.`, getClientIp(request)),
        ]);

        const rawToken = randomHex(32);
        const tokenHash = await sha256Hex(rawToken);
        const csrfToken = randomHex(24);
        const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

        await env.DB.prepare(
          `INSERT INTO sessions (id, token_hash, user_id, csrf_token, expires_at, ip_address, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            tokenHash,
            userId,
            csrfToken,
            expiresAt,
            getClientIp(request),
            (request.headers.get('User-Agent') || '').slice(0, 250)
          )
          .run();

        const user = await getFullUserById(env, userId);
        return jsonResponse({ user, csrfToken }, 201, request, env, {
          'Set-Cookie': buildSessionCookie(rawToken, SESSION_TTL_HOURS * 3600),
        });
      }

      // 3. Login Username & Password
      if (path === '/api/auth/login' && method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const username = sanitizeUsername(body.username);
        const password = typeof body.password === 'string' ? body.password : '';
        const ip = getClientIp(request);

        if (!username || !password) {
          return jsonResponse({ error: 'Username dan password wajib diisi.' }, 400, request, env);
        }

        const attemptKey = `${ip}:${username}`;
        const attemptRow = await env.DB.prepare(
          'SELECT attempts, locked_until FROM login_attempts WHERE attempt_key = ?'
        )
          .bind(attemptKey)
          .first<{ attempts: number; locked_until: string | null }>();

        if (attemptRow?.locked_until) {
          const lockExpiry = new Date(attemptRow.locked_until).getTime();
          if (lockExpiry > Date.now()) {
            const sisaMenit = Math.ceil((lockExpiry - Date.now()) / 60000);
            return jsonResponse(
              { error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${sisaMenit} menit.` },
              429,
              request,
              env
            );
          }
          await env.DB.prepare('DELETE FROM login_attempts WHERE attempt_key = ?')
            .bind(attemptKey)
            .run();
        }

        const userRow = await env.DB.prepare(
          'SELECT id, username, password_hash, password_salt, role, is_active FROM users WHERE username = ?'
        )
          .bind(username)
          .first<{
            id: number;
            username: string;
            password_hash: string;
            password_salt: string;
            role: UserRole;
            is_active: number;
          }>();

        const valid = userRow
          ? await verifyPassword(password, userRow.password_hash, userRow.password_salt)
          : false;

        if (!userRow || !valid) {
          const currentAttempts = (attemptRow && !attemptRow.locked_until ? attemptRow.attempts : 0) + 1;
          const lockedUntil =
            currentAttempts >= MAX_LOGIN_ATTEMPTS
              ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString()
              : null;

          await env.DB.prepare(
            `INSERT INTO login_attempts (attempt_key, attempts, locked_until, updated_at)
             VALUES (?, ?, ?, datetime('now'))
             ON CONFLICT(attempt_key) DO UPDATE SET
               attempts = excluded.attempts,
               locked_until = excluded.locked_until,
               updated_at = datetime('now')`
          )
            .bind(attemptKey, currentAttempts, lockedUntil)
            .run();

          await logActivity(env, {
            userId: userRow?.id || null,
            username,
            role: userRow?.role || null,
            aksi: 'Login Gagal',
            modul: 'Autentikasi',
            detail: `Percobaan login gagal ke-${currentAttempts}.`,
            ipAddress: ip,
          });

          if (lockedUntil) {
            return jsonResponse(
              { error: `Login ditangguhkan ${LOCK_MINUTES} menit karena terlalu banyak gagal.` },
              429,
              request,
              env
            );
          }
          return jsonResponse(
            {
              error: `Username atau password tidak sesuai. Sisa percobaan: ${MAX_LOGIN_ATTEMPTS - currentAttempts} kali.`,
            },
            401,
            request,
            env
          );
        }

        if (userRow.is_active !== 1) {
          return jsonResponse(
            { error: 'Akun Anda sedang dinonaktifkan. Hubungi Ketua Karang Taruna.' },
            403,
            request,
            env
          );
        }

        await env.DB.prepare('DELETE FROM login_attempts WHERE attempt_key = ?')
          .bind(attemptKey)
          .run();

        const rawToken = randomHex(32);
        const tokenHash = await sha256Hex(rawToken);
        const csrfToken = randomHex(24);
        const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO sessions (id, token_hash, user_id, csrf_token, expires_at, ip_address, user_agent)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            tokenHash,
            userRow.id,
            csrfToken,
            expiresAt,
            ip,
            (request.headers.get('User-Agent') || '').slice(0, 250)
          ),
          env.DB.prepare(
            `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address)
             VALUES (?, ?, ?, 'Login Berhasil', 'Autentikasi', 'Pengguna berhasil masuk.', ?)`
          ).bind(userRow.id, userRow.username, userRow.role, ip),
        ]);

        const user = await getFullUserById(env, userRow.id);
        return jsonResponse({ user, csrfToken }, 200, request, env, {
          'Set-Cookie': buildSessionCookie(rawToken, SESSION_TTL_HOURS * 3600),
        });
      }

      // Semua route setelah ini membutuhkan sesi valid
      const authResult = await authenticateRequest(request, env);
      if (authResult.errorResponse || !authResult.session) {
        return authResult.errorResponse!;
      }
      const auth = authResult.session;

      if (path === '/api/auth/logout' && method === 'POST') {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(auth.sessionId),
          env.DB.prepare(
            `INSERT INTO log_aktivitas (user_id, username, role, aksi, modul, detail, ip_address)
             VALUES (?, ?, ?, 'Logout', 'Autentikasi', 'Pengguna keluar.', ?)`
          ).bind(auth.userId, auth.username, auth.role, getClientIp(request)),
        ]);
        return jsonResponse({ ok: true }, 200, request, env, {
          'Set-Cookie': buildSessionCookie('', 0),
        });
      }

      if (path === '/api/auth/me' && method === 'GET') {
        const user = await getFullUserById(env, auth.userId);
        if (!user) {
          return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 401, request, env, {
            'Set-Cookie': buildSessionCookie('', 0),
          });
        }
        return jsonResponse({ user, csrfToken: auth.csrfToken }, 200, request, env);
      }

      if (path === '/api/auth/change-password' && method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const newPassword = body.newPassword;

        if (!currentPassword) {
          return jsonResponse({ error: 'Password saat ini wajib diisi.' }, 400, request, env);
        }
        const pErr = validatePasswordStrength(newPassword);
        if (pErr) return jsonResponse({ error: pErr }, 400, request, env);

        const userRow = await env.DB.prepare(
          'SELECT password_hash, password_salt FROM users WHERE id = ?'
        )
          .bind(auth.userId)
          .first<{ password_hash: string; password_salt: string }>();

        if (
          !userRow ||
          !(await verifyPassword(currentPassword, userRow.password_hash, userRow.password_salt))
        ) {
          return jsonResponse({ error: 'Password saat ini tidak sesuai.' }, 400, request, env);
        }

        const { hash, salt } = await hashPassword(newPassword as string);
        await env.DB.prepare(
          `UPDATE users
           SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(hash, salt, auth.userId)
          .run();

        await logActivity(env, {
          userId: auth.userId,
          username: auth.username,
          role: auth.role,
          aksi: 'Ubah Password',
          modul: 'Profil',
          detail: 'Pengguna memperbarui password.',
          ipAddress: getClientIp(request),
        });
        return jsonResponse({ ok: true, message: 'Password berhasil diperbarui.' }, 200, request, env);
      }

      if (path === '/api/profile' && method === 'PUT') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const existing = await env.DB.prepare('SELECT id FROM anggota WHERE user_id = ?')
          .bind(auth.userId)
          .first<{ id: number }>();

        if (!existing) {
          return jsonResponse(
            { error: 'Data profil anggota belum tertaut pada akun ini.' },
            404,
            request,
            env
          );
        }

        const jenisKelamin =
          body.jenis_kelamin === 'Laki-laki' || body.jenis_kelamin === 'Perempuan'
            ? body.jenis_kelamin
            : null;

        await env.DB.prepare(
          `UPDATE anggota
           SET nama_panggilan = ?, no_hp = ?, alamat_rt = ?, tempat_lahir = ?,
               tanggal_lahir = ?, jenis_kelamin = ?,
               foto_url = COALESCE(?, foto_url), drive_file_id = COALESCE(?, drive_file_id),
               updated_by = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(
            cleanOptionalText(body.nama_panggilan, 60),
            cleanOptionalText(body.no_hp, 25),
            cleanOptionalText(body.alamat_rt, 120),
            cleanOptionalText(body.tempat_lahir, 80),
            cleanOptionalText(body.tanggal_lahir, 20),
            jenisKelamin,
            cleanOptionalText(body.foto_url, 400),
            cleanOptionalText(body.drive_file_id, 150),
            auth.userId,
            existing.id
          )
          .run();

        return jsonResponse({ user: await getFullUserById(env, auth.userId) }, 200, request, env);
      }

      if (path === '/api/dashboard' && method === 'GET') {
        const orgInfo = await getWorkerPublicOrgInfo(env);
        const kasVisibleToUser = auth.role !== 'anggota' || orgInfo.akses_kas_anggota !== 'tertutup';

        const aktif =
          (
            await env.DB.prepare(
              "SELECT COUNT(*) AS c FROM anggota WHERE status_keanggotaan = 'Aktif'"
            ).first<{ c: number }>()
          )?.c || 0;
        const nonaktif =
          (
            await env.DB.prepare(
              "SELECT COUNT(*) AS c FROM anggota WHERE status_keanggotaan = 'Nonaktif'"
            ).first<{ c: number }>()
          )?.c || 0;
        const activeMembers = await env.DB.prepare(
          "SELECT jabatan FROM anggota WHERE status_keanggotaan = 'Aktif'"
        ).all<{ jabatan: string }>();
        const pengurus = activeMembers.results.filter((m) => {
          const normalized = m.jabatan.trim().toLowerCase();
          return PENGURUS_JABATAN.has(m.jabatan) || (Boolean(normalized) && normalized !== 'anggota');
        }).length;
        const akunAktif =
          (
            await env.DB.prepare('SELECT COUNT(*) AS c FROM users WHERE is_active = 1').first<{
              c: number;
            }>()
          )?.c || 0;
        const agenda =
          (
            await env.DB.prepare(
              "SELECT COUNT(*) AS c FROM agenda WHERE status IN ('Akan datang', 'Berlangsung')"
            ).first<{ c: number }>()
          )?.c || 0;
        const proker =
          (
            await env.DB.prepare(
              "SELECT COUNT(*) AS c FROM program_kerja WHERE status IN ('Direncanakan', 'Berjalan')"
            ).first<{ c: number }>()
          )?.c || 0;
        const pengumuman =
          (
            await env.DB.prepare(
              auth.role === 'ketua' || auth.role === 'pengurus'
                ? 'SELECT COUNT(*) AS c FROM pengumuman'
                : "SELECT COUNT(*) AS c FROM pengumuman WHERE status = 'diterbitkan'"
            ).first<{ c: number }>()
          )?.c || 0;
        const inventarisTersedia =
          (
            await env.DB.prepare(
              "SELECT COALESCE(SUM(jumlah_tersedia), 0) AS c FROM inventaris WHERE status_arsip = 'aktif'"
            ).first<{ c: number }>()
          )?.c || 0;
        const peminjamanAktif =
          (
            await env.DB.prepare(
              "SELECT COUNT(*) AS c FROM peminjaman WHERE status IN ('Diajukan', 'Disetujui', 'Dipinjam', 'Terlambat')"
            ).first<{ c: number }>()
          )?.c || 0;

        const kasTotals = await env.DB.prepare(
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

        const upcomingAgendas = (
          await env.DB.prepare(
            `SELECT * FROM agenda WHERE status IN ('Akan datang', 'Berlangsung') ORDER BY tanggal_mulai ASC, id DESC LIMIT 4`
          ).all()
        ).results;

        const latestAnnouncements = (
          await env.DB.prepare(
            `SELECT p.*, u.username AS penulis_username FROM pengumuman p LEFT JOIN users u ON u.id = p.penulis_id
             WHERE p.status = 'diterbitkan' ORDER BY p.is_penting DESC, p.tanggal_publikasi DESC, p.id DESC LIMIT 4`
          ).all()
        ).results.map((r) => ({ ...r, is_penting: r.is_penting === 1 }));

        const recentKas =
          auth.role === 'ketua' ||
          auth.role === 'bendahara' ||
          (auth.role === 'anggota' && orgInfo.akses_kas_anggota === 'semua')
            ? (
                await env.DB.prepare(
                  `SELECT k.*, u.username AS created_by_username FROM kas k LEFT JOIN users u ON u.id = k.created_by
                   ORDER BY k.tanggal_transaksi DESC, k.id DESC LIMIT 5`
                ).all()
              ).results
            : [];

        const recentMembers = await env.DB.prepare(
          `SELECT a.id, a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.alamat_rt,
                  a.jabatan, a.tahun_bergabung, a.status_keanggotaan, a.foto_url, u.username, u.role
           FROM anggota a
           LEFT JOIN users u ON u.id = a.user_id
           ORDER BY a.created_at DESC
           LIMIT 5`
        ).all();

        const recentLogs =
          auth.role === 'ketua'
            ? (
                await env.DB.prepare(
                  `SELECT id, user_id, username, role, aksi, modul, detail, ip_address, created_at
                   FROM log_aktivitas ORDER BY id DESC LIMIT 8`
                ).all()
              ).results
            : [];

        return jsonResponse(
          {
            stats: {
              totalAnggotaAktif: aktif,
              totalAnggotaNonaktif: nonaktif,
              totalPengurus: pengurus,
              totalAkunAktif: akunAktif,
              agendaMendatang: agenda,
              programKerjaBerjalan: proker,
              pengumumanTerbaru: pengumuman,
              inventarisTersedia,
              peminjamanAktif,
              saldoKas: kasVisibleToUser ? (kasTotals?.total_masuk || 0) - (kasTotals?.total_keluar || 0) : 0,
              pemasukanBulanIni: kasVisibleToUser ? kasTotals?.bulan_masuk || 0 : 0,
              pengeluaranBulanIni: kasVisibleToUser ? kasTotals?.bulan_keluar || 0 : 0,
            },
            upcomingAgendas,
            latestAnnouncements,
            recentKas,
            recentMembers: recentMembers.results,
            recentLogs,
            kasVisibleToUser,
            backendStatus: {
              environmentMode: 'cloudflare_d1',
              databaseConnected: true,
              googleDriveConnected: isWorkerDriveConfigured(env),
              activeStage: 'LENGKAP',
            },
          },
          200,
          request,
          env
        );
      }

      if (path === '/api/anggota' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim();
        const jabatan = (url.searchParams.get('jabatan') || '').trim();
        const status = (url.searchParams.get('status') || '').trim();
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
        const offset = (page - 1) * limit;

        const clauses: string[] = [];
        const params: unknown[] = [];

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
        const totalRow = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM anggota a LEFT JOIN users u ON u.id = a.user_id ${whereSql}`
        )
          .bind(...params)
          .first<{ total: number }>();

        const canSeeFull = auth.role === 'ketua' || auth.role === 'pengurus';
        const selectFields = canSeeFull
          ? 'a.*, u.username, u.role'
          : `a.id, a.user_id, a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.no_hp,
             a.alamat_rt, NULL AS tempat_lahir, NULL AS tanggal_lahir, a.jenis_kelamin,
             a.jabatan, a.tahun_bergabung, a.tanggal_bergabung, a.status_keanggotaan,
             a.foto_url, a.created_at, a.updated_at, u.username, u.role`;

        const rows = await env.DB.prepare(
          `SELECT ${selectFields}
           FROM anggota a
           LEFT JOIN users u ON u.id = a.user_id
           ${whereSql}
           ORDER BY CASE a.status_keanggotaan WHEN 'Aktif' THEN 0 ELSE 1 END, a.nama_lengkap ASC
           LIMIT ? OFFSET ?`
        )
          .bind(...params, limit, offset)
          .all();

        const total = totalRow?.total || 0;
        return jsonResponse(
          {
            members: rows.results,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
          },
          200,
          request,
          env
        );
      }

      if (path === '/api/anggota/export' && method === 'GET') {
        if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
          return jsonResponse({ error: 'Hak akses tidak mencukupi.' }, 403, request, env);
        }
        const rows = await env.DB.prepare(
          `SELECT a.nomor_identitas, a.nama_lengkap, a.nama_panggilan, a.jabatan,
                  a.status_keanggotaan, a.no_hp, a.alamat_rt, a.jenis_kelamin,
                  a.tahun_bergabung, a.tanggal_bergabung, u.username
           FROM anggota a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.nama_lengkap ASC`
        ).all<Record<string, unknown>>();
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
        for (const r of rows.results) {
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
        return new Response(`\uFEFF${lines.join('\r\n')}`, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="data-anggota-generasi-putra-rimba.csv"',
          },
        });
      }

      if (path === '/api/anggota' && method === 'POST') {
        if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
          return jsonResponse({ error: 'Hak akses tidak mencukupi.' }, 403, request, env);
        }
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const namaLengkap = cleanOptionalText(body.nama_lengkap, 100);
        if (!namaLengkap || namaLengkap.length < 2) {
          return jsonResponse({ error: 'Nama lengkap wajib diisi.' }, 400, request, env);
        }

        const createAccount = Boolean(body.create_account);
        let linkedUserId: number | null = null;

        if (createAccount) {
          if (auth.role !== 'ketua') {
            return jsonResponse(
              { error: 'Hanya Ketua yang berwenang membuat akun login.' },
              403,
              request,
              env
            );
          }
          const username = sanitizeUsername(body.username);
          const initialPassword = body.initial_password;
          const reqRole = body.role as UserRole;
          const role = VALID_ROLES.includes(reqRole) ? reqRole : 'anggota';

          const uErr = validateUsername(username);
          if (uErr) return jsonResponse({ error: uErr }, 400, request, env);
          const pErr = validatePasswordStrength(initialPassword);
          if (pErr) return jsonResponse({ error: pErr }, 400, request, env);

          const dup = await env.DB.prepare('SELECT id FROM users WHERE username = ?')
            .bind(username)
            .first();
          if (dup) {
            return jsonResponse({ error: `Username "${username}" sudah digunakan.` }, 409, request, env);
          }

          const { hash, salt } = await hashPassword(initialPassword as string);
          const uRes = await env.DB.prepare(
            `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password, created_by)
             VALUES (?, ?, ?, ?, 1, 1, ?)`
          )
            .bind(username, hash, salt, role, auth.userId)
            .run();
          linkedUserId = Number(uRes.meta.last_row_id);
        }

        const jabatan = cleanOptionalText(body.jabatan, 80) || 'Anggota';
        const tahunRaw = Number(body.tahun_bergabung);
        const tahunBergabung =
          Number.isInteger(tahunRaw) && tahunRaw >= 1980 && tahunRaw <= 2100
            ? tahunRaw
            : new Date().getFullYear();
        const jenisKelamin =
          body.jenis_kelamin === 'Laki-laki' || body.jenis_kelamin === 'Perempuan'
            ? body.jenis_kelamin
            : null;

        const mRes = await env.DB.prepare(
          `INSERT INTO anggota (
             user_id, nomor_identitas, nama_lengkap, nama_panggilan, no_hp, alamat_rt, tempat_lahir,
             tanggal_lahir, jenis_kelamin, jabatan, tahun_bergabung, tanggal_bergabung,
             foto_url, drive_file_id, status_keanggotaan, created_by, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)`
        )
          .bind(
            linkedUserId,
            cleanOptionalText(body.nomor_identitas, 40) || generateWorkerNomorIdentitas(),
            namaLengkap,
            cleanOptionalText(body.nama_panggilan, 60),
            cleanOptionalText(body.no_hp, 25),
            cleanOptionalText(body.alamat_rt, 120),
            cleanOptionalText(body.tempat_lahir, 80),
            cleanOptionalText(body.tanggal_lahir, 20),
            jenisKelamin,
            jabatan,
            tahunBergabung,
            cleanOptionalText(body.tanggal_bergabung, 30) || new Date().toISOString().slice(0, 10),
            cleanOptionalText(body.foto_url, 400),
            cleanOptionalText(body.drive_file_id, 150),
            auth.userId,
            auth.userId
          )
          .run();

        await logActivity(env, {
          userId: auth.userId,
          username: auth.username,
          role: auth.role,
          aksi: 'Tambah Anggota',
          modul: 'Data Anggota',
          detail: `Menambahkan anggota "${namaLengkap}".`,
          ipAddress: getClientIp(request),
        });

        const member = await env.DB.prepare(
          `SELECT a.*, u.username, u.role
           FROM anggota a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?`
        )
          .bind(Number(mRes.meta.last_row_id))
          .first();

        return jsonResponse({ member }, 201, request, env);
      }

      const memberMatch = path.match(/^\/api\/anggota\/(\d+)$/);
      if (memberMatch && method === 'PUT') {
        if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
          return jsonResponse({ error: 'Hak akses tidak mencukupi.' }, 403, request, env);
        }
        const memberId = Number(memberMatch[1]);
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const namaLengkap = cleanOptionalText(body.nama_lengkap, 100);
        if (!namaLengkap || namaLengkap.length < 2) {
          return jsonResponse({ error: 'Nama lengkap wajib diisi.' }, 400, request, env);
        }
        const jenisKelamin =
          body.jenis_kelamin === 'Laki-laki' || body.jenis_kelamin === 'Perempuan'
            ? body.jenis_kelamin
            : null;
        const tahunRaw = Number(body.tahun_bergabung);
        const tahunBergabung =
          Number.isInteger(tahunRaw) && tahunRaw >= 1980 && tahunRaw <= 2100 ? tahunRaw : null;
        const statusKeanggotaan = body.status_keanggotaan === 'Nonaktif' ? 'Nonaktif' : 'Aktif';

        await env.DB.prepare(
          `UPDATE anggota
           SET nama_lengkap = ?, nama_panggilan = ?, no_hp = ?, alamat_rt = ?,
               tempat_lahir = ?, tanggal_lahir = ?, jenis_kelamin = ?, jabatan = ?,
               tahun_bergabung = ?, tanggal_bergabung = COALESCE(?, tanggal_bergabung),
               foto_url = COALESCE(?, foto_url), drive_file_id = COALESCE(?, drive_file_id),
               status_keanggotaan = ?, updated_by = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(
            namaLengkap,
            cleanOptionalText(body.nama_panggilan, 60),
            cleanOptionalText(body.no_hp, 25),
            cleanOptionalText(body.alamat_rt, 120),
            cleanOptionalText(body.tempat_lahir, 80),
            cleanOptionalText(body.tanggal_lahir, 20),
            jenisKelamin,
            cleanOptionalText(body.jabatan, 80) || 'Anggota',
            tahunBergabung,
            cleanOptionalText(body.tanggal_bergabung, 30),
            cleanOptionalText(body.foto_url, 400),
            cleanOptionalText(body.drive_file_id, 150),
            statusKeanggotaan,
            auth.userId,
            memberId
          )
          .run();

        const member = await env.DB.prepare(
          `SELECT a.*, u.username, u.role
           FROM anggota a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?`
        )
          .bind(memberId)
          .first();

        return jsonResponse({ member }, 200, request, env);
      }

      if (memberMatch && method === 'DELETE') {
        if (auth.role !== 'ketua') {
          return jsonResponse({ error: 'Hanya Ketua yang berwenang menghapus data anggota.' }, 403, request, env);
        }
        const memberId = Number(memberMatch[1]);
        const existing = await env.DB.prepare('SELECT id, user_id, drive_file_id FROM anggota WHERE id = ?')
          .bind(memberId)
          .first<{ id: number; user_id: number | null; drive_file_id: string | null }>();
        if (!existing) return jsonResponse({ error: 'Anggota tidak ditemukan.' }, 404, request, env);
        if (existing.user_id) {
          return jsonResponse({ error: 'Anggota masih tertaut ke akun login.' }, 400, request, env);
        }
        await deleteDriveFileIfConfigured(env, existing.drive_file_id);
        await env.DB.prepare('DELETE FROM anggota WHERE id = ?').bind(memberId).run();
        return jsonResponse({ ok: true }, 200, request, env);
      }

      const memberStatusMatch = path.match(/^\/api\/anggota\/(\d+)\/status$/);
      if (memberStatusMatch && method === 'PATCH') {
        if (auth.role !== 'ketua' && auth.role !== 'pengurus') {
          return jsonResponse({ error: 'Hak akses tidak mencukupi.' }, 403, request, env);
        }
        const memberId = Number(memberStatusMatch[1]);
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const nextStatus = body.status_keanggotaan === 'Nonaktif' ? 'Nonaktif' : 'Aktif';

        const existing = await env.DB.prepare('SELECT id, user_id, nama_lengkap FROM anggota WHERE id = ?')
          .bind(memberId)
          .first<{ id: number; user_id: number | null; nama_lengkap: string }>();
        if (!existing) {
          return jsonResponse({ error: 'Anggota tidak ditemukan.' }, 404, request, env);
        }
        if (existing.user_id === auth.userId && nextStatus === 'Nonaktif') {
          return jsonResponse(
            { error: 'Anda tidak dapat menonaktifkan keanggotaan Anda sendiri.' },
            400,
            request,
            env
          );
        }

        await env.DB.prepare(
          `UPDATE anggota SET status_keanggotaan = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
        )
          .bind(nextStatus, auth.userId, memberId)
          .run();

        const member = await env.DB.prepare(
          `SELECT a.*, u.username, u.role
           FROM anggota a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?`
        )
          .bind(memberId)
          .first();
        return jsonResponse({ member }, 200, request, env);
      }

      if (path === '/api/users' && method === 'GET') {
        if (auth.role !== 'ketua') {
          return jsonResponse({ error: 'Hanya Ketua yang berwenang mengakses akun pengguna.' }, 403, request, env);
        }
        const accountsRes = await env.DB.prepare(
          `SELECT u.id, u.username, u.role, u.is_active, u.must_change_password,
                  u.created_at, u.updated_at,
                  a.id AS anggota_id, a.nama_lengkap, a.jabatan, a.status_keanggotaan
           FROM users u
           LEFT JOIN anggota a ON a.user_id = u.id
           ORDER BY u.id ASC`
        ).all();
        const unlinked = await env.DB.prepare(
          'SELECT id, nama_lengkap, jabatan FROM anggota WHERE user_id IS NULL ORDER BY nama_lengkap ASC'
        ).all();

        const accounts = accountsRes.results.map((r) => ({
          ...r,
          is_active: r.is_active === 1,
          must_change_password: r.must_change_password === 1,
        }));
        return jsonResponse({ accounts, unlinkedMembers: unlinked.results }, 200, request, env);
      }

      if (path === '/api/users' && method === 'POST') {
        if (auth.role !== 'ketua') {
          return jsonResponse({ error: 'Hanya Ketua yang berwenang membuat akun pengguna.' }, 403, request, env);
        }
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const username = sanitizeUsername(body.username);
        const initialPassword = body.initial_password;
        const role = body.role as UserRole;
        const existingMemberId = body.anggota_id ? Number(body.anggota_id) : null;
        const namaLengkap = cleanOptionalText(body.nama_lengkap, 100);
        const jabatan = cleanOptionalText(body.jabatan, 80) || 'Anggota';

        const uErr = validateUsername(username);
        if (uErr) return jsonResponse({ error: uErr }, 400, request, env);
        const pErr = validatePasswordStrength(initialPassword);
        if (pErr) return jsonResponse({ error: pErr }, 400, request, env);
        if (!VALID_ROLES.includes(role)) {
          return jsonResponse({ error: 'Role tidak valid.' }, 400, request, env);
        }

        const dup = await env.DB.prepare('SELECT id FROM users WHERE username = ?')
          .bind(username)
          .first();
        if (dup) {
          return jsonResponse({ error: `Username "${username}" sudah terdaftar.` }, 409, request, env);
        }

        const { hash, salt } = await hashPassword(initialPassword as string);
        const uRes = await env.DB.prepare(
          `INSERT INTO users (username, password_hash, password_salt, role, is_active, must_change_password, created_by)
           VALUES (?, ?, ?, ?, 1, 1, ?)`
        )
          .bind(username, hash, salt, role, auth.userId)
          .run();
        const newUserId = Number(uRes.meta.last_row_id);

        if (existingMemberId) {
          await env.DB.prepare(
            `UPDATE anggota SET user_id = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
          )
            .bind(newUserId, auth.userId, existingMemberId)
            .run();
        } else if (namaLengkap) {
          await env.DB.prepare(
            `INSERT INTO anggota (user_id, nomor_identitas, nama_lengkap, nama_panggilan, jabatan, tahun_bergabung, tanggal_bergabung, status_keanggotaan, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)`
          )
            .bind(
              newUserId,
              generateWorkerNomorIdentitas(),
              namaLengkap,
              namaLengkap.split(' ')[0],
              jabatan,
              new Date().getFullYear(),
              new Date().toISOString().slice(0, 10),
              auth.userId,
              auth.userId
            )
            .run();
        }

        await logActivity(env, {
          userId: auth.userId,
          username: auth.username,
          role: auth.role,
          aksi: 'Buat Akun Pengguna',
          modul: 'Pengelolaan Akun',
          detail: `Membuat akun "${username}" (${role}).`,
          ipAddress: getClientIp(request),
        });

        return jsonResponse({ ok: true }, 201, request, env);
      }

      const userMatch = path.match(/^\/api\/users\/(\d+)$/);
      if (userMatch && method === 'PATCH') {
        if (auth.role !== 'ketua') {
          return jsonResponse({ error: 'Hanya Ketua yang berwenang memperbarui akun.' }, 403, request, env);
        }
        const targetId = Number(userMatch[1]);
        const target = await env.DB.prepare('SELECT id, username, role, is_active FROM users WHERE id = ?')
          .bind(targetId)
          .first<{ id: number; username: string; role: UserRole; is_active: number }>();
        if (!target) {
          return jsonResponse({ error: 'Akun tidak ditemukan.' }, 404, request, env);
        }

        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const nextRole = body.role ? (body.role as UserRole) : target.role;
        const nextActive = typeof body.is_active === 'boolean' ? (body.is_active ? 1 : 0) : target.is_active;

        if (target.id === auth.userId && (nextActive === 0 || nextRole !== 'ketua')) {
          return jsonResponse(
            { error: 'Ketua tidak dapat menonaktifkan atau menurunkan perannya sendiri.' },
            400,
            request,
            env
          );
        }

        if (typeof body.reset_password === 'string' && body.reset_password.length > 0) {
          const pErr = validatePasswordStrength(body.reset_password);
          if (pErr) return jsonResponse({ error: pErr }, 400, request, env);
          const { hash, salt } = await hashPassword(body.reset_password);
          await env.DB.prepare(
            `UPDATE users
             SET role = ?, is_active = ?, password_hash = ?, password_salt = ?,
                 must_change_password = 1, updated_at = datetime('now')
             WHERE id = ?`
          )
            .bind(nextRole, nextActive, hash, salt, targetId)
            .run();
        } else {
          await env.DB.prepare(
            `UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`
          )
            .bind(nextRole, nextActive, targetId)
            .run();
        }

        if (nextActive === 0) {
          await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
        }

        return jsonResponse({ ok: true }, 200, request, env);
      }

      if (path === '/api/logs' && method === 'GET') {
        if (auth.role !== 'ketua') {
          return jsonResponse({ error: 'Hanya Ketua yang dapat melihat log aktivitas.' }, 403, request, env);
        }
        const limit = Math.min(Number(url.searchParams.get('limit')) || 50, 200);
        const logs = await env.DB.prepare(
          `SELECT id, user_id, username, role, aksi, modul, detail, ip_address, created_at
           FROM log_aktivitas ORDER BY id DESC LIMIT ?`
        )
          .bind(limit)
          .all();
        return jsonResponse({ logs: logs.results }, 200, request, env);
      }

      const moduleRes = await handleWorkerModuleRoutes(request, env, auth, path, method, url, {
        jsonResponse,
        cleanOptionalText,
        getClientIp,
        logActivity,
        sha256Hex,
      });
      if (moduleRes) return moduleRes;

      return jsonResponse({ error: 'Endpoint API tidak ditemukan.' }, 404, request, env);
    } catch (err) {
      console.error('Worker internal error:', err);
      return jsonResponse({ error: 'Terjadi kesalahan pada server.' }, 500, request, env);
    }
  },

  async scheduled(_event: unknown, env: Env): Promise<void> {
    try {
      const result = await runWorkerBackup(env, {
        userId: null,
        username: 'cron_24h',
        triggerType: 'cron_24h',
        sha256Hex,
      });
      await logActivity(env, {
        userId: null,
        username: 'cron_24h',
        role: 'system',
        aksi: 'Backup Otomatis 24 Jam',
        modul: 'Backup & Restore',
        detail: `Backup terjadwal ${result.fileName} (${result.storageMode}).`,
        ipAddress: 'cloudflare-cron',
      });
    } catch (err) {
      console.error('Scheduled backup failed:', err);
    }
  },
};
