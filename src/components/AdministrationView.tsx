import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Edit3, FileText, Mail, Plus, Search, Send, Trash2, Upload, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadAuthenticatedFile, uploadFileToServer } from '../lib/upload';
import type { SuratKeluarRecord, SuratMasukRecord } from '../types/app';
import { ConfirmModal } from './ConfirmModal';

export function AdministrationView() {
  const [tab, setTab] = useState<'masuk' | 'keluar'>('masuk');
  const [masukItems, setMasukItems] = useState<SuratMasukRecord[]>([]);
  const [keluarItems, setKeluarItems] = useState<SuratKeluarRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMasuk, setEditingMasuk] = useState<SuratMasukRecord | null>(null);
  const [editingKeluar, setEditingKeluar] = useState<SuratKeluarRecord | null>(null);

  const [nomorSurat, setNomorSurat] = useState('');
  const [tanggalSurat, setTanggalSurat] = useState(new Date().toISOString().slice(0, 10));
  const [tanggalDiterima, setTanggalDiterima] = useState(new Date().toISOString().slice(0, 10));
  const [pihak, setPihak] = useState('');
  const [perihal, setPerihal] = useState('');
  const [ringkasan, setRingkasan] = useState('');
  const [penanggungJawab, setPenanggungJawab] = useState('');
  const [status, setStatus] = useState('Diterima');
  const [lampiranNama, setLampiranNama] = useState('');
  const [lampiranUrl, setLampiranUrl] = useState('');
  const [driveFileId, setDriveFileId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<{ type: 'masuk' | 'keluar'; id: number; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadSurat() {
    setLoading(true);
    setError('');
    try {
      const [mRes, kRes] = await Promise.all([
        api.getSuratMasuk(q.trim() || undefined),
        api.getSuratKeluar(q.trim() || undefined),
      ]);
      setMasukItems(mRes.items);
      setKeluarItems(kRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat arsip surat.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadSurat(), 200);
    return () => clearTimeout(t);
  }, [q]);

  function openAdd() {
    setEditingMasuk(null);
    setEditingKeluar(null);
    const today = new Date().toISOString().slice(0, 10);
    setNomorSurat(
      tab === 'keluar'
        ? `${String(keluarItems.length + 1).padStart(3, '0')}/GPR-KT/${new Date().getFullYear()}`
        : ''
    );
    setTanggalSurat(today);
    setTanggalDiterima(today);
    setPihak('');
    setPerihal('');
    setRingkasan('');
    setPenanggungJawab('');
    setStatus(tab === 'masuk' ? 'Diterima' : 'Terkirim');
    setLampiranNama('');
    setLampiranUrl('');
    setDriveFileId('');
    setFormErr('');
    setModalOpen(true);
  }

  function openEditMasuk(item: SuratMasukRecord) {
    setEditingMasuk(item);
    setEditingKeluar(null);
    setNomorSurat(item.nomor_surat);
    setTanggalSurat(item.tanggal_surat);
    setTanggalDiterima(item.tanggal_diterima);
    setPihak(item.pengirim);
    setPerihal(item.perihal);
    setRingkasan(item.ringkasan || '');
    setStatus(item.status);
    setLampiranNama(item.lampiran_nama || '');
    setLampiranUrl(item.lampiran_url || '');
    setDriveFileId('');
    setFormErr('');
    setModalOpen(true);
  }

  function openEditKeluar(item: SuratKeluarRecord) {
    setEditingKeluar(item);
    setEditingMasuk(null);
    setNomorSurat(item.nomor_surat);
    setTanggalSurat(item.tanggal_surat);
    setPihak(item.tujuan);
    setPerihal(item.perihal);
    setRingkasan(item.ringkasan || '');
    setPenanggungJawab(item.penanggung_jawab || '');
    setStatus(item.status);
    setLampiranNama(item.lampiran_nama || '');
    setLampiranUrl(item.lampiran_url || '');
    setDriveFileId('');
    setFormErr('');
    setModalOpen(true);
  }

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'surat', false);
      setLampiranNama(uploaded.file_name);
      setLampiranUrl(uploaded.file_url);
      setDriveFileId(uploaded.drive_file_id || '');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah lampiran surat.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!pihak.trim() || !perihal.trim() || (tab === 'masuk' && !nomorSurat.trim())) {
      setFormErr('Nomor surat, pihak terkait, dan perihal wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      if (tab === 'masuk') {
        const payload = {
          nomor_surat: nomorSurat.trim(),
          tanggal_surat: tanggalSurat,
          tanggal_diterima: tanggalDiterima || tanggalSurat,
          pengirim: pihak.trim(),
          perihal: perihal.trim(),
          ringkasan: ringkasan.trim() || null,
          status,
          lampiran_nama: lampiranNama || null,
          lampiran_url: lampiranUrl || null,
          drive_file_id: driveFileId || null,
        };
        if (editingMasuk) {
          await api.updateSuratMasuk(editingMasuk.id, payload);
          setNotice(`Surat masuk ${nomorSurat} diperbarui.`);
        } else {
          await api.createSuratMasuk(payload);
          setNotice(`Surat masuk ${nomorSurat} dicatat.`);
        }
      } else {
        const payload = {
          nomor_surat: nomorSurat.trim(),
          tanggal_surat: tanggalSurat,
          tujuan: pihak.trim(),
          perihal: perihal.trim(),
          ringkasan: ringkasan.trim() || null,
          penanggung_jawab: penanggungJawab.trim() || null,
          status,
          lampiran_nama: lampiranNama || null,
          lampiran_url: lampiranUrl || null,
          drive_file_id: driveFileId || null,
        };
        if (editingKeluar) {
          await api.updateSuratKeluar(editingKeluar.id, payload);
          setNotice(`Surat keluar ${nomorSurat} diperbarui.`);
        } else {
          await api.createSuratKeluar(payload);
          setNotice(`Surat keluar ${nomorSurat} dicatat.`);
        }
      }
      setModalOpen(false);
      await loadSurat();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan surat.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'masuk') {
        await api.deleteSuratMasuk(deleteTarget.id);
      } else {
        await api.deleteSuratKeluar(deleteTarget.id);
      }
      setNotice(`Arsip surat "${deleteTarget.label}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadSurat();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus surat.');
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
            Administrasi &amp; Persuratan
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Pencatatan surat masuk, surat keluar, penomoran otomatis, dan arsip lampiran
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>{tab === 'masuk' ? 'Catat Surat Masuk' : 'Buat Surat Keluar'}</span>
        </button>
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

      <div className="rounded-2xl card-3d p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nomor surat, pengirim/tujuan, perihal..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>

        <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('masuk')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              tab === 'masuk'
                ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                : 'text-slate-600 hover:text-[#0B1F3A]'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Surat Masuk ({masukItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('keluar')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              tab === 'keluar'
                ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                : 'text-slate-600 hover:text-[#0B1F3A]'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Surat Keluar ({keluarItems.length})</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : tab === 'masuk' ? (
          masukItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada catatan surat masuk.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {masukItems.map((item) => (
                <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[#9E7621]">{item.nomor_surat}</span>
                      <span className="text-slate-400">·</span>
                      <span className="tabular-nums text-slate-500">
                        Diterima {item.tanggal_diterima}
                      </span>
                      <span className="rounded px-1.5 py-0.5 bg-slate-100 text-slate-700 font-semibold">
                        {item.status}
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-[#0B1F3A]">{item.perihal}</h2>
                    <p className="text-xs text-slate-600">Dari: {item.pengirim}</p>
                    {item.ringkasan && <p className="text-xs text-slate-500">{item.ringkasan}</p>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.lampiran_url && (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadAuthenticatedFile(
                            item.lampiran_url!,
                            item.lampiran_nama || `surat-masuk-${item.id}`
                          ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal unduh.'))
                        }
                        className="px-2.5 py-1.5 rounded-lg btn-3d-secondary text-xs font-medium text-[#0B1F3A] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Lampiran</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditMasuk(item)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ type: 'masuk', id: item.id, label: item.nomor_surat })
                      }
                      className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : keluarItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada catatan surat keluar.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {keluarItems.map((item) => (
              <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold text-[#9E7621]">{item.nomor_surat}</span>
                    <span className="text-slate-400">·</span>
                    <span className="tabular-nums text-slate-500">{item.tanggal_surat}</span>
                    <span className="rounded px-1.5 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                      {item.status}
                    </span>
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1F3A]">{item.perihal}</h2>
                  <p className="text-xs text-slate-600">
                    Tujuan: {item.tujuan}
                    {item.penanggung_jawab ? ` · PJ: ${item.penanggung_jawab}` : ''}
                  </p>
                  {item.ringkasan && <p className="text-xs text-slate-500">{item.ringkasan}</p>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.lampiran_url && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadAuthenticatedFile(
                          item.lampiran_url!,
                          item.lampiran_nama || `surat-keluar-${item.id}`
                        ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal unduh.'))
                      }
                      className="px-2.5 py-1.5 rounded-lg btn-3d-secondary text-xs font-medium text-[#0B1F3A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>File</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditKeluar(item)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({ type: 'keluar', id: item.id, label: item.nomor_surat })
                    }
                    className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {tab === 'masuk'
                  ? editingMasuk
                    ? 'Edit Surat Masuk'
                    : 'Catat Surat Masuk'
                  : editingKeluar
                    ? 'Edit Surat Keluar'
                    : 'Catat Surat Keluar'}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nomor Surat *
                  </label>
                  <input
                    type="text"
                    required
                    value={nomorSurat}
                    onChange={(e) => setNomorSurat(e.target.value)}
                    placeholder="001/GPR-KT/2026"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Surat *
                  </label>
                  <input
                    type="date"
                    required
                    value={tanggalSurat}
                    onChange={(e) => setTanggalSurat(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
              </div>

              {tab === 'masuk' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Diterima
                  </label>
                  <input
                    type="date"
                    value={tanggalDiterima}
                    onChange={(e) => setTanggalDiterima(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  {tab === 'masuk' ? 'Pengirim *' : 'Tujuan Surat *'}
                </label>
                <input
                  type="text"
                  required
                  value={pihak}
                  onChange={(e) => setPihak(e.target.value)}
                  placeholder={tab === 'masuk' ? 'Pemerintah Desa / Lembaga' : 'Kepala Dusun / Warga'}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Perihal *</label>
                <input
                  type="text"
                  required
                  value={perihal}
                  onChange={(e) => setPerihal(e.target.value)}
                  placeholder="Pokok isi surat"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  >
                    {tab === 'masuk' ? (
                      <>
                        <option value="Diterima">Diterima</option>
                        <option value="Ditindaklanjuti">Ditindaklanjuti</option>
                        <option value="Diarsipkan">Diarsipkan</option>
                      </>
                    ) : (
                      <>
                        <option value="Terkirim">Terkirim</option>
                        <option value="Draft">Draft</option>
                        <option value="Diarsipkan">Diarsipkan</option>
                      </>
                    )}
                  </select>
                </div>
                {tab === 'keluar' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Penanggung Jawab
                    </label>
                    <input
                      type="text"
                      value={penanggungJawab}
                      onChange={(e) => setPenanggungJawab(e.target.value)}
                      placeholder="Sekretaris / Ketua"
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Ringkasan</label>
                <textarea
                  rows={2}
                  value={ringkasan}
                  onChange={(e) => setRingkasan(e.target.value)}
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-[#96701D] shrink-0" />
                  <span className="text-xs font-medium text-[#0B1F3A] truncate">
                    {lampiranNama || 'Lampiran Scan/PDF Surat (Opsional)'}
                  </span>
                </div>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Unggah'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx"
                    onChange={(e) => void handleUpload(e)}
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
                  {saving ? 'Menyimpan...' : 'Simpan Surat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Arsip Surat?"
        description={`Surat "${deleteTarget?.label}" akan dihapus permanen beserta file lampirannya.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
