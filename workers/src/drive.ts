import type { Env } from './types';

export type WorkerUploadFolderKey =
  | 'foto_profil'
  | 'galeri'
  | 'dokumen'
  | 'bukti_kas'
  | 'backup'
  | 'agenda'
  | 'surat'
  | 'logo';

const FOLDER_NAMES: Record<WorkerUploadFolderKey, string> = {
  foto_profil: 'FOTO PROFIL',
  logo: 'FOTO PROFIL',
  galeri: 'GALERI KEGIATAN',
  agenda: 'GALERI KEGIATAN',
  dokumen: 'DOKUMEN ORGANISASI',
  surat: 'DOKUMEN ORGANISASI',
  bukti_kas: 'BUKTI TRANSAKSI',
  backup: 'BACKUP DATABASE',
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_MAP: Record<string, { ext: string; mime: string; kind: 'image' | 'doc' }> = {
  'image/jpeg': { ext: '.jpg', mime: 'image/jpeg', kind: 'image' },
  'image/jpg': { ext: '.jpg', mime: 'image/jpeg', kind: 'image' },
  'image/png': { ext: '.png', mime: 'image/png', kind: 'image' },
  'image/webp': { ext: '.webp', mime: 'image/webp', kind: 'image' },
  'application/pdf': { ext: '.pdf', mime: 'application/pdf', kind: 'doc' },
  'application/msword': { ext: '.doc', mime: 'application/msword', kind: 'doc' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'doc',
  },
  'application/vnd.ms-excel': { ext: '.xls', mime: 'application/vnd.ms-excel', kind: 'doc' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'doc',
  },
};

export function isWorkerDriveConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
      env.GOOGLE_CLIENT_SECRET?.trim() &&
      env.GOOGLE_REFRESH_TOKEN?.trim()
  );
}

function decodeBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function validateMagicBytes(bytes: Uint8Array, ext: string): boolean {
  if (bytes.length < 4) return false;
  if (ext === '.jpg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (ext === '.png')
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (ext === '.webp') {
    return (
      bytes.length >= 12 &&
      String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF' &&
      String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP'
    );
  }
  if (ext === '.pdf') return String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === '%PDF';
  if (ext === '.docx' || ext === '.xlsx')
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (ext === '.doc' || ext === '.xls')
    return bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  return false;
}

export function parseWorkerUpload(params: {
  fileName: unknown;
  mimeType: unknown;
  dataBase64: unknown;
  imageOnly?: boolean;
}) {
  if (typeof params.mimeType !== 'string' || typeof params.dataBase64 !== 'string') {
    throw new Error('Data file tidak valid.');
  }
  const typeInfo = ALLOWED_MIME_MAP[params.mimeType.trim().toLowerCase()];
  if (!typeInfo) {
    throw new Error('Format file tidak diizinkan.');
  }
  if (params.imageOnly && typeInfo.kind !== 'image') {
    throw new Error('Hanya gambar JPG, PNG, atau WEBP yang diizinkan.');
  }
  const cleanB64 = params.dataBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const bytes = decodeBase64ToBytes(cleanB64);
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran file maksimal 5 MB.');
  }
  if (!validateMagicBytes(bytes, typeInfo.ext)) {
    throw new Error('Isi file tidak cocok dengan format MIME.');
  }
  const rawName = typeof params.fileName === 'string' ? params.fileName : `file${typeInfo.ext}`;
  const safeBase = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').slice(0, 80);
  const safeOriginalName = safeBase.toLowerCase().endsWith(typeInfo.ext)
    ? safeBase
    : `${safeBase}${typeInfo.ext}`;
  return { bytes, safeOriginalName, mime: typeInfo.mime };
}

async function getDriveAccessToken(env: Env): Promise<string> {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID || '',
      client_secret: env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: env.GOOGLE_REFRESH_TOKEN || '',
      grant_type: 'refresh_token',
    }).toString(),
  });
  const json = (await resp.json().catch(() => ({}))) as { access_token?: string };
  if (!resp.ok || !json.access_token) {
    throw new Error('Gagal mendapatkan token akses Google Drive.');
  }
  return json.access_token;
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const safeName = name.replace(/'/g, "\\'");
  const qParts = [
    `name = '${safeName}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
  ];
  if (parentId) qParts.push(`'${parentId}' in parents`);

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      qParts.join(' and ')
    )}&fields=files(id)&pageSize=5`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) return data.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const created = (await createRes.json().catch(() => ({}))) as { id?: string };
  if (!createRes.ok || !created.id) {
    throw new Error(`Gagal membuat folder Google Drive ${name}`);
  }
  return created.id;
}

async function ensureSubfolder(
  env: Env,
  accessToken: string,
  folderKey: WorkerUploadFolderKey
): Promise<string> {
  const targetName = FOLDER_NAMES[folderKey];
  const settingRow = await env.DB.prepare(
    "SELECT value FROM pengaturan WHERE key = 'drive_folder_ids'"
  ).first<{ value: string }>();

  let cached: Record<string, string> = {};
  try {
    if (settingRow?.value) cached = JSON.parse(settingRow.value) as Record<string, string>;
  } catch {
    cached = {};
  }
  if (cached[targetName]) return cached[targetName];

  const rootId = cached._root || (await findOrCreateFolder(accessToken, 'GENERASI PUTRA RIMBA'));
  cached._root = rootId;
  const subId = await findOrCreateFolder(accessToken, targetName, rootId);
  cached[targetName] = subId;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pengaturan (key, value, updated_at) VALUES ('drive_folder_ids', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).bind(JSON.stringify(cached)),
    env.DB.prepare(
      `INSERT INTO pengaturan (key, value, updated_at) VALUES ('status_drive', 'TERHUBUNG', datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = 'TERHUBUNG', updated_at = datetime('now')`
    ),
  ]);

  return subId;
}

export async function uploadBytesToDrive(
  env: Env,
  params: { folder: WorkerUploadFolderKey; bytes: Uint8Array<ArrayBuffer>; fileName: string; mimeType: string }
): Promise<{ fileUrl: string; driveFileId: string }> {
  const accessToken = await getDriveAccessToken(env);
  const folderId = await ensureSubfolder(env, accessToken, params.folder);
  const boundary = `gpr_${crypto.randomUUID().replace(/-/g, '')}`;
  const enc = new TextEncoder();
  const metaPart = JSON.stringify({ name: params.fileName, parents: [folderId] });
  const pre = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`
  );
  const post = enc.encode(`\r\n--${boundary}--`);
  const bodyBuf = new Uint8Array(pre.length + params.bytes.length + post.length);
  bodyBuf.set(pre, 0);
  bodyBuf.set(params.bytes, pre.length);
  bodyBuf.set(post, pre.length + params.bytes.length);

  const upRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBuf,
    }
  );
  const upJson = (await upRes.json().catch(() => ({}))) as { id?: string };
  if (!upRes.ok || !upJson.id) {
    throw new Error('Gagal mengunggah file ke Google Drive.');
  }
  return {
    fileUrl: `/api/files/drive/${encodeURIComponent(upJson.id)}?name=${encodeURIComponent(params.fileName)}`,
    driveFileId: upJson.id,
  };
}

export async function deleteDriveFileIfConfigured(env: Env, fileId: string | null | undefined) {
  if (!fileId || !isWorkerDriveConfigured(env)) return;
  try {
    const token = await getDriveAccessToken(env);
    await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Abaikan kegagalan hapus file eksternal
  }
}

export async function fetchDriveFileResponse(
  env: Env,
  fileId: string,
  dispName: string
): Promise<Response> {
  const token = await getDriveAccessToken(env);
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=mimeType`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const meta = (await metaRes.json().catch(() => ({}))) as { mimeType?: string };
  const mediaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!mediaRes.ok) {
    return new Response(JSON.stringify({ error: 'File Drive tidak ditemukan.' }), {
      status: mediaRes.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const contentType = meta.mimeType || mediaRes.headers.get('content-type') || 'application/octet-stream';
  const safeDisp = dispName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const isInline = contentType.startsWith('image/') || contentType === 'application/pdf';
  return new Response(mediaRes.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `${isInline ? 'inline' : 'attachment'}; filename="${safeDisp}"`,
    },
  });
}
