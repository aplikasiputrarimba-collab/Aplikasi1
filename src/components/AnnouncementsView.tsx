import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Edit3, Megaphone, Paperclip, Pin, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadAuthenticatedFile, uploadFileToServer } from '../lib/upload';
import type { AuthUser, PengumumanRecord } from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface AnnouncementsViewProps {
  currentUser: AuthUser;
}

interface AnnouncementFormState {
  judul: string;
  isi: string;
  is_penting: boolean;
  status: 'draft' | 'diterbitkan';
  lampiran_nama: string;
  lampiran_url: string;
  drive_file_id: string;
}

const EMPTY_FORM: AnnouncementFormState = {
  judul: '',
  isi: '',
  is_penting: false,
  status: 'diterbitkan',
  lampiran_nama: '',
  lampiran_url: '',
  drive_file_id: '',
};

export function AnnouncementsView({ currentUser }: AnnouncementsViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<PengumumanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PengumumanRecord | null>(null);
  const [form, setForm] = useState<AnnouncementFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<PengumumanRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadItems() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getPengumuman({ q: q.trim() || undefined });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat pengumuman.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadItems(), 200);
    return () => clearTimeout(t);
  }, [q]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: PengumumanRecord) {
    setEditing(item);
    setForm({
      judul: item.judul,
      isi: item.isi,
      is_penting: item.is_penting,
      status: item.status,
      lampiran_nama: item.lampiran_nama || '',
      lampiran_url: item.lampiran_url || '',
      drive_file_id: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleUploadAttachment(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'dokumen', false);
      setForm((prev) => ({
        ...prev,
        lampiran_nama: uploaded.file_name,
        lampiran_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah lampiran.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!form.judul.trim() || !form.isi.trim()) {
      setFormErr('Judul dan isi pengumuman wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        judul: form.judul.trim(),
        isi: form.isi.trim(),
        is_penting: form.is_penting,
        status: form.status,
        lampiran_nama: form.lampiran_nama || null,
        lampiran_url: form.lampiran_url || null,
        drive_file_id: form.drive_file_id || null,
      };
      if (editing) {
        await api.updatePengumuman(editing.id, payload);
        setNotice(`Pengumuman "${form.judul.trim()}" berhasil diperbarui.`);
      } else {
        await api.createPengumuman(payload);
        setNotice(`Pengumuman "${form.judul.trim()}" berhasil disimpan.`);
      }
      setModalOpen(false);
      await loadItems();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan pengumuman.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deletePengumuman(deleteTarget.id);
      setNotice(`Pengumuman "${deleteTarget.judul}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus pengumuman.');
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
            Pengumuman &amp; Informasi
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Papan informasi resmi dan edaran organisasi Karang Taruna
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Pengumuman</span>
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

      <div className="rounded-2xl card-3d p-3.5">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari judul atau isi pengumuman..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl card-3d p-8 text-center">
          <Megaphone className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada pengumuman</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Informasi kegiatan dan edaran resmi akan muncul di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl card-3d card-3d-hover p-4 sm:p-5 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    {item.is_penting && (
                      <span className="inline-flex items-center gap-1 font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                        <Pin className="w-3 h-3" />
                        Penting
                      </span>
                    )}
                    {canManage && item.status === 'draft' && (
                      <span className="font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                        Draft
                      </span>
                    )}
                    <span className="tabular-nums">
                      {item.tanggal_publikasi.slice(0, 10)}
                      {item.penulis_username ? ` · @${item.penulis_username}` : ''}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-base sm:text-lg font-bold text-[#0B1F3A]">
                    {item.judul}
                  </h2>
                </div>

                {canManage && (
                  <div className="flex items-center gap-1 shrink-0">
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
                    </button>
                  </div>
                )}
              </div>

              <p className="text-[13px] sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {item.isi}
              </p>

              {item.lampiran_url && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthenticatedFile(
                        item.lampiran_url!,
                        item.lampiran_nama || 'lampiran-pengumuman'
                      ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal mengunduh.'))
                    }
                    className="min-h-[36px] px-3 py-1.5 rounded-xl btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#9E7621]" />
                    <span>Unduh Lampiran: {item.lampiran_nama || 'File'}</span>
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
                {editing ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}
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
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Judul *</label>
                <input
                  type="text"
                  required
                  value={form.judul}
                  onChange={(e) => setForm({ ...form, judul: e.target.value })}
                  placeholder="Contoh: Undangan Rapat Koordinasi Persiapan 17 Agustus"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Isi Pengumuman *
                </label>
                <textarea
                  rows={4}
                  required
                  value={form.isi}
                  onChange={(e) => setForm({ ...form, isi: e.target.value })}
                  placeholder="Tuliskan informasi lengkap untuk anggota..."
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Status Publikasi
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as 'draft' | 'diterbitkan' })
                    }
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  >
                    <option value="diterbitkan">Diterbitkan (Tampil ke Anggota)</option>
                    <option value="draft">Draft (Khusus Pengurus)</option>
                  </select>
                </div>

                <label className="flex items-center gap-2.5 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_penting}
                    onChange={(e) => setForm({ ...form, is_penting: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-[#0B1F3A]"
                  />
                  <span className="text-xs font-semibold text-[#0B1F3A]">
                    Sematkan sebagai Pengumuman Penting
                  </span>
                </label>
              </div>

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Paperclip className="w-4 h-4 text-[#9E7621] shrink-0" />
                  <span className="text-xs font-medium text-[#0B1F3A] truncate">
                    {form.lampiran_nama || 'Lampiran Dokumen/Gambar (Opsional)'}
                  </span>
                </div>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Unggah'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.xls,.xlsx"
                    onChange={(e) => void handleUploadAttachment(e)}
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
                  {saving ? 'Menyimpan...' : 'Simpan Pengumuman'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Pengumuman?"
        description={`Pengumuman "${deleteTarget?.judul}" akan dihapus permanen.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
