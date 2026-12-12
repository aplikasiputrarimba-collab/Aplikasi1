import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  Check,
  ClipboardList,
  Edit3,
  History,
  Package,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  AuthUser,
  InventarisLogRecord,
  InventarisRecord,
  PeminjamanRecord,
  PeminjamanStatus,
} from '../types/app';
import { ConfirmModal } from './ConfirmModal';

interface InventoryFormState {
  kode_barang: string;
  nama_barang: string;
  kategori: string;
  jumlah_total: string;
  kondisi: 'Baik' | 'Rusak Ringan' | 'Rusak Berat';
  lokasi_simpan: string;
  tanggal_pembelian: string;
  status_arsip: 'aktif' | 'diarsipkan';
  keterangan: string;
}

const EMPTY_INV_FORM: InventoryFormState = {
  kode_barang: '',
  nama_barang: '',
  kategori: 'Perlengkapan Umum',
  jumlah_total: '1',
  kondisi: 'Baik',
  lokasi_simpan: '',
  tanggal_pembelian: '',
  status_arsip: 'aktif',
  keterangan: '',
};

export function InventarisView({ currentUser }: { currentUser: AuthUser }) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [items, setItems] = useState<InventarisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventarisRecord | null>(null);
  const [form, setForm] = useState<InventoryFormState>(EMPTY_INV_FORM);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [logTarget, setLogTarget] = useState<InventarisRecord | null>(null);
  const [logs, setLogs] = useState<InventarisLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<InventarisRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadItems() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getInventaris({
        archived: showArchived,
        q: q.trim() || undefined,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat inventaris.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadItems(), 200);
    return () => clearTimeout(t);
  }, [q, showArchived]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_INV_FORM);
    setFormErr('');
    setModalOpen(true);
  }

  function openEdit(item: InventarisRecord) {
    setEditing(item);
    setForm({
      kode_barang: item.kode_barang || '',
      nama_barang: item.nama_barang,
      kategori: item.kategori || 'Perlengkapan Umum',
      jumlah_total: String(item.jumlah_total),
      kondisi: item.kondisi,
      lokasi_simpan: item.lokasi_simpan || '',
      tanggal_pembelian: item.tanggal_pembelian || '',
      status_arsip: item.status_arsip,
      keterangan: item.keterangan || '',
    });
    setFormErr('');
    setModalOpen(true);
  }

  async function openLogs(item: InventarisRecord) {
    setLogTarget(item);
    setLoadingLogs(true);
    try {
      const res = await api.getInventarisLogs(item.id);
      setLogs(res.logs);
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!form.nama_barang.trim()) {
      setFormErr('Nama barang wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        kode_barang: form.kode_barang.trim() || null,
        nama_barang: form.nama_barang.trim(),
        kategori: form.kategori.trim() || 'Perlengkapan Umum',
        jumlah_total: Math.max(0, Number(form.jumlah_total) || 1),
        kondisi: form.kondisi,
        lokasi_simpan: form.lokasi_simpan.trim() || null,
        tanggal_pembelian: form.tanggal_pembelian || null,
        status_arsip: form.status_arsip,
        keterangan: form.keterangan.trim() || null,
      };
      if (editing) {
        await api.updateInventaris(editing.id, payload);
        setNotice(`Barang "${form.nama_barang.trim()}" diperbarui.`);
      } else {
        await api.createInventaris(payload);
        setNotice(`Barang "${form.nama_barang.trim()}" ditambahkan ke inventaris.`);
      }
      setModalOpen(false);
      await loadItems();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal menyimpan inventaris.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.deleteInventaris(deleteTarget.id);
      setNotice(
        res.archived
          ? `Barang "${deleteTarget.nama_barang}" diarsipkan karena memiliki riwayat peminjaman.`
          : `Barang "${deleteTarget.nama_barang}" dihapus.`
      );
      setDeleteTarget(null);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus inventaris.');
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
            Inventaris Barang
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Daftar aset, stok tersedia, kondisi, dan lokasi penyimpanan barang organisasi
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Barang</span>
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

      <div className="rounded-2xl card-3d p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari kode barang, nama, kategori..."
            className="w-full min-h-[38px] rounded-xl input-3d pl-9 pr-3 text-sm"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0B1F3A] cursor-pointer">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300"
          />
          <Archive className="w-3.5 h-3.5 text-slate-500" />
          <span>Tampilkan barang diarsipkan</span>
        </label>
      </div>

      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center">
            <Package className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada data barang</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold text-[#9E7621]">
                      {item.kode_barang || `#${item.id}`}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{item.kategori || 'Umum'}</span>
                    {item.status_arsip === 'diarsipkan' && (
                      <span className="rounded px-1.5 py-0.5 bg-slate-100 text-slate-600 font-semibold">
                        Diarsipkan
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1F3A]">{item.nama_barang}</h2>
                  <p className="text-xs text-slate-600 tabular-nums">
                    Tersedia <strong>{item.jumlah_tersedia}</strong> dari {item.jumlah_total} unit · Kondisi:{' '}
                    <span
                      className={
                        item.kondisi === 'Baik'
                          ? 'text-emerald-700 font-semibold'
                          : item.kondisi === 'Rusak Ringan'
                            ? 'text-amber-700 font-semibold'
                            : 'text-red-700 font-semibold'
                      }
                    >
                      {item.kondisi}
                    </span>
                    {item.lokasi_simpan ? ` · Lokasi: ${item.lokasi_simpan}` : ''}
                  </p>
                </div>

                {canManage && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void openLogs(item)}
                      title="Riwayat perubahan barang"
                      className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <History className="w-4 h-4" />
                    </button>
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
                      className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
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
                {editing ? 'Edit Barang Inventaris' : 'Tambah Barang Inventaris'}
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
                    Nama Barang *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.nama_barang}
                    onChange={(e) => setForm({ ...form, nama_barang: e.target.value })}
                    placeholder="Contoh: Tenda Lipat 3x3"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Kode Barang (Otomatis jika kosong)
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(editing)}
                    value={form.kode_barang}
                    onChange={(e) => setForm({ ...form, kode_barang: e.target.value })}
                    placeholder="INV-GPR-0001"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kategori</label>
                  <input
                    type="text"
                    value={form.kategori}
                    onChange={(e) => setForm({ ...form, kategori: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Jumlah Total *
                  </label>
                  <input
                    type="number"
                    min={editing ? 0 : 1}
                    required
                    value={form.jumlah_total}
                    onChange={(e) => setForm({ ...form, jumlah_total: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kondisi</label>
                  <select
                    value={form.kondisi}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        kondisi: e.target.value as 'Baik' | 'Rusak Ringan' | 'Rusak Berat',
                      })
                    }
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  >
                    <option value="Baik">Baik</option>
                    <option value="Rusak Ringan">Rusak Ringan</option>
                    <option value="Rusak Berat">Rusak Berat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Lokasi Simpan
                  </label>
                  <input
                    type="text"
                    value={form.lokasi_simpan}
                    onChange={(e) => setForm({ ...form, lokasi_simpan: e.target.value })}
                    placeholder="Gudang Balai Dusun"
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Pembelian
                  </label>
                  <input
                    type="date"
                    value={form.tanggal_pembelian}
                    onChange={(e) => setForm({ ...form, tanggal_pembelian: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                {editing && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                      Status Arsip
                    </label>
                    <select
                      value={form.status_arsip}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          status_arsip: e.target.value as 'aktif' | 'diarsipkan',
                        })
                      }
                      className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                    >
                      <option value="aktif">Aktif</option>
                      <option value="diarsipkan">Diarsipkan</option>
                    </select>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Keterangan</label>
                <textarea
                  rows={2}
                  value={form.keterangan}
                  onChange={(e) => setForm({ ...form, keterangan: e.target.value })}
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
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
                  disabled={saving}
                  className="min-h-[40px] px-4 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Barang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {logTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Log Barang: {logTarget.nama_barang}
              </h2>
              <button
                type="button"
                onClick={() => setLogTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2">
              {loadingLogs ? (
                <p className="text-xs text-slate-500">Memuat log...</p>
              ) : logs.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada riwayat perubahan.</p>
              ) : (
                logs.map((l) => (
                  <div key={l.id} className="rounded-xl track-3d p-3 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-bold text-[#0B1F3A]">{l.aksi}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {l.created_at.slice(0, 16)}
                      </span>
                    </div>
                    {l.catatan && <p className="text-slate-600">{l.catatan}</p>}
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

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Barang Inventaris?"
        description={`Barang "${deleteTarget?.nama_barang}" akan dihapus (atau diarsipkan jika sudah memiliki riwayat peminjaman).`}
        confirmLabel="Ya, Lanjutkan"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function PeminjamanView({ currentUser }: { currentUser: AuthUser }) {
  const canManage = currentUser.role === 'ketua' || currentUser.role === 'pengurus';

  const [loans, setLoans] = useState<PeminjamanRecord[]>([]);
  const [items, setItems] = useState<InventarisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [statusFilter, setStatusFilter] = useState('Semua');

  const [modalOpen, setModalOpen] = useState(false);
  const [inventarisId, setInventarisId] = useState('');
  const [peminjamNama, setPeminjamNama] = useState(
    currentUser.anggota?.nama_lengkap || currentUser.username
  );
  const [peminjamKontak, setPeminjamKontak] = useState(currentUser.anggota?.no_hp || '');
  const [jumlah, setJumlah] = useState('1');
  const [tanggalPinjam, setTanggalPinjam] = useState(new Date().toISOString().slice(0, 10));
  const [tanggalRencanaKembali, setTanggalRencanaKembali] = useState('');
  const [directBorrow, setDirectBorrow] = useState(false);
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const [returnTarget, setReturnTarget] = useState<PeminjamanRecord | null>(null);
  const [kondisiKembali, setKondisiKembali] = useState('Baik dan lengkap');
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [lRes, iRes] = await Promise.all([
        api.getPeminjaman(statusFilter),
        api.getInventaris({ archived: false }),
      ]);
      setLoans(lRes.items);
      setItems(iRes.items);
      if (!inventarisId && iRes.items.length > 0) {
        setInventarisId(String(iRes.items[0].id));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data peminjaman.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [statusFilter]);

  async function handleSubmitLoan(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!inventarisId || !peminjamNama.trim() || !tanggalPinjam) {
      setFormErr('Barang, nama peminjam, dan tanggal pinjam wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      await api.createPeminjaman({
        inventaris_id: Number(inventarisId),
        peminjam_nama: peminjamNama.trim(),
        peminjam_kontak: peminjamKontak.trim() || null,
        jumlah: Math.max(1, Number(jumlah) || 1),
        tanggal_pinjam: tanggalPinjam,
        tanggal_rencana_kembali: tanggalRencanaKembali || null,
        catatan: catatan.trim() || null,
        status: canManage && directBorrow ? 'Dipinjam' : 'Diajukan',
      });
      setNotice(
        canManage && directBorrow
          ? 'Peminjaman barang dicatat dan stok telah dikurangi.'
          : 'Pengajuan peminjaman berhasil dikirim untuk persetujuan pengurus.'
      );
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Gagal mengirim peminjaman.');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(
    loan: PeminjamanRecord,
    nextStatus: Exclude<PeminjamanStatus, 'Diajukan'>,
    kondisi?: string
  ) {
    setUpdatingId(loan.id);
    setError('');
    try {
      await api.updatePeminjamanStatus(loan.id, {
        status: nextStatus,
        kondisi_kembali: kondisi,
      });
      setNotice(`Status peminjaman ${loan.nama_barang} diubah menjadi ${nextStatus}.`);
      setReturnTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status peminjaman.');
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Peminjaman Barang
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            {canManage
              ? 'Kelola pengajuan peminjaman, persetujuan, dan pengembalian aset organisasi'
              : 'Ajukan peminjaman perlengkapan organisasi dan pantau status persetujuannya'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormErr('');
            setModalOpen(true);
          }}
          className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>{canManage ? 'Catat / Ajukan Pinjaman' : 'Ajukan Peminjaman'}</span>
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

      <div className="rounded-2xl card-3d p-3.5 flex items-center justify-between gap-2">
        <select
          aria-label="Filter status peminjaman"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-[38px] rounded-xl input-3d px-3 text-xs sm:text-sm text-[#0B1F3A]"
        >
          <option value="Semua">Semua Status</option>
          <option value="Diajukan">Diajukan</option>
          <option value="Disetujui">Disetujui</option>
          <option value="Dipinjam">Dipinjam</option>
          <option value="Terlambat">Terlambat</option>
          <option value="Dikembalikan">Dikembalikan</option>
          <option value="Ditolak">Ditolak</option>
        </select>
      </div>

      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : loans.length === 0 ? (
          <div className="p-8 text-center">
            <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">Belum ada data peminjaman</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {loans.map((loan) => (
              <div key={loan.id} className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold text-[#9E7621]">
                      {loan.kode_barang || `#${loan.inventaris_id}`}
                    </span>
                    <span className="rounded px-2 py-0.5 font-semibold border border-slate-200 bg-[#F4F6F9] text-[#0B1F3A]">
                      {loan.status}
                    </span>
                    <span className="tabular-nums text-slate-500">
                      Pinjam: {loan.tanggal_pinjam}
                      {loan.tanggal_rencana_kembali
                        ? ` · Rencana kembali: ${loan.tanggal_rencana_kembali}`
                        : ''}
                    </span>
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1F3A]">
                    {loan.nama_barang} ({loan.jumlah} unit)
                  </h2>
                  <p className="text-xs text-slate-600">
                    Peminjam: {loan.peminjam_nama}
                    {loan.peminjam_kontak ? ` (${loan.peminjam_kontak})` : ''}
                    {loan.catatan ? ` · ${loan.catatan}` : ''}
                  </p>
                  {loan.kondisi_kembali && (
                    <p className="text-xs text-emerald-700">
                      Dikembalikan ({loan.tanggal_kembali}): {loan.kondisi_kembali}
                    </p>
                  )}
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {loan.status === 'Diajukan' && (
                      <>
                        <button
                          type="button"
                          disabled={updatingId === loan.id}
                          onClick={() => void changeStatus(loan, 'Dipinjam')}
                          className="min-h-[34px] px-3 rounded-lg btn-3d-emerald text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Setujui &amp; Serahkan</span>
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === loan.id}
                          onClick={() => void changeStatus(loan, 'Ditolak')}
                          className="min-h-[34px] px-3 rounded-lg btn-3d-secondary text-red-700 text-xs font-semibold cursor-pointer"
                        >
                          Tolak
                        </button>
                      </>
                    )}
                    {(loan.status === 'Disetujui' ||
                      loan.status === 'Dipinjam' ||
                      loan.status === 'Terlambat') && (
                      <button
                        type="button"
                        disabled={updatingId === loan.id}
                        onClick={() => {
                          setReturnTarget(loan);
                          setKondisiKembali('Baik dan lengkap');
                        }}
                        className="min-h-[34px] px-3 rounded-lg btn-3d-navy text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#E3B857]" />
                        <span>Proses Pengembalian</span>
                      </button>
                    )}
                  </div>
                )}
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
                Form Peminjaman Barang
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitLoan} className="overflow-y-auto p-5 space-y-3">
              {formErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {formErr}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Pilih Barang Inventaris *
                </label>
                <select
                  required
                  value={inventarisId}
                  onChange={(e) => setInventarisId(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                >
                  {items.length === 0 && <option value="">Tidak ada barang aktif</option>}
                  {items.map((it) => (
                    <option key={it.id} value={it.id} disabled={it.jumlah_tersedia <= 0}>
                      {it.nama_barang} (Tersedia: {it.jumlah_tersedia} unit)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Nama Peminjam *
                  </label>
                  <input
                    type="text"
                    required
                    value={peminjamNama}
                    onChange={(e) => setPeminjamNama(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    No. HP Peminjam
                  </label>
                  <input
                    type="tel"
                    value={peminjamKontak}
                    onChange={(e) => setPeminjamKontak(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Jumlah *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={jumlah}
                    onChange={(e) => setJumlah(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Pinjam *
                  </label>
                  <input
                    type="date"
                    required
                    value={tanggalPinjam}
                    onChange={(e) => setTanggalPinjam(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Rencana Tanggal Kembali
                </label>
                <input
                  type="date"
                  value={tanggalRencanaKembali}
                  onChange={(e) => setTanggalRencanaKembali(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Keperluan</label>
                <textarea
                  rows={2}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Contoh: Acara kerja bakti RT 02"
                  className="w-full rounded-xl input-3d px-3 py-2 text-sm"
                />
              </div>

              {canManage && (
                <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={directBorrow}
                    onChange={(e) => setDirectBorrow(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>Langsung serahkan barang (Status: Dipinjam &amp; kurangi stok)</span>
                </label>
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
                  disabled={saving || items.length === 0}
                  className="min-h-[40px] px-4 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Kirim Peminjaman'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {returnTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Pengembalian Barang
              </h2>
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600">
                Catat kondisi pengembalian <strong>{returnTarget.nama_barang}</strong> (
                {returnTarget.jumlah} unit) oleh <strong>{returnTarget.peminjam_nama}</strong>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Kondisi Saat Kembali
                </label>
                <input
                  type="text"
                  value={kondisiKembali}
                  onChange={(e) => setKondisiKembali(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReturnTarget(null)}
                  className="min-h-[38px] px-4 rounded-xl btn-3d-secondary text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={updatingId === returnTarget.id}
                  onClick={() =>
                    void changeStatus(returnTarget, 'Dikembalikan', kondisiKembali.trim() || 'Baik')
                  }
                  className="min-h-[38px] px-4 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
                >
                  Konfirmasi Kembali
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
