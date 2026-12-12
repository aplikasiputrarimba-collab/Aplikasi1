import { api, resolveApiUrl, type UploadResponse } from './api';

export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type UploadFolder =
  | 'foto_profil'
  | 'galeri'
  | 'dokumen'
  | 'bukti_kas'
  | 'backup'
  | 'agenda'
  | 'surat'
  | 'logo';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DOC_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export function validateClientFile(file: File, imageOnly = false): string | null {
  if (file.size <= 0) {
    return 'File kosong dan tidak dapat diunggah.';
  }
  if (file.size > MAX_FILE_BYTES) {
    return `Ukuran file melebihi batas maksimal 5 MB (${(file.size / 1024 / 1024).toFixed(2)} MB).`;
  }
  const allowed = imageOnly ? IMAGE_MIMES : DOC_MIMES;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const validExt = imageOnly
    ? ['jpg', 'jpeg', 'png', 'webp'].includes(ext)
    : ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx'].includes(ext);

  if (!allowed.has(file.type) && !validExt) {
    return imageOnly
      ? 'Format gambar harus JPG, PNG, atau WEBP.'
      : 'Format file hanya mendukung JPG, PNG, WEBP, PDF, DOC/DOCX, atau XLS/XLSX.';
  }
  return null;
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file dari perangkat.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadFileToServer(
  file: File,
  folder: UploadFolder,
  imageOnly = false
): Promise<UploadResponse> {
  const err = validateClientFile(file, imageOnly);
  if (err) {
    throw new Error(err);
  }
  const dataBase64 = await readFileAsBase64(file);
  return api.uploadFile({
    folder,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    dataBase64,
  });
}

export async function downloadAuthenticatedFile(url: string, fallbackFileName: string): Promise<void> {
  const fullUrl = resolveApiUrl(url);
  const res = await fetch(fullUrl, { credentials: 'include' });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Gagal mengunduh file (status ${res.status}).`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = fallbackFileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
}
