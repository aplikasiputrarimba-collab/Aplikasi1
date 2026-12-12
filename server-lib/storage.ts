import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export type UploadFolderKey =
  | 'foto_profil'
  | 'galeri'
  | 'dokumen'
  | 'bukti_kas'
  | 'backup'
  | 'agenda'
  | 'surat'
  | 'logo';

const FOLDER_NAMES: Record<UploadFolderKey, string> = {
  foto_profil: 'FOTO PROFIL',
  logo: 'FOTO PROFIL',
  galeri: 'GALERI KEGIATAN',
  agenda: 'GALERI KEGIATAN',
  dokumen: 'DOKUMEN ORGANISASI',
  surat: 'DOKUMEN ORGANISASI',
  bukti_kas: 'BUKTI TRANSAKSI',
  backup: 'BACKUP DATABASE',
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

interface AllowedTypeInfo {
  ext: string;
  mime: string;
  kind: 'image' | 'doc';
}

const ALLOWED_MIME_MAP: Record<string, AllowedTypeInfo> = {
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

export const UPLOAD_ROOT = path.resolve(process.cwd(), '.data', 'uploads');
export const BACKUP_ROOT = path.resolve(process.cwd(), '.data', 'backups');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
fs.mkdirSync(BACKUP_ROOT, { recursive: true });

export function isGoogleDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_REFRESH_TOKEN?.trim()
  );
}

function validateMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 4) return false;
  if (ext === '.jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === '.png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === '.webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (ext === '.pdf') {
    return buf.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (ext === '.docx' || ext === '.xlsx') {
    return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  }
  if (ext === '.doc' || ext === '.xls') {
    return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
  }
  return false;
}

export function parseValidatedUpload(params: {
  fileName: unknown;
  mimeType: unknown;
  dataBase64: unknown;
  imageOnly?: boolean;
}): {
  buffer: Buffer;
  safeOriginalName: string;
  ext: string;
  mime: string;
} {
  if (typeof params.mimeType !== 'string' || typeof params.dataBase64 !== 'string') {
    throw new Error('Data file tidak valid.');
  }

  const normalizedMime = params.mimeType.trim().toLowerCase();
  const typeInfo = ALLOWED_MIME_MAP[normalizedMime];
  if (!typeInfo) {
    throw new Error('Format file tidak diizinkan. Gunakan JPG, PNG, WEBP, PDF, DOC/DOCX, atau XLS/XLSX.');
  }
  if (params.imageOnly && typeInfo.kind !== 'image') {
    throw new Error('Hanya file gambar (JPG, PNG, atau WEBP) yang diperbolehkan.');
  }

  const base64Clean = params.dataBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64Clean || base64Clean.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 64) {
    throw new Error('Ukuran file melebihi batas maksimal 5 MB.');
  }

  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran file tidak valid atau melebihi 5 MB.');
  }

  if (!validateMagicBytes(buffer, typeInfo.ext)) {
    throw new Error('Isi file tidak sesuai dengan format yang dipilih.');
  }

  const rawName = typeof params.fileName === 'string' ? params.fileName : `file${typeInfo.ext}`;
  const safeBase = rawName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.+/g, '.')
    .slice(0, 80);
  const safeOriginalName = safeBase.toLowerCase().endsWith(typeInfo.ext)
    ? safeBase
    : `${safeBase}${typeInfo.ext}`;

  return {
    buffer,
    safeOriginalName,
    ext: typeInfo.ext,
    mime: typeInfo.mime,
  };
}

async function getDriveAccessToken(): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim() || '';
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Kredensial Google Drive OAuth belum dikonfigurasi di server.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
  };
  if (!resp.ok || !json.access_token) {
    throw new Error(json.error_description || 'Gagal memperbarui token akses Google Drive.');
  }
  return json.access_token;
}

async function findOrCreateDriveFolder(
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
  if (parentId) {
    qParts.push(`'${parentId}' in parents`);
  }
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    qParts.join(' and ')
  )}&fields=files(id,name)&pageSize=5`;

  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) {
      return data.files[0].id;
    }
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
    throw new Error(`Gagal membuat folder Google Drive "${name}".`);
  }
  return created.id;
}

async function ensureDriveSubfolderId(
  db: DatabaseSync,
  accessToken: string,
  folderKey: UploadFolderKey
): Promise<string> {
  const targetFolderName = FOLDER_NAMES[folderKey];
  const settingRow = db
    .prepare("SELECT value FROM pengaturan WHERE key = 'drive_folder_ids'")
    .get() as { value: string } | undefined;

  let cached: Record<string, string> = {};
  try {
    if (settingRow?.value) cached = JSON.parse(settingRow.value) as Record<string, string>;
  } catch {
    cached = {};
  }

  if (cached[targetFolderName]) {
    return cached[targetFolderName];
  }

  const rootId = cached._root || (await findOrCreateDriveFolder(accessToken, 'GENERASI PUTRA RIMBA'));
  cached._root = rootId;
  const subId = await findOrCreateDriveFolder(accessToken, targetFolderName, rootId);
  cached[targetFolderName] = subId;

  db.prepare(
    `INSERT INTO pengaturan (key, value, updated_at) VALUES ('drive_folder_ids', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(JSON.stringify(cached));

  db.prepare(
    `INSERT INTO pengaturan (key, value, updated_at) VALUES ('status_drive', 'TERHUBUNG', datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = 'TERHUBUNG', updated_at = datetime('now')`
  ).run();

  return subId;
}

export async function uploadToStorage(params: {
  db: DatabaseSync;
  folder: UploadFolderKey;
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<{
  fileUrl: string;
  driveFileId: string | null;
  storageMode: 'google_drive' | 'local_preview';
  fileSize: number;
}> {
  if (isGoogleDriveConfigured()) {
    const accessToken = await getDriveAccessToken();
    const folderId = await ensureDriveSubfolderId(params.db, accessToken, params.folder);

    const boundary = `gpr_${crypto.randomUUID().replace(/-/g, '')}`;
    const metadataPart = JSON.stringify({
      name: params.fileName,
      parents: [folderId],
    });

    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const multipartBody = Buffer.concat([prefix, params.buffer, suffix]);

    const uploadRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );

    const uploaded = (await uploadRes.json().catch(() => ({}))) as { id?: string };
    if (!uploadRes.ok || !uploaded.id) {
      throw new Error('Gagal mengunggah file ke Google Drive.');
    }

    return {
      fileUrl: `/api/files/drive/${encodeURIComponent(uploaded.id)}?name=${encodeURIComponent(
        params.fileName
      )}`,
      driveFileId: uploaded.id,
      storageMode: 'google_drive',
      fileSize: params.buffer.length,
    };
  }

  // Penyimpanan lokal aman saat Google Drive belum dikonfigurasi (Mode Pratinjau)
  const ext = path.extname(params.fileName) || '.bin';
  const storedName = `${crypto.randomUUID()}${ext}`;
  const folderDir = path.resolve(UPLOAD_ROOT, params.folder);
  fs.mkdirSync(folderDir, { recursive: true });
  const targetPath = path.resolve(folderDir, storedName);
  if (!targetPath.startsWith(folderDir + path.sep)) {
    throw new Error('Lokasi penyimpanan file tidak valid.');
  }
  fs.writeFileSync(targetPath, params.buffer);

  return {
    fileUrl: `/api/files/local/${params.folder}/${storedName}?name=${encodeURIComponent(
      params.fileName
    )}`,
    driveFileId: null,
    storageMode: 'local_preview',
    fileSize: params.buffer.length,
  };
}

export async function deleteFromStorage(
  fileUrl: string | null | undefined,
  driveFileId: string | null | undefined
): Promise<void> {
  if (driveFileId && isGoogleDriveConfigured()) {
    try {
      const accessToken = await getDriveAccessToken();
      await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      // Abaikan kegagalan hapus file eksternal agar penghapusan record tidak macet
    }
  }

  if (fileUrl && fileUrl.startsWith('/api/files/local/')) {
    try {
      const cleanPath = fileUrl.split('?')[0].replace('/api/files/local/', '');
      const parts = cleanPath.split('/');
      if (parts.length === 2) {
        const [folder, fname] = parts;
        const folderDir = path.resolve(UPLOAD_ROOT, folder);
        const target = path.resolve(folderDir, fname);
        if (target.startsWith(folderDir + path.sep) && fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
      }
    } catch {
      // Abaikan jika file sudah tidak ada
    }
  }
}

export async function streamDriveFile(fileId: string): Promise<{
  status: number;
  contentType: string;
  body: Buffer;
}> {
  const accessToken = await getDriveAccessToken();
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=mimeType,name`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const meta = (await metaRes.json().catch(() => ({}))) as { mimeType?: string };
  const mediaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!mediaRes.ok) {
    return { status: mediaRes.status, contentType: 'application/json', body: Buffer.from('{}') };
  }
  const arr = await mediaRes.arrayBuffer();
  return {
    status: 200,
    contentType: meta.mimeType || mediaRes.headers.get('content-type') || 'application/octet-stream',
    body: Buffer.from(arr),
  };
}
