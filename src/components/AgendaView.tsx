import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Calendar, Clock, Edit3, Image as ImageIcon, MapPin, Plus, Search, Trash2, Upload, User, X } from 'lucide-react';
import { api, ApiError, resolveApiUrl } from '../lib/api';
import { uploadFileToServer } from '../lib/upload';
import type { AgendaRecord, AgendaStatus, AuthUser } from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface AgendaViewProps {
  currentUser: AuthUser;
}

interface AgendaFormState {
  judul: string;
  deskripsi: string;
  tanggal_mulai: string;
  jam_mulai: string;
  jam_selesai: string;
  lokasi: string;
  penanggung_jawab: string;
  kategori: string;
  status: AgendaStatus;
  dokumentasi_url: string;
  dokumentasi_drive_id: string;
}

const EMPTY_FORM: AgendaFormState = {
  judul: '',
  deskripsi: '',
  tanggal_mulai: new Date().toISOString().slice(0, 10),
  jam_mulai: '08:00',
  jam_selesai: '11:00',
  lokasi: '',
  penanggung_jawab: '',
  kategori: 'Kegiatan Dusun',
  status: 'Akan datang',
  dokumentasi_url: '',
  dokumentasi_drive_id: '',
};

export function AgendaView({ currentUser }: AgendaViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<AgendaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'mendatang' | 'arsip'>('mendatang');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgendaRecord | null>(null);
  const [form, setForm] = useState<AgendaFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<AgendaRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAgenda() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAgenda({ q: q.trim() || undefined });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar agenda.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadAgenda(), 200);
    return () => clearTimeout(t);
  }, [q]);

  const filtered = items.filter((item) =>
    tab === 'mendatang'
      ? item.status === 'Akan datang' || item.status === 'Berlangsung'
      : item.status === 'Selesai' || item.status === 'Dibatalkan'
  );

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: AgendaRecord) {
    setEditing(item);
    setForm({
      judul: item.judul,
      deskripsi: item.deskripsi || '',
      tanggal_mulai: item.tanggal_mulai,
      jam_mulai: item.jam_mulai || '',
      jam_selesai: item.jam_selesai || '',
      lokasi: item.lokasi || '',
      penanggung_jawab: item.penanggung_jawab || '',
      kategori: item.kategori || 'Kegiatan Dusun',
      status: item.status,
      dokumentasi_url: item.dokumentasi_url || '',
      dokumentasi_drive_id: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleUploadPhoto(e: ChangeEvent<HTMLInputElement>) {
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
    if (!form.judul.trim() || !form.tanggal_mulai) {
      setFormErr('Judul dan tanggal pelaksanaan wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        judul: form.judul.trim(),
        deskripsi: form.deskripsi.trim() || null,
        tanggal_mulai: form.tanggal_mulai,
        jam_mulai: form.jam_mulai.trim() || null,
        jam_selesai: form.jam_selesai.trim() || null,
        lokasi: form.lokasi.trim() || null,
        penanggung_jawab: form.penanggung_jawab.trim() || null,
        kategori: form.kategori.trim() || 'Kegiatan Dusun',
        status: form.status,
        dokumentasi_url: form.dokumentasi_url || null,
        dokumentasi_drive_id: form.dokumentasi_drive_id || null,
      };
      if (editing) {
        await api.updateAgenda(editing.id, payload);
        setNotice(`Agenda "${form.judul.trim()}" berhasil diperbarui.`);
      } else {
        await api.createAgenda(payload);
        setNotice(`Agenda "${form.judul.trim()}" berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadAgenda();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan agenda.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteAgenda(deleteTarget.id);
      setNotice(`Agenda "${deleteTarget.judul}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadAgenda();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus agenda.');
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
            Agenda &amp; Kegiatan
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Jadwal kegiatan rutin, rapat dusun, dan aksi sosial pemuda
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Agenda</span>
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
            placeholder="Cari agenda, lokasi, PJ..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>

        <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('mendatang')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
              tab === 'mendatang'
                ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                : 'text-slate-600'
            }`}
          >
            Mendatang &amp; Berlangsung
          </button>
          <button
            type="button"
            onClick={() => setTab('arsip')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
              tab === 'arsip'
                ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                : 'text-slate-600'
            }`}
          >
            Selesai &amp; Arsip
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl card-3d p-8 text-center">
          <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada agenda di daftar ini</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {tab === 'mendatang'
              ? 'Tambahkan kegiatan dusun atau rapat yang akan datang.'
              : 'Kegiatan yang telah selesai akan tampil di sini.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl card-3d card-3d-hover p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[#9E7621]">
                      {item.kategori || 'Kegiatan Dusun'}
                    </p>
                    <h2 className="font-display text-base font-bold text-[#0B1F3A]">{item.judul}</h2>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                      item.status === 'Berlangsung'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : item.status === 'Akan datang'
                          ? 'bg-[#FAF3E1] text-[#9E7621] border border-[#C89B3C]/30'
                          : item.status === 'Dibatalkan'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                {item.deskripsi && (
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {item.deskripsi}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-[#9E7621]" />
                    {item.tanggal_mulai}
                  </span>
                  {(item.jam_mulai || item.jam_selesai) && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {item.jam_mulai || '—'}
                      {item.jam_selesai ? ` – ${item.jam_selesai}` : ''}
                    </span>
                  )}
                  {item.lokasi && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {item.lokasi}
                    </span>
                  )}
                  {item.penanggung_jawab && (
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      PJ: {item.penanggung_jawab}
                    </span>
                  )}
                </div>

                {item.dokumentasi_url && (
                  <img
                    src={resolveApiUrl(item.dokumentasi_url)}
                    alt={`Dokumentasi ${item.judul}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-cover rounded-xl border border-slate-200 shadow-sm mt-2"
                  />
                )}
              </div>

              {canManage && (
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-end gap-1.5">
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
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editing ? 'Edit Agenda Kegiatan' : 'Tambah Agenda Baru'}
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
                  Judul Kegiatan *
                </label>
                <input
                  type="text"
                  required
                  value={form.judul}
                  onChange={(e) => setForm({ ...form, judul: e.target.value })}
                  placeholder="Contoh: Kerja Bakti Bersih Mata Air Dusun"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Tanggal *</label>
                  <input
                    type="date"
                    required
                    value={form.tanggal_mulai}
                    onChange={(e) => setForm({ ...form, tanggal_mulai: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={form.jam_mulai}
                    onChange={(e) => setForm({ ...form, jam_mulai: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={form.jam_selesai}
                    onChange={(e) => setForm({ ...form, jam_selesai: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Lokasi</label>
                  <input
                    type="text"
                    value={form.lokasi}
                    onChange={(e) => setForm({ ...form, lokasi: e.target.value })}
                    placeholder="Balai Dusun / Lapangan"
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
                    placeholder="Nama koordinator"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kategori</label>
                  <input
                    type="text"
                    value={form.kategori}
                    onChange={(e) => setForm({ ...form, kategori: e.target.value })}
                    placeholder="Kegiatan Dusun / Rapat / Sosial"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as AgendaStatus })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  >
                    <option value="Akan datang">Akan datang</option>
                    <option value="Berlangsung">Berlangsung</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Dibatalkan">Dibatalkan</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={form.deskripsi}
                  onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
                  placeholder="Rincian kegiatan dan perlengkapan yang dibawa..."
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ImageIcon className="w-5 h-5 text-[#9E7621] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0B1F3A] truncate">
                      {form.dokumentasi_url ? 'Foto dokumentasi terlampir' : 'Foto Dokumentasi (Opsional)'}
                    </p>
                    <p className="text-[11px] text-slate-500">JPG, PNG, WEBP maks 5 MB</p>
                  </div>
                </div>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Unggah'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleUploadPhoto(e)}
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
                  {saving ? 'Menyimpan...' : 'Simpan Agenda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Agenda?"
        description={`Agenda "${deleteTarget?.judul}" akan dihapus permanen beserta lampiran fotonya.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
