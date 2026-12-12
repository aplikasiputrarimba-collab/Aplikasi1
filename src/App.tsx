import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Calendar,
  ClipboardList,
  DatabaseBackup,
  FileArchive,
  FileText,
  History,
  Home,
  Image,
  Landmark,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Package,
  RefreshCw,
  Settings,
  Shield,
  Sun,
  Trees,
  User,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import {
  ROLE_LABELS,
  type AuthUser,
  type HealthResponse,
  type NavSection,
  type OrgPublicInfo,
  type UserRole,
} from './types/app';
import { BrandLogo, SplashScreen } from './components/SplashScreen';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { MembersView } from './components/MembersView';
import { UsersView } from './components/UsersView';
import { ProfileView } from './components/ProfileView';
import { LogsView } from './components/LogsView';
import { StructureView } from './components/StructureView';
import { AgendaView } from './components/AgendaView';
import { ProgramKerjaView } from './components/ProgramKerjaView';
import { AnnouncementsView } from './components/AnnouncementsView';
import { KasFinanceView } from './components/KasFinanceView';
import { GalleryView } from './components/GalleryView';
import { AdministrationView } from './components/AdministrationView';
import { DocumentsView } from './components/DocumentsView';
import { InventarisView, PeminjamanView } from './components/InventoryLoansView';
import { SettingsView } from './components/SettingsView';
import { BackupRestoreView } from './components/BackupRestoreView';
import { ConfirmModal } from './components/ConfirmModal';

interface NavItem {
  id: NavSection;
  label: string;
  group: 'utama' | 'kegiatan' | 'administrasi' | 'sistem';
  icon: ReactNode;
  allowedRoles: UserRole[];
}

const ALL_ROLES: UserRole[] = ['ketua', 'pengurus', 'bendahara', 'anggota'];
const ICON_CLS = 'w-[18px] h-[18px]';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bottomPopupGroup, setBottomPopupGroup] = useState<'kegiatan' | 'administrasi' | 'sistem' | null>(null);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gpr_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [connectionError, setConnectionError] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('gpr_theme', darkMode ? 'dark' : 'light');
    } catch {
      // abaikan error penyimpanan lokal
    }
  }, [darkMode]);

  const checkSessionAndHealth = useCallback(async () => {
    setConnectionError('');
    try {
      const h = await api.getHealth();
      setHealth(h);
      try {
        const me = await api.me();
        setUser(me);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setUser(null);
        } else if (err instanceof ApiError && err.status === 0) {
          setConnectionError(err.message);
        }
      }
    } catch (err) {
      setConnectionError(
        err instanceof ApiError
          ? err.message
          : 'Tidak dapat menjangkau server aplikasi. Periksa koneksi internet Anda.'
      );
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void checkSessionAndHealth();
  }, [checkSessionAndHealth]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      void checkSessionAndHealth();
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [checkSessionAndHealth]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // tetap reset state UI meskipun jaringan bermasalah
    }
    setConfirmLogoutOpen(false);
    setUser(null);
    setActiveSection('dashboard');
    setMobileMenuOpen(false);
    void checkSessionAndHealth();
  }

  function handleNavigate(section: NavSection) {
    setActiveSection(section);
    setMobileMenuOpen(false);
    setBottomPopupGroup(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOrgUpdated(orgInfo: OrgPublicInfo) {
    setHealth((prev) => (prev ? { ...prev, orgInfo } : prev));
  }

  if (booting) {
    return <SplashScreen visible />;
  }

  if (connectionError && !health) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-5">
        <div className="w-full max-w-sm card-3d rounded-2xl p-5 text-center space-y-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 icon-3d flex items-center justify-center mx-auto">
            <WifiOff className="w-5 h-5" />
          </div>
          <h1 className="font-display text-lg font-bold text-[#0B1F3A]">
            Koneksi ke Server Terputus
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{connectionError}</p>
          <button
            type="button"
            onClick={() => {
              setBooting(true);
              void checkSessionAndHealth();
            }}
            className="w-full min-h-[42px] rounded-xl btn-3d-navy text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Coba Hubungkan Kembali</span>
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        health={health}
        isOffline={isOffline}
        onSuccess={(loggedUser) => {
          setUser(loggedUser);
          setActiveSection('dashboard');
        }}
        onRefreshHealth={() => {
          void checkSessionAndHealth();
        }}
      />
    );
  }

  const orgName = health?.orgInfo?.nama_organisasi || 'GENERASI PUTRA RIMBA';
  const orgTingkat = health?.orgInfo?.tingkat_organisasi || 'Karang Taruna Dusun';
  const orgLogoUrl = health?.orgInfo?.logo_url;

  const navItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Beranda',
      group: 'utama',
      icon: <Home className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'anggota',
      label: 'Data Anggota',
      group: 'utama',
      icon: <Users className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'agenda',
      label: 'Agenda & Kegiatan',
      group: 'kegiatan',
      icon: <Calendar className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'pengumuman',
      label: 'Pengumuman',
      group: 'kegiatan',
      icon: <Megaphone className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'kas',
      label: 'Kas Organisasi',
      group: 'kegiatan',
      icon: <Wallet className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'galeri',
      label: 'Galeri Kegiatan',
      group: 'kegiatan',
      icon: <Image className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'struktur',
      label: 'Struktur Organisasi',
      group: 'kegiatan',
      icon: <Landmark className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'program_kerja',
      label: 'Program Kerja',
      group: 'administrasi',
      icon: <Trees className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'administrasi',
      label: 'Administrasi Surat',
      group: 'administrasi',
      icon: <FileText className={ICON_CLS} />,
      allowedRoles: ['ketua', 'pengurus'],
    },
    {
      id: 'dokumen',
      label: 'Dokumen Organisasi',
      group: 'administrasi',
      icon: <FileArchive className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'inventaris',
      label: 'Inventaris Barang',
      group: 'administrasi',
      icon: <Package className={ICON_CLS} />,
      allowedRoles: ['ketua', 'pengurus'],
    },
    {
      id: 'peminjaman',
      label: 'Peminjaman Barang',
      group: 'administrasi',
      icon: <ClipboardList className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
    {
      id: 'users',
      label: 'Kelola Akun',
      group: 'sistem',
      icon: <Shield className={ICON_CLS} />,
      allowedRoles: ['ketua'],
    },
    {
      id: 'logs',
      label: 'Log Aktivitas',
      group: 'sistem',
      icon: <History className={ICON_CLS} />,
      allowedRoles: ['ketua'],
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      group: 'sistem',
      icon: <Settings className={ICON_CLS} />,
      allowedRoles: ['ketua'],
    },
    {
      id: 'backup',
      label: 'Backup & Restore',
      group: 'sistem',
      icon: <DatabaseBackup className={ICON_CLS} />,
      allowedRoles: ['ketua'],
    },
    {
      id: 'profil',
      label: 'Profil Saya',
      group: 'sistem',
      icon: <User className={ICON_CLS} />,
      allowedRoles: ALL_ROLES,
    },
  ];

  const visibleNavItems = navItems.filter((item) => item.allowedRoles.includes(user.role));
  const currentTitle =
    visibleNavItems.find((item) => item.id === activeSection)?.label || 'Beranda';

  const groupLabels: { key: NavItem['group']; title: string }[] = [
    { key: 'utama', title: 'Menu Utama' },
    { key: 'kegiatan', title: 'Kegiatan & Keuangan' },
    { key: 'administrasi', title: 'Tata Kelola & Aset' },
    { key: 'sistem', title: 'Akun & Pengaturan' },
  ];

  function renderNavList() {
    return groupLabels.map((grp) => {
      const items = visibleNavItems.filter((item) => item.group === grp.key);
      if (items.length === 0) return null;
      return (
        <div key={grp.key} className="space-y-0.5">
          <p className="px-3 pt-2.5 pb-1 text-[11px] font-medium text-slate-400/80">
            {grp.title}
          </p>
          {items.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-[14px] flex items-center gap-2.5 transition-all cursor-pointer ${
                  active
                    ? 'nav-3d-active'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white font-normal'
                }`}
              >
                <span className={`shrink-0 ${active ? 'text-[#0B1F3A]' : 'text-[#E3B857]/90'}`}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      );
    });
  }

  return (
    <div className="min-h-screen surface-canvas text-[#0B1F3A] flex flex-col lg:flex-row">
      {/* Sidebar Desktop Ringkas & Berdimensi 3D */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-gradient-to-b from-[#0E2444] via-[#081931] to-[#051021] text-white border-r border-[#1A3966] shadow-[6px_0_24px_rgba(6,19,38,0.22)] print:hidden">
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center gap-2.5 bg-gradient-to-r from-[#132E54]/80 to-[#0B1F3A]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <BrandLogo size="sm" logoUrl={orgLogoUrl} />
          <div className="min-w-0">
            <p className="font-display text-[13px] font-bold tracking-tight truncate text-white">
              {orgName}
            </p>
            <p className="text-[11px] text-[#E3B857] truncate">{orgTingkat}</p>
          </div>
        </div>

        <nav aria-label="Navigasi Utama" className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
          {renderNavList()}
        </nav>

        <div className="p-3 border-t border-white/10 bg-[#07162C]/80 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div className="px-1.5">
            <p className="text-xs font-semibold text-white truncate">
              {user.anggota?.nama_lengkap || user.username}
            </p>
            <p className="text-[11px] text-slate-300 truncate">
              @{user.username} · {ROLE_LABELS[user.role]}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmLogoutOpen(true)}
            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_2px_6px_rgba(0,0,0,0.25)] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-[#E3B857]" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Kolom Konten Utama */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-h-screen">
        {/* Top Bar Ramping dengan Bevel 3D */}
        <header className="sticky top-0 z-30 h-13 topbar-3d backdrop-blur-md px-3.5 sm:px-5 lg:px-7 flex items-center justify-between gap-2.5 pt-safe print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden">
              <BrandLogo size="sm" logoUrl={orgLogoUrl} />
            </div>
            <p className="font-display text-sm sm:text-[15px] font-bold text-[#0B1F3A] truncate">
              {currentTitle}
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 mr-1">
              <span className="font-medium text-[#0B1F3A]">
                {user.anggota?.nama_panggilan || user.username}
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-[#96701D]">{ROLE_LABELS[user.role]}</span>
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode malam'}
              title={darkMode ? 'Mode Terang' : 'Mode Malam'}
              className="min-w-[36px] min-h-[36px] px-2 rounded-xl btn-3d-secondary text-[#0B1F3A] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-[#E3B857]" />
              ) : (
                <Moon className="w-4 h-4 text-[#0B1F3A]" />
              )}
              <span className="hidden sm:inline text-xs font-semibold">
                {darkMode ? 'Terang' : 'Malam'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmLogoutOpen(true)}
              aria-label="Keluar (Logout)"
              title="Keluar (Logout)"
              className="min-w-[36px] min-h-[36px] px-2 sm:px-2.5 rounded-xl btn-3d-secondary text-red-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline text-xs font-semibold">Keluar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBottomPopupGroup(null);
                setMobileMenuOpen(true);
              }}
              aria-label="Buka menu organisasi"
              className="lg:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-[#0B1F3A] hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Peringatan Koneksi Terputus */}
        {isOffline && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-amber-900 print:hidden">
            <span className="flex items-center gap-2 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Koneksi internet terputus.</span>
            </span>
            <button
              type="button"
              onClick={() => void checkSessionAndHealth()}
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Konten Utama */}
        <main className="flex-1 px-3.5 sm:px-5 lg:px-7 py-4 sm:py-5 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView user={user} logoUrl={orgLogoUrl} onNavigate={handleNavigate} />
          )}
          {activeSection === 'anggota' && <MembersView currentUser={user} />}
          {activeSection === 'struktur' && <StructureView currentUser={user} />}
          {activeSection === 'agenda' && <AgendaView currentUser={user} />}
          {activeSection === 'program_kerja' && <ProgramKerjaView currentUser={user} />}
          {activeSection === 'pengumuman' && <AnnouncementsView currentUser={user} />}
          {activeSection === 'kas' && <KasFinanceView currentUser={user} />}
          {activeSection === 'galeri' && <GalleryView currentUser={user} />}
          {activeSection === 'administrasi' &&
            (user.role === 'ketua' || user.role === 'pengurus') && <AdministrationView />}
          {activeSection === 'dokumen' && <DocumentsView currentUser={user} />}
          {activeSection === 'inventaris' &&
            (user.role === 'ketua' || user.role === 'pengurus') && (
              <InventarisView currentUser={user} />
            )}
          {activeSection === 'peminjaman' && <PeminjamanView currentUser={user} />}
          {activeSection === 'users' && user.role === 'ketua' && (
            <UsersView currentUser={user} />
          )}
          {activeSection === 'logs' && user.role === 'ketua' && <LogsView />}
          {activeSection === 'pengaturan' && user.role === 'ketua' && (
            <SettingsView onOrgUpdated={handleOrgUpdated} />
          )}
          {activeSection === 'backup' && user.role === 'ketua' && <BackupRestoreView />}
          {activeSection === 'profil' && (
            <ProfileView
              user={user}
              onUserUpdated={(updated) => setUser(updated)}
            />
          )}
        </main>
      </div>

      {/* Popup Sub-Menu & Overlay untuk Menubar Bawah Mobile */}
      {bottomPopupGroup && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-[#061326]/50 backdrop-blur-xs print:hidden"
          onClick={() => setBottomPopupGroup(null)}
          role="dialog"
          aria-modal="true"
          aria-label={
            bottomPopupGroup === 'kegiatan'
              ? 'Kegiatan dan Keuangan'
              : bottomPopupGroup === 'administrasi'
                ? 'Tata Kelola Aset'
                : 'Akun dan Pengaturan'
          }
        >
          <div
            className="fixed left-3 right-3 bottom-[calc(4rem+max(0.5rem,env(safe-area-inset-bottom)))] z-50 modal-3d rounded-2xl overflow-hidden max-w-md mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-[#132E54] to-[#0B1F3A] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold truncate">
                  {bottomPopupGroup === 'kegiatan'
                    ? 'Kegiatan dan Keuangan'
                    : bottomPopupGroup === 'administrasi'
                      ? 'Tata Kelola Aset'
                      : 'Akun dan Pengaturan'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBottomPopupGroup(null)}
                aria-label="Tutup popup menu"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 grid grid-cols-1 gap-1.5 max-h-[60vh] overflow-y-auto">
              {visibleNavItems
                .filter((item) => item.group === bottomPopupGroup)
                .map((item) => {
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm flex items-center gap-3 transition-all cursor-pointer ${
                        active
                          ? 'nav-3d-active'
                          : 'btn-3d-secondary text-[#0B1F3A] font-semibold'
                      }`}
                    >
                      <span className={`shrink-0 ${active ? 'text-[#0B1F3A]' : 'text-[#96701D]'}`}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Navigation Mobile dengan Label Proporsional & Sub-Menu */}
      <nav
        aria-label="Navigasi Bawah Mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bottombar-3d backdrop-blur-md pb-safe print:hidden"
      >
        <div className="grid grid-cols-5 h-[58px]">
          {(
            [
              {
                key: 'dashboard',
                label: 'Beranda',
                shortLabel: 'Beranda',
                icon: <Home className="w-[18px] h-[18px]" />,
                section: 'dashboard' as NavSection,
              },
              {
                key: 'anggota',
                label: 'Anggota',
                shortLabel: 'Anggota',
                icon: <Users className="w-[18px] h-[18px]" />,
                section: 'anggota' as NavSection,
              },
              {
                key: 'kegiatan',
                label: 'Kegiatan dan Keuangan',
                shortLabel: 'Kegiatan',
                icon: <Calendar className="w-[18px] h-[18px]" />,
                group: 'kegiatan' as const,
              },
              {
                key: 'administrasi',
                label: 'Tata Kelola Aset',
                shortLabel: 'Kelola Aset',
                icon: <Package className="w-[18px] h-[18px]" />,
                group: 'administrasi' as const,
              },
              {
                key: 'sistem',
                label: 'Akun dan Pengaturan',
                shortLabel: 'Pengaturan',
                icon: <Settings className="w-[18px] h-[18px]" />,
                group: 'sistem' as const,
              },
            ] as const
          ).map((tab) => {
            const currentGroup = visibleNavItems.find((i) => i.id === activeSection)?.group;
            const active =
              'section' in tab
                ? activeSection === tab.section && !bottomPopupGroup
                : bottomPopupGroup === tab.group || (!bottomPopupGroup && currentGroup === tab.group);

            return (
              <button
                key={tab.key}
                type="button"
                aria-label={tab.label}
                aria-expanded={'group' in tab ? bottomPopupGroup === tab.group : undefined}
                onClick={() => {
                  if ('section' in tab) {
                    handleNavigate(tab.section);
                  } else {
                    const nextGroup = bottomPopupGroup === tab.group ? null : tab.group;
                    setBottomPopupGroup(nextGroup);
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 px-1 min-h-[44px] min-w-0 transition-colors cursor-pointer ${
                  active ? 'text-[#0B1F3A]' : 'text-slate-500'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-gradient-to-r from-[#C89B3C] via-[#E3B857] to-[#C89B3C]"
                  />
                )}
                <span
                  className={`w-8 h-7 rounded-lg flex items-center justify-center transition-all ${
                    active
                      ? 'bg-gradient-to-b from-[#FBF5E4] to-[#F3E2B3] text-[#96701D] border border-[#E3B857]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_6px_rgba(150,112,29,0.2)]'
                      : 'text-slate-500'
                  }`}
                >
                  {tab.icon}
                </span>
                <span
                  className={`max-w-full truncate text-[10px] leading-none tracking-tight ${
                    active ? 'font-bold text-[#0B1F3A]' : 'font-medium text-slate-500'
                  }`}
                >
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drawer Menu Tambahan Mobile Ringkas (82% Lebar Layar) */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#061326]/65 backdrop-blur-xs flex justify-end print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Organisasi"
        >
          <div className="w-[82vw] max-w-[310px] bg-gradient-to-b from-[#0E2444] via-[#081931] to-[#051021] text-white h-full flex flex-col shadow-[-8px_0_28px_rgba(6,19,38,0.45)] border-l border-white/10">
            <div className="px-3.5 py-3 border-b border-white/10 flex items-center justify-between bg-[#0B1F3A]/70">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size="sm" logoUrl={orgLogoUrl} />
                <div className="min-w-0">
                  <p className="font-display text-xs font-bold truncate text-white">{orgName}</p>
                  <p className="text-[11px] text-[#E3B857] truncate">
                    {ROLE_LABELS[user.role]} · @{user.username}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">{renderNavList()}</div>

            <div className="p-3 border-t border-white/10 bg-[#07162C]/80">
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(true)}
                className="w-full min-h-[40px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_2px_6px_rgba(0,0,0,0.25)] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#E3B857]" />
                <span>Keluar (Logout)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmLogoutOpen}
        title="Keluar dari Aplikasi?"
        description="Sesi Anda saat ini akan diakhiri. Anda perlu memasukkan username dan password untuk masuk kembali."
        confirmLabel="Ya, Keluar"
        tone="danger"
        onConfirm={() => void handleLogout()}
        onCancel={() => setConfirmLogoutOpen(false)}
      />
    </div>
  );
}
