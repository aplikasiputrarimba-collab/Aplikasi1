import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mountain, ShieldCheck, Trees, User, WifiOff } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthUser, HealthResponse } from '../types/app';
import { MountainForestSilhouette, PineCrestDivider } from './NatureOrnaments';
import { BrandLogo } from './SplashScreen';

const HERO_SRC = '/src/assets/images/hero_rimba_mountains_1797089100518.jpg';

interface LoginViewProps {
  health: HealthResponse | null;
  isOffline: boolean;
  onSuccess: (user: AuthUser) => void;
  onRefreshHealth: () => void;
}

export function LoginView({ health, isOffline, onSuccess, onRefreshHealth }: LoginViewProps) {
  const needsSetup = Boolean(health?.needsSetup);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [namaLengkap, setNamaLengkap] = useState('');
  const [noHp, setNoHp] = useState('');
  const [alamatRt, setAlamatRt] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [heroFailed, setHeroFailed] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername) {
      setErrorMsg('Username wajib diisi.');
      return;
    }
    if (!password) {
      setErrorMsg('Password wajib diisi.');
      return;
    }

    if (needsSetup) {
      if (namaLengkap.trim().length < 2) {
        setErrorMsg('Nama lengkap Ketua wajib diisi (minimal 2 karakter).');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Konfirmasi password tidak cocok.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const user = needsSetup
        ? await api.setupKetua({
            nama_lengkap: namaLengkap.trim(),
            username: cleanUsername,
            password,
            no_hp: noHp.trim() || undefined,
            alamat_rt: alamatRt.trim() || undefined,
          })
        : await api.login(cleanUsername, password);
      onSuccess(user);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Terjadi kesalahan saat memproses permintaan.');
      }
      onRefreshHealth();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#061326] text-white relative overflow-hidden flex flex-col justify-center">
      {!heroFailed && (
        <img
          src={HERO_SRC}
          alt="Pemandangan pegunungan dan hutan rimba"
          referrerPolicy="no-referrer"
          onError={() => setHeroFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-20"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#061326]/92 via-[#0B1F3A]/88 to-[#061326]" />
      <MountainForestSilhouette
        className="absolute bottom-0 left-0 right-0 w-full h-32 sm:h-48 text-[#122B4D]"
        opacity={0.55}
      />

      <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Identitas Organisasi Ringkas */}
          <div className="lg:col-span-6 text-center lg:text-left space-y-3.5">
            <div className="inline-flex flex-col lg:flex-row items-center gap-3.5">
              <div className="p-1 bg-gradient-to-b from-white to-slate-100 rounded-2xl border border-[#C89B3C]/60 shadow-[0_10px_24px_rgba(0,0,0,0.35),inset_0_1px_0_#ffffff]">
                <BrandLogo size="md" logoUrl={health?.orgInfo?.logo_url} />
              </div>
              <div>
                <p className="text-[11px] font-semibold tracking-wide text-[#DFB55B]">
                  {health?.orgInfo?.tingkat_organisasi || 'Karang Taruna Tingkat Dusun'}
                </p>
                <h1 className="mt-0.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                  {health?.orgInfo?.nama_organisasi || 'GENERASI PUTRA RIMBA'}
                </h1>
                <p className="mt-0.5 text-xs sm:text-sm text-slate-300">
                  Sistem Informasi dan Manajemen Organisasi
                </p>
              </div>
            </div>

            <PineCrestDivider className="max-w-[220px] mx-auto lg:mx-0" />

            <p className="hidden sm:block text-sm text-slate-300 leading-relaxed max-w-lg mx-auto lg:mx-0">
              Platform komunitas pemuda dusun untuk koordinasi keanggotaan, kegiatan warga, dan
              pengelolaan organisasi yang transparan.
            </p>

            <div className="hidden lg:grid grid-cols-3 gap-4 pt-2 border-t border-white/10 max-w-lg">
              <div>
                <div className="flex items-center gap-1.5 text-[#DFB55B] text-xs font-semibold">
                  <Trees className="w-3.5 h-3.5 text-[#4ADE80]" />
                  <span>Berjiwa Alam</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">
                  Gotong royong pemuda menjaga kelestarian lingkungan.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-[#DFB55B] text-xs font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Akses Terjaga</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">
                  Otorisasi peran Ketua, Pengurus, Bendahara, Anggota.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-[#DFB55B] text-xs font-semibold">
                  <Mountain className="w-3.5 h-3.5" />
                  <span>Mobile First</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">
                  Ringan dan nyaman diakses melalui HP Android.
                </p>
              </div>
            </div>
          </div>

          {/* Kartu Form Login Kompak */}
          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-[400px] bg-gradient-to-b from-white to-[#F7F9FC] text-[#0B1F3A] rounded-2xl border border-[#C89B3C]/45 p-5 sm:p-6 shadow-[0_22px_48px_-12px_rgba(0,0,0,0.55),0_4px_12px_rgba(0,0,0,0.25),inset_0_1px_0_#ffffff]">
              {isOffline && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <p className="font-semibold">Koneksi internet terputus</p>
                    <p className="mt-0.5 text-amber-800">
                      Hubungkan perangkat ke internet untuk masuk.
                    </p>
                  </div>
                </div>
              )}

              <div className="mb-4">
                <p className="text-[11px] font-semibold text-[#9E7621]">
                  {needsSetup ? 'Inisialisasi Organisasi' : 'Portal Anggota & Pengurus'}
                </p>
                <h2 className="mt-0.5 font-display text-xl font-bold text-[#0B1F3A]">
                  {needsSetup ? 'Aktivasi Akun Ketua Pertama' : 'Masuk ke Aplikasi'}
                </h2>
                <p className="mt-1 text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                  {needsSetup
                    ? 'Buat akun Ketua pertama untuk mulai mengelola organisasi.'
                    : 'Masukkan username dan password akun Anda.'}
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-[13px] text-red-800"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                {needsSetup && (
                  <>
                    <div>
                      <label
                        htmlFor="setup-nama"
                        className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                      >
                        Nama Lengkap Ketua
                      </label>
                      <input
                        id="setup-nama"
                        type="text"
                        required
                        value={namaLengkap}
                        onChange={(e) => setNamaLengkap(e.target.value)}
                        placeholder="Contoh: Ahmad Pratama"
                        className="w-full min-h-[42px] rounded-xl input-3d px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="setup-hp"
                          className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                        >
                          No. HP / WhatsApp
                        </label>
                        <input
                          id="setup-hp"
                          type="tel"
                          value={noHp}
                          onChange={(e) => setNoHp(e.target.value)}
                          placeholder="08xxxxxxxxxx"
                          className="w-full min-h-[42px] rounded-xl input-3d px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="setup-rt"
                          className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                        >
                          Alamat / RT
                        </label>
                        <input
                          id="setup-rt"
                          type="text"
                          value={alamatRt}
                          onChange={(e) => setAlamatRt(e.target.value)}
                          placeholder="Dusun / RT 01"
                          className="w-full min-h-[42px] rounded-xl input-3d px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Masukkan username"
                      className="w-full min-h-[42px] rounded-xl input-3d pl-9 pr-3.5 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={needsSetup ? 'Minimal 6 karakter' : 'Masukkan password'}
                      className="w-full min-h-[42px] rounded-xl input-3d pl-9 pr-11 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-[#0B1F3A] hover:bg-slate-200/60 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {needsSetup && (
                  <div>
                    <label
                      htmlFor="setup-confirm-password"
                      className="block text-xs font-semibold text-[#0B1F3A] mb-1"
                    >
                      Konfirmasi Password
                    </label>
                    <input
                      id="setup-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi password"
                      className="w-full min-h-[42px] rounded-xl input-3d px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || isOffline}
                  className="w-full min-h-[44px] mt-1 rounded-xl btn-3d-gold disabled:opacity-60 text-[#0B1F3A] font-display font-bold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-[#0B1F3A]/30 border-t-[#0B1F3A] rounded-full animate-spin" />
                      <span>{needsSetup ? 'MENGAKTIFKAN...' : 'MEMVERIFIKASI...'}</span>
                    </>
                  ) : (
                    <span>{needsSetup ? 'AKTIFKAN KETUA & MASUK' : 'MASUK'}</span>
                  )}
                </button>
              </form>

              <p className="mt-4 pt-3.5 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
                Lupa password? Hubungi Ketua Karang Taruna untuk reset password melalui menu Kelola
                Akun.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
