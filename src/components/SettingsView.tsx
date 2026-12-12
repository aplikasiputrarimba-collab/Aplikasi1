import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Save, Settings, Upload } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { uploadFileToServer } from '../lib/upload';
import type { OrgPublicInfo } from '../types/app';
import { BrandLogo } from './SplashScreen';

interface SettingsViewProps {
  onOrgUpdated: (info: OrgPublicInfo) => void;
}

export function SettingsView({ onOrgUpdated }: SettingsViewProps) {
  const [info, setInfo] = useState<OrgPublicInfo>({
    nama_organisasi: 'GENERASI PUTRA RIMBA',
    tingkat_organisasi: 'Karang Taruna Tingkat Dusun',
    alamat_organisasi: '',
    kontak_organisasi: '',
    periode_kepengurusan: '2025–2028',
    logo_url: '',
    akses_kas_anggota: 'ringkasan',
  });
  const [logoDriveId, setLogoDriveId] = useState('');

  const [loading, setLoading] = useState(true);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const res = await api.getPengaturan();
        setInfo(res.orgInfo);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal memuat pengaturan organisasi.');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setUploadingLogo(true);
    try {
      const uploaded = await uploadFileToServer(file, 'logo', true);
      setInfo((prev) => ({ ...prev, logo_url: uploaded.file_url }));
      setLogoDriveId(uploaded.drive_file_id || '');
      setNotice('Logo baru siap disimpan. Klik "Simpan Pengaturan" untuk menerapkan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah logo.');
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await api.updatePengaturan({
        ...info,
        logo_drive_file_id: logoDriveId || undefined,
      });
      setInfo(res.orgInfo);
      onOrgUpdated(res.orgInfo);
      setNotice('Pengaturan organisasi berhasil disimpan.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="h-64 rounded-2xl card-3d animate-pulse max-w-2xl" />;
  }

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
          Pengaturan Organisasi
        </h1>
        <p className="text-[13px] text-slate-600 mt-0.5">
          Identitas Karang Taruna, logo resmi, dan kebijakan transparansi kas anggota
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-2xl card-3d p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-200/70">
          <span className="w-7 h-7 rounded-lg bg-[#FBF5E4] border border-[#C89B3C]/35 text-[#96701D] icon-3d flex items-center justify-center">
            <Settings className="w-3.5 h-3.5" />
          </span>
          <h2 className="font-display text-sm sm:text-base font-bold text-[#0B1F3A]">
            Identitas &amp; Kebijakan
          </h2>
        </div>

        <div className="flex items-center gap-3.5 p-3 rounded-xl track-3d">
          <BrandLogo size="md" logoUrl={info.logo_url} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#0B1F3A]">Logo Organisasi</p>
            <p className="text-[11px] text-slate-500">JPG, PNG, WEBP maksimal 5 MB</p>
          </div>
          <label className="min-h-[36px] px-3 py-1.5 rounded-lg btn-3d-secondary text-xs font-semibold text-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
            <Upload className="w-3.5 h-3.5 text-[#96701D]" />
            <span>{uploadingLogo ? 'Mengunggah...' : 'Ganti Logo'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleLogoUpload(e)}
              disabled={uploadingLogo}
              className="sr-only"
            />
          </label>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
            Nama Organisasi
          </label>
          <input
            type="text"
            required
            value={info.nama_organisasi}
            onChange={(e) => setInfo({ ...info, nama_organisasi: e.target.value })}
            className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Tingkat Organisasi
            </label>
            <input
              type="text"
              value={info.tingkat_organisasi}
              onChange={(e) => setInfo({ ...info, tingkat_organisasi: e.target.value })}
              className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Periode Kepengurusan
            </label>
            <input
              type="text"
              value={info.periode_kepengurusan}
              onChange={(e) => setInfo({ ...info, periode_kepengurusan: e.target.value })}
              className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
            Alamat Sekretariat / Dusun
          </label>
          <input
            type="text"
            value={info.alamat_organisasi}
            onChange={(e) => setInfo({ ...info, alamat_organisasi: e.target.value })}
            className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
            Kontak Resmi / WhatsApp
          </label>
          <input
            type="text"
            value={info.kontak_organisasi}
            onChange={(e) => setInfo({ ...info, kontak_organisasi: e.target.value })}
            className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
            Kebijakan Akses Kas untuk Role Anggota
          </label>
          <select
            value={info.akses_kas_anggota}
            onChange={(e) =>
              setInfo({
                ...info,
                akses_kas_anggota: e.target.value as 'semua' | 'ringkasan' | 'tertutup',
              })
            }
            className="w-full min-h-[40px] rounded-xl input-3d px-3 text-sm"
          >
            <option value="ringkasan">Ringkasan Total Saldo Saja (Direkomendasikan)</option>
            <option value="semua">Terbuka Penuh (Anggota Melihat Rincian Transaksi)</option>
            <option value="tertutup">Tertutup untuk Anggota</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving || uploadingLogo}
          className="min-h-[42px] px-5 rounded-xl btn-3d-navy text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Save className="w-4 h-4 text-[#E3B857]" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
        </button>
      </form>
    </div>
  );
}
