import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Eye, EyeOff, KeyRound, Save, User } from 'lucide-react';
import { api, ApiError, resolveApiUrl } from '../lib/api';
import { uploadFileToServer } from '../lib/upload';
import { ROLE_LABELS, type AuthUser, type Gender } from '../types/app';

interface ProfileViewProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
}

export function ProfileView({ user, onUserUpdated }: ProfileViewProps) {
  const [namaPanggilan, setNamaPanggilan] = useState(user.anggota?.nama_panggilan || '');
  const [noHp, setNoHp] = useState(user.anggota?.no_hp || '');
  const [alamatRt, setAlamatRt] = useState(user.anggota?.alamat_rt || '');
  const [tempatLahir, setTempatLahir] = useState(user.anggota?.tempat_lahir || '');
  const [tanggalLahir, setTanggalLahir] = useState(user.anggota?.tanggal_lahir || '');
  const [jenisKelamin, setJenisKelamin] = useState<'' | Gender>(
    user.anggota?.jenis_kelamin || ''
  );

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [passMsg, setPassMsg] = useState('');
  const [passErr, setPassErr] = useState('');

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileMsg('');
    setProfileErr('');
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadFileToServer(file, 'foto_profil', true);
      const data = await api.updateProfile({
        nama_panggilan: namaPanggilan.trim(),
        no_hp: noHp.trim(),
        alamat_rt: alamatRt.trim(),
        tempat_lahir: tempatLahir.trim(),
        tanggal_lahir: tanggalLahir.trim(),
        jenis_kelamin: jenisKelamin,
        foto_url: uploaded.file_url,
        drive_file_id: uploaded.drive_file_id,
      });
      onUserUpdated(data.user);
      setProfileMsg('Foto profil berhasil diperbarui.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Gagal mengunggah foto profil.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    setSavingProfile(true);
    try {
      const data = await api.updateProfile({
        nama_panggilan: namaPanggilan.trim(),
        no_hp: noHp.trim(),
        alamat_rt: alamatRt.trim(),
        tempat_lahir: tempatLahir.trim(),
        tanggal_lahir: tanggalLahir.trim(),
        jenis_kelamin: jenisKelamin,
      });
      onUserUpdated(data.user);
      setProfileMsg('Biodata pribadi berhasil disimpan.');
    } catch (err) {
      setProfileErr(err instanceof ApiError ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPassMsg('');
    setPassErr('');

    if (!currentPassword) {
      setPassErr('Password saat ini wajib diisi.');
      return;
    }
    if (newPassword.length < 6) {
      setPassErr('Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPassErr('Konfirmasi password baru tidak cocok.');
      return;
    }

    setSavingPass(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setPassMsg(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onUserUpdated({ ...user, must_change_password: false });
    } catch (err) {
      setPassErr(err instanceof ApiError ? err.message : 'Gagal mengubah password.');
    } finally {
      setSavingPass(false);
    }
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">Profil Saya</h1>
        <p className="text-[13px] text-slate-600 mt-0.5">
          Kelola biodata pribadi, foto profil, dan keamanan akun Anda
        </p>
      </div>

      {user.must_change_password && (
        <div className="rounded-xl border border-[#C89B3C]/45 bg-[#FBF5E4] px-4 py-3 text-xs sm:text-sm text-[#0B1F3A]">
          <p className="font-semibold">Disarankan Segera Mengganti Password Awal</p>
          <p className="mt-0.5 text-xs text-slate-700">
            Akun Anda masih memakai password awal dari Ketua. Silakan buat password baru di bawah.
          </p>
        </div>
      )}

      {/* Kartu Identitas Ringkas */}
      <section className="rounded-2xl card-3d p-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.anggota?.foto_url ? (
              <img
                src={resolveApiUrl(user.anggota.foto_url)}
                alt={user.anggota.nama_lengkap}
                className="w-13 h-13 rounded-xl object-cover border border-slate-200 icon-3d shrink-0"
              />
            ) : (
              <div className="w-13 h-13 rounded-xl bg-gradient-to-br from-[#173864] to-[#0B1F3A] text-[#E3B857] icon-3d flex items-center justify-center shrink-0">
                <User className="w-6 h-6" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0B1F3A] truncate">
                {user.anggota?.nama_lengkap || user.username}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 truncate">
                <span className="font-mono">@{user.username}</span>
                {user.anggota?.nomor_identitas ? ` · ${user.anggota.nomor_identitas}` : ''}
                {' · '}
                {user.anggota?.jabatan || ROLE_LABELS[user.role]}
                {' · '}
                <span className="font-semibold text-[#165B3F]">
                  {user.anggota?.status_keanggotaan || 'Aktif'}
                </span>
              </p>
              {user.anggota?.tanggal_bergabung && (
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Bergabung sejak {user.anggota.tanggal_bergabung}
                </p>
              )}
            </div>
          </div>

          <label className="min-h-[38px] px-3.5 py-2 rounded-xl btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0">
            <Camera className="w-4 h-4 text-[#96701D]" />
            <span>{uploadingPhoto ? 'Mengunggah...' : 'Ganti Foto Profil'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handlePhotoUpload(e)}
              disabled={uploadingPhoto}
              className="sr-only"
            />
          </label>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-2xl card-3d p-4 sm:p-5">
          <h3 className="font-display text-sm sm:text-base font-bold text-[#0B1F3A]">
            Biodata Pribadi
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Jabatan dan status keanggotaan diatur oleh Ketua atau Pengurus.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
            {profileMsg && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900">
                {profileMsg}
              </div>
            )}
            {profileErr && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                {profileErr}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Nama Panggilan
                </label>
                <input
                  type="text"
                  value={namaPanggilan}
                  onChange={(e) => setNamaPanggilan(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  No. HP / WhatsApp
                </label>
                <input
                  type="tel"
                  value={noHp}
                  onChange={(e) => setNoHp(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Alamat / RT
                </label>
                <input
                  type="text"
                  value={alamatRt}
                  onChange={(e) => setAlamatRt(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Tempat Lahir
                </label>
                <input
                  type="text"
                  value={tempatLahir}
                  onChange={(e) => setTempatLahir(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Tanggal Lahir
                </label>
                <input
                  type="date"
                  value={tanggalLahir}
                  onChange={(e) => setTanggalLahir(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Jenis Kelamin
                </label>
                <select
                  value={jenisKelamin}
                  onChange={(e) => setJenisKelamin(e.target.value as '' | Gender)}
                  className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
                >
                  <option value="">Pilih jenis kelamin</option>
                  <option value="Laki-laki">Laki-laki</option>
                  <option value="Perempuan">Perempuan</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-[40px] px-4 py-2 rounded-xl btn-3d-navy text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-[#E3B857]" />
              <span>{savingProfile ? 'Menyimpan...' : 'Simpan Profil'}</span>
            </button>
          </form>
        </section>

        <section className="lg:col-span-5 rounded-2xl card-3d p-4 sm:p-5 h-fit">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0B1F3A]">
              Ubah Password
            </h3>
            <button
              type="button"
              onClick={() => setShowPasswords((p) => !p)}
              className="text-xs font-medium text-slate-600 hover:text-[#0B1F3A] inline-flex items-center gap-1 cursor-pointer"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? 'Sembunyikan' : 'Tampilkan'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Password disimpan dalam bentuk hash aman di server.
          </p>

          <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
            {passMsg && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900">
                {passMsg}
              </div>
            )}
            {passErr && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                {passErr}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Password Saat Ini
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Password Baru
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Konfirmasi Password Baru
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full min-h-[40px] rounded-xl input-3d px-3 py-1.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingPass}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl btn-3d-gold text-[#0B1F3A] font-display font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{savingPass ? 'Memproses...' : 'Perbarui Password'}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
