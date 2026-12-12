import { useEffect, useState, type FormEvent } from 'react';
import { Edit3, History, Landmark, Plus, Trash2, Users, X } from 'lucide-react';
import { api, ApiError, resolveApiUrl } from '../lib/api';
import {
  JABATAN_OPTIONS,
  type AnggotaRecord,
  type AuthUser,
  type StrukturRecord,
  type StrukturRiwayatRecord,
} from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface StructureViewProps {
  currentUser: AuthUser;
}

interface StrukturFormState {
  anggota_id: string;
  nama: string;
  jabatan: string;
  bidang: string;
  deskripsi_tugas: string;
  periode: string;
  urutan: string;
  alasan_perubahan: string;
}

const EMPTY_FORM: StrukturFormState = {
  anggota_id: '',
  nama: '',
  jabatan: '',
  bidang: 'Pengurus Inti',
  deskripsi_tugas: '',
  periode: '2025–2028',
  urutan: '10',
  alasan_perubahan: '',
};

export function StructureView({ currentUser }: StructureViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [positions, setPositions] = useState<StrukturRecord[]>([]);
  const [history, setHistory] = useState<StrukturRiwayatRecord[]>([]);
  const [members, setMembers] = useState<AnggotaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'bagan' | 'riwayat'>('bagan');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StrukturRecord | null>(null);
  const [form, setForm] = useState<StrukturFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<StrukturRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [sRes, mRes] = await Promise.all([
        api.getStruktur(),
        canManage ? api.getMembers({ status: 'Aktif', limit: 100 }) : Promise.resolve({ members: [] }),
      ]);
      setPositions(sRes.positions);
      setHistory(sRes.history);
      if ('members' in mRes) {
        setMembers(mRes.members);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat struktur organisasi.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: StrukturRecord) {
    setEditing(item);
    setForm({
      anggota_id: item.anggota_id ? String(item.anggota_id) : '',
      nama: item.nama,
      jabatan: item.jabatan,
      bidang: item.bidang || 'Pengurus Inti',
      deskripsi_tugas: item.deskripsi_tugas || '',
      periode: item.periode,
      urutan: String(item.urutan),
      alasan_perubahan: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    setNotice('');
    if (!form.jabatan.trim()) {
      setFormErr('Jabatan wajib diisi.');
      return;
    }
    if (!form.anggota_id && !form.nama.trim()) {
      setFormErr('Pilih anggota atau masukkan nama pejabat.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        anggota_id: form.anggota_id ? Number(form.anggota_id) : null,
        nama: form.nama.trim() || null,
        jabatan: form.jabatan.trim(),
        bidang: form.bidang.trim() || null,
        deskripsi_tugas: form.deskripsi_tugas.trim() || null,
        periode: form.periode.trim() || '2025–2028',
        urutan: Number(form.urutan) || 10,
        alasan_perubahan: form.alasan_perubahan.trim() || undefined,
      };
      if (editing) {
        await api.updateStruktur(editing.id, payload);
        setNotice(`Struktur jabatan "${form.jabatan}" berhasil diperbarui.`);
      } else {
        await api.createStruktur(payload);
        setNotice(`Jabatan "${form.jabatan}" berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan struktur jabatan.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteStruktur(deleteTarget.id);
      setNotice(`Posisi "${deleteTarget.jabatan}" berhasil dihapus dari struktur aktif.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus posisi struktur.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function getInitials(name: string) {
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  const topLeaders = positions.filter((p) => p.urutan <= 4);
  const sectionCoordinators = positions.filter((p) => p.urutan > 4);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Struktur Organisasi
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Susunan kepengurusan dan riwayat pergantian jabatan Karang Taruna
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl">
            <button
              type="button"
              onClick={() => setTab('bagan')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                tab === 'bagan'
                  ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                  : 'text-slate-600 hover:text-[#0B1F3A]'
              }`}
            >
              Susunan Pengurus
            </button>
            <button
              type="button"
              onClick={() => setTab('riwayat')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                tab === 'riwayat'
                  ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                  : 'text-slate-600 hover:text-[#0B1F3A]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat ({history.length})</span>
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={openAdd}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Jabatan</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between shadow-sm">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="cursor-pointer p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 shadow-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : tab === 'bagan' ? (
        positions.length === 0 ? (
          <div className="rounded-2xl card-3d p-8 text-center">
            <div className="w-10 h-10 rounded-xl bg-[#F4F6F9] text-slate-500 icon-3d flex items-center justify-center mx-auto">
              <Landmark className="w-5 h-5" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-[#0B1F3A]">
              Struktur kepengurusan belum disusun
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Tambahkan posisi Ketua, Sekretaris, Bendahara, dan koordinator bidang.
            </p>
            {canManage && (
              <button
                type="button"
                onClick={openAdd}
                className="mt-3 min-h-[38px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
              >
                Susun Struktur Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {topLeaders.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Pengurus Inti
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {topLeaders.map((pos) => (
                    <article
                      key={pos.id}
                      className="rounded-2xl card-3d card-3d-hover p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start gap-3">
                        {pos.foto_url ? (
                          <img
                            src={resolveApiUrl(pos.foto_url)}
                            alt={pos.nama}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl object-cover border border-slate-200 icon-3d shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#173864] to-[#0B1F3A] text-[#DFB55B] font-display font-bold text-xs icon-3d flex items-center justify-center shrink-0">
                            {getInitials(pos.nama)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-[#9E7621]">{pos.jabatan}</p>
                          <h3 className="font-display text-sm font-bold text-[#0B1F3A] truncate">
                            {pos.nama}
                          </h3>
                          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            Periode {pos.periode}
                          </p>
                        </div>
                      </div>
                      {pos.deskripsi_tugas && (
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                          {pos.deskripsi_tugas}
                        </p>
                      )}
                      {canManage && (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(pos)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(pos)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}

            {sectionCoordinators.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Koordinator Bidang &amp; Seksi
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {sectionCoordinators.map((pos) => (
                    <article
                      key={pos.id}
                      className="rounded-2xl card-3d card-3d-hover p-4 flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-start gap-3">
                        {pos.foto_url ? (
                          <img
                            src={resolveApiUrl(pos.foto_url)}
                            alt={pos.nama}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-xl object-cover border border-slate-200 icon-3d shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#173864] to-[#0B1F3A] text-[#DFB55B] font-display font-bold text-xs icon-3d flex items-center justify-center shrink-0">
                            {getInitials(pos.nama)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#1E5B3E]">
                            {pos.bidang || pos.jabatan}
                          </p>
                          <h3 className="font-display text-sm font-bold text-[#0B1F3A] truncate">
                            {pos.nama}
                          </h3>
                          <p className="text-[11px] text-slate-500 truncate">
                            {pos.jabatan} · {pos.periode}
                          </p>
                        </div>
                      </div>
                      {pos.deskripsi_tugas && (
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                          {pos.deskripsi_tugas}
                        </p>
                      )}
                      {canManage && (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(pos)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(pos)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )
      ) : (
        <div className="rounded-2xl card-3d overflow-hidden">
          {history.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada riwayat perubahan struktur pengurus.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {history.map((h) => (
                <div key={h.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-[#0B1F3A]">
                      {h.jabatan} · Periode {h.periode}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {h.nama_lama ? `${h.nama_lama} -> ` : ''}
                      <span className="font-semibold text-[#0B1F3A]">
                        {h.nama_baru || 'Dihapus'}
                      </span>
                      {h.alasan_perubahan ? ` · ${h.alasan_perubahan}` : ''}
                    </p>
                  </div>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                    {h.diubah_oleh_username ? `@${h.diubah_oleh_username} · ` : ''}
                    {h.created_at.slice(0, 10)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Tambah / Edit Struktur */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editing ? 'Ubah Posisi Pengurus' : 'Tambah Posisi Struktur'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-5 space-y-3">
              {formErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {formErr}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Pilih dari Anggota Terdaftar
                </label>
                <select
                  value={form.anggota_id}
                  onChange={(e) => {
                    const idStr = e.target.value;
                    const found = members.find((m) => String(m.id) === idStr);
                    setForm((prev) => ({
                      ...prev,
                      anggota_id: idStr,
                      nama: found ? found.nama_lengkap : prev.nama,
                    }));
                  }}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                >
                  <option value="">-- Input nama manual atau pilih anggota --</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nama_lengkap} ({m.jabatan})
                    </option>
                  ))}
                </select>
              </div>

              {!form.anggota_id && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nama Pejabat *
                  </label>
                  <input
                    type="text"
                    value={form.nama}
                    onChange={(e) => setForm({ ...form, nama: e.target.value })}
                    placeholder="Nama lengkap pengurus"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Jabatan *</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    list="struktur-jabatan-presets"
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    placeholder="Ketik atau pilih jabatan pengurus"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                  <datalist id="struktur-jabatan-presets">
                    {JABATAN_OPTIONS.filter((j) => j !== 'Anggota').map((jab) => (
                      <option key={jab} value={jab} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Bidang</label>
                  <input
                    type="text"
                    value={form.bidang}
                    onChange={(e) => setForm({ ...form, bidang: e.target.value })}
                    placeholder="Contoh: Pengurus Inti"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Periode</label>
                  <input
                    type="text"
                    value={form.periode}
                    onChange={(e) => setForm({ ...form, periode: e.target.value })}
                    placeholder="2025–2028"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Urutan Tampil (1–4 = Inti)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={form.urutan}
                    onChange={(e) => setForm({ ...form, urutan: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Tugas &amp; Tanggung Jawab
                </label>
                <textarea
                  rows={2}
                  value={form.deskripsi_tugas}
                  onChange={(e) => setForm({ ...form, deskripsi_tugas: e.target.value })}
                  placeholder="Ringkasan tanggung jawab jabatan..."
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              {editing && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Alasan Perubahan (Untuk Riwayat)
                  </label>
                  <input
                    type="text"
                    value={form.alasan_perubahan}
                    onChange={(e) => setForm({ ...form, alasan_perubahan: e.target.value })}
                    placeholder="Contoh: Reshuffle pengurus semester genap"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-xl btn-3d-secondary text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] px-4 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Struktur'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Posisi Struktur?"
        description={`Posisi "${deleteTarget?.jabatan}" (${deleteTarget?.nama}) akan dihapus dari susunan aktif dan dicatat dalam riwayat pergantian.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
