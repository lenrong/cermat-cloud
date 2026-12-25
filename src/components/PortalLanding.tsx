import { type CSSProperties, type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  ChevronRight,
  Cloud,
  Download,
  FileCheck2,
  FileText,
  Globe,
  Landmark,
  Layers,
  Lock,
  LogOut,
  Menu,
  Pause,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import heroBuildingImage from '../assets/images/portal_hero_bpkad_1798210172451.jpg';
import { ROLE_LABELS, type UserProfile } from '../types';
import { PerbendaharaanLogo } from './PerbendaharaanLogo';

interface PortalLandingProps {
  onSelectSystem: (system: 'cermat') => void;
  currentUser?: UserProfile | null;
  onLogout?: () => void;
}

type ServiceFilter = 'all' | 'active' | 'upcoming';
type UpcomingModuleId = 'eskpp' | 'desa';

interface UpcomingModuleInfo {
  id: UpcomingModuleId;
  title: string;
  subtitle: string;
  summary: string;
  stageNote: string;
  highlights: string[];
  workflow: string[];
}

interface WorkflowStep {
  number: string;
  label: string;
  title: string;
  roles: string;
  summary: string;
  points: string[];
}

const UPCOMING_MODULES: Record<UpcomingModuleId, UpcomingModuleInfo> = {
  eskpp: {
    id: 'eskpp',
    title: 'E-SKPP',
    subtitle: 'Elektronik Surat Keterangan Penghentian Pembayaran',
    summary:
      'Layanan digital untuk pengajuan, pemeriksaan, dan penerbitan SKPP bagi ASN yang pindah tugas, pensiun, atau berhenti agar pencairan hak dan penyesuaian gaji berlangsung tertib.',
    stageNote:
      'Saat ini masih dalam tahap perancangan alur verifikasi bersama unit terkait.',
    highlights: [
      'Pengajuan berkas mandiri berbasis NIP pegawai',
      'Alur verifikasi online berjenjang antar unit',
      'Penomoran surat dan arsip dokumen terpusat',
      'Pencetakan dokumen siap pakai dengan jejak persetujuan',
    ],
    workflow: [
      'Operator OPD menginput data pegawai dan dokumen pendukung.',
      'Bidang Perbendaharaan memvalidasi riwayat pembayaran dan potongan.',
      'Pejabat berwenang mengesahkan dan menerbitkan dokumen E-SKPP.',
    ],
  },
  desa: {
    id: 'desa',
    title: 'Sistem Pencairan Desa',
    subtitle: 'Pengelolaan Alokasi Dana Desa & Siltap Terpadu',
    summary:
      'Platform layanan khusus untuk pengajuan dokumen pencairan desa, persetujuan Kepala Badan BPKAD, serta verifikasi PPTK sebagai dasar penyusunan SPP di SIPD.',
    stageNote:
      'Sedang disiapkan sebagai aplikasi terpisah agar pengelolaan dokumen dan akun operasional tetap mandiri.',
    highlights: [
      'Pengajuan dokumen digital oleh admin pengelola desa',
      'Tinjauan dan persetujuan berjenjang Kepala Badan BPKAD',
      'Verifikasi kelengkapan dokumen hingga tingkat PPTK',
      'Rekapitulasi status pencairan per desa dan periode',
    ],
    workflow: [
      'Admin pengelola mengunggah berkas pengajuan sesuai desa dan tahapan.',
      'Pimpinan BPKAD meninjau kelengkapan dan memberikan persetujuan.',
      'PPTK memverifikasi akhir sebagai dasar penerbitan SPP pada SIPD.',
    ],
  },
};

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    number: '01',
    label: 'Pengisian Mandiri',
    title: 'OPD mencatat sumber dana sesuai SP2D',
    roles: 'Admin OPD · Bidang Perbendaharaan · Kas Daerah',
    summary:
      'Setiap Perangkat Daerah mengisi penetapan sumber dana untuk transaksi SP2D pada tahun anggaran berjalan, sementara data DPA dan realisasi dikelola terpusat oleh administrator.',
    points: [
      'Pencarian cepat berdasarkan nomor SP2D, OPD, atau uraian belanja',
      'Pemilihan sumber dana APBD, DAU, DAK, DBH, PAD, dan lainnya',
      'Pencatatan alasan khusus apabila terjadi penyesuaian sumber dana',
    ],
  },
  {
    number: '02',
    label: 'Konsensus Tiga Pihak',
    title: 'Sistem mendeteksi perbedaan dan menyamakan status',
    roles: 'OPD ↔ Perbendaharaan ↔ Kas Daerah',
    summary:
      'Setiap transaksi dibandingkan otomatis di antara tiga unsur utama. Rekonsiliasi hanya dianggap selesai secara sah apabila ketiga pihak menyepakati sumber dana yang sama.',
    points: [
      'Penandaan otomatis untuk transaksi yang masih berselisih atau kosong',
      'Pemantauan progres rekonsiliasi per OPD secara langsung',
      'Perubahan penting tercatat lengkap dalam riwayat aktivitas',
    ],
  },
  {
    number: '03',
    label: 'Berita Acara Resmi',
    title: 'Penerbitan dokumen rekonsiliasi siap cetak',
    roles: 'Admin OPD & Pejabat Penandatangan BPKAD',
    summary:
      'Hasil rekonsiliasi yang telah selaras disusun menjadi Berita Acara Rekonsiliasi resmi yang dapat ditinjau, dicetak dengan tata letak A4 lanskap, serta diarsipkan per periode.',
    points: [
      'Format tabel rekap sumber dana terstruktur sesuai kebutuhan audit',
      'Daftar pejabat penandatangan lengkap dengan NIP, jabatan, dan pangkat',
      'Status dokumen jelas mulai dari konsep hingga pengesahan akhir',
    ],
  },
];

const QUICK_LINKS = [
  {
    title: 'Teman Berbagi Mamuju',
    domain: 'temanberbagi.mamujukab.go.id',
    description: 'Portal berbagi informasi dan layanan pemerintahan Kabupaten Mamuju.',
    href: 'https://temanberbagi.mamujukab.go.id/v4/',
    iconClass: 'text-teal-400',
  },
  {
    title: 'Simgaji Taspen',
    domain: 'simgajiweb.taspen.co.id',
    description: 'Layanan pengelolaan data penggajian dan kepesertaan ASN.',
    href: 'https://simgajiweb.taspen.co.id/',
    iconClass: 'text-indigo-400',
  },
  {
    title: 'SIPD RI Kemendagri',
    domain: 'sipd.kemendagri.go.id',
    description: 'Sistem informasi pemerintahan daerah untuk perencanaan dan penatausahaan.',
    href: 'https://sipd.kemendagri.go.id/landing',
    iconClass: 'text-blue-400',
  },
];

const HERO_MOTES: Array<{
  left: string;
  top: string;
  size: string;
  duration: string;
  delay: string;
}> = [
  { left: '12%', top: '76%', size: '3px', duration: '11s', delay: '0s' },
  { left: '28%', top: '84%', size: '2px', duration: '14s', delay: '2.5s' },
  { left: '46%', top: '72%', size: '3px', duration: '12.5s', delay: '4.2s' },
  { left: '64%', top: '82%', size: '2px', duration: '15s', delay: '1.1s' },
  { left: '78%', top: '74%', size: '3px', duration: '13s', delay: '5.5s' },
  { left: '90%', top: '80%', size: '2px', duration: '16s', delay: '3.2s' },
];

function Reveal({
  children,
  className = '',
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -36px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`portal-reveal ${visible ? 'is-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

function handleSpotlightMove(event: MouseEvent<HTMLElement>) {
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
  el.style.setProperty('--my', `${event.clientY - rect.top}px`);
}

export function PortalLanding({ onSelectSystem, currentUser, onLogout }: PortalLandingProps) {
  const [serviceFilter, setServiceFilter] = useState<ServiceFilter>('all');
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [autoPlaySteps, setAutoPlaySteps] = useState(true);
  const [stepHoverPaused, setStepHoverPaused] = useState(false);
  const [selectedUpcoming, setSelectedUpcoming] = useState<UpcomingModuleId | null>(null);
  const [heroImageError, setHeroImageError] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  const activeStep = WORKFLOW_STEPS[activeStepIndex];
  const modalModule = selectedUpcoming ? UPCOMING_MODULES[selectedUpcoming] : null;

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      if (max <= 0) {
        setScrollProgress(0);
        return;
      }
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / max)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!autoPlaySteps || stepHoverPaused || selectedUpcoming) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setActiveStepIndex((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [autoPlaySteps, stepHoverPaused, selectedUpcoming, activeStepIndex]);

  useEffect(() => {
    if (!selectedUpcoming) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedUpcoming(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedUpcoming]);

  const showCermat = serviceFilter === 'all' || serviceFilter === 'active';
  const showUpcoming = serviceFilter === 'all' || serviceFilter === 'upcoming';

  const navItems = [
    { href: '#layanan', label: 'Layanan' },
    { href: '#alur-kerja', label: 'Alur Kerja' },
    { href: '#tautan-cepat', label: 'Tautan Cepat' },
    { href: '#tentang', label: 'Tentang' },
  ];

  const handleNavClick = () => {
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col selection:bg-blue-600 selection:text-white">
      {/* Top Bar: 1 row, 3 balanced zones + scroll hairline */}
      <header className="sticky top-0 z-40 h-16 border-b border-slate-800/80 bg-[#0B1120]/85 backdrop-blur-md">
        <div
          aria-hidden="true"
          style={{ transform: `scaleX(${scrollProgress})` }}
          className="absolute left-0 right-0 bottom-0 h-[2px] origin-left bg-gradient-to-r from-blue-600 via-sky-400 to-blue-500 transition-transform duration-100 pointer-events-none"
        />

        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-full flex items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#beranda"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 group focus:outline-none"
          >
            <PerbendaharaanLogo className="w-9 h-9 transition-transform duration-300 group-hover:scale-105" />
            <span className="text-sm font-bold tracking-tight text-white">
              Portal Perbendaharaan
            </span>
          </a>

          {/* Zone 2: Navigation Links */}
          <nav
            aria-label="Navigasi Portal"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300"
          >
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="relative whitespace-nowrap shrink-0 py-1 hover:text-white transition-colors after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-0 after:bg-blue-400 after:transition-all after:duration-200 hover:after:w-full"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action or Authenticated User */}
          <div className="flex items-center gap-3 shrink-0">
            {currentUser ? (
              <div className="flex items-center gap-3">
                <div className="hidden sm:block text-right leading-tight whitespace-nowrap">
                  <div className="text-xs font-semibold text-white max-w-[160px] truncate">
                    {currentUser.displayName}
                  </div>
                  <div className="text-[11px] text-emerald-400">
                    {ROLE_LABELS[currentUser.role]}
                  </div>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-red-600 hover:border-red-500 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onSelectSystem('cermat')}
                className="portal-btn-glint hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <span>Masuk CERMAT CLOUD</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Dropdown */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-slate-800 bg-[#0B1120]/95 backdrop-blur-md px-5 py-4 space-y-3 animate-portal-fade-in">
            <div className="flex flex-col space-y-2 text-sm font-medium text-slate-300">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={handleNavClick}
                  className="py-1.5 hover:text-white transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </div>
            {!currentUser && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSelectSystem('cermat');
                }}
                className="portal-btn-glint w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <span>Masuk CERMAT CLOUD</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Section with Ambient Dusk Aurora & Architectural Motion */}
        <section
          id="beranda"
          className="relative border-b border-slate-800/80 overflow-hidden"
        >
          {/* Ambient drifting twilight glow */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="animate-portal-aurora-a absolute -top-28 -left-24 w-[520px] h-[520px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.20),transparent_68%)]" />
            <div className="animate-portal-aurora-b absolute -bottom-32 right-[8%] w-[560px] h-[560px] rounded-full bg-[radial-gradient(circle,rgba(14,165,233,0.14),transparent_68%)]" />
          </div>

          {/* Fine architectural coordinate grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.045)_1px,transparent_1px)] bg-[size:64px_64px] [mask-image:radial-gradient(ellipse_78%_78%_at_50%_10%,#000_55%,transparent_100%)]"
          />

          {/* Subtle floating specular motes */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {HERO_MOTES.map((mote, idx) => (
              <span
                key={idx}
                style={
                  {
                    left: mote.left,
                    top: mote.top,
                    width: mote.size,
                    height: mote.size,
                    '--mote-dur': mote.duration,
                    '--mote-delay': mote.delay,
                  } as CSSProperties
                }
                className="animate-portal-mote absolute rounded-full bg-sky-300/70"
              />
            ))}
          </div>

          <div className="relative max-w-7xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              {/* Left Content: Staggered Reveal */}
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p
                  style={{ animationDelay: '40ms' }}
                  className="animate-portal-fade-up text-xs font-semibold uppercase tracking-[0.16em] text-blue-300"
                >
                  Pemerintah Kabupaten Mamuju · Provinsi Sulawesi Barat
                </p>

                <h1
                  style={{ animationDelay: '120ms' }}
                  className="animate-portal-fade-up mt-4 text-[clamp(2.25rem,4.3vw,3.65rem)] font-bold tracking-[-0.03em] leading-[1.06] text-white [text-wrap:balance]"
                >
                  Portal <span className="portal-gradient-shimmer">Perbendaharaan</span>
                </h1>

                <div
                  style={{ animationDelay: '210ms' }}
                  className="animate-portal-fade-up mt-3"
                >
                  <p className="text-base sm:text-lg font-semibold text-slate-100 leading-snug">
                    Bidang Perbendaharaan
                  </p>
                  <p className="text-sm sm:text-[15px] font-medium text-sky-200/90 leading-snug mt-0.5">
                    Badan Pengelola Keuangan dan Aset Daerah Kabupaten Mamuju
                  </p>
                  <div
                    aria-hidden="true"
                    className="animate-portal-line mt-4 h-[2px] w-28 bg-gradient-to-r from-blue-500 via-sky-400 to-transparent rounded-full"
                  />
                </div>

                <p
                  style={{ animationDelay: '290ms' }}
                  className="animate-portal-fade-up mt-5 text-[15px] text-slate-300 leading-relaxed max-w-xl"
                >
                  Satu pintu layanan digital bagi Bidang Perbendaharaan BPKAD dan seluruh Perangkat
                  Daerah (SKPD) Kabupaten Mamuju untuk menjalankan rekonsiliasi transaksi SP2D,
                  penyusunan Berita Acara, serta tata kelola keuangan daerah yang akuntabel.
                </p>

                <div
                  style={{ animationDelay: '360ms' }}
                  className="animate-portal-fade-up mt-8 flex flex-wrap items-center gap-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelectSystem('cermat')}
                    className="portal-btn-glint group inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                  >
                    <span>Masuk ke CERMAT CLOUD</span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </button>

                  <a
                    href="#layanan"
                    className="group inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-slate-300 hover:text-white transition-colors"
                  >
                    <span>Jelajahi Layanan</span>
                    <ChevronRight className="w-4 h-4 text-slate-500 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-sky-400" />
                  </a>
                </div>

                {/* Quiet Institutional Strip */}
                <div
                  style={{ animationDelay: '440ms' }}
                  className="animate-portal-fade-up mt-10 pt-6 border-t border-slate-800/80 grid grid-cols-3 gap-4 max-w-xl"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">Multi-OPD</div>
                    <div className="mt-0.5 text-xs text-slate-400">Terhubung antar SKPD</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">3 Pihak</div>
                    <div className="mt-0.5 text-xs text-slate-400">OPD · Perbend · Kasda</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">Arsip Resmi</div>
                    <div className="mt-0.5 text-xs text-slate-400">Berita Acara Rekonsiliasi</div>
                  </div>
                </div>
              </div>

              {/* Right Visual Frame with Ken Burns & Glass Light Sweep */}
              <div
                style={{ animationDelay: '180ms' }}
                className="lg:col-span-6 flex animate-portal-fade-in"
              >
                <div className="group relative w-full min-h-[290px] sm:min-h-[370px] lg:min-h-[450px] rounded-2xl overflow-hidden border border-slate-700/80 bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950">
                  {!heroImageError ? (
                    <img
                      src={heroBuildingImage}
                      alt="Gedung modern layanan keuangan daerah BPKAD Kabupaten Mamuju saat senja"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImageError(true)}
                      className="animate-portal-ken-burns absolute inset-0 w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
                      <Landmark className="w-12 h-12 text-blue-500/60 mb-3" />
                      <div className="text-sm font-semibold text-slate-200">
                        BPKAD Kabupaten Mamuju
                      </div>
                      <div className="text-xs text-slate-400 mt-1">
                        Bidang Perbendaharaan Daerah
                      </div>
                    </div>
                  )}

                  {/* Periodic subtle twilight glass reflection sweep */}
                  <div
                    aria-hidden="true"
                    className="animate-portal-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-sky-100/25 to-transparent"
                  />

                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#0B1120]/90 via-[#0B1120]/20 to-transparent"
                  />

                  <div className="absolute bottom-0 left-0 right-0 p-6 flex items-end justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-sky-300 tracking-wide">
                        Badan Pengelola Keuangan dan Aset Daerah
                      </div>
                      <div className="text-sm sm:text-base font-semibold text-white mt-0.5">
                        Kabupaten Mamuju · Provinsi Sulawesi Barat
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Services Section: Asymmetric Bento Grid + Functional Filter + Spotlight */}
        <section id="layanan" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-20">
          <Reveal>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-400">
                  Ekosistem Aplikasi
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Sistem &amp; Layanan Terintegrasi
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Pilih modul layanan perbendaharaan sesuai tugas dan kewenangan perangkat daerah Anda.
                </p>
              </div>

              {/* Segmented Filter Control */}
              <div
                role="tablist"
                aria-label="Filter status layanan"
                className="inline-flex items-center p-1 rounded-xl bg-slate-900 border border-slate-800 self-start md:self-auto"
              >
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'active', label: 'Aktif' },
                    { id: 'upcoming', label: 'Segera Hadir' },
                  ] as const
                ).map((tab) => {
                  const isActive = serviceFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setServiceFilter(tab.id)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all duration-200 cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Reveal>

          <Reveal delayMs={80}>
            <div
              key={serviceFilter}
              className={`grid gap-6 animate-portal-fade-up ${
                serviceFilter === 'all'
                  ? 'grid-cols-1 lg:grid-cols-3'
                  : serviceFilter === 'active'
                    ? 'grid-cols-1'
                    : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {/* Active Marquee Card: CERMAT CLOUD */}
              {showCermat && (
                <article
                  onMouseMove={handleSpotlightMove}
                  className={`portal-spotlight group rounded-2xl border border-slate-800 bg-slate-900/80 hover:border-blue-500/50 transition-all duration-300 hover:-translate-y-0.5 p-7 sm:p-8 flex flex-col justify-between ${
                    serviceFilter === 'all' ? 'lg:col-span-2' : ''
                  }`}
                >
                  <div className="relative z-10">
                    <div className="flex items-start justify-between gap-4">
                      <div className="w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/25 flex items-center justify-center text-blue-400 group-hover:bg-blue-600 group-hover:text-white group-hover:scale-105 transition-all duration-300">
                        <Cloud className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-semibold text-emerald-400">
                        Aktif · Operasional
                      </span>
                    </div>

                    <div className="mt-6 max-w-2xl">
                      <h3 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-white">
                        CERMAT CLOUD
                      </h3>
                      <p className="mt-1 text-sm font-medium text-blue-300">
                        Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud
                      </p>
                      <p className="mt-3 text-sm text-slate-300 leading-relaxed">
                        Monitoring real-time transaksi SP2D seluruh SKPD dengan pencocokan otomatis
                        lintas sumber dana (APBD, DAU, DAK, DBH, PAD, dan lainnya) melalui konsensus
                        OPD, Bidang Perbendaharaan, dan Kas Daerah.
                      </p>
                    </div>

                    <div className="mt-7 pt-6 border-t border-slate-800 grid sm:grid-cols-2 gap-x-8 gap-y-4 text-sm text-slate-300">
                      <div className="flex items-start gap-2.5">
                        <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium text-white">Konsensus Tiga Pihak</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Selaras antara OPD, Perbendaharaan, dan Kas Daerah
                          </div>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <FileCheck2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium text-white">Berita Acara Otomatis</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Format rekap siap cetak dan arsip per periode
                          </div>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <Layers className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium text-white">Multi-Sumber Dana</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Penetapan sumber dana terstruktur per transaksi SP2D
                          </div>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium text-white">Kontrol Akses Peran</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Ruang kerja terpisah untuk tiap OPD dan verifikator
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="relative z-10 mt-8 pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
                    <span className="text-xs text-slate-400">
                      Mendukung impor data DPA, Realisasi SP2D, dan riwayat perubahan.
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectSystem('cermat')}
                      className="portal-btn-glint group/btn inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Masuk ke CERMAT CLOUD</span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
                    </button>
                  </div>
                </article>
              )}

              {/* Upcoming Secondary Cards */}
              {showUpcoming && (
                <div
                  className={
                    serviceFilter === 'all'
                      ? 'flex flex-col gap-6'
                      : 'contents'
                  }
                >
                  {/* E-SKPP */}
                  <article
                    onMouseMove={handleSpotlightMove}
                    className="portal-spotlight flex-1 rounded-2xl border border-slate-800/90 bg-slate-900/45 hover:bg-slate-900/75 hover:border-slate-700 transition-all duration-300 hover:-translate-y-0.5 p-6 sm:p-7 flex flex-col justify-between"
                  >
                    <div className="relative z-10">
                      <div className="flex items-start justify-between gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                          <FileText className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-semibold text-amber-400">
                          Segera Hadir
                        </span>
                      </div>

                      <h3 className="mt-5 text-lg font-bold text-white">E-SKPP</h3>
                      <p className="mt-0.5 text-xs font-medium text-slate-300">
                        Elektronik Surat Keterangan Penghentian Pembayaran
                      </p>
                      <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                        Pengajuan, verifikasi berjenjang, dan penerbitan SKPP digital bagi ASN pindah
                        tugas, pensiun, atau berhenti.
                      </p>
                    </div>

                    <div className="relative z-10 mt-6 pt-4 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => setSelectedUpcoming('eskpp')}
                        className="group/link inline-flex items-center gap-1.5 text-sm font-medium text-slate-200 hover:text-blue-400 transition-colors cursor-pointer"
                      >
                        <span>Lihat Rencana Modul</span>
                        <ChevronRight className="w-4 h-4 transition-transform duration-200 group-hover/link:translate-x-0.5" />
                      </button>
                    </div>
                  </article>

                  {/* Sistem Pencairan Desa */}
                  <article
                    onMouseMove={handleSpotlightMove}
                    className="portal-spotlight flex-1 rounded-2xl border border-slate-800/90 bg-slate-900/45 hover:bg-slate-900/75 hover:border-slate-700 transition-all duration-300 hover:-translate-y-0.5 p-6 sm:p-7 flex flex-col justify-between"
                  >
                    <div className="relative z-10">
                      <div className="flex items-start justify-between gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-semibold text-amber-400">
                          Segera Hadir
                        </span>
                      </div>

                      <h3 className="mt-5 text-lg font-bold text-white">
                        Sistem Pencairan Desa
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-slate-300">
                        Pengelolaan Alokasi Dana Desa &amp; Siltap Terpadu
                      </p>
                      <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                        Sedang disiapkan sebagai aplikasi terpisah untuk pengajuan PMD, persetujuan
                        Kepala Badan BPKAD, hingga verifikasi PPTK.
                      </p>
                    </div>

                    <div className="relative z-10 mt-6 pt-4 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => setSelectedUpcoming('desa')}
                        className="group/link inline-flex items-center gap-1.5 text-sm font-medium text-slate-200 hover:text-blue-400 transition-colors cursor-pointer"
                      >
                        <span>Lihat Rencana Modul</span>
                        <ChevronRight className="w-4 h-4 transition-transform duration-200 group-hover/link:translate-x-0.5" />
                      </button>
                    </div>
                  </article>
                </div>
              )}
            </div>
          </Reveal>
        </section>

        {/* Interactive 3-Step Workflow Section with Smooth Auto-Progress */}
        <section
          id="alur-kerja"
          className="border-y border-slate-800/80 bg-slate-950/60"
          onMouseEnter={() => setStepHoverPaused(true)}
          onMouseLeave={() => setStepHoverPaused(false)}
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-20">
            <Reveal>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
                <div className="max-w-2xl space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-400">
                    Alur Rekonsiliasi
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Tiga tahap terkendali di CERMAT CLOUD
                  </h2>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Dirancang agar pencatatan sumber dana mudah ditelusuri sejak pengisian awal hingga
                    pengesahan Berita Acara.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setAutoPlaySteps((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900/70 hover:border-slate-700 text-xs font-medium text-slate-300 hover:text-white transition-colors self-start sm:self-auto cursor-pointer whitespace-nowrap"
                >
                  {autoPlaySteps ? <Pause className="w-3.5 h-3.5 text-blue-400" /> : <Play className="w-3.5 h-3.5 text-blue-400" />}
                  <span>{autoPlaySteps ? 'Jeda Putar Otomatis' : 'Putar Otomatis'}</span>
                </button>
              </div>
            </Reveal>

            <Reveal delayMs={80}>
              {/* Step Tabs */}
              <div
                role="tablist"
                aria-label="Tahapan rekonsiliasi CERMAT CLOUD"
                className="grid sm:grid-cols-3 border-b border-slate-800"
              >
                {WORKFLOW_STEPS.map((step, index) => {
                  const isActive = index === activeStepIndex;
                  const shouldAnimateBar = isActive && autoPlaySteps && !stepHoverPaused && !selectedUpcoming;
                  return (
                    <button
                      key={step.number}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setActiveStepIndex(index)}
                      className={`relative text-left px-4 sm:px-5 py-4 transition-colors cursor-pointer ${
                        isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums transition-colors ${
                            isActive ? 'text-blue-400' : 'text-slate-500'
                          }`}
                        >
                          {step.number}
                        </span>
                        <span className="text-sm font-semibold">{step.label}</span>
                      </div>

                      {isActive && (
                        <span
                          key={shouldAnimateBar ? `anim-${activeStepIndex}` : `static-${activeStepIndex}`}
                          aria-hidden="true"
                          className={`absolute left-0 right-0 bottom-0 h-[2px] bg-gradient-to-r from-blue-500 to-sky-400 ${
                            shouldAnimateBar ? 'animate-portal-step-progress' : ''
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Step Detail Panel */}
              <div
                key={activeStep.number}
                className="mt-8 grid lg:grid-cols-12 gap-8 items-start animate-portal-fade-up"
              >
                <div className="lg:col-span-7 space-y-4">
                  <div className="font-mono text-xs text-blue-400 tabular-nums">
                    TAHAP {activeStep.number} · {activeStep.roles}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    {activeStep.title}
                  </h3>
                  <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed max-w-2xl">
                    {activeStep.summary}
                  </p>
                </div>

                <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-4">
                    Cakupan Tahap Ini
                  </div>
                  <ul className="space-y-3 text-sm text-slate-200">
                    {activeStep.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Quick Links Section */}
        <section id="tautan-cepat" className="max-w-7xl mx-auto px-5 sm:px-8 py-16">
          <Reveal>
            <div className="mb-8 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-400">
                Referensi Eksternal
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                Tautan Cepat Terkait
              </h2>
              <p className="text-sm text-slate-400">
                Akses langsung ke platform resmi pendukung keuangan dan administrasi aparatur.
              </p>
            </div>
          </Reveal>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {QUICK_LINKS.map((link, index) => (
              <Reveal key={link.href} delayMs={index * 75}>
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onMouseMove={handleSpotlightMove}
                  className="portal-spotlight group h-full rounded-2xl border border-slate-800 bg-slate-900/50 hover:bg-slate-900 hover:border-blue-500/45 p-5 transition-all duration-300 hover:-translate-y-0.5 flex flex-col justify-between gap-4"
                >
                  <div className="relative z-10 flex items-start justify-between gap-3">
                    <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700/80 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-105">
                      <Globe className={`w-4 h-4 ${link.iconClass}`} />
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-blue-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>

                  <div className="relative z-10">
                    <h3 className="text-sm font-bold text-white group-hover:text-blue-400 transition-colors">
                      {link.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      {link.description}
                    </p>
                    <div className="mt-3 font-mono text-[11px] text-slate-500 truncate">
                      {link.domain}
                    </div>
                  </div>
                </a>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Institutional About Strip */}
        <section
          id="tentang"
          className="border-t border-slate-800/80 bg-slate-900/30"
        >
          <Reveal>
            <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 grid lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-400">
                  Tentang Portal
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-white [text-wrap:balance]">
                  Bidang Perbendaharaan, Badan Pengelola Keuangan dan Aset Daerah Kabupaten Mamuju
                </h2>
              </div>
              <div className="lg:col-span-7 text-sm text-slate-300 leading-relaxed space-y-5">
                <div className="space-y-3">
                  <p>
                    Portal ini dikembangkan secara internal untuk mendukung efektivitas, akurasi, dan
                    percepatan layanan perbendaharaan daerah bersama seluruh Perangkat Daerah (SKPD) di
                    lingkungan Pemerintah Kabupaten Mamuju.
                  </p>
                  <p className="text-slate-400">
                    Akses setiap sistem disesuaikan dengan peran dan kewenangan pengguna resmi. Untuk
                    kendala akun atau penyesuaian pejabat penandatangan, silakan berkoordinasi dengan
                    administrator Bidang Perbendaharaan BPKAD Kabupaten Mamuju.
                  </p>
                </div>

                {/* Official Logo Identity Card */}
                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="w-12 h-12 rounded-xl border border-slate-700/80 bg-[#0B1120] flex items-center justify-center p-1.5">
                        <PerbendaharaanLogo className="w-full h-full" />
                      </div>
                      <div
                        className="w-12 h-12 rounded-xl border border-slate-200/20 bg-slate-100 text-slate-900 flex items-center justify-center p-1.5"
                        title="Varian Monokrom untuk Kop Dokumen"
                      >
                        <PerbendaharaanLogo variant="mono" className="w-full h-full" />
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Identitas Visual Resmi Portal Perbendaharaan
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                        Perisai kas daerah, tiga alur konsensus (OPD · Perbendaharaan · Kasda), dan verifikasi sah.
                      </p>
                    </div>
                  </div>
                  <a
                    href="/logo-perbendaharaan.svg"
                    download="Logo-Portal-Perbendaharaan-BPKAD-Mamuju.svg"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-blue-600 hover:border-blue-500 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Logo (.svg)</span>
                  </a>
                </div>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#080D18]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <PerbendaharaanLogo className="w-7 h-7 shrink-0 hidden sm:block" />
            <div>
              <div className="font-semibold text-slate-200">
                Bidang Perbendaharaan · Badan Pengelola Keuangan dan Aset Daerah Kabupaten Mamuju
              </div>
              <div className="mt-0.5 text-slate-400">
                Pemerintah Kabupaten Mamuju — Provinsi Sulawesi Barat
              </div>
            </div>
          </div>
          <div className="text-slate-400 tabular-nums">
            © {new Date().getFullYear()} · lenrong_ganteng
          </div>
        </div>
      </footer>

      {/* Upcoming Module Preview Modal */}
      {modalModule && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="upcoming-module-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-portal-fade-in"
          onClick={() => setSelectedUpcoming(null)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden animate-portal-fade-up"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-800">
              <div>
                <div className="text-xs font-semibold text-amber-400">
                  Segera Hadir · Rencana Modul
                </div>
                <h3
                  id="upcoming-module-title"
                  className="mt-1 text-xl font-bold text-white"
                >
                  {modalModule.title}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">{modalModule.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUpcoming(null)}
                aria-label="Tutup rincian modul"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <p className="text-slate-300 leading-relaxed">{modalModule.summary}</p>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-300 leading-relaxed">
                {modalModule.stageNote}
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Ruang Lingkup yang Direncanakan
                </div>
                <ul className="space-y-2 text-slate-200">
                  {modalModule.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Gambaran Alur Layanan
                </div>
                <ol className="space-y-2 text-xs text-slate-300">
                  {modalModule.workflow.map((step, index) => (
                    <li key={step} className="flex items-start gap-2.5">
                      <span className="font-mono text-blue-400 font-semibold tabular-nums shrink-0">
                        0{index + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedUpcoming(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
