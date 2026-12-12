import type {
  ActivityLogRecord,
  AgendaRecord,
  AnggotaRecord,
  AuthUser,
  BackupHistoryRecord,
  DashboardSummary,
  DokumenRecord,
  GaleriRecord,
  HealthResponse,
  InventarisLogRecord,
  InventarisRecord,
  KasLaporanSummary,
  KasLogRecord,
  KasRecord,
  KategoriKasRecord,
  ManagedUserAccount,
  MembershipStatus,
  OrgPublicInfo,
  PeminjamanRecord,
  PeminjamanStatus,
  PengumumanRecord,
  ProgramKerjaRecord,
  StrukturRecord,
  StrukturRiwayatRecord,
  SuratKeluarRecord,
  SuratMasukRecord,
  UserRole,
} from '../types/app';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

// Token CSRF disimpan hanya di memori JS (tidak pernah di localStorage/sessionStorage)
let inMemoryCsrfToken = '';

export function setCsrfToken(token: string) {
  inMemoryCsrfToken = token;
}

export function resolveApiUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('/api/')) {
    return `${API_BASE}${url}`;
  }
  return url;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (method !== 'GET' && method !== 'HEAD' && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.',
      0
    );
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Permintaan gagal dengan kode status ${res.status}.`;
    throw new ApiError(message, res.status);
  }

  return data as T;
}

export interface UploadResponse {
  file_url: string;
  drive_file_id: string | null;
  file_name: string;
  mime_type: string;
  file_size: number;
  storage_mode: 'google_drive' | 'local_preview';
}

export interface MembersPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export const api = {
  getHealth: () => request<HealthResponse>('/api/health'),

  setupKetua: async (payload: {
    nama_lengkap: string;
    username: string;
    password: string;
    no_hp?: string;
    alamat_rt?: string;
  }) => {
    const data = await request<{ user: AuthUser; csrfToken: string }>('/api/auth/setup-ketua', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setCsrfToken(data.csrfToken);
    return data.user;
  },

  login: async (username: string, password: string) => {
    const data = await request<{ user: AuthUser; csrfToken: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setCsrfToken(data.csrfToken);
    return data.user;
  },

  logout: async () => {
    await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    setCsrfToken('');
  },

  me: async () => {
    const data = await request<{ user: AuthUser; csrfToken: string }>('/api/auth/me');
    setCsrfToken(data.csrfToken);
    return data.user;
  },

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  updateProfile: (payload: {
    nama_panggilan?: string;
    no_hp?: string;
    alamat_rt?: string;
    tempat_lahir?: string;
    tanggal_lahir?: string;
    jenis_kelamin?: string;
    foto_url?: string | null;
    drive_file_id?: string | null;
  }) =>
    request<{ user: AuthUser }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  uploadFile: (payload: {
    folder:
      | 'foto_profil'
      | 'galeri'
      | 'dokumen'
      | 'bukti_kas'
      | 'backup'
      | 'agenda'
      | 'surat'
      | 'logo';
    fileName: string;
    mimeType: string;
    dataBase64: string;
  }) =>
    request<UploadResponse>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Anggota
  getMembers: (params?: {
    q?: string;
    jabatan?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.jabatan && params.jabatan !== 'Semua') sp.set('jabatan', params.jabatan);
    if (params?.status && params.status !== 'Semua') sp.set('status', params.status);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ members: AnggotaRecord[]; pagination: MembersPagination }>(
      `/api/anggota${qs ? `?${qs}` : ''}`
    );
  },

  createMember: (payload: Record<string, unknown>) =>
    request<{ member: AnggotaRecord }>('/api/anggota', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMember: (id: number, payload: Record<string, unknown>) =>
    request<{ member: AnggotaRecord }>(`/api/anggota/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  updateMemberStatus: (id: number, status_keanggotaan: MembershipStatus) =>
    request<{ member: AnggotaRecord }>(`/api/anggota/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status_keanggotaan }),
    }),

  deleteMember: (id: number) =>
    request<{ ok: boolean }>(`/api/anggota/${id}`, {
      method: 'DELETE',
    }),

  // Akun Pengguna & Log
  getUsers: () =>
    request<{
      accounts: ManagedUserAccount[];
      unlinkedMembers: { id: number; nama_lengkap: string; jabatan: string }[];
    }>('/api/users'),

  createUserAccount: (payload: {
    username: string;
    initial_password: string;
    role: UserRole;
    anggota_id?: number | null;
    nama_lengkap?: string;
    jabatan?: string;
  }) =>
    request<{ ok: boolean }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUserAccount: (
    id: number,
    payload: { role?: UserRole; is_active?: boolean; reset_password?: string }
  ) =>
    request<{ ok: boolean }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getLogs: (limit = 50) => request<{ logs: ActivityLogRecord[] }>(`/api/logs?limit=${limit}`),

  // Struktur Organisasi
  getStruktur: () =>
    request<{ positions: StrukturRecord[]; history: StrukturRiwayatRecord[] }>('/api/struktur'),

  createStruktur: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/struktur', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStruktur: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/struktur/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteStruktur: (id: number) =>
    request<{ ok: boolean }>(`/api/struktur/${id}`, {
      method: 'DELETE',
    }),

  // Agenda & Kegiatan
  getAgenda: (params?: { q?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'Semua') sp.set('status', params.status);
    const qs = sp.toString();
    return request<{ items: AgendaRecord[] }>(`/api/agenda${qs ? `?${qs}` : ''}`);
  },

  createAgenda: (payload: Record<string, unknown>) =>
    request<{ item: AgendaRecord }>('/api/agenda', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAgenda: (id: number, payload: Record<string, unknown>) =>
    request<{ item: AgendaRecord }>(`/api/agenda/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAgenda: (id: number) =>
    request<{ ok: boolean }>(`/api/agenda/${id}`, {
      method: 'DELETE',
    }),

  // Program Kerja
  getProgramKerja: (params?: { q?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'Semua') sp.set('status', params.status);
    const qs = sp.toString();
    return request<{ items: ProgramKerjaRecord[] }>(`/api/program-kerja${qs ? `?${qs}` : ''}`);
  },

  createProgramKerja: (payload: Record<string, unknown>) =>
    request<{ item: ProgramKerjaRecord }>('/api/program-kerja', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProgramKerja: (id: number, payload: Record<string, unknown>) =>
    request<{ item: ProgramKerjaRecord }>(`/api/program-kerja/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteProgramKerja: (id: number) =>
    request<{ ok: boolean }>(`/api/program-kerja/${id}`, {
      method: 'DELETE',
    }),

  // Pengumuman
  getPengumuman: (params?: { q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{ items: PengumumanRecord[] }>(`/api/pengumuman${qs ? `?${qs}` : ''}`);
  },

  createPengumuman: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/pengumuman', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePengumuman: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/pengumuman/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deletePengumuman: (id: number) =>
    request<{ ok: boolean }>(`/api/pengumuman/${id}`, {
      method: 'DELETE',
    }),

  // Kas Organisasi & Laporan Keuangan
  getKasKategori: () => request<{ categories: KategoriKasRecord[] }>('/api/kas/kategori'),

  createKasKategori: (payload: { nama: string; jenis: 'masuk' | 'keluar' }) =>
    request<{ id: number }>('/api/kas/kategori', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getKas: (params?: {
    jenis?: string;
    kategori?: string;
    start?: string;
    end?: string;
    q?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.jenis && params.jenis !== 'Semua') sp.set('jenis', params.jenis);
    if (params?.kategori && params.kategori !== 'Semua') sp.set('kategori', params.kategori);
    if (params?.start) sp.set('start', params.start);
    if (params?.end) sp.set('end', params.end);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{
      items: KasRecord[];
      summary: {
        totalMasuk: number;
        totalKeluar: number;
        bulanMasuk: number;
        bulanKeluar: number;
        saldo: number;
      };
      aksesMode: 'semua' | 'ringkasan';
    }>(`/api/kas${qs ? `?${qs}` : ''}`);
  },

  createKas: (payload: Record<string, unknown>) =>
    request<{ item: KasRecord; summary: Record<string, number>; deduplicated?: boolean }>('/api/kas', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateKas: (id: number, payload: Record<string, unknown>) =>
    request<{ item: KasRecord; summary: Record<string, number> }>(`/api/kas/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  reverseKas: (id: number, alasan: string) =>
    request<{ ok: boolean; summary: Record<string, number> }>(`/api/kas/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ alasan }),
    }),

  getKasLogs: (id: number) => request<{ logs: KasLogRecord[] }>(`/api/kas/${id}/logs`),

  getKasLaporan: (tahun?: string) => {
    const qs = tahun ? `?tahun=${encodeURIComponent(tahun)}` : '';
    return request<KasLaporanSummary>(`/api/kas/laporan${qs}`);
  },

  // Galeri Kegiatan
  getGaleri: (params?: { tahun?: number | null; kategori?: string }) => {
    const sp = new URLSearchParams();
    if (params?.tahun) sp.set('tahun', String(params.tahun));
    if (params?.kategori && params.kategori !== 'Semua') sp.set('kategori', params.kategori);
    const qs = sp.toString();
    return request<{ items: GaleriRecord[] }>(`/api/galeri${qs ? `?${qs}` : ''}`);
  },

  createGaleri: (payload: Record<string, unknown>) =>
    request<{ item: GaleriRecord }>('/api/galeri', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateGaleri: (id: number, payload: Record<string, unknown>) =>
    request<{ item: GaleriRecord }>(`/api/galeri/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteGaleri: (id: number) =>
    request<{ ok: boolean }>(`/api/galeri/${id}`, {
      method: 'DELETE',
    }),

  // Administrasi Surat Masuk & Keluar
  getSuratMasuk: (q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request<{ items: SuratMasukRecord[] }>(`/api/surat-masuk${qs}`);
  },

  createSuratMasuk: (payload: Record<string, unknown>) =>
    request<{ item: SuratMasukRecord }>('/api/surat-masuk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSuratMasuk: (id: number, payload: Record<string, unknown>) =>
    request<{ item: SuratMasukRecord }>(`/api/surat-masuk/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSuratMasuk: (id: number) =>
    request<{ ok: boolean }>(`/api/surat-masuk/${id}`, {
      method: 'DELETE',
    }),

  getSuratKeluar: (q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request<{ items: SuratKeluarRecord[] }>(`/api/surat-keluar${qs}`);
  },

  createSuratKeluar: (payload: Record<string, unknown>) =>
    request<{ item: SuratKeluarRecord }>('/api/surat-keluar', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSuratKeluar: (id: number, payload: Record<string, unknown>) =>
    request<{ item: SuratKeluarRecord }>(`/api/surat-keluar/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSuratKeluar: (id: number) =>
    request<{ ok: boolean }>(`/api/surat-keluar/${id}`, {
      method: 'DELETE',
    }),

  // Dokumen Organisasi
  getDokumen: (params?: { kategori?: string; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.kategori && params.kategori !== 'Semua') sp.set('kategori', params.kategori);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{ items: DokumenRecord[] }>(`/api/dokumen${qs ? `?${qs}` : ''}`);
  },

  createDokumen: (payload: Record<string, unknown>) =>
    request<{ item: DokumenRecord }>('/api/dokumen', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDokumen: (id: number, payload: Record<string, unknown>) =>
    request<{ item: DokumenRecord }>(`/api/dokumen/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteDokumen: (id: number) =>
    request<{ ok: boolean }>(`/api/dokumen/${id}`, {
      method: 'DELETE',
    }),

  // Inventaris & Peminjaman
  getInventaris: (params?: { archived?: boolean; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.archived) sp.set('archived', '1');
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{ items: InventarisRecord[] }>(`/api/inventaris${qs ? `?${qs}` : ''}`);
  },

  getInventarisLogs: (id: number) =>
    request<{ logs: InventarisLogRecord[] }>(`/api/inventaris/${id}/logs`),

  createInventaris: (payload: Record<string, unknown>) =>
    request<{ item: InventarisRecord }>('/api/inventaris', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateInventaris: (id: number, payload: Record<string, unknown>) =>
    request<{ item: InventarisRecord }>(`/api/inventaris/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteInventaris: (id: number) =>
    request<{ ok: boolean; archived?: boolean }>(`/api/inventaris/${id}`, {
      method: 'DELETE',
    }),

  getPeminjaman: (status?: string) => {
    const qs = status && status !== 'Semua' ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ items: PeminjamanRecord[] }>(`/api/peminjaman${qs}`);
  },

  createPeminjaman: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/peminjaman', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePeminjamanStatus: (
    id: number,
    payload: {
      status: Exclude<PeminjamanStatus, 'Diajukan'>;
      tanggal_kembali?: string;
      kondisi_kembali?: string;
    }
  ) =>
    request<{ ok: boolean }>(`/api/peminjaman/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Pengaturan
  getPengaturan: () =>
    request<{
      orgInfo: OrgPublicInfo;
      googleDriveConfigured: boolean;
      driveStatus: 'TERHUBUNG' | 'BELUM_TERHUBUNG';
      lastBackup: string | null;
    }>('/api/pengaturan'),

  updatePengaturan: (payload: Record<string, unknown>) =>
    request<{ orgInfo: OrgPublicInfo }>('/api/pengaturan', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Backup & Restore
  getBackupHistory: () =>
    request<{
      history: BackupHistoryRecord[];
      googleDriveConfigured: boolean;
      cronConfigured: boolean;
      maxRetention: number;
    }>('/api/backup'),

  createBackup: () =>
    request<{
      id: number;
      fileName: string;
      storageMode: 'google_drive' | 'local_preview';
      catatan: string;
    }>('/api/backup', {
      method: 'POST',
    }),

  restoreBackupById: (id: number, confirmation: string) =>
    request<{ ok: boolean; message: string }>(`/api/backup/${id}/restore`, {
      method: 'POST',
      body: JSON.stringify({ confirmation }),
    }),

  restoreBackupFromJson: (snapshotJson: string, confirmation: string) =>
    request<{ ok: boolean; message: string }>('/api/backup/restore-upload', {
      method: 'POST',
      body: JSON.stringify({ snapshotJson, confirmation }),
    }),
};
