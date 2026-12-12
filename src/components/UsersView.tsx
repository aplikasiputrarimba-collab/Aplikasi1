import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Plus, Shield, UserCheck, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  JABATAN_OPTIONS,
  ROLE_LABELS,
  type AuthUser,
  type ManagedUserAccount,
  type UserRole,
} from '../types/app';

interface UsersViewProps {
  currentUser: AuthUser;
}

export function UsersView({ currentUser }: UsersViewProps) {
  const [accounts, setAccounts] = useState<ManagedUserAccount[]>([]);
  const [unlinkedMembers, setUnlinkedMembers] = useState<
    { id: number; nama_lengkap: string; jabatan: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [linkMode, setLinkMode] = useState<'new' | 'existing'>('new');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [jabatan, setJabatan] = useState('Anggota');
  const [username, setUsername] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [role, setRole] = useState<UserRole>('anggota');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [editingAccount, setEditingAccount] = useState<ManagedUserAccount | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('anggota');
  const [editActive, setEditActive] = useState(true);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);

  async function loadUsers() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getUsers();
      setAccounts(data.accounts);
      setUnlinkedMembers(data.unlinkedMembers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar akun pengguna.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  function openCreateModal() {
    setFormError('');
    setUsername('');
    setInitialPassword('');
    setNamaLengkap('');
    setJabatan('Anggota');
    setRole('anggota');
    setLinkMode(unlinkedMembers.length > 0 ? 'existing' : 'new');
    setSelectedMemberId(unlinkedMembers[0] ? String(unlinkedMembers[0].id) : '');
    setCreateOpen(true);
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setNotice('');

    if (username.trim().length < 3) {
      setFormError('Username minimal 3 karakter.');
      return;
    }
    if (initialPassword.length < 6) {
      setFormError('Password awal minimal 6 karakter.');
      return;
    }
    if (linkMode === 'new' && namaLengkap.trim().length < 2) {
      setFormError('Nama lengkap anggota baru wajib diisi.');
      return;
    }
    if (linkMode === 'existing' && !selectedMemberId) {
      setFormError('Pilih anggota yang akan dibuatkan akun.');
      return;
    }

    setSaving(true);
    try {
      await api.createUserAccount({
        username: username.trim().toLowerCase(),
        initial_password: initialPassword,
        role,
        anggota_id: linkMode === 'existing' ? Number(selectedMemberId) : null,
        nama_lengkap: linkMode === 'new' ? namaLengkap.trim() : undefined,
        jabatan: linkMode === 'new' ? jabatan.trim() || 'Anggota' : undefined,
      });
      setCreateOpen(false);
      setNotice(`Akun "@${username.trim().toLowerCase()}" (${ROLE_LABELS[role]}) berhasil dibuat.`);
      await loadUsers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal membuat akun pengguna.');
    } finally {
      setSaving(false);
    }
  }

  function openEditModal(acc: ManagedUserAccount) {
    setEditingAccount(acc);
    setEditRole(acc.role);
    setEditActive(acc.is_active);
    setResetPassword('');
    setFormError('');
    setShowResetPass(false);
  }

  async function handleUpdateAccount(e: FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    setFormError('');
    setNotice('');

    if (resetPassword && resetPassword.length < 6) {
      setFormError('Password baru minimal 6 karakter.');
      return;
    }

    setSaving(true);
    try {
      await api.updateUserAccount(editingAccount.id, {
        role: editRole,
        is_active: editActive,
        reset_password: resetPassword || undefined,
      });
      setNotice(`Akun "@${editingAccount.username}" berhasil diperbarui.`);
      setEditingAccount(null);
      await loadUsers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal memperbarui akun.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Kelola Akun Pengguna
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Buat akun login anggota, atur peran, atau reset password awal.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Akun Baru</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-3 shadow-sm">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="p-1 text-emerald-700 cursor-pointer"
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

      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 hover:bg-[#F4F6F9]/60 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-mono text-[13px] font-bold text-[#0B1F3A]">@{acc.username}</p>
                    <span className="rounded-md bg-[#FAF3E1] border border-[#C89B3C]/30 px-2 py-0.5 text-[11px] font-semibold text-[#9E7621]">
                      {ROLE_LABELS[acc.role]}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
                        acc.is_active
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-red-50 text-red-800 border-red-200'
                      }`}
                    >
                      {acc.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {acc.nama_lengkap || 'Belum tertaut anggota'}
                    {acc.jabatan ? ` · ${acc.jabatan}` : ''}
                    {acc.must_change_password ? ' · Perlu ganti password awal' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(acc)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl btn-3d-secondary text-xs font-semibold text-[#0B1F3A] flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#9E7621]" />
                    <span>Atur Role / Reset</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Buat Akun Baru */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Buat Akun Pengguna Baru"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#9E7621]" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">Buat Akun Pengguna</h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAccount} className="p-5 overflow-y-auto space-y-3.5">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                  {formError}
                </div>
              )}

              {unlinkedMembers.length > 0 && (
                <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl">
                  <button
                    type="button"
                    onClick={() => setLinkMode('existing')}
                    className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                      linkMode === 'existing'
                        ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                        : 'text-slate-600'
                    }`}
                  >
                    Tautkan Anggota Ada
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkMode('new')}
                    className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                      linkMode === 'new'
                        ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                        : 'text-slate-600'
                    }`}
                  >
                    Anggota Baru
                  </button>
                </div>
              )}

              {linkMode === 'existing' && unlinkedMembers.length > 0 ? (
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Pilih Anggota *
                  </label>
                  <select
                    value={selectedMemberId}
                    onChange={(e) => setSelectedMemberId(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  >
                    {unlinkedMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nama_lengkap} ({m.jabatan})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Nama Lengkap *
                    </label>
                    <input
                      type="text"
                      required
                      value={namaLengkap}
                      onChange={(e) => setNamaLengkap(e.target.value)}
                      placeholder="Nama anggota"
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Jabatan
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      list="users-jabatan-presets"
                      value={jabatan}
                      onChange={(e) => setJabatan(e.target.value)}
                      placeholder="Ketik atau pilih jabatan"
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                    />
                    <datalist id="users-jabatan-presets">
                      {JABATAN_OPTIONS.map((j) => (
                        <option key={j} value={j} />
                      ))}
                    </datalist>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Username Login *
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: siti.bendahara"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Password Awal *
                </label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={initialPassword}
                    onChange={(e) => setInitialPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full min-h-[40px] rounded-xl input-3d pl-3 pr-10 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((p) => !p)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Tingkat Hak Akses (Role) *
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                >
                  <option value="anggota">Anggota</option>
                  <option value="pengurus">Pengurus</option>
                  <option value="bendahara">Bendahara</option>
                  <option value="ketua">Ketua</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-secondary text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Membuat...' : 'Simpan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ubah Role / Reset Password */}
      {editingAccount && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Atur Akun Pengguna"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#9E7621]" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Atur Akun @{editingAccount.username}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateAccount} className="p-5 space-y-3.5">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Hak Akses (Role)
                </label>
                <select
                  value={editRole}
                  disabled={editingAccount.id === currentUser.id}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm disabled:opacity-60"
                >
                  <option value="anggota">Anggota</option>
                  <option value="pengurus">Pengurus</option>
                  <option value="bendahara">Bendahara</option>
                  <option value="ketua">Ketua</option>
                </select>
              </div>

              {editingAccount.id !== currentUser.id && (
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#0B1F3A]"
                  />
                  <span className="text-xs sm:text-sm font-medium text-[#0B1F3A]">
                    Akun diizinkan login (Aktif)
                  </span>
                </label>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Reset Password (Opsional)
                </label>
                <div className="relative">
                  <input
                    type={showResetPass ? 'text' : 'password'}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Kosongkan jika tidak ingin reset"
                    className="w-full min-h-[40px] rounded-xl input-3d pl-3 pr-10 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPass((p) => !p)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 cursor-pointer"
                  >
                    {showResetPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingAccount(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-secondary text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
