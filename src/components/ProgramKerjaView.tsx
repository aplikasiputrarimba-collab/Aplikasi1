import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Edit3, Image as ImageIcon, Plus, Search, Trash2, Trees, Upload, X } from 'lucide-react';
import { api, ApiError, resolveApiUrl } from '../lib/api';
import { uploadFileToServer } from '../lib/upload';
import type { AuthUser, ProgramKerjaRecord, ProkerStatus } from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface ProgramKerjaViewProps {
  currentUser: AuthUser;
}

interface ProkerFormState {
  nama_program: string;
  bidang: string;
  deskripsi: string;
  target: string;
  target_waktu: string;
  penanggung_jawab: string;
  anggaran_rencana: string;
  progres_persen: string;
  status: ProkerStatus;
  laporan_hasil: string;
  dokumentasi_url: string;
  dokumentasi_drive_id: string;
}

const EMPTY_FORM: ProkerFormState = {
  nama_program: '',
  bidang: 'Sosial & Lingkungan',
  deskripsi: '',
  target: '',
  target_waktu: '',
  penanggung_jawab: '',
  anggaran_rencana: '0',
  progres_persen: '0',
  status: 'Direncanakan',
  laporan_hasil: '',
  dokumentasi_url: '',
  dokumentasi_drive_id: '',
};

function formatRupiah(n: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n);
}

export function ProgramKerjaView({ currentUser }: ProgramKerjaViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<ProgramKerjaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | ProkerStatus>('Semua');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProgramKerjaRecord | null>(null);
  const [form, setForm] = useState<ProkerFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ProgramKerjaRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadProker() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getProgramKerja({
        q: q.trim() || undefined,
        status: statusFilter,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat program kerja.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadProker(), 200);
    return () => clearTimeout(t);
  }, [q, statusFilter]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: ProgramKerjaRecord) {
    setEditing(item);
    setForm({
      nama_program: item.nama_program,
      bidang: item.bidang || '',
      deskripsi: item.deskripsi || '',
      target: item.target || '',
      target_waktu: item.target_waktu || '',
      penanggung_jawab: item.penanggung_jawab || '',
      anggaran_rencana: String(item.anggaran_rencana || 0),
      progres_persen: String(item.progres_persen || 0),
      status: item.status,
      laporan_hasil: item.laporan_hasil || '',
      dokumentasi_url: item.dokumentasi_url || '',
      dokumentasi_drive_id: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleUploadDoc(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'agenda', true);
      setForm((prev) => ({
        ...prev,
        dokumentasi_url: uploaded.file_url,
        dokumentasi_drive_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah foto dokumentasi.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!form.nama_program.trim()) {
      setFormErr('Nama program kerja wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nama_program: form.nama_program.trim(),
        bidang: form.bidang.trim() || null,
        deskripsi: form.deskripsi.trim() || null,
        target: form.target.trim() || null,
        target_waktu: form.target_waktu.trim() || null,
        penanggung_jawab: form.penanggung_jawab.trim() || null,
        anggaran_rencana: Math.max(0, Number(form.anggaran_rencana) || 0),
        progres_persen: Math.min(100, Math.max(0, Number(form.progres_persen) || 0)),
        status: form.status,
        laporan_hasil: form.laporan_hasil.trim() || null,
        dokumentasi_url: form.dokumentasi_url || null,
        dokumentasi_drive_id: form.dokumentasi_drive_id || null,
      };
      if (editing) {
        await api.updateProgramKerja(editing.id, payload);
        setNotice(`Program kerja "${form.nama_program.trim()}" berhasil diperbarui.`);
      } else {
        await api.createProgramKerja(payload);
        setNotice(`Program kerja "${form.nama_program.trim()}" berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadProker();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan program kerja.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteProgramKerja(deleteTarget.id);
      setNotice(`Program kerja "${deleteTarget.nama_program}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadProker();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus program kerja.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Program Kerja Organisasi
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Rencana kerja bidang, progres pelaksanaan, dan laporan hasil kegiatan
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Program</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between shadow-sm">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 shadow-sm">
          {error}
        </div>
      )}

      <div className="rounded-2xl card-3d p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari program kerja, bidang, PJ..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>

        <select
          aria-label="Filter status program kerja"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'Semua' | ProkerStatus)}
          className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm text-[#0B1F3A]"
        >
          <option value="Semua">Semua Status</option>
          <option value="Direncanakan">Direncanakan</option>
          <option value="Berjalan">Berjalan</option>
          <option value="Selesai">Selesai</option>
          <option value="Ditunda">Ditunda</option>
        </select>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl card-3d p-8 text-center">
          <Trees className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada program kerja</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Rencana kerja per bidang akan tampil di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl card-3d card-3d-hover p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[#1E5B3E]">
                      {item.bidang || 'Program Umum'}
                      {item.target_waktu ? ` · ${item.target_waktu}` : ''}
                    </p>
                    <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                      {item.nama_program}
                    </h2>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                      item.status === 'Selesai'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : item.status === 'Berjalan'
                          ? 'bg-[#FAF3E1] text-[#9E7621] border border-[#C89B3C]/30'
                          : item.status === 'Ditunda'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                {item.deskripsi && (
                  <p className="text-xs text-slate-600 leading-relaxed">{item.deskripsi}</p>
                )}

                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Progres Pelaksanaan</span>
                    <span className="font-mono tabular-nums font-bold text-[#0B1F3A]">
                      {item.progres_persen}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full track-3d overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#C89B3C] to-[#E3B857]"
                      style={{ width: `${item.progres_persen}%` }}
                    />
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 pt-1 text-xs">
                  <div>
                    <dt className="text-[11px] text-slate-500">Rencana Anggaran</dt>
                    <dd className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                      {formatRupiah(item.anggaran_rencana || 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Penanggung Jawab</dt>
                    <dd className="font-medium text-[#0B1F3A] truncate">
                      {item.penanggung_jawab || '—'}
                    </dd>
                  </div>
                </dl>

                {item.laporan_hasil && (
                  <div className="rounded-xl track-3d p-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-[#0B1F3A]">Catatan Hasil: </span>
                    {item.laporan_hasil}
                  </div>
                )}

                {item.dokumentasi_url && (
                  <img
                    src={resolveApiUrl(item.dokumentasi_url)}
                    alt={item.nama_program}
                    referrerPolicy="no-referrer"
                    className="w-full h-32 object-cover rounded-xl border border-slate-200 shadow-sm"
                  />
                )}
              </div>

              {canManage && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-xl modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editing ? 'Edit Program Kerja' : 'Tambah Program Kerja'}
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
                  Nama Program Kerja *
                </label>
                <input
                  type="text"
                  required
                  value={form.nama_program}
                  onChange={(e) => setForm({ ...form, nama_program: e.target.value })}
                  placeholder="Contoh: Penghijauan Lereng Dusun & Bank Sampah"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Bidang</label>
                  <input
                    type="text"
                    value={form.bidang}
                    onChange={(e) => setForm({ ...form, bidang: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Penanggung Jawab
                  </label>
                  <input
                    type="text"
                    value={form.penanggung_jawab}
                    onChange={(e) => setForm({ ...form, penanggung_jawab: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Target Waktu
                  </label>
                  <input
                    type="text"
                    value={form.target_waktu}
                    onChange={(e) => setForm({ ...form, target_waktu: e.target.value })}
                    placeholder="Contoh: Triwulan II 2026"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Rencana Anggaran (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.anggaran_rencana}
                    onChange={(e) => setForm({ ...form, anggaran_rencana: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as ProkerStatus })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  >
                    <option value="Direncanakan">Direncanakan</option>
                    <option value="Berjalan">Berjalan</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Ditunda">Ditunda</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Progres ({form.progres_persen}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={form.progres_persen}
                    onChange={(e) => setForm({ ...form, progres_persen: e.target.value })}
                    className="w-full mt-2 accent-[#0B1F3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Target &amp; Sasaran
                </label>
                <input
                  type="text"
                  value={form.target}
                  onChange={(e) => setForm({ ...form, target: e.target.value })}
                  placeholder="Contoh: 200 bibit pohon tertanam di jalur mata air"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={form.deskripsi}
                  onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Laporan Hasil Pelaksanaan
                </label>
                <textarea
                  rows={2}
                  value={form.laporan_hasil}
                  onChange={(e) => setForm({ ...form, laporan_hasil: e.target.value })}
                  placeholder="Isi setelah kegiatan berjalan atau selesai..."
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <ImageIcon className="w-5 h-5 text-[#9E7621] shrink-0" />
                  <span className="text-xs font-medium text-[#0B1F3A] truncate">
                    {form.dokumentasi_url ? 'Foto dokumentasi terlampir' : 'Unggah Foto Dokumentasi'}
                  </span>
                </div>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Pilih Foto'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleUploadDoc(e)}
                    disabled={uploading}
                    className="sr-only"
                  />
                </label>
              </div>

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
                  disabled={saving || uploading}
                  className="min-h-[40px] px-4 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Program Kerja?"
        description={`Program kerja "${deleteTarget?.nama_program}" akan dihapus permanen.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
