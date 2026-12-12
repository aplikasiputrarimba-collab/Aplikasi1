import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Download,
  Edit3,
  FileText,
  History,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadAuthenticatedFile, uploadFileToServer } from '../lib/upload';
import type {
  AuthUser,
  KasLaporanSummary,
  KasLogRecord,
  KasRecord,
  KategoriKasRecord,
} from '../types/app';

interface KasFinanceViewProps {
  currentUser: AuthUser;
}

interface KasFormState {
  jenis: 'masuk' | 'keluar';
  kategori: string;
  kategori_id: string;
  tanggal_transaksi: string;
  nominal: string;
  keterangan: string;
  sumber_atau_tujuan: string;
  penanggung_jawab: string;
  bukti_url: string;
  drive_file_id: string;
  alasan: string;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function KasFinanceView({ currentUser }: KasFinanceViewProps) {
  const canEdit = currentUser.role === 'ketua' || currentUser.role === 'bendahara';

  const [tab, setTab] = useState<'transaksi' | 'laporan'>('transaksi');
  const [items, setItems] = useState<KasRecord[]>([]);
  const [categories, setCategories] = useState<KategoriKasRecord[]>([]);
  const [summary, setSummary] = useState({
    totalMasuk: 0,
    totalKeluar: 0,
    bulanMasuk: 0,
    bulanKeluar: 0,
    saldo: 0,
  });
  const [aksesMode, setAksesMode] = useState<'semua' | 'ringkasan'>('semua');
  const [blockedMessage, setBlockedMessage] = useState('');

  const [laporan, setLaporan] = useState<KasLaporanSummary | null>(null);
  const [tahunLaporan, setTahunLaporan] = useState(String(new Date().getFullYear()));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [q, setQ] = useState('');
  const [jenisFilter, setJenisFilter] = useState('Semua');
  const [kategoriFilter, setKategoriFilter] = useState('Semua');
  const [startFilter, setStartFilter] = useState('');
  const [endFilter, setEndFilter] = useState('');

  // Form modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<KasRecord | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [form, setForm] = useState<KasFormState>({
    jenis: 'masuk',
    kategori: '',
    kategori_id: '',
    tanggal_transaksi: new Date().toISOString().slice(0, 10),
    nominal: '',
    keterangan: '',
    sumber_atau_tujuan: '',
    penanggung_jawab: currentUser.anggota?.nama_lengkap || currentUser.username,
    bukti_url: '',
    drive_file_id: '',
    alasan: '',
  });
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  // Reversal modal
  const [reverseTarget, setReverseTarget] = useState<KasRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseErr, setReverseErr] = useState('');

  // Audit log modal
  const [logTarget, setLogTarget] = useState<KasRecord | null>(null);
  const [kasLogs, setKasLogs] = useState<KasLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  async function loadCategories() {
    try {
      const res = await api.getKasKategori();
      setCategories(res.categories);
    } catch {
      // abaikan
    }
  }

  async function loadKas() {
    setLoading(true);
    setError('');
    setBlockedMessage('');
    try {
      const res = await api.getKas({
        q: q.trim() || undefined,
        jenis: jenisFilter,
        kategori: kategoriFilter,
        start: startFilter || undefined,
        end: endFilter || undefined,
      });
      setItems(res.items);
      setSummary(res.summary);
      setAksesMode(res.aksesMode);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setBlockedMessage(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : 'Gagal memuat data kas.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadLaporan() {
    try {
      const res = await api.getKasLaporan(tahunLaporan);
      setLaporan(res);
    } catch {
      // abaikan jika ditutup
    }
  }

  useEffect(() => {
    void loadCategories();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadKas(), 200);
    return () => clearTimeout(t);
  }, [q, jenisFilter, kategoriFilter, startFilter, endFilter]);

  useEffect(() => {
    if (tab === 'laporan') {
      void loadLaporan();
    }
  }, [tab, tahunLaporan]);

  function openAdd(jenis: 'masuk' | 'keluar') {
    const matchingCats = categories.filter((c) => c.jenis === jenis);
    const firstCat = matchingCats[0];
    setEditing(null);
    setIdempotencyKey(`kas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setForm({
      jenis,
      kategori: firstCat?.nama || (jenis === 'masuk' ? 'Iuran Anggota' : 'Operasional Kegiatan'),
      kategori_id: firstCat ? String(firstCat.id) : '',
      tanggal_transaksi: new Date().toISOString().slice(0, 10),
      nominal: '',
      keterangan: '',
      sumber_atau_tujuan: '',
      penanggung_jawab: currentUser.anggota?.nama_lengkap || currentUser.username,
      bukti_url: '',
      drive_file_id: '',
      alasan: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: KasRecord) {
    if (item.jenis === 'penyesuaian' || item.status === 'dibatalkan') return;
    setEditing(item);
    setForm({
      jenis: item.jenis,
      kategori: item.kategori,
      kategori_id: item.kategori_id ? String(item.kategori_id) : '',
      tanggal_transaksi: item.tanggal_transaksi,
      nominal: String(item.nominal),
      keterangan: item.keterangan,
      sumber_atau_tujuan: item.sumber_atau_tujuan || '',
      penanggung_jawab: item.penanggung_jawab || '',
      bukti_url: item.bukti_url || '',
      drive_file_id: '',
      alasan: '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function handleAddCategory() {
    if (!newCategoryName.trim()) return;
    setAddingCat(true);
    try {
      const res = await api.createKasKategori({
        nama: newCategoryName.trim(),
        jenis: form.jenis,
      });
      await loadCategories();
      setForm((prev) => ({
        ...prev,
        kategori: newCategoryName.trim(),
        kategori_id: String(res.id),
      }));
      setNewCategoryName('');
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menambah kategori.');
    } finally {
      setAddingCat(false);
    }
  }

  async function handleUploadProof(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr('');
    setUploading(true);
    try {
      const uploaded = await uploadFileToServer(file, 'bukti_kas', false);
      setForm((prev) => ({
        ...prev,
        bukti_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id || '',
      }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal mengunggah bukti transaksi.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    const nominal = Math.round(Number(form.nominal) || 0);
    if (nominal <= 0 || !form.keterangan.trim() || !form.kategori.trim()) {
      setFormErr('Kategori, nominal (> 0), dan keterangan wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        jenis: form.jenis,
        kategori: form.kategori.trim(),
        kategori_id: form.kategori_id ? Number(form.kategori_id) : null,
        tanggal_transaksi: form.tanggal_transaksi,
        nominal,
        keterangan: form.keterangan.trim(),
        sumber_atau_tujuan: form.sumber_atau_tujuan.trim() || null,
        penanggung_jawab: form.penanggung_jawab.trim() || null,
        bukti_url: form.bukti_url || null,
        drive_file_id: form.drive_file_id || null,
      };
      if (editing) {
        payload.alasan = form.alasan.trim() || 'Pembaruan rincian transaksi';
        await api.updateKas(editing.id, payload);
        setNotice('Transaksi kas berhasil diperbarui dan tercatat di log audit.');
      } else {
        payload.idempotency_key = idempotencyKey;
        await api.createKas(payload);
        setNotice(
          `Transaksi kas ${form.jenis === 'masuk' ? 'masuk' : 'keluar'} sebesar ${formatRupiah(nominal)} berhasil dicatat.`
        );
      }
      setModalOpen(false);
      await loadKas();
      if (tab === 'laporan') await loadLaporan();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan transaksi kas.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReverse(e: FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    setReverseErr('');
    if (reverseReason.trim().length < 4) {
      setReverseErr('Alasan pembatalan/pembalikan minimal 4 karakter.');
      return;
    }
    setReversing(true);
    try {
      await api.reverseKas(reverseTarget.id, reverseReason.trim());
      setNotice(`Transaksi ${reverseTarget.nomor_transaksi || `#${reverseTarget.id}`} telah dibalikkan.`);
      setReverseTarget(null);
      setReverseReason('');
      await loadKas();
      if (tab === 'laporan') await loadLaporan();
    } catch (err) {
      setReverseErr(err instanceof ApiError ? err.message : 'Gagal membalikkan transaksi.');
    } finally {
      setReversing(false);
    }
  }

  async function openLogs(item: KasRecord) {
    setLogTarget(item);
    setLoadingLogs(true);
    try {
      const res = await api.getKasLogs(item.id);
      setKasLogs(res.logs);
    } catch {
      setKasLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }

  const jenisCats = categories.filter((c) => c.jenis === form.jenis);

  if (blockedMessage) {
    return (
      <div className="rounded-2xl card-3d p-6 text-center max-w-lg mx-auto">
        <Wallet className="w-8 h-8 text-slate-400 mx-auto" />
        <h1 className="mt-2 font-display text-lg font-bold text-[#0B1F3A]">Kas Organisasi</h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-600">{blockedMessage}</p>
      </div>
    );
  }

  const maxMonthlyVal = Math.max(
    1,
    ...(laporan?.perBulan.map((b) => Math.max(b.masuk, b.keluar)) || [1])
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Kas &amp; Keuangan Organisasi
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Pencatatan pemasukan, pengeluaran, jurnal pembalikan, dan laporan kas Karang Taruna
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center gap-1 p-0.5 track-3d rounded-xl">
            <button
              type="button"
              onClick={() => setTab('transaksi')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                tab === 'transaksi'
                  ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                  : 'text-slate-600 hover:text-[#0B1F3A]'
              }`}
            >
              Transaksi Kas
            </button>
            <button
              type="button"
              onClick={() => setTab('laporan')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                tab === 'laporan'
                  ? 'bg-gradient-to-b from-[#173864] to-[#0B1F3A] text-white shadow-[0_2px_5px_rgba(11,31,58,0.28)]'
                  : 'text-slate-600 hover:text-[#0B1F3A]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Laporan</span>
            </button>
          </div>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openAdd('masuk')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Kas Masuk</span>
              </button>
              <button
                type="button"
                onClick={() => openAdd('keluar')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl btn-3d-navy text-white font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#E3B857]" />
                <span>Kas Keluar</span>
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 flex items-center justify-between print:hidden">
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

      {/* Ringkasan Saldo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl card-3d-navy text-white p-3.5 sm:p-4">
          <p className="text-[11px] text-slate-300">Saldo Kas Saat Ini</p>
          <p className="mt-1.5 font-mono tabular-nums text-base sm:text-xl font-bold text-[#E3B857]">
            {formatRupiah(summary.saldo)}
          </p>
        </div>
        <div className="rounded-2xl card-3d card-3d-hover p-3.5 sm:p-4">
          <p className="text-[11px] text-slate-500">Total Pemasukan Sah</p>
          <p className="mt-1.5 font-mono tabular-nums text-base sm:text-xl font-bold text-emerald-700">
            {formatRupiah(summary.totalMasuk)}
          </p>
        </div>
        <div className="rounded-2xl card-3d card-3d-hover p-3.5 sm:p-4">
          <p className="text-[11px] text-slate-500">Total Pengeluaran Sah</p>
          <p className="mt-1.5 font-mono tabular-nums text-base sm:text-xl font-bold text-red-700">
            {formatRupiah(summary.totalKeluar)}
          </p>
        </div>
        <div className="rounded-2xl card-3d card-3d-hover p-3.5 sm:p-4">
          <p className="text-[11px] text-slate-500">Arus Bulan Ini</p>
          <p className="mt-1.5 font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0B1F3A]">
            +{formatRupiah(summary.bulanMasuk)} / -{formatRupiah(summary.bulanKeluar)}
          </p>
        </div>
      </div>

      {tab === 'transaksi' ? (
        aksesMode === 'ringkasan' && !canEdit ? (
          <div className="rounded-2xl card-3d p-6 text-center text-xs sm:text-sm text-slate-600">
            Kebijakan organisasi saat ini menampilkan ringkasan total saldo untuk anggota. Rincian per
            transaksi dikelola oleh Ketua dan Bendahara.
          </div>
        ) : (
          <>
            <div className="rounded-2xl card-3d p-3.5 space-y-2.5 print:hidden">
              <div className="flex flex-col md:flex-row md:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Cari nomor, kategori, keterangan, sumber..."
                    className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
                  />
                </div>
                <select
                  aria-label="Filter jenis transaksi"
                  value={jenisFilter}
                  onChange={(e) => setJenisFilter(e.target.value)}
                  className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm"
                >
                  <option value="Semua">Semua Jenis</option>
                  <option value="masuk">Kas Masuk</option>
                  <option value="keluar">Kas Keluar</option>
                  <option value="penyesuaian">Pembalikan</option>
                </select>
                <select
                  aria-label="Filter kategori kas"
                  value={kategoriFilter}
                  onChange={(e) => setKategoriFilter(e.target.value)}
                  className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm"
                >
                  <option value="Semua">Semua Kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.nama}>
                      {c.nama} ({c.jenis})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-500">Periode:</span>
                  <input
                    type="date"
                    aria-label="Tanggal awal"
                    value={startFilter}
                    onChange={(e) => setStartFilter(e.target.value)}
                    className="min-h-[34px] rounded-lg input-3d px-2 text-xs"
                  />
                  <span className="text-slate-400">s/d</span>
                  <input
                    type="date"
                    aria-label="Tanggal akhir"
                    value={endFilter}
                    onChange={(e) => setEndFilter(e.target.value)}
                    className="min-h-[34px] rounded-lg input-3d px-2 text-xs"
                  />
                </div>

                {canEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthenticatedFile(
                        '/api/kas/export',
                        'laporan-kas-generasi-putra-rimba.csv'
                      ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal ekspor.'))
                    }
                    className="min-h-[34px] px-3 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#96701D]" />
                    <span>Ekspor CSV</span>
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-2xl card-3d overflow-hidden">
              {loading ? (
                <div className="p-4 space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada transaksi kas yang tercatat sesuai filter.
                </div>
              ) : (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-[#F4F6F9] text-xs font-semibold text-[#0B1F3A]">
                          <th className="py-3 px-4">Tanggal &amp; Nomor</th>
                          <th className="py-3 px-3">Kategori &amp; Keterangan</th>
                          <th className="py-3 px-3">Sumber / Tujuan</th>
                          <th className="py-3 px-3 text-right">Nominal</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-4 text-right print:hidden">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {items.map((item) => (
                          <tr key={item.id} className="hover:bg-[#F4F6F9]/50">
                            <td className="py-2.5 px-4">
                              <p className="font-mono tabular-nums text-xs font-semibold text-[#0B1F3A]">
                                {item.tanggal_transaksi}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {item.nomor_transaksi || `#${item.id}`}
                              </p>
                            </td>
                            <td className="py-2.5 px-3">
                              <p className="font-semibold text-[#0B1F3A] inline-flex items-center gap-1">
                                {item.jenis === 'masuk' ? (
                                  <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
                                ) : item.jenis === 'keluar' ? (
                                  <ArrowUpRight className="w-3.5 h-3.5 text-red-700" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                                )}
                                <span>{item.kategori}</span>
                              </p>
                              <p className="text-xs text-slate-600">{item.keterangan}</p>
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600">
                              <p>{item.sumber_atau_tujuan || '—'}</p>
                              <p className="text-[11px] text-slate-400">
                                PJ: {item.penanggung_jawab || item.created_by_username || '—'}
                              </p>
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                                item.status === 'dibatalkan'
                                  ? 'line-through text-slate-400'
                                  : item.jenis === 'masuk'
                                    ? 'text-emerald-700'
                                    : item.jenis === 'keluar'
                                      ? 'text-red-700'
                                      : 'text-slate-600'
                              }`}
                            >
                              {item.jenis === 'masuk' ? '+' : item.jenis === 'keluar' ? '-' : ''}
                              {formatRupiah(item.nominal)}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                  item.status === 'dibatalkan'
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : item.jenis === 'penyesuaian'
                                      ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                }`}
                              >
                                {item.jenis === 'penyesuaian'
                                  ? 'Pembalikan'
                                  : item.status === 'dibatalkan'
                                    ? 'Dibatalkan'
                                    : 'Sah'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right print:hidden">
                              <div className="inline-flex items-center gap-1">
                                {item.bukti_url && (
                                  <button
                                    type="button"
                                    title="Unduh bukti transaksi"
                                    onClick={() =>
                                      void downloadAuthenticatedFile(
                                        item.bukti_url!,
                                        `bukti-${item.nomor_transaksi || item.id}`
                                      ).catch((err) =>
                                        setError(err instanceof Error ? err.message : 'Gagal unduh.')
                                      )
                                    }
                                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canEdit && (
                                  <button
                                    type="button"
                                    title="Riwayat audit transaksi"
                                    onClick={() => void openLogs(item)}
                                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <History className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canEdit && item.status === 'sah' && item.jenis !== 'penyesuaian' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openEdit(item)}
                                      className="px-2 py-1 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-slate-100 cursor-pointer"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReverseTarget(item);
                                        setReverseReason('');
                                        setReverseErr('');
                                      }}
                                      className="px-2 py-1 rounded-lg text-xs font-medium text-amber-800 hover:bg-amber-50 cursor-pointer"
                                    >
                                      Balikkan
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Compact Cards */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {items.map((item) => (
                      <div key={item.id} className="p-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0B1F3A] truncate">
                              {item.kategori}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              {item.tanggal_transaksi} · {item.nomor_transaksi || `#${item.id}`}
                            </p>
                          </div>
                          <span
                            className={`font-mono tabular-nums text-xs font-bold shrink-0 ${
                              item.status === 'dibatalkan'
                                ? 'line-through text-slate-400'
                                : item.jenis === 'masuk'
                                  ? 'text-emerald-700'
                                  : item.jenis === 'keluar'
                                    ? 'text-red-700'
                                    : 'text-slate-600'
                            }`}
                          >
                            {item.jenis === 'masuk' ? '+' : item.jenis === 'keluar' ? '-' : ''}
                            {formatRupiah(item.nominal)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{item.keterangan}</p>
                        {canEdit && item.status === 'sah' && item.jenis !== 'penyesuaian' && (
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="px-2.5 py-1 rounded-lg btn-3d-secondary text-xs font-medium text-[#0B1F3A]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setReverseTarget(item)}
                              className="px-2.5 py-1 rounded-lg btn-3d-secondary text-xs font-medium text-amber-800"
                            >
                              Balikkan
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        )
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl card-3d p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex items-center gap-2">
              <label htmlFor="tahun-laporan" className="text-xs font-semibold text-[#0B1F3A]">
                Tahun Laporan:
              </label>
              <input
                id="tahun-laporan"
                type="number"
                min={2020}
                max={2100}
                value={tahunLaporan}
                onChange={(e) => setTahunLaporan(e.target.value)}
                className="w-24 min-h-[36px] rounded-xl input-3d px-3 text-sm font-mono tabular-nums"
              />
            </div>

            <div className="flex items-center gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadAuthenticatedFile(
                      '/api/kas/export',
                      'laporan-kas-generasi-putra-rimba.csv'
                    ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal ekspor.'))
                  }
                  className="min-h-[36px] px-3 rounded-xl btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#96701D]" />
                  <span>Ekspor CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[36px] px-3 rounded-xl btn-3d-navy text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#E3B857]" />
                <span>Cetak Laporan</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl card-3d p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-[#0B1F3A]">
                Arus Kas Bulanan ({tahunLaporan})
              </h2>
              {!laporan || laporan.perBulan.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  Belum ada data transaksi sah pada tahun {tahunLaporan}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {laporan.perBulan.map((row) => (
                    <div key={row.bulan} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-[#0B1F3A]">{row.bulan}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600">
                          +{formatRupiah(row.masuk)} / -{formatRupiah(row.keluar)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 h-2.5">
                        <div className="track-3d rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#1E6E4B] to-[#165B3F] rounded-full"
                            style={{ width: `${Math.round((row.masuk / maxMonthlyVal) * 100)}%` }}
                          />
                        </div>
                        <div className="track-3d rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#DC2626] to-[#B91C1C] rounded-full"
                            style={{ width: `${Math.round((row.keluar / maxMonthlyVal) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl card-3d p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-[#0B1F3A]">
                Rekapitulasi per Kategori
              </h2>
              {!laporan || laporan.perKategori.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  Belum ada rincian kategori pada tahun {tahunLaporan}.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {laporan.perKategori.map((cat, idx) => (
                    <div key={`${cat.jenis}-${cat.kategori}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#0B1F3A]">{cat.kategori}</p>
                        <p className="text-[11px] text-slate-500 capitalize">{cat.jenis}</p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          cat.jenis === 'masuk' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatRupiah(cat.total)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Catat / Edit Transaksi */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                {editing
                  ? 'Edit Transaksi Kas'
                  : form.jenis === 'masuk'
                    ? 'Catat Pemasukan Kas'
                    : 'Catat Pengeluaran Kas'}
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
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Tanggal *</label>
                  <input
                    type="date"
                    required
                    value={form.tanggal_transaksi}
                    onChange={(e) => setForm({ ...form, tanggal_transaksi: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nominal (Rp) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.nominal}
                    onChange={(e) => setForm({ ...form, nominal: e.target.value })}
                    placeholder="Contoh: 50000"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kategori *</label>
                <select
                  value={form.kategori}
                  onChange={(e) => {
                    const matched = jenisCats.find((c) => c.nama === e.target.value);
                    setForm({
                      ...form,
                      kategori: e.target.value,
                      kategori_id: matched ? String(matched.id) : '',
                    });
                  }}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                >
                  {jenisCats.map((c) => (
                    <option key={c.id} value={c.nama}>
                      {c.nama}
                    </option>
                  ))}
                </select>

                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Kategori baru (opsional)..."
                    className="flex-1 min-h-[34px] rounded-lg input-3d px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={addingCat || !newCategoryName.trim()}
                    onClick={() => void handleAddCategory()}
                    className="min-h-[34px] px-3 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] cursor-pointer"
                  >
                    + Kategori
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Keterangan Transaksi *
                </label>
                <input
                  type="text"
                  required
                  value={form.keterangan}
                  onChange={(e) => setForm({ ...form, keterangan: e.target.value })}
                  placeholder="Rincian sumber dana atau keperluan belanja"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    {form.jenis === 'masuk' ? 'Sumber Dana' : 'Penerima / Toko'}
                  </label>
                  <input
                    type="text"
                    value={form.sumber_atau_tujuan}
                    onChange={(e) => setForm({ ...form, sumber_atau_tujuan: e.target.value })}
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
              </div>

              {editing && (
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Alasan Perubahan (Tercatat di Audit) *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.alasan}
                    onChange={(e) => setForm({ ...form, alasan: e.target.value })}
                    placeholder="Contoh: Koreksi nominal sesuai nota"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              <div className="p-3 rounded-xl track-3d flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#0B1F3A] truncate">
                  {form.bukti_url ? 'Bukti transaksi terlampir' : 'Bukti / Nota Transaksi (Opsional)'}
                </span>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Unggah Bukti'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.pdf"
                    onChange={(e) => void handleUploadProof(e)}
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
                  {saving ? 'Menyimpan...' : 'Simpan Transaksi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pembalikan Transaksi */}
      {reverseTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Balikkan Transaksi Kas
              </h2>
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReverse} className="p-5 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Demi akuntabilitas, riwayat kas tidak dihapus. Sistem akan menandai{' '}
                <strong>{reverseTarget.nomor_transaksi || `#${reverseTarget.id}`}</strong> sebagai{' '}
                <strong>Dibatalkan</strong> dan membuat jurnal pembalikan sebesar{' '}
                <strong className="font-mono">{formatRupiah(reverseTarget.nominal)}</strong>.
              </p>
              {reverseErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {reverseErr}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Alasan Pembalikan *
                </label>
                <input
                  type="text"
                  required
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="Contoh: Salah input nominal / transaksi ganda"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReverseTarget(null)}
                  className="min-h-[38px] px-4 rounded-xl btn-3d-secondary text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={reversing}
                  className="min-h-[38px] px-4 rounded-xl btn-3d-amber text-white text-xs font-semibold cursor-pointer"
                >
                  {reversing ? 'Memproses...' : 'Proses Pembalikan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Audit Log Kas */}
      {logTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Riwayat Audit {logTarget.nomor_transaksi || `#${logTarget.id}`}
              </h2>
              <button
                type="button"
                onClick={() => setLogTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {loadingLogs ? (
                <p className="text-xs text-slate-500">Memuat riwayat...</p>
              ) : kasLogs.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada log perubahan.</p>
              ) : (
                kasLogs.map((l) => (
                  <div key={l.id} className="rounded-xl track-3d p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#0B1F3A]">{l.aksi}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {l.created_at.slice(0, 16)}
                      </span>
                    </div>
                    {l.alasan && <p className="text-slate-700">Alasan: {l.alasan}</p>}
                    {l.ringkasan_sebelum && (
                      <p className="text-[11px] text-slate-500">Sebelum: {l.ringkasan_sebelum}</p>
                    )}
                    {l.ringkasan_sesudah && (
                      <p className="text-[11px] text-slate-700">Sesudah: {l.ringkasan_sesudah}</p>
                    )}
                    <p className="text-[11px] text-slate-400">
                      Oleh: @{l.diubah_oleh_username || 'sistem'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
