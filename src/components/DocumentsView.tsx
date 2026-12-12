import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Edit3, FileArchive, Lock, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadAuthenticatedFile, uploadFileToServer } from '../lib/upload';
import {
  DOKUMEN_KATEGORI_OPTIONS,
  type AuthUser,
  type DokumenKategori,
  type DokumenRecord,
} from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface DocumentsViewProps {
  currentUser: AuthUser;
}

interface DokFormState {
  judul: string;
  kategori: DokumenKategori;
  nomor_dokumen: string;
  tanggal_dokumen: string;
  versi: string;
  deskripsi: string;
  visibilitas: 'semua' | 'pengurus' | 'ketua';
  file_name: string;
  mime_type: string;
  file_size: number | null;
  file_url: string;
  drive_file_id: string;
}

const EMPTY_FORM: DokFormState = {
  judul: '',
  kategori: 'AD/ART',
  nomor_dokumen: '',
  tanggal_dokumen: new Date().toISOString().slice(0, 10),
  versi: 'v1.0',
  deskripsi: '',
  visibilitas: 'semua',
  file_name: '',
  mime_type: '',
  file_size: null,
  file_url: '',
  drive_file_id: '',
};

export function DocumentsView({ currentUser }: DocumentsViewProps) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<DokumenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState('Semua');
  const [q, setQ] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DokumenRecord | null>(null);
  const [form, setForm] = useState<DokFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<DokumenRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadDocs() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getDokumen({
        kategori: kategoriFilter,
        q: q.trim() || undefined,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat dokumen organisasi.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadDocs(), 200);
    return () => clearTimeout(t);
  }, [kategoriFilter, q]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(doc: DokumenRecord) {
    setEditing(doc);
    setForm({
      judul: doc.judul,
      kategori: doc.kategori,
      nomor_dokumen: doc.nomor_dokumen || '',
      tanggal_dokumen: doc.tanggal_dokumen || new Date().toISOString().slice(0, 10),
      versi: doc.versi || 'v1.0',
      deskripsi: doc.deskripsi || '',
      visibilitas: doc.visibilitas,
      file_name: doc.file_name || '',
      mime_type: doc.mime_type || '',
      file_size: doc.file_size,
      file_url: doc.file_url || '',
      drive_file_id: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'dokumen', false);
      setForm((prev) => ({
        ...prev,
        file_name: uploaded.file_name,
        mime_type: uploaded.mime_type,
        file_size: uploaded.file_size,
        file_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah dokumen.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!form.judul.trim()) {
      setFormErr('Judul dokumen wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        judul: form.judul.trim(),
        kategori: form.kategori,
        nomor_dokumen: form.nomor_dokumen.trim() || null,
        tanggal_dokumen: form.tanggal_dokumen || null,
        versi: form.versi.trim() || 'v1.0',
        deskripsi: form.deskripsi.trim() || null,
        visibilitas: form.visibilitas,
        file_name: form.file_name || null,
        mime_type: form.mime_type || null,
        file_size: form.file_size,
        file_url: form.file_url || null,
        drive_file_id: form.drive_file_id || null,
      };
      if (editing) {
        await api.updateDokumen(editing.id, payload);
        setNotice(`Dokumen "${form.judul.trim()}" diperbarui.`);
      } else {
        await api.createDokumen(payload);
        setNotice(`Dokumen "${form.judul.trim()}" berhasil diarsipkan.`);
      }
      setModalOpen(false);
      await loadDocs();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan dokumen.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDokumen(deleteTarget.id);
      setNotice(`Dokumen "${deleteTarget.judul}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus dokumen.');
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
            Dokumen Organisasi
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Arsip AD/ART, SK Kepengurusan, peraturan, proposal, dan laporan kegiatan
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Unggah Dokumen</span>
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

      <div className="rounded-2xl card-3d p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari judul, nomor dokumen, deskripsi..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>
        <select
          aria-label="Filter kategori dokumen"
          value={kategoriFilter}
          onChange={(e) => setKategoriFilter(e.target.value)}
          className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm text-[#0B1F3A]"
        >
          <option value="Semua">Semua Kategori</option>
          {DOKUMEN_KATEGORI_OPTIONS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-24 rounded-2xl card-3d animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl card-3d p-8 text-center">
          <FileArchive className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada dokumen terarsip</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Dokumen resmi organisasi yang sesuai hak akses Anda akan tampil di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((doc) => (
            <article
              key={doc.id}
              className="rounded-2xl card-3d card-3d-hover p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-[#96701D]">
                      {doc.kategori} · {doc.versi}
                      {doc.tanggal_dokumen ? ` · ${doc.tanggal_dokumen}` : ''}
                    </p>
                    <h2 className="font-display text-base font-bold text-[#0B1F3A]">{doc.judul}</h2>
                  </div>
                  {doc.visibilitas !== 'semua' && (
                    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 shrink-0">
                      <Lock className="w-3 h-3" />
                      {doc.visibilitas === 'ketua' ? 'Khusus Ketua' : 'Pengurus'}
                    </span>
                  )}
                </div>
                {doc.nomor_dokumen && (
                  <p className="text-[11px] font-mono text-slate-500">No: {doc.nomor_dokumen}</p>
                )}
                {doc.deskripsi && <p className="text-xs text-slate-600">{doc.deskripsi}</p>}
              </div>

              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                {doc.file_url ? (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthenticatedFile(
                        doc.file_url!,
                        doc.file_name || `${doc.judul}.pdf`
                      ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal unduh.'))
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg btn-3d-navy text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#E3B857]" />
                    <span>Unduh {doc.file_size ? `(${(doc.file_size / 1024).toFixed(0)} KB)` : ''}</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Hanya metadata</span>
                )}

                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(doc)}
                      className="px-2 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(doc)}
                      className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editing ? 'Edit Dokumen Organisasi' : 'Unggah Dokumen Baru'}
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
                  Judul Dokumen *
                </label>
                <input
                  type="text"
                  required
                  value={form.judul}
                  onChange={(e) => setForm({ ...form, judul: e.target.value })}
                  placeholder="Contoh: AD/ART Karang Taruna GENERASI PUTRA RIMBA"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Kategori *
                  </label>
                  <select
                    value={form.kategori}
                    onChange={(e) =>
                      setForm({ ...form, kategori: e.target.value as DokumenKategori })
                    }
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  >
                    {DOKUMEN_KATEGORI_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Hak Akses / Visibilitas
                  </label>
                  <select
                    value={form.visibilitas}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        visibilitas: e.target.value as 'semua' | 'pengurus' | 'ketua',
                      })
                    }
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  >
                    <option value="semua">Semua Anggota</option>
                    <option value="pengurus">Ketua &amp; Pengurus</option>
                    {currentUser.role === 'ketua' && <option value="ketua">Khusus Ketua</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nomor Dokumen
                  </label>
                  <input
                    type="text"
                    value={form.nomor_dokumen}
                    onChange={(e) => setForm({ ...form, nomor_dokumen: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Versi</label>
                    <input
                      type="text"
                      value={form.versi}
                      onChange={(e) => setForm({ ...form, versi: e.target.value })}
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Tanggal
                    </label>
                    <input
                      type="date"
                      value={form.tanggal_dokumen}
                      onChange={(e) => setForm({ ...form, tanggal_dokumen: e.target.value })}
                      className="w-full min-h-[40px] rounded-xl input-3d px-2 text-xs"
                    />
                  </div>
                </div>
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

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#0B1F3A] truncate">
                  {form.file_name || 'Pilih File PDF/Word/Excel/Gambar (Maks 5 MB)'}
                </span>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Pilih File'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.xls,.xlsx"
                    onChange={(e) => void handleFileUpload(e)}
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
                  {saving ? 'Menyimpan...' : 'Simpan Dokumen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Dokumen?"
        description={`Dokumen "${deleteTarget?.judul}" akan dihapus permanen beserta filenya.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
