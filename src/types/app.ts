export type UserRole = 'ketua' | 'pengurus' | 'bendahara' | 'anggota';

export type MembershipStatus = 'Aktif' | 'Nonaktif';

export type Gender = 'Laki-laki' | 'Perempuan';

export type NavSection =
  | 'dashboard'
  | 'anggota'
  | 'struktur'
  | 'agenda'
  | 'program_kerja'
  | 'pengumuman'
  | 'kas'
  | 'galeri'
  | 'administrasi'
  | 'dokumen'
  | 'inventaris'
  | 'peminjaman'
  | 'users'
  | 'logs'
  | 'pengaturan'
  | 'backup'
  | 'profil';

export interface OrgPublicInfo {
  nama_organisasi: string;
  tingkat_organisasi: string;
  alamat_organisasi: string;
  kontak_organisasi: string;
  periode_kepengurusan: string;
  logo_url: string;
  akses_kas_anggota: 'semua' | 'ringkasan' | 'tertutup';
}

export interface AnggotaRecord {
  id: number;
  user_id: number | null;
  username: string | null;
  role: UserRole | null;
  nomor_identitas: string | null;
  nama_lengkap: string;
  nama_panggilan: string | null;
  no_hp: string | null;
  alamat_rt: string | null;
  tempat_lahir: string | null;
  tanggal_lahir: string | null;
  jenis_kelamin: Gender | null;
  jabatan: string;
  tahun_bergabung: number | null;
  tanggal_bergabung: string | null;
  status_keanggotaan: MembershipStatus;
  foto_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthUser {
  id: number;
  username: string;
  role: UserRole;
  is_active: boolean;
  must_change_password: boolean;
  anggota: AnggotaRecord | null;
}

export interface ManagedUserAccount {
  id: number;
  username: string;
  role: UserRole;
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
  anggota_id: number | null;
  nama_lengkap: string | null;
  jabatan: string | null;
  status_keanggotaan: MembershipStatus | null;
}

export interface ActivityLogRecord {
  id: number;
  user_id: number | null;
  username: string | null;
  role: string | null;
  aksi: string;
  modul: string;
  detail: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface StrukturRecord {
  id: number;
  anggota_id: number | null;
  nama: string;
  jabatan: string;
  bidang: string | null;
  deskripsi_tugas: string | null;
  periode: string;
  urutan: number;
  foto_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface StrukturRiwayatRecord {
  id: number;
  struktur_id: number | null;
  anggota_id_lama: number | null;
  nama_lama: string | null;
  anggota_id_baru: number | null;
  nama_baru: string | null;
  jabatan: string;
  periode: string;
  alasan_perubahan: string | null;
  diubah_oleh_username: string | null;
  created_at: string;
}

export type AgendaStatus = 'Akan datang' | 'Berlangsung' | 'Selesai' | 'Dibatalkan';

export interface AgendaRecord {
  id: number;
  judul: string;
  deskripsi: string | null;
  tanggal_mulai: string;
  jam_mulai: string | null;
  jam_selesai: string | null;
  lokasi: string | null;
  penanggung_jawab: string | null;
  kategori: string | null;
  foto_url: string | null;
  dokumentasi_url: string | null;
  status: AgendaStatus;
  created_at: string;
  updated_at: string;
}

export type ProkerStatus = 'Direncanakan' | 'Berjalan' | 'Selesai' | 'Ditunda';

export interface ProgramKerjaRecord {
  id: number;
  nama_program: string;
  bidang: string | null;
  deskripsi: string | null;
  target: string | null;
  target_waktu: string | null;
  penanggung_jawab: string | null;
  anggaran_rencana: number;
  progres_persen: number;
  status: ProkerStatus;
  laporan_hasil: string | null;
  dokumentasi_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface PengumumanRecord {
  id: number;
  judul: string;
  isi: string;
  is_penting: boolean;
  status: 'draft' | 'diterbitkan';
  lampiran_nama: string | null;
  lampiran_url: string | null;
  tanggal_publikasi: string;
  penulis_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface KategoriKasRecord {
  id: number;
  nama: string;
  jenis: 'masuk' | 'keluar';
  is_default: boolean;
}

export interface KasRecord {
  id: number;
  nomor_transaksi: string | null;
  jenis: 'masuk' | 'keluar' | 'penyesuaian';
  kategori_id: number | null;
  kategori: string;
  tanggal_transaksi: string;
  nominal: number;
  keterangan: string;
  sumber_atau_tujuan: string | null;
  penanggung_jawab: string | null;
  status: 'sah' | 'dibatalkan';
  referensi_koreksi_id: number | null;
  transaksi_asal_id: number | null;
  bukti_url: string | null;
  created_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface KasLogRecord {
  id: number;
  kas_id: number;
  aksi: string;
  ringkasan_sebelum: string | null;
  ringkasan_sesudah: string | null;
  alasan: string | null;
  diubah_oleh_username: string | null;
  created_at: string;
}

export interface KasLaporanSummary {
  saldoSaatIni: number;
  totalMasuk: number;
  totalKeluar: number;
  perBulan: { bulan: string; masuk: number; keluar: number }[];
  perKategori: { kategori: string; jenis: 'masuk' | 'keluar'; total: number }[];
  aksesTerbuka: boolean;
}

export interface GaleriRecord {
  id: number;
  judul_album: string;
  kategori: string | null;
  deskripsi: string | null;
  tanggal_dokumentasi: string;
  tahun: number;
  media_tipe: 'foto' | 'video';
  media_url: string | null;
  keterangan_foto: string | null;
  created_at: string;
  updated_at: string;
}

export type DokumenKategori =
  | 'AD/ART'
  | 'SK Kepengurusan'
  | 'Peraturan Organisasi'
  | 'Proposal'
  | 'Laporan Kegiatan'
  | 'Lainnya';

export interface DokumenRecord {
  id: number;
  judul: string;
  kategori: DokumenKategori;
  nomor_dokumen: string | null;
  tanggal_dokumen: string | null;
  versi: string;
  deskripsi: string | null;
  visibilitas: 'semua' | 'pengurus' | 'ketua';
  file_name: string | null;
  mime_type: string | null;
  file_size: number | null;
  file_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SuratMasukRecord {
  id: number;
  nomor_surat: string;
  tanggal_surat: string;
  tanggal_diterima: string;
  pengirim: string;
  perihal: string;
  ringkasan: string | null;
  lampiran_nama: string | null;
  lampiran_url: string | null;
  status: 'Diterima' | 'Ditindaklanjuti' | 'Diarsipkan';
  created_at: string;
  updated_at: string;
}

export interface SuratKeluarRecord {
  id: number;
  nomor_surat: string;
  tanggal_surat: string;
  tujuan: string;
  perihal: string;
  ringkasan: string | null;
  penanggung_jawab: string | null;
  lampiran_nama: string | null;
  lampiran_url: string | null;
  status: 'Draft' | 'Terkirim' | 'Diarsipkan';
  created_at: string;
  updated_at: string;
}

export interface InventarisRecord {
  id: number;
  kode_barang: string | null;
  nama_barang: string;
  kategori: string | null;
  jumlah_total: number;
  jumlah_tersedia: number;
  kondisi: 'Baik' | 'Rusak Ringan' | 'Rusak Berat';
  lokasi_simpan: string | null;
  tanggal_pembelian: string | null;
  status_arsip: 'aktif' | 'diarsipkan';
  keterangan: string | null;
  created_at: string;
  updated_at: string;
}

export interface InventarisLogRecord {
  id: number;
  inventaris_id: number;
  aksi: string;
  catatan: string | null;
  diubah_oleh_username: string | null;
  created_at: string;
}

export type PeminjamanStatus =
  | 'Diajukan'
  | 'Disetujui'
  | 'Dipinjam'
  | 'Dikembalikan'
  | 'Ditolak'
  | 'Terlambat';

export interface PeminjamanRecord {
  id: number;
  inventaris_id: number;
  nama_barang: string;
  kode_barang: string | null;
  peminjam_nama: string;
  peminjam_kontak: string | null;
  peminjam_anggota_id: number | null;
  jumlah: number;
  tanggal_pinjam: string;
  tanggal_rencana_kembali: string | null;
  tanggal_kembali: string | null;
  status: PeminjamanStatus;
  kondisi_kembali: string | null;
  catatan: string | null;
  disetujui_oleh_username: string | null;
  waktu_persetujuan: string | null;
  created_at: string;
  updated_at: string;
}

export interface BackupHistoryRecord {
  id: number;
  file_name: string;
  storage_mode: 'google_drive' | 'local_preview' | 'd1_snapshot';
  drive_file_id: string | null;
  file_size: number;
  checksum_sha256: string;
  record_counts_json: string | null;
  trigger_type: 'manual' | 'cron_24h';
  status: 'berhasil' | 'gagal';
  catatan: string | null;
  created_by_username: string | null;
  created_at: string;
}

export interface DashboardSummary {
  stats: {
    totalAnggotaAktif: number;
    totalAnggotaNonaktif: number;
    totalPengurus: number;
    totalAkunAktif: number;
    agendaMendatang: number;
    programKerjaBerjalan: number;
    pengumumanTerbaru: number;
    inventarisTersedia: number;
    peminjamanAktif: number;
    saldoKas: number;
    pemasukanBulanIni: number;
    pengeluaranBulanIni: number;
  };
  upcomingAgendas: AgendaRecord[];
  latestAnnouncements: PengumumanRecord[];
  recentKas: KasRecord[];
  recentMembers: AnggotaRecord[];
  recentLogs: ActivityLogRecord[];
  kasVisibleToUser: boolean;
  backendStatus: {
    environmentMode: 'local_preview' | 'cloudflare_d1';
    databaseConnected: boolean;
    googleDriveConnected: boolean;
    activeStage: string;
  };
}

export interface HealthResponse {
  ok: boolean;
  needsSetup: boolean;
  environmentMode: 'local_preview' | 'cloudflare_d1';
  databaseName: string;
  activeStage: string;
  googleDriveConnected: boolean;
  orgInfo: OrgPublicInfo;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  ketua: 'Ketua',
  pengurus: 'Pengurus',
  bendahara: 'Bendahara',
  anggota: 'Anggota',
};

export const JABATAN_OPTIONS = [
  'Ketua',
  'Wakil Ketua',
  'Sekretaris',
  'Bendahara',
  'Koordinator Bidang Sosial & Lingkungan',
  'Koordinator Bidang Olahraga & Kepemudaan',
  'Koordinator Bidang Humas & Dokumentasi',
  'Koordinator Bidang Perlengkapan',
  'Pengurus',
  'Anggota',
] as const;

export const DOKUMEN_KATEGORI_OPTIONS: DokumenKategori[] = [
  'AD/ART',
  'SK Kepengurusan',
  'Peraturan Organisasi',
  'Proposal',
  'Laporan Kegiatan',
  'Lainnya',
];
