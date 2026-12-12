import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Calendar, Edit3, Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import { api, ApiError, resolveApiUrl } from '../lib/api';
import { uploadFileToServer } from '../lib/upload';
import type { AuthUser, GaleriRecord } from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface GalleryViewProps {
  currentUser: AuthUser;
}

interface GaleriFormState {
  judul_album: string;
  kategori: string;
  deskripsi: string;
  tanggal_dokumentasi: string;
  keterangan_foto: string;
  media_url: string;
  drive_file_id: string;
}

const EMPTY_FORM: GaleriFormState = {
  judul_album: '',
  kategori: 'Kegiatan Dusun',
  deskripsi: '',
  tanggal_dokumentasi: new Date().toISOString().slice(0, 10),
  keterangan_foto: '',
  media_url: '',
  drive_file_id: '',
};

export function GalleryView({ currentUser }: GalleryViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<GaleriRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tahunFilter, setTahunFilter] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState('Semua');

  const [lightboxItem, setLightboxItem] = useState<GaleriRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GaleriRecord | null>(null);
  const [form, setForm] = useState<GaleriFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<GaleriRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadGallery() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getGaleri({
        tahun: tahunFilter ? Number(tahunFilter) : null,
        kategori: kategoriFilter,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat galeri kegiatan.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadGallery();
  }, [tahunFilter, kategoriFilter]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: GaleriRecord) {
    setEditing(item);
    setForm({
      judul_album: item.judul_album,
      kategori: item.kategori || 'Kegiatan Dusun',
      deskripsi: item.deskripsi || '',
      tanggal_dokumentasi: item.tanggal_dokumentasi,
      keterangan_foto: item.keterangan_foto || '',
      media_url: item.media_url || '',
      drive_file_id: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleUploadImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'galeri', true);
      setForm((prev) => ({
        ...prev,
        media_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!form.judul_album.trim() || !form.tanggal_dokumentasi || !form.media_url) {
      setFormErr('Judul album, tanggal dokumentasi, dan foto wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        judul_album: form.judul_album.trim(),
        kategori: form.kategori.trim() || 'Kegiatan Dusun',
        deskripsi: form.deskripsi.trim() || null,
        tanggal_dokumentasi: form.tanggal_dokumentasi,
        keterangan_foto: form.keterangan_foto.trim() || null,
        media_url: form.media_url,
        drive_file_id: form.drive_file_id || null,
      };
      if (editing) {
        await api.updateGaleri(editing.id, payload);
        setNotice(`Dokumentasi "${form.judul_album.trim()}" berhasil diperbarui.`);
      } else {
        await api.createGaleri(payload);
        setNotice(`Foto kegiatan "${form.judul_album.trim()}" berhasil diunggah.`);
      }
      setModalOpen(false);
      await loadGallery();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan dokumentasi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteGaleri(deleteTarget.id);
      setNotice(`Foto "${deleteTarget.judul_album}" berhasil dihapus.`);
      setDeleteTarget(null);
      if (lightboxItem?.id === deleteTarget.id) setLightboxItem(null);
      await loadGallery();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus foto galeri.');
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
            Galeri Kegiatan
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Dokumentasi visual kegiatan dan kebersamaan warga Karang Taruna
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Unggah Foto</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="rounded-2xl card-3d p-3.5 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter kategori galeri"
          value={kategoriFilter}
          onChange={(e) => setKategoriFilter(e.target.value)}
          className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm text-[#0B1F3A]"
        >
          <option value="Semua">Semua Kategori</option>
          <option value="Kegiatan Dusun">Kegiatan Dusun</option>
          <option value="Lingkungan & Alam">Lingkungan &amp; Alam</option>
          <option value="Olahraga & Pemuda">Olahraga &amp; Pemuda</option>
          <option value="Rapat & Musyawarah">Rapat &amp; Musyawarah</option>
        </select>

        <input
          type="number"
          min={2020}
          max={2100}
          value={tahunFilter}
          onChange={(e) => setTahunFilter(e.target.value)}
          placeholder="Semua Tahun"
          aria-label="Filter tahun"
          className="w-32 min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm font-mono tabular-nums"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 rounded-2xl card-3d animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl card-3d p-8 text-center">
          <ImageIcon className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada foto dokumentasi</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Foto kegiatan dusun akan tampil dalam album di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {items.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl card-3d card-3d-hover overflow-hidden flex flex-col"
            >
              {item.media_url && (
                <button
                  type="button"
                  onClick={() => setLightboxItem(item)}
                  className="block w-full aspect-[4/3] bg-slate-100 overflow-hidden cursor-pointer"
                >
                  <img
                    src={resolveApiUrl(item.media_url)}
                    alt={item.judul_album}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover hover:scale-[1.02] transition-transform"
                  />
                </button>
              )}
              <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-[#96701D]">
                    {item.kategori || 'Kegiatan'} · {item.tanggal_dokumentasi}
                  </p>
                  <h2 className="mt-0.5 font-display text-sm font-bold text-[#0B1F3A]">
                    {item.judul_album}
                  </h2>
                  {item.keterangan_foto && (
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                      {item.keterangan_foto}
                    </p>
                  )}
                </div>

                {canManage && (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="px-2 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="px-2 py-1 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Lightbox */}
      {lightboxItem && lightboxItem.media_url && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/90 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="max-w-3xl w-full modal-3d rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#0B1F3A]">
                  {lightboxItem.judul_album}
                </h3>
                <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {lightboxItem.tanggal_dokumentasi}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={resolveApiUrl(lightboxItem.media_url)}
              alt={lightboxItem.judul_album}
              referrerPolicy="no-referrer"
              className="w-full max-h-[70vh] object-contain bg-slate-950"
            />
            {(lightboxItem.keterangan_foto || lightboxItem.deskripsi) && (
              <div className="p-4 text-xs text-slate-700">
                {lightboxItem.keterangan_foto || lightboxItem.deskripsi}
              </div>
            )}
          </div>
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
                {editing ? 'Edit Dokumentasi Foto' : 'Unggah Foto Kegiatan'}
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

              {!editing && (
                <div className="p-3 rounded-xl track-3d space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0B1F3A]">
                      Pilih File Foto (JPG, PNG, WEBP maks 5 MB) *
                    </span>
                    <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-navy text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#E3B857]" />
                      <span>{uploading ? 'Mengunggah...' : 'Pilih Foto'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleUploadImage(e)}
                        disabled={uploading}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  {form.media_url && (
                    <img
                      src={resolveApiUrl(form.media_url)}
                      alt="Preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-36 object-cover rounded-xl border border-slate-300"
                    />
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Judul Album / Kegiatan *
                </label>
                <input
                  type="text"
                  required
                  value={form.judul_album}
                  onChange={(e) => setForm({ ...form, judul_album: e.target.value })}
                  placeholder="Contoh: Penanaman 100 Pohon di Bukit Rimba"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Kategori
                  </label>
                  <select
                    value={form.kategori}
                    onChange={(e) => setForm({ ...form, kategori: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  >
                    <option value="Kegiatan Dusun">Kegiatan Dusun</option>
                    <option value="Lingkungan & Alam">Lingkungan &amp; Alam</option>
                    <option value="Olahraga & Pemuda">Olahraga &amp; Pemuda</option>
                    <option value="Rapat & Musyawarah">Rapat &amp; Musyawarah</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Dokumentasi *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.tanggal_dokumentasi}
                    onChange={(e) => setForm({ ...form, tanggal_dokumentasi: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Keterangan Foto
                </label>
                <input
                  type="text"
                  value={form.keterangan_foto}
                  onChange={(e) => setForm({ ...form, keterangan_foto: e.target.value })}
                  placeholder="Catatan singkat foto ini"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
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
                  {saving ? 'Menyimpan...' : 'Simpan Foto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Foto Galeri?"
        description={`Foto "${deleteTarget?.judul_album}" akan dihapus permanen dari galeri.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
