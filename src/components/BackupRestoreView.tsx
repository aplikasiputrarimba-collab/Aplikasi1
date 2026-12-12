import { useEffect, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Clock,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadAuthenticatedFile } from '../lib/upload';
import type { BackupHistoryRecord } from '../types/app';

export function BackupRestoreView() {
  const [history, setHistory] = useState<BackupHistoryRecord[]>([]);
  const [googleDriveConfigured, setGoogleDriveConfigured] = useState(false);
  const [cronConfigured, setCronConfigured] = useState(false);
  const [maxRetention, setMaxRetention] = useState(30);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Restore modal state
  const [restoreTarget, setRestoreTarget] = useState<BackupHistoryRecord | null>(null);
  const [uploadedJsonText, setUploadedJsonText] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreErr, setRestoreErr] = useState('');

  async function loadHistory() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getBackupHistory();
      setHistory(res.history);
      setGoogleDriveConfigured(res.googleDriveConfigured);
      setCronConfigured(res.cronConfigured);
      setMaxRetention(res.maxRetention);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat riwayat backup.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  async function handleCreateBackup() {
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const res = await api.createBackup();
      setNotice(`${res.fileName}: ${res.catatan}`);
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat backup database.');
    } finally {
      setCreating(false);
    }
  }

  async function handleJsonFilePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Ukuran file backup JSON maksimal 10 MB.');
      return;
    }
    const text = await file.text();
    setRestoreTarget(null);
    setUploadedJsonText(text);
    setUploadedFileName(file.name);
    setConfirmText('');
    setRestoreErr('');
  }

  async function executeRestore() {
    setRestoreErr('');
    if (confirmText !== 'PULIHKAN DATA') {
      setRestoreErr('Ketik persis "PULIHKAN DATA" untuk melanjutkan.');
      return;
    }
    setRestoring(true);
    try {
      const res = restoreTarget
        ? await api.restoreBackupById(restoreTarget.id, confirmText)
        : await api.restoreBackupFromJson(uploadedJsonText || '', confirmText);
      setNotice(res.message);
      setRestoreTarget(null);
      setUploadedJsonText(null);
      setConfirmText('');
      await loadHistory();
    } catch (err) {
      setRestoreErr(err instanceof ApiError ? err.message : 'Gagal memulihkan database.');
    } finally {
      setRestoring(false);
    }
  }

  const restoreModalOpen = Boolean(restoreTarget || uploadedJsonText);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Backup &amp; Restore Database
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Cadangan snapshot JSON seluruh tabel dengan verifikasi checksum SHA-256 (maks{' '}
            {maxRetention} riwayat)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <label className="min-h-[40px] px-3.5 py-2 rounded-xl btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4 text-[#96701D]" />
            <span>Restore dari File JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleJsonFilePick(e)}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleCreateBackup()}
            disabled={creating}
            className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-gold disabled:opacity-60 text-[#0B1F3A] font-display font-bold text-xs sm:text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <DatabaseBackup className="w-4 h-4" />
            <span>{creating ? 'Membuat Backup...' : 'Buat Backup Sekarang'}</span>
          </button>
        </div>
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

      {/* Status Koneksi Backup */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-2xl card-3d card-3d-hover p-4 flex items-start gap-3">
          {googleDriveConfigured ? (
            <Cloud className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div className="text-xs">
            <p className="font-bold text-[#0B1F3A]">
              Google Drive:{' '}
              {googleDriveConfigured ? 'Terhubung (Folder BACKUP DATABASE)' : 'Belum Dikonfigurasi'}
            </p>
            <p className="mt-0.5 text-slate-600 leading-relaxed">
              {googleDriveConfigured
                ? 'Setiap backup otomatis tersalin ke folder BACKUP DATABASE di Google Drive organisasi.'
                : 'Di lingkungan pratinjau lokal, snapshot disimpan di database & folder lokal aman dan dapat diunduh sebagai JSON.'}
            </p>
          </div>
        </div>

        <div className="rounded-2xl card-3d card-3d-hover p-4 flex items-start gap-3">
          <Clock className="w-5 h-5 text-[#96701D] shrink-0 mt-0.5" />
          <div className="text-xs">
            <p className="font-bold text-[#0B1F3A]">
              Backup Otomatis 24 Jam:{' '}
              {cronConfigured ? 'Aktif (Cloudflare Cron)' : 'Siap di Cloudflare Workers'}
            </p>
            <p className="mt-0.5 text-slate-600 leading-relaxed">
              Jadwal otomatis pukul 00:00 WIB (<code>0 17 * * *</code> UTC) telah dikonfigurasi di{' '}
              <code>workers/wrangler.toml</code> untuk produksi Cloudflare Workers.
            </p>
          </div>
        </div>
      </div>

      {/* Riwayat Snapshot */}
      <div className="rounded-2xl card-3d overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100">
          <h2 className="font-display text-sm font-bold text-[#0B1F3A]">
            Riwayat Snapshot Backup ({history.length}/{maxRetention})
          </h2>
        </div>

        {loading ? (
          <div className="p-4 space-y-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada riwayat backup. Klik &quot;Buat Backup Sekarang&quot; untuk membuat snapshot
            pertama.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((b) => (
              <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-mono text-xs sm:text-sm font-bold text-[#0B1F3A] truncate">
                    {b.file_name}
                  </p>
                  <p className="text-[11px] text-slate-600 tabular-nums">
                    {(b.file_size / 1024).toFixed(1)} KB ·{' '}
                    {b.trigger_type === 'cron_24h' ? 'Cron 24 Jam' : 'Manual'} · {b.storage_mode} ·{' '}
                    {b.created_at.slice(0, 19).replace('T', ' ')}
                  </p>
                  {b.catatan && <p className="text-[11px] text-slate-500">{b.catatan}</p>}
                  <p className="font-mono text-[10px] text-slate-400 truncate">
                    SHA-256: {b.checksum_sha256}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthenticatedFile(
                        `/api/backup/${b.id}/download`,
                        b.file_name
                      ).catch((err) => setError(err instanceof Error ? err.message : 'Gagal unduh.'))
                    }
                    className="min-h-[36px] px-3 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#96701D]" />
                    <span>Unduh JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedJsonText(null);
                      setRestoreTarget(b);
                      setConfirmText('');
                      setRestoreErr('');
                    }}
                    className="min-h-[36px] px-3 rounded-lg btn-3d-amber text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Pulihkan</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {restoreModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md modal-3d rounded-t-2xl sm:rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-700" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Konfirmasi Pemulihan Database
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRestoreTarget(null);
                  setUploadedJsonText(null);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Seluruh data organisasi saat ini akan diganti dengan data dari{' '}
                <strong>
                  {restoreTarget ? restoreTarget.file_name : uploadedFileName}
                </strong>
                . Pastikan Anda sudah membuat backup terbaru sebelum melanjutkan.
              </p>
              {restoreErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {restoreErr}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Ketik <span className="font-mono text-red-700">PULIHKAN DATA</span> untuk konfirmasi
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="PULIHKAN DATA"
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm font-mono"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setRestoreTarget(null);
                    setUploadedJsonText(null);
                  }}
                  className="min-h-[38px] px-4 rounded-xl btn-3d-secondary text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => void executeRestore()}
                  className="min-h-[38px] px-4 rounded-xl btn-3d-danger text-white text-xs font-semibold cursor-pointer"
                >
                  {restoring ? 'Memulihkan...' : 'Pulihkan Sekarang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
