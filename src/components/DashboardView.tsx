import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Megaphone,
  Package,
  Trees,
  Wallet,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ROLE_LABELS, type AuthUser, type DashboardSummary, type NavSection } from '../types/app';
import { MountainForestSilhouette } from './NatureOrnaments';
import { BrandLogo } from './SplashScreen';

interface DashboardViewProps {
  user: AuthUser;
  logoUrl?: string | null;
  onNavigate: (section: NavSection) => void;
}

function formatRupiahCompact(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatTanggalIndo(dateStr: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
}

export function DashboardView({ user, logoUrl, onNavigate }: DashboardViewProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getDashboard();
      setSummary(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  const displayName = user.anggota?.nama_lengkap || user.username;
  const roleLabel = ROLE_LABELS[user.role];

  const roleBadgeLabel: Record<AuthUser['role'], string> = {
    ketua: 'Ketua Organisasi',
    pengurus: 'Pengurus Harian',
    bendahara: 'Bendahara Kas',
    anggota: 'Anggota Aktif',
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-2xl card-3d animate-pulse" />
        <div className="grid grid-cols-2 gap-3">
          {[1, 2].map((item) => (
            <div key={item} className="h-24 rounded-2xl card-3d animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[1, 2].map((item) => (
            <div key={item} className="h-72 rounded-2xl card-3d animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="rounded-2xl card-3d border-red-200 p-5">
        <p className="text-sm font-semibold text-red-700">{error || 'Data dashboard tidak tersedia.'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-3 min-h-[40px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs font-semibold cursor-pointer"
        >
          Muat Ulang Dashboard
        </button>
      </div>
    );
  }

  const {
    stats,
    upcomingAgendas,
    latestAnnouncements,
    recentKas,
    kasVisibleToUser,
  } = summary;

  const showKasValue = user.role === 'bendahara' || kasVisibleToUser;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Kartu Sambutan Ringkas & Kompak */}
      <section className="rounded-2xl card-3d-navy text-white px-3.5 py-2.5 sm:px-4 sm:py-3 relative overflow-hidden">
        <MountainForestSilhouette
          className="absolute bottom-0 right-0 left-0 w-full h-10 sm:h-12 text-[#1C3D6B]"
          opacity={0.22}
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="hidden sm:block p-0.5 bg-white rounded-lg icon-3d shrink-0">
            <BrandLogo size="sm" logoUrl={logoUrl} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-[#DFB55B]">
                <Trees className="w-3 h-3 text-[#4ADE80]" />
                <span>{roleBadgeLabel[user.role]}</span>
              </span>
              <span className="text-slate-300 truncate">
                · @{user.username} · {user.anggota?.jabatan || roleLabel}
              </span>
            </div>

            <h1 className="mt-0.5 font-display text-base sm:text-lg font-bold leading-snug tracking-tight truncate">
              Halo, {displayName}
            </h1>
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-200 leading-snug">
              Sistem Manajemen Organisasi Kepemudaan Dusun Jatirejo &quot;GENERASI PUTRA RIMBA&quot;
            </p>
          </div>
        </div>
      </section>

      {/* Statistik Utama: Saldo Kas & Inventaris Barang */}
      <section aria-label="Statistik Organisasi" className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="rounded-2xl card-3d card-3d-hover p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500">Saldo Kas</span>
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#FDF6E4] to-[#F5E6BF] text-[#9E7621] icon-3d flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono tabular-nums text-base sm:text-xl font-bold text-[#0B1F3A] truncate">
            {showKasValue ? formatRupiahCompact(stats.saldoKas) : 'Tertutup'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums truncate">
            {showKasValue
              ? `+${formatRupiahCompact(stats.pemasukanBulanIni)} masuk bulan ini`
              : 'Kebijakan privasi kas'}
          </p>
        </div>

        <div className="rounded-2xl card-3d card-3d-hover p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500">Inventaris Barang</span>
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#EBF0F7] to-[#DCE4F0] text-[#0B1F3A] icon-3d flex items-center justify-center shrink-0">
              <Package className="w-3.5 h-3.5" />
            </span>
          </div>
          <p className="mt-2 font-mono tabular-nums text-base sm:text-xl font-bold text-[#0B1F3A]">
            {stats.inventarisTersedia}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums truncate">
            Unit siap · {stats.peminjamanAktif} dipinjam
          </p>
        </div>
      </section>

      {/* Agenda Mendatang (Kiri) & Pengumuman Terbaru (Kanan) Memanjang ke Bawah */}
      <section
        aria-label="Agenda dan Pengumuman"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 items-stretch"
      >
        <div className="rounded-2xl card-3d overflow-hidden flex flex-col min-h-[260px] sm:min-h-[340px] min-w-0">
          <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 border-b border-slate-100 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#0B1F3A] min-w-0">
              <Calendar className="w-3.5 h-3.5 text-[#9E7621] shrink-0" />
              <span className="truncate">Agenda Mendatang</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="text-[10px] sm:text-[11px] font-semibold text-[#0B1F3A] hover:text-[#9E7621] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
            >
              <span>Lihat</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {upcomingAgendas.length === 0 ? (
            <div className="p-3 sm:p-4 text-[11px] sm:text-xs text-slate-500 flex-1 flex items-center justify-center text-center">
              Belum ada agenda mendatang.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {upcomingAgendas.slice(0, 6).map((item) => (
                <div key={item.id} className="px-2.5 sm:px-4 py-2.5 sm:py-3">
                  <p className="text-[11px] sm:text-xs font-semibold text-[#0B1F3A] line-clamp-2 leading-snug">
                    {item.judul}
                  </p>
                  <p className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums line-clamp-2">
                    {formatTanggalIndo(item.tanggal_mulai)}
                    {item.jam_mulai ? ` · ${item.jam_mulai}` : ''}
                    {item.lokasi ? ` · ${item.lokasi}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl card-3d overflow-hidden flex flex-col min-h-[260px] sm:min-h-[340px] min-w-0">
          <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 border-b border-slate-100 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#0B1F3A] min-w-0">
              <Megaphone className="w-3.5 h-3.5 text-[#1E5B3E] shrink-0" />
              <span className="truncate">Pengumuman Terbaru</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pengumuman')}
              className="text-[10px] sm:text-[11px] font-semibold text-[#0B1F3A] hover:text-[#9E7621] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
            >
              <span>Lihat</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {latestAnnouncements.length === 0 ? (
            <div className="p-3 sm:p-4 text-[11px] sm:text-xs text-slate-500 flex-1 flex items-center justify-center text-center">
              Belum ada pengumuman diterbitkan.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {latestAnnouncements.slice(0, 6).map((item) => (
                <div key={item.id} className="px-2.5 sm:px-4 py-2.5 sm:py-3">
                  <div className="flex items-start justify-between gap-1.5">
                    <p className="text-[11px] sm:text-xs font-semibold text-[#0B1F3A] line-clamp-2 leading-snug">
                      {item.judul}
                    </p>
                    {item.is_penting && (
                      <span className="shrink-0 text-[9px] sm:text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 py-0.5">
                        Penting
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] sm:text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                    {item.isi}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Informasi Tambahan Ringkas (Transaksi Kas / Keanggotaan Anda) */}
      {(recentKas.length > 0 || user.role !== 'ketua') && (
        <div
          className={`grid grid-cols-1 ${
            recentKas.length > 0 && user.role !== 'ketua' ? 'lg:grid-cols-2' : ''
          } gap-3 sm:gap-4`}
        >
          {recentKas.length > 0 && (
            <div className="rounded-2xl card-3d overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#9E7621]" />
                  <h2 className="font-display text-sm font-bold text-[#0B1F3A]">Transaksi Kas Terbaru</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('kas')}
                  className="text-xs font-semibold text-[#0B1F3A] hover:text-[#9E7621] flex items-center gap-1 cursor-pointer"
                >
                  <span>Lihat</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {recentKas.map((item) => (
                  <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0B1F3A] truncate">{item.kategori}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatTanggalIndo(item.tanggal_transaksi)} · {item.keterangan}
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
                      {formatRupiahCompact(item.nominal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {user.role !== 'ketua' && (
            <div className="rounded-2xl card-3d p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-[#0B1F3A]">
                  Info Keanggotaan Anda
                </h2>
                <span className="text-[11px] font-semibold text-[#9E7621]">{roleLabel}</span>
              </div>

              <dl className="mt-3 divide-y divide-slate-100 text-xs">
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">ID Anggota</dt>
                  <dd className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                    {user.anggota?.nomor_identitas || '—'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">Jabatan</dt>
                  <dd className="font-semibold text-[#0B1F3A]">
                    {user.anggota?.jabatan || roleLabel}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">Status</dt>
                  <dd className="font-semibold text-emerald-700">
                    {user.anggota?.status_keanggotaan || 'Aktif'}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
