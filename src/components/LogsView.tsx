import { useEffect, useMemo, useState } from 'react';
import { History, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { ActivityLogRecord } from '../types/app';

function formatLogTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso.includes('T') ? iso : `${iso}Z`));
  } catch {
    return iso;
  }
}

export function LogsView() {
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [modulFilter, setModulFilter] = useState('Semua');

  async function loadLogs() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getLogs(100);
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat log aktivitas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, []);

  const modulOptions = useMemo(() => {
    const set = new Set<string>(logs.map((l) => l.modul));
    return ['Semua', ...Array.from(set)];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((log) => {
      if (modulFilter !== 'Semua' && log.modul !== modulFilter) return false;
      if (!q) return true;
      return (
        log.aksi.toLowerCase().includes(q) ||
        log.modul.toLowerCase().includes(q) ||
        (log.username || '').toLowerCase().includes(q) ||
        (log.detail || '').toLowerCase().includes(q)
      );
    });
  }, [logs, query, modulFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
            Log Aktivitas Sistem
          </h1>
          <p className="text-[13px] text-slate-600 mt-0.5">
            Catatan audit keamanan login, logout, dan perubahan data (khusus Ketua).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          className="min-h-[40px] px-3.5 py-2 rounded-xl btn-3d-secondary text-xs sm:text-sm font-semibold text-[#0B1F3A] flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#9E7621]" />
          <span>Segarkan</span>
        </button>
      </div>

      <div className="rounded-2xl card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari aktivitas, username, atau detail..."
            className="w-full min-h-[40px] rounded-xl input-3d pl-9 pr-3.5 py-1.5 text-sm text-[#0B1F3A]"
          />
        </div>
        <select
          aria-label="Filter modul log"
          value={modulFilter}
          onChange={(e) => setModulFilter(e.target.value)}
          className="min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-xs sm:text-sm text-[#0B1F3A]"
        >
          {modulOptions.map((mod) => (
            <option key={mod} value={mod}>
              {mod === 'Semua' ? 'Semua Modul' : mod}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 shadow-sm">
          {error}
        </div>
      )}

      <div className="rounded-2xl card-3d overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-8 text-center">
            <History className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2 text-xs sm:text-sm font-medium text-slate-700">
              Belum ada aktivitas yang sesuai filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 hover:bg-[#F4F6F9]/50"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span className="font-semibold text-[#0B1F3A]">{log.aksi}</span>
                    <span className="rounded-md bg-[#FAF3E1] border border-[#C89B3C]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#9E7621]">
                      {log.modul}
                    </span>
                    {log.username && (
                      <span className="font-mono text-xs text-slate-700">@{log.username}</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">{log.detail || '—'}</p>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                  {formatLogTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
