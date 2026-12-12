import { useState } from 'react';
import { Mountain } from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import { MountainForestSilhouette, PineCrestDivider } from './NatureOrnaments';

const EMBLEM_SRC = '/src/assets/images/emblem_putra_rimba_1797089100578.jpg';
const SPLASH_BG_SRC = '/src/assets/images/splash_forest_crest_1797089100576.jpg';

export function BrandLogo({
  size = 'md',
  logoUrl,
}: {
  size?: 'sm' | 'md' | 'lg';
  logoUrl?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg'
      : size === 'lg'
        ? 'w-20 h-20 rounded-2xl'
        : 'w-11 h-11 rounded-xl';

  const resolvedSrc = logoUrl ? resolveApiUrl(logoUrl) : EMBLEM_SRC;

  if (imgFailed) {
    return (
      <div
        className={`${dim} bg-gradient-to-br from-[#173864] to-[#0B1F3A] border border-[#C89B3C]/50 icon-3d flex items-center justify-center text-[#DFB55B] shrink-0`}
        aria-hidden="true"
      >
        <Mountain className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt="Logo GENERASI PUTRA RIMBA"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${dim} object-cover bg-white border border-[#C89B3C]/40 icon-3d shrink-0`}
    />
  );
}

export function SplashScreen({ visible }: { visible: boolean }) {
  const [bgFailed, setBgFailed] = useState(false);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#061326] text-white overflow-hidden"
      role="status"
      aria-label="Memuat aplikasi GENERASI PUTRA RIMBA"
    >
      {!bgFailed && (
        <img
          src={SPLASH_BG_SRC}
          alt="Pegunungan dan hutan rimba"
          referrerPolicy="no-referrer"
          onError={() => setBgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#061326]/90 via-[#0B1F3A]/80 to-[#061326]" />
      <MountainForestSilhouette
        className="absolute bottom-0 left-0 right-0 w-full h-40 text-[#122B4D]"
        opacity={0.75}
      />

      <div className="relative z-10 flex flex-col items-center px-6 text-center max-w-sm">
        <div className="p-2 bg-gradient-to-b from-white to-slate-100 rounded-3xl border border-[#C89B3C]/55 shadow-[0_14px_30px_rgba(0,0,0,0.45),inset_0_1px_0_#ffffff] mb-6">
          <BrandLogo size="lg" />
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          GENERASI PUTRA RIMBA
        </h1>
        <p className="mt-1.5 text-sm text-[#DFB55B]">Sistem Informasi dan Manajemen Organisasi</p>

        <PineCrestDivider className="w-44 my-6" />

        <div className="flex items-center gap-3 text-xs text-slate-300">
          <span className="inline-block w-4 h-4 border-2 border-[#C89B3C]/30 border-t-[#DFB55B] rounded-full animate-spin" />
          <span>Menyiapkan sesi organisasi...</span>
        </div>
      </div>
    </div>
  );
}
