import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError, resolveApiUrl, type MembersPagination } from '../lib/api';
import { downloadAuthenticatedFile, uploadFileToServer } from '../lib/upload';
import {
  JABATAN_OPTIONS,
  ROLE_LABELS,
  type AnggotaRecord,
  type AuthUser,
  type Gender,
  type MembershipStatus,
} from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface MembersViewProps {
  currentUser: AuthUser;
}

type SortOption = 'nama_asc' | 'nama_desc' | 'tahun_desc' | 'jabatan_asc';

interface MemberFormState {
  nama_lengkap: string;
  nama_panggilan: string;
  no_hp: string;
  alamat_rt: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  jenis_kelamin: '' | Gender;
  jabatan: string;
  tahun_bergabung: string;
  tanggal_bergabung: string;
  status_keanggotaan: MembershipStatus;
  foto_url: string;
  drive_file_id: string;
}

const EMPTY_FORM: MemberFormState = {
  nama_lengkap: '',
  nama_panggilan: '',
  no_hp: '',
  alamat_rt: '',
  tempat_lahir: '',
  tanggal_lahir: '',
  jenis_kelamin: '',
  jabatan: 'Anggota',
  tahun_bergabung: String(new Date().getFullYear()),
  tanggal_bergabung: new Date().toISOString().slice(0, 10),
  status_keanggotaan: 'Aktif',
  foto_url: '',
  drive_file_id: '',
};

export function MembersView({ currentUser }: MembersViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';
  const isKetua = currentUser.role === 'ketua';

  const [members, setMembers] = useState<AnggotaRecord[]>([]);
  const [pagination, setPagination] = useState<MembersPagination>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [jabatanFilter, setJabatanFilter] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | MembershipStatus>('Semua');
  const [sortBy, setSortBy] = useState<SortOption>('nama_asc');

  const [selectedMember, setSelectedMember] = useState<AnggotaRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<AnggotaRecord | null>(null);
  const [form, setForm] = useState<MemberFormState>(EMPTY_FORM);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  const [confirmTarget, setConfirmTarget] = useState<AnggotaRecord | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AnggotaRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadMembers(targetPage = page) {
    setLoading(true);
    setError('');
    try {
      const data = await api.getMembers({
        q: searchQuery.trim() || undefined,
        jabatan: jabatanFilter,
        status: statusFilter,
        page: targetPage,
        limit: 25,
      });
      setMembers(data.members);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data anggota.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPage(1);
  }, [searchQuery, jabatanFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadMembers(page);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, jabatanFilter, statusFilter, page]);

  const sortedMembers = useMemo(() => {
    const list = [...members];
    list.sort((a, b) => {
      if (sortBy === 'nama_desc') return b.nama_lengkap.localeCompare(a.nama_lengkap, 'id');
      if (sortBy === 'tahun_desc') return (b.tahun_bergabung || 0) - (a.tahun_bergabung || 0);
      if (sortBy === 'jabatan_asc') return a.jabatan.localeCompare(b.jabatan, 'id');
      return a.nama_lengkap.localeCompare(b.nama_lengkap, 'id');
    });
    return list;
  }, [members, sortBy]);

  const jabatanFilterOptions = useMemo(() => {
    const seen = new Set<string>(JABATAN_OPTIONS);
    const custom: string[] = [];
    if (jabatanFilter && jabatanFilter !== 'Semua' && !seen.has(jabatanFilter)) {
      seen.add(jabatanFilter);
      custom.push(jabatanFilter);
    }
    for (const member of members) {
      const jab = member.jabatan?.trim();
      if (jab && !seen.has(jab)) {
        seen.add(jab);
        custom.push(jab);
      }
    }
    return [...JABATAN_OPTIONS, ...custom.sort((a, b) => a.localeCompare(b, 'id'))];
  }, [members, jabatanFilter]);

  function openAddModal() {
    setEditingMember(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(member: AnggotaRecord) {
    setEditingMember(member);
    setForm({
      nama_lengkap: member.nama_lengkap,
      nama_panggilan: member.nama_panggilan || '',
      no_hp: member.no_hp || '',
      alamat_rt: member.alamat_rt || '',
      tempat_lahir: member.tempat_lahir || '',
      tanggal_lahir: member.tanggal_lahir || '',
      jenis_kelamin: member.jenis_kelamin || '',
      jabatan: member.jabatan || 'Anggota',
      tahun_bergabung: member.tahun_bergabung ? String(member.tahun_bergabung) : '',
      tanggal_bergabung: member.tanggal_bergabung || '',
      status_keanggotaan: member.status_keanggotaan,
      foto_url: member.foto_url || '',
      drive_file_id: '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadFileToServer(file, 'foto_profil', true);
      setForm((prev) => ({
        ...prev,
        foto_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengunggah foto profil.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleExportCsv() {
    setExporting(true);
    setError('');
    try {
      await downloadAuthenticatedFile(
        '/api/anggota/export',
        'data-anggota-generasi-putra-rimba.csv'
      );
      setActionNotice('Data anggota berhasil diekspor ke file CSV.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor data anggota.');
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveMember(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setActionNotice('');

    if (form.nama_lengkap.trim().length < 2) {
      setFormError('Nama lengkap wajib diisi (minimal 2 karakter).');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        nama_lengkap: form.nama_lengkap.trim(),
        nama_panggilan: form.nama_panggilan.trim() || null,
        no_hp: form.no_hp.trim() || null,
        alamat_rt: form.alamat_rt.trim() || null,
        tempat_lahir: form.tempat_lahir.trim() || null,
        tanggal_lahir: form.tanggal_lahir.trim() || null,
        jenis_kelamin: form.jenis_kelamin || null,
        jabatan: form.jabatan.trim() || 'Anggota',
        tahun_bergabung: form.tahun_bergabung ? Number(form.tahun_bergabung) : null,
        tanggal_bergabung: form.tanggal_bergabung || null,
        status_keanggotaan: form.status_keanggotaan,
      };
      if (form.foto_url) payload.foto_url = form.foto_url;
      if (form.drive_file_id) payload.drive_file_id = form.drive_file_id;

      if (editingMember) {
        await api.updateMember(editingMember.id, payload);
        setActionNotice(`Data anggota "${form.nama_lengkap.trim()}" berhasil diperbarui.`);
      } else {
        await api.createMember(payload);
        setActionNotice(`Anggota baru "${form.nama_lengkap.trim()}" berhasil ditambahkan.`);
      }

      setModalOpen(false);
      await loadMembers(page);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan data anggota.');
    } finally {
      setSaving(false);
    }
  }

  async function executeToggleStatus() {
    if (!confirmTarget) return;
    const member = confirmTarget;
    const nextStatus: MembershipStatus =
      member.status_keanggotaan === 'Aktif' ? 'Nonaktif' : 'Aktif';

    setTogglingStatus(true);
    setActionNotice('');
    setError('');
    try {
      await api.updateMemberStatus(member.id, nextStatus);
      setActionNotice(`Status keanggotaan "${member.nama_lengkap}" diubah menjadi ${nextStatus}.`);
      if (selectedMember?.id === member.id) {
        setSelectedMember({ ...member, status_keanggotaan: nextStatus });
      }
      setConfirmTarget(null);
      await loadMembers(page);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status anggota.');
      setConfirmTarget(null);
    } finally {
      setTogglingStatus(false);
    }
  }

  async function executeDeleteMember() {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionNotice('');
    setError('');
    try {
      await api.deleteMember(deleteTarget.id);
      setActionNotice(`Data anggota "${deleteTarget.nama_lengkap}" berhasil dihapus.`);
      if (selectedMember?.id === deleteTarget.id) setSelectedMember(null);
      setDeleteTarget(null);
      await loadMembers(page);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus data anggota.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  function renderAvatar(member: AnggotaRecord, sizeClass = 'w-8 h-8 rounded-lg text-[11px]') {
    if (member.foto_url) {
      return (
        <img
          src={resolveApiUrl(member.foto_url)}
          alt={member.nama_lengkap}
          referrerPolicy="no-referrer"
          className={`${sizeClass} object-cover border border-slate-200 icon-3d shrink-0`}
        />
      );
    }
    return (
      <div
        className={`${sizeClass} bg-gradient-to-br from-[#173864] to-[#0B1F3A] text-[#DFB55B] font-display font-bold flex items-center justify-center icon-3d shrink-0`}
      >
        {getInitials(member.nama_lengkap)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Data Anggota
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Direktori keanggotaan Karang Taruna GENERASI PUTRA RIMBA ({pagination.total} tercatat)
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exporting}
              className="min-h-[40px] px-3.5 py-2 rounded-xl btn-3d-secondary text-[#0B1F3A] font-semibold text-xs sm:text-[13px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#9E7621]" />
              <span>{exporting ? 'Mengunduh...' : 'Ekspor CSV'}</span>
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Anggota</span>
            </button>
          </div>
        )}
      </div>

      {actionNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-3 shadow-sm">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice('')}
            aria-label="Tutup pemberitahuan"
            className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 shadow-sm">
          {error}
        </div>
      )}

      {/* Bilah Pencarian & Filter Ringkas */}
      <div className="rounded-2xl card-3d p-3.5 space-y-2.5 xl:space-y-0 xl:flex xl:items-center xl:justify-between xl:gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, ID anggota, username, alamat/RT, No. HP..."
            className="w-full min-h-[40px] rounded-xl input-3d pl-9 pr-3.5 py-1.5 text-sm text-[#0B1F3A] placeholder:text-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl">
            {(['Semua', 'Aktif', 'Nonaktif'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                    : 'text-slate-600 hover:text-[#0B1F3A]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter jabatan"
            value={jabatanFilter}
            onChange={(e) => setJabatanFilter(e.target.value)}
            className="min-h-[38px] rounded-xl input-3d px-2.5 py-1.5 text-xs sm:text-sm text-[#0B1F3A]"
          >
            <option value="Semua">Semua Jabatan</option>
            {jabatanFilterOptions.map((jab) => (
              <option key={jab} value={jab}>
                {jab}
              </option>
            ))}
          </select>

          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
            <select
              aria-label="Urutkan anggota"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="min-h-[38px] rounded-xl input-3d pl-8 pr-2.5 py-1.5 text-xs sm:text-sm text-[#0B1F3A]"
            >
              <option value="nama_asc">Nama A–Z</option>
              <option value="nama_desc">Nama Z–A</option>
              <option value="tahun_desc">Terbaru</option>
              <option value="jabatan_asc">Jabatan</option>
            </select>
          </div>
        </div>
      </div>

      {/* Daftar Anggota */}
      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : sortedMembers.length === 0 ? (
          <div className="p-8 text-center">
            <div className="w-10 h-10 rounded-xl bg-[#F4F6F9] text-slate-500 icon-3d flex items-center justify-center mx-auto">
              <Users className="w-5 h-5" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-[#0B1F3A]">
              Tidak ada anggota yang sesuai
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Ubah kata kunci pencarian atau tambahkan anggota baru.
            </p>
            {canManage && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-3 min-h-[38px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
              >
                Tambah Anggota Pertama
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Tabel Desktop Padat & Rapi */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F6F9] text-xs font-semibold text-[#0B1F3A]">
                    <th className="py-3 px-4">Nama Anggota</th>
                    <th className="py-3 px-3">Jabatan</th>
                    <th className="py-3 px-3">Kontak &amp; Alamat</th>
                    <th className="py-3 px-3">Gabung</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {sortedMembers.map((member) => (
                    <tr key={member.id} className="hover:bg-[#F4F6F9]/60 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {renderAvatar(member)}
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedMember(member)}
                              className="font-semibold text-[#0B1F3A] hover:text-[#9E7621] text-left cursor-pointer"
                            >
                              {member.nama_lengkap}
                            </button>
                            <p className="text-[11px] text-slate-500">
                              <span className="font-mono">{member.nomor_identitas || '—'}</span>
                              {member.username ? ` · @${member.username}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <p className="font-medium text-[#0B1F3A]">{member.jabatan}</p>
                        {member.role && (
                          <p className="text-[11px] text-slate-500">{ROLE_LABELS[member.role]}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <p className="font-mono tabular-nums text-xs text-[#0B1F3A]">
                          {member.no_hp || '—'}
                        </p>
                        <p className="text-[11px] text-slate-500">{member.alamat_rt || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-slate-600">
                        {member.tahun_bergabung || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            member.status_keanggotaan === 'Aktif'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {member.status_keanggotaan}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedMember(member)}
                            className="px-2 py-1 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Detail
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(member)}
                                className="px-2 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {member.user_id !== currentUser.id && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmTarget(member)}
                                  className={`px-2 py-1 rounded-lg text-xs font-medium cursor-pointer inline-flex items-center gap-1 ${
                                    member.status_keanggotaan === 'Aktif'
                                      ? 'text-amber-800 hover:bg-amber-50'
                                      : 'text-emerald-800 hover:bg-emerald-50'
                                  }`}
                                >
                                  {member.status_keanggotaan === 'Aktif' ? (
                                    <>
                                      <UserMinus className="w-3 h-3" />
                                      <span>Nonaktifkan</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3 h-3" />
                                      <span>Aktifkan</span>
                                    </>
                                  )}
                                </button>
                              )}
                              {isKetua && !member.user_id && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(member)}
                                  aria-label={`Hapus ${member.nama_lengkap}`}
                                  className="px-2 py-1 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Daftar Kartu Mobile Ringkas */}
            <div className="md:hidden divide-y divide-slate-100">
              {sortedMembers.map((member) => (
                <div key={member.id} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedMember(member)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      {renderAvatar(member, 'w-9 h-9 rounded-xl text-xs')}
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-[#0B1F3A] truncate">
                          {member.nama_lengkap}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {member.jabatan}
                          {member.alamat_rt ? ` · ${member.alamat_rt}` : ''}
                        </p>
                      </div>
                    </button>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                        member.status_keanggotaan === 'Aktif'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {member.status_keanggotaan}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-mono tabular-nums text-[11px] inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-400" />
                      {member.no_hp || '—'}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedMember(member)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg btn-3d-secondary text-xs font-medium text-[#0B1F3A] cursor-pointer"
                      >
                        Detail
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEditModal(member)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg btn-3d-navy text-white text-xs font-medium cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {pagination.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="tabular-nums">
                  Halaman {pagination.page} dari {pagination.totalPages} ({pagination.total} anggota)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="min-h-[34px] px-2.5 rounded-lg btn-3d-secondary disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Sebelumnya</span>
                  </button>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages}
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    className="min-h-[34px] px-2.5 rounded-lg btn-3d-secondary disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal Detail Anggota */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Detail Anggota"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">Profil Anggota</h2>
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                aria-label="Tutup detail"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-center gap-3.5">
                {renderAvatar(selectedMember, 'w-12 h-12 rounded-xl text-base')}
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                    {selectedMember.nama_lengkap}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {selectedMember.jabatan} · {selectedMember.status_keanggotaan}
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 text-[13px]">
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Nomor Identitas</dt>
                  <dd className="font-mono tabular-nums text-[#0B1F3A]">
                    {selectedMember.nomor_identitas || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Nama Panggilan</dt>
                  <dd className="font-medium text-[#0B1F3A]">
                    {selectedMember.nama_panggilan || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Username Akun</dt>
                  <dd className="font-mono text-[#0B1F3A]">
                    {selectedMember.username ? `@${selectedMember.username}` : 'Belum ada akun'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">No. HP / WhatsApp</dt>
                  <dd className="font-mono tabular-nums text-[#0B1F3A]">
                    {selectedMember.no_hp || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Alamat / RT</dt>
                  <dd className="font-medium text-[#0B1F3A] text-right">
                    {selectedMember.alamat_rt || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Tempat, Tanggal Lahir</dt>
                  <dd className="font-medium text-[#0B1F3A] text-right">
                    {[selectedMember.tempat_lahir, selectedMember.tanggal_lahir]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Jenis Kelamin</dt>
                  <dd className="font-medium text-[#0B1F3A]">
                    {selectedMember.jenis_kelamin || '—'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-500">Tanggal Bergabung</dt>
                  <dd className="font-mono tabular-nums text-[#0B1F3A]">
                    {selectedMember.tanggal_bergabung || selectedMember.tahun_bergabung || '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2.5 bg-[#F4F6F9]">
              {isKetua && !selectedMember.user_id && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedMember)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl btn-3d-secondary text-xs sm:text-sm font-medium text-red-700 cursor-pointer mr-auto"
                >
                  Hapus
                </button>
              )}
              {canManage && selectedMember.user_id !== currentUser.id && (
                <button
                  type="button"
                  onClick={() => setConfirmTarget(selectedMember)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl btn-3d-secondary text-xs sm:text-sm font-medium text-[#0B1F3A] cursor-pointer"
                >
                  {selectedMember.status_keanggotaan === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    const m = selectedMember;
                    setSelectedMember(null);
                    openEditModal(m);
                  }}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl btn-3d-navy text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  Edit Anggota
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Anggota */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingMember ? 'Edit Anggota' : 'Tambah Anggota'}
        >
          <div className="w-full sm:max-w-xl modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editingMember ? 'Edit Data Anggota' : 'Tambah Anggota Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup form"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="overflow-y-auto p-5 space-y-3.5">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex items-center gap-3 p-3 rounded-xl track-3d">
                {form.foto_url ? (
                  <img
                    src={resolveApiUrl(form.foto_url)}
                    alt="Preview foto profil"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-300 icon-3d"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#173864] to-[#0B1F3A] text-[#DFB55B] icon-3d flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#0B1F3A]">Foto Profil Anggota (Opsional)</p>
                  <p className="text-[11px] text-slate-500">JPG, PNG, WEBP maksimal 5 MB</p>
                </div>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Mengunggah...' : 'Pilih Foto'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handlePhotoUpload(e)}
                    disabled={uploadingPhoto}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.nama_lengkap}
                    onChange={(e) => setForm({ ...form, nama_lengkap: e.target.value })}
                    placeholder="Nama lengkap sesuai identitas"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nama Panggilan
                  </label>
                  <input
                    type="text"
                    value={form.nama_panggilan}
                    onChange={(e) => setForm({ ...form, nama_panggilan: e.target.value })}
                    placeholder="Nama sapaan"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    No. HP / WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={form.no_hp}
                    onChange={(e) => setForm({ ...form, no_hp: e.target.value })}
                    placeholder="08xxxxxxxxxx"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Alamat / RT
                  </label>
                  <input
                    type="text"
                    value={form.alamat_rt}
                    onChange={(e) => setForm({ ...form, alamat_rt: e.target.value })}
                    placeholder="Contoh: Dusun Rimba RT 02 / RW 01"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tempat Lahir
                  </label>
                  <input
                    type="text"
                    value={form.tempat_lahir}
                    onChange={(e) => setForm({ ...form, tempat_lahir: e.target.value })}
                    placeholder="Kota / Kabupaten"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Lahir
                  </label>
                  <input
                    type="date"
                    value={form.tanggal_lahir}
                    onChange={(e) => setForm({ ...form, tanggal_lahir: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Jenis Kelamin
                  </label>
                  <select
                    value={form.jenis_kelamin}
                    onChange={(e) =>
                      setForm({ ...form, jenis_kelamin: e.target.value as '' | Gender })
                    }
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  >
                    <option value="">Pilih jenis kelamin</option>
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Jabatan Organisasi *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    list="member-jabatan-presets"
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    placeholder="Ketik atau pilih jabatan"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                  <datalist id="member-jabatan-presets">
                    {JABATAN_OPTIONS.map((jab) => (
                      <option key={jab} value={jab} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tahun Bergabung
                  </label>
                  <input
                    type="number"
                    min={1980}
                    max={2100}
                    value={form.tahun_bergabung}
                    onChange={(e) => setForm({ ...form, tahun_bergabung: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Bergabung
                  </label>
                  <input
                    type="date"
                    value={form.tanggal_bergabung}
                    onChange={(e) => setForm({ ...form, tanggal_bergabung: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                {editingMember && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Status Keanggotaan
                    </label>
                    <select
                      value={form.status_keanggotaan}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          status_keanggotaan: e.target.value as MembershipStatus,
                        })
                      }
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                    >
                      <option value="Aktif">Aktif</option>
                      <option value="Nonaktif">Nonaktif</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-secondary text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingPhoto}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-navy disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : editingMember ? 'Simpan Perubahan' : 'Simpan Anggota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.status_keanggotaan === 'Aktif'
            ? 'Nonaktifkan Keanggotaan?'
            : 'Aktifkan Keanggotaan?'
        }
        description={
          confirmTarget?.status_keanggotaan === 'Aktif'
            ? `Apakah Anda yakin ingin menonaktifkan status keanggotaan "${confirmTarget.nama_lengkap}"? Data historis tetap tersimpan di database.`
            : `Aktifkan kembali status keanggotaan "${confirmTarget?.nama_lengkap}" dalam organisasi?`
        }
        confirmLabel={
          confirmTarget?.status_keanggotaan === 'Aktif' ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'
        }
        tone={confirmTarget?.status_keanggotaan === 'Aktif' ? 'warning' : 'navy'}
        loading={togglingStatus}
        onConfirm={() => void executeToggleStatus()}
        onCancel={() => setConfirmTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Anggota?"
        description={`Data anggota "${deleteTarget?.nama_lengkap}" akan dihapus permanen dari daftar keanggotaan. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void executeDeleteMember()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
