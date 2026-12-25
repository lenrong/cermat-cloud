import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  ClipboardEdit,
  Scale,
  FileCheck2,
  Download,
  History,
  Upload,
  Users,
  LogOut,
  Menu,
  X,
  ChevronDown,
  RefreshCw,
  Calendar,
  ArrowLeft,
} from 'lucide-react';
import {
  auth,
  getLocalSessionToken,
  googleProvider,
  setLocalSessionToken,
  setTestRoleOverride,
} from './firebase';
import {
  ROLE_LABELS,
  isCermatOnlyRole,
  isCermatRole,
  type ActiveTab,
  type BaRekon,
  type DpaItem,
  type InputLevel,
  type MasterSumberDana,
  type OpdItem,
  type RealisasiItem,
  type RiwayatLog,
  type UserProfile,
} from './types';
import {
  approveDeleteBaDraft,
  approveReconciliation,
  fetchMe,
  fetchPublicYears,
  fetchWorkspace,
  fetchWorkspaceVersion,
  finalizeBaRekon,
  generateBaRekon,
  listBaRekonItems,
  listUsers,
  loginWithLocalAccount,
  logoutLocalAccount,
  proposeDeleteBaDraft,
  proposeReconciliation,
  rejectDeleteBaDraft,
  rejectFinalizeBaRekon,
  rejectReconciliation,
  seedSampleDataset,
  submitRoleBulkFundingSources,
  submitRoleFundingSource,
  toggleSp2dLock,
  type WorkspacePayload,
} from './lib/apiService';
import { LoginScreen, PendingApprovalScreen } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { PengisianView } from './components/PengisianView';
import { RekonsiliasiView } from './components/RekonsiliasiView';
import { BaRekonView } from './components/BaRekonView';
import { LaporanView } from './components/LaporanView';
import { RiwayatView } from './components/RiwayatView';
import { ImporDataView, PenggunaView } from './components/AdminViews';
import { ProfileModal, getInitials, isProfileIncomplete } from './components/ProfileModal';
import { PortalLanding } from './components/PortalLanding';

const STORAGE_TAHUN_KEY = 'cermat_active_tahun';
const STORAGE_SHOW_PORTAL_KEY = 'cermat_show_portal';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard; roles: UserProfile['role'][] }[] = [
  { id: 'dashboard', label: 'Dasbor Utama', icon: LayoutDashboard, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'pengisian', label: 'Pengisian Sumber Dana', icon: ClipboardEdit, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'rekonsiliasi', label: 'Rekonsiliasi Selisih', icon: Scale, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'ba-rekon', label: 'Berita Acara Rekonsiliasi', icon: FileCheck2, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'laporan', label: 'Laporan dan Ekspor Data', icon: Download, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'riwayat', label: 'Riwayat Jejak Audit', icon: History, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'impor', label: 'Impor Data Anggaran', icon: Upload, roles: ['admin'] },
  { id: 'pengguna', label: 'Manajemen Pengguna & Peran', icon: Users, roles: ['admin'] },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [selectedTahun, setSelectedTahun] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_TAHUN_KEY) || String(new Date().getFullYear());
    } catch {
      return String(new Date().getFullYear());
    }
  });
  const [publicYears, setPublicYears] = useState<number[]>(() => {
    const cur = new Date().getFullYear();
    return [cur + 1, cur, cur - 1];
  });
  const [showPortal, setShowPortalState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SHOW_PORTAL_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const setShowPortal = useCallback((val: boolean) => {
    setShowPortalState(val);
    try {
      localStorage.setItem(STORAGE_SHOW_PORTAL_KEY, String(val));
    } catch {
      // Ignore storage write error
    }
  }, []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [syncingData, setSyncingData] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [opdList, setOpdList] = useState<OpdItem[]>([]);
  const [allOpdOptions, setAllOpdOptions] = useState<OpdItem[]>([]);
  const [testRoleValue, setTestRoleValue] = useState<string>('admin');
  const [masterSources, setMasterSources] = useState<MasterSumberDana[]>([]);
  const [dpaItems, setDpaItems] = useState<DpaItem[]>([]);
  const [realisasi, setRealisasi] = useState<RealisasiItem[]>([]);
  const [baList, setBaList] = useState<BaRekon[]>([]);
  const [riwayat, setRiwayat] = useState<RiwayatLog[]>([]);
  const [riwayatTotal, setRiwayatTotal] = useState<number>(0);
  const [users, setUsers] = useState<UserProfile[]>([]);

  const workspaceVersionRef = useRef<string>('');
  const dpaSignatureRef = useRef<string>('');
  const selectedTahunRef = useRef<string>(selectedTahun);
  const profileRef = useRef<UserProfile | null>(null);

  useEffect(() => {
    selectedTahunRef.current = selectedTahun;
  }, [selectedTahun]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const applyWorkspacePayload = useCallback((p: UserProfile, data: WorkspacePayload) => {
    if (data.opdList !== undefined) {
      setOpdList(data.opdList);
      if ((!data.allOpdOptions || data.allOpdOptions.length === 0) && p.role !== 'opd') {
        setAllOpdOptions(data.opdList);
      }
    }
    if (data.allOpdOptions && data.allOpdOptions.length > 0) {
      setAllOpdOptions(data.allOpdOptions);
    }
    if (data.masterSources !== undefined) setMasterSources(data.masterSources);
    if (data.dpaItems !== undefined) setDpaItems(data.dpaItems);
    if (data.realisasi !== undefined) setRealisasi(data.realisasi);
    if (data.baList !== undefined) setBaList(data.baList);
    if (data.riwayat !== undefined) setRiwayat(data.riwayat);
    if (typeof data.riwayatTotal === 'number') setRiwayatTotal(data.riwayatTotal);
    if (p.role === 'admin' && data.users !== undefined) setUsers(data.users);
  }, []);

  const syncVersionMeta = useCallback(async () => {
    try {
      const v = await fetchWorkspaceVersion();
      workspaceVersionRef.current = v.version;
      dpaSignatureRef.current = v.dpaSignature;
      setRiwayatTotal(v.riwayatTotal);
    } catch {
      // Ignore version probe errors
    }
  }, []);

  const loadWorkspace = useCallback(
    async (p: UserProfile, tahunOverride?: string) => {
      if (p.role === 'pending' || !isCermatRole(p.role)) return;
      const tahunToLoad = tahunOverride ?? selectedTahunRef.current;
      setLoadingData(true);
      try {
        const [data] = await Promise.all([fetchWorkspace(undefined, tahunToLoad), syncVersionMeta()]);
        if (selectedTahunRef.current === tahunToLoad) {
          applyWorkspacePayload(p, data);
          setLastSyncAt(new Date());
        }
      } catch (err) {
        setLoginError(err instanceof Error ? err.message : 'Gagal memuat data workspace.');
      } finally {
        setLoadingData(false);
      }
    },
    [applyWorkspacePayload, syncVersionMeta],
  );

  const refreshWorkspace = useCallback(
    async (p: UserProfile, include?: string[], tahunOverride?: string) => {
      if (p.role === 'pending' || !isCermatRole(p.role)) return;
      const tahunToLoad = tahunOverride ?? selectedTahunRef.current;
      setSyncingData(true);
      try {
        const [data] = await Promise.all([fetchWorkspace(include, tahunToLoad), syncVersionMeta()]);
        if (selectedTahunRef.current === tahunToLoad) {
          applyWorkspacePayload(p, data);
          setLastSyncAt(new Date());
        }
      } catch {
        // Keep current view intact if background/selective refresh encounters a transient issue
      } finally {
        setSyncingData(false);
      }
    },
    [applyWorkspacePayload, syncVersionMeta],
  );

  const handleChangeTahun = useCallback(
    (val: string) => {
      selectedTahunRef.current = val;
      setSelectedTahun(val);
      try {
        localStorage.setItem(STORAGE_TAHUN_KEY, val);
      } catch {
        // Ignore storage write error
      }
      const p = profileRef.current;
      if (p && p.role !== 'pending' && isCermatRole(p.role)) {
        void refreshWorkspace(p, ['dpa', 'realisasi', 'ba'], val);
      }
    },
    [refreshWorkspace],
  );

  useEffect(() => {
    let active = true;
    void fetchPublicYears()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res.years) && res.years.length > 0) {
          setPublicYears(res.years);
        }
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(STORAGE_TAHUN_KEY);
        } catch {
          saved = null;
        }
        if (!saved && res.latestDataYear) {
          const nextYear = String(res.latestDataYear);
          selectedTahunRef.current = nextYear;
          setSelectedTahun(nextYear);
          const p = profileRef.current;
          if (p && p.role !== 'pending' && isCermatRole(p.role)) {
            void refreshWorkspace(p, ['dpa', 'realisasi', 'ba'], nextYear);
          }
        }
      })
      .catch(() => {
        // Ignore public years probe error
      });
    return () => {
      active = false;
    };
  }, [refreshWorkspace]);

  const syncUser = useCallback(
    async (user: User | null) => {
      if (getLocalSessionToken()) {
        setAuthReady(true);
        return;
      }
      setFirebaseUser(user);
      if (!user) {
        setTestRoleOverride('');
        setTestRoleValue('admin');
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const p = await fetchMe();
        setProfile(p);
        if (isCermatOnlyRole(p.role)) {
          setShowPortal(false);
        }
        setAuthReady(true);
        if (isCermatRole(p.role)) {
          await loadWorkspace(p);
        }
      } catch (err) {
        setLoginError(err instanceof Error ? err.message : 'Gagal memuat profil pengguna.');
        setAuthReady(true);
      }
    },
    [loadWorkspace, setShowPortal],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      void syncUser(u);
    });
    return unsub;
  }, [syncUser]);

  // Background lightweight version polling (25s) when tab is visible
  useEffect(() => {
    if (!profile || profile.role === 'pending' || !isCermatRole(profile.role) || showPortal) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      if (loadingData || syncingData) return;
      try {
        const v = await fetchWorkspaceVersion();
        if (workspaceVersionRef.current && v.version !== workspaceVersionRef.current) {
          const dpaChanged = dpaSignatureRef.current !== '' && v.dpaSignature !== dpaSignatureRef.current;
          workspaceVersionRef.current = v.version;
          dpaSignatureRef.current = v.dpaSignature;
          const slices = dpaChanged
            ? ['opd', 'sources', 'dpa', 'realisasi', 'ba', 'riwayat']
            : ['realisasi', 'ba', 'riwayat'];
          await refreshWorkspace(profile, slices);
        } else if (!workspaceVersionRef.current) {
          workspaceVersionRef.current = v.version;
          dpaSignatureRef.current = v.dpaSignature;
        }
      } catch {
        // Silent retry on next tick
      }
    }, 25000);
    return () => window.clearInterval(timer);
  }, [profile, loadingData, syncingData, refreshWorkspace, showPortal]);

  async function handleLogin() {
    setLoginLoading(true);
    setLoginError('');
    try {
      setLocalSessionToken(null);
      setTestRoleOverride('');
      setTestRoleValue('admin');
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLocalLogin(username: string, password: string) {
    setLoginError('');
    setTestRoleOverride('');
    setTestRoleValue('admin');
    const { token, profile: localProfile } = await loginWithLocalAccount(username, password);
    setLocalSessionToken(token);
    setFirebaseUser(null);
    setProfile(localProfile);
    setShowPortal(false);
    setActiveTab('dashboard');
    await loadWorkspace(localProfile);
  }

  async function handleSwitchTestRole(value: string) {
    setTestRoleValue(value);
    if (value === 'admin') {
      setTestRoleOverride('');
    } else if (value === 'perbend' || value === 'kasda') {
      setTestRoleOverride(value);
    } else if (value.startsWith('opd:')) {
      setTestRoleOverride('opd', value.slice(4));
    }
    try {
      const nextProfile = await fetchMe();
      setProfile(nextProfile);
      if (isCermatRole(nextProfile.role)) {
        const allowedTabs = NAV_ITEMS.filter((n) => n.roles.includes(nextProfile.role)).map((n) => n.id);
        if (!allowedTabs.includes(activeTab)) {
          setActiveTab('dashboard');
        }
        await loadWorkspace(nextProfile);
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal mengganti peran simulasi.');
    }
  }

  async function handleReturnToPortal() {
    if (profile?.isSimulating) {
      setTestRoleOverride('');
      setTestRoleValue('admin');
      try {
        setProfile(await fetchMe());
      } catch {
        // Keep navigating back to portal
      }
    }
    setShowPortal(true);
  }

  async function handleSelectSystem(_sys: 'cermat') {
    let activeProfile = profile;
    if (activeProfile?.isSimulating) {
      setTestRoleOverride('');
      setTestRoleValue('admin');
      try {
        activeProfile = await fetchMe();
        setProfile(activeProfile);
      } catch {
        // Ignore transient profile refresh error
      }
    }
    setShowPortal(false);
    setActiveTab('dashboard');
    if (activeProfile && isCermatRole(activeProfile.role)) {
      await loadWorkspace(activeProfile);
    }
  }

  async function handleLogout() {
    if (getLocalSessionToken()) {
      try {
        await logoutLocalAccount();
      } catch {
        // Ignore network error during logout cleanup
      }
      setLocalSessionToken(null);
    } else {
      await signOut(auth);
    }
    workspaceVersionRef.current = '';
    dpaSignatureRef.current = '';
    setTestRoleOverride('');
    setTestRoleValue('admin');
    setFirebaseUser(null);
    setProfile(null);
    setRealisasi([]);
    setDpaItems([]);
    setOpdList([]);
    setAllOpdOptions([]);
    setBaList([]);
    setRiwayat([]);
    setRiwayatTotal(0);
    setUsers([]);
    setLastSyncAt(null);
    setShowPortal(true);
  }

  async function handleSeedSample() {
    if (!profile) return;
    setSeeding(true);
    try {
      await seedSampleDataset();
      await loadWorkspace(profile);
    } finally {
      setSeeding(false);
    }
  }

  async function handleSubmitSource(
    rows: RealisasiItem[],
    sumberDana: string,
    level: InputLevel,
    catatan: string,
  ) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await submitRoleFundingSource(rows, sumberDana, level, catatan);
    await refreshWorkspace(profile, ['realisasi', 'ba', 'riwayat']);
    return res;
  }

  async function handleSubmitBulkSources(
    items: Array<{ ids: string[]; sumberDana: string }>,
    level: InputLevel,
    catatan: string,
  ) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await submitRoleBulkFundingSources(items, level, catatan);
    await refreshWorkspace(profile, ['realisasi', 'ba', 'riwayat']);
    return res;
  }

  async function handleToggleLock(rows: RealisasiItem[], lock: boolean, reason: string) {
    if (!profile) throw new Error('Belum masuk.');
    await toggleSp2dLock(rows, lock, reason);
    await refreshWorkspace(profile, ['realisasi', 'riwayat']);
  }

  async function handleProposeRekon(ids: string[], finalSumberDana: string, catatan: string) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await proposeReconciliation(ids, finalSumberDana, catatan);
    await refreshWorkspace(profile, ['realisasi', 'ba', 'riwayat']);
    return res;
  }

  async function handleApproveRekon(ids: string[]) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await approveReconciliation(ids);
    await refreshWorkspace(profile, ['realisasi', 'ba', 'riwayat']);
    return res;
  }

  async function handleRejectRekon(ids: string[], catatan: string) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await rejectReconciliation(ids, catatan);
    await refreshWorkspace(profile, ['realisasi', 'ba', 'riwayat']);
    return res;
  }

  async function handleGenerateBa(params: {
    rows: RealisasiItem[];
    bulan: string;
    tahun: number;
    kodeOpd: string;
    namaOpd: string;
    penandatanganOpd: string;
    penandatanganPerbend: string;
    penandatanganKasda: string;
    penandatanganAdmin?: string;
    catatan: string;
  }) {
    if (!profile) throw new Error('Belum masuk.');
    const baId = await generateBaRekon({ ...params, penandatanganAdmin: '' });
    await refreshWorkspace(profile, ['ba', 'riwayat']);
    return baId;
  }

  async function handleFinalizeBa(baId: string): Promise<{ finalized: boolean; persetujuanRoles: string[] }> {
    if (!profile) return { finalized: false, persetujuanRoles: [] };
    const res = await finalizeBaRekon(baId);
    await refreshWorkspace(profile, ['ba', 'riwayat']);
    return { finalized: res.finalized, persetujuanRoles: res.persetujuanRoles };
  }

  async function handleRejectFinalizeBa(baId: string, alasan?: string) {
    if (!profile) return;
    await rejectFinalizeBaRekon(baId, alasan);
    await refreshWorkspace(profile, ['ba', 'riwayat']);
  }

  async function handleProposeDeleteBa(baId: string, alasan: string) {
    if (!profile) return;
    await proposeDeleteBaDraft(baId, alasan);
    await refreshWorkspace(profile, ['ba', 'riwayat']);
  }

  async function handleApproveDeleteBa(baId: string) {
    if (!profile) return { deleted: false };
    const res = await approveDeleteBaDraft(baId);
    await refreshWorkspace(profile, ['ba', 'riwayat']);
    return { deleted: res.deleted };
  }

  async function handleRejectDeleteBa(baId: string, alasan?: string) {
    if (!profile) return;
    await rejectDeleteBaDraft(baId, alasan);
    await refreshWorkspace(profile, ['ba', 'riwayat']);
  }

  const availableYears = useMemo(() => {
    const cur = new Date().getFullYear();
    const set = new Set<number>([cur - 1, cur, cur + 1, ...publicYears]);
    for (const r of realisasi) if (r.tahun) set.add(r.tahun);
    for (const d of dpaItems) if (d.tahun) set.add(d.tahun);
    for (const b of baList) if (b.tahun) set.add(b.tahun);
    if (selectedTahun !== 'ALL') {
      const num = Number(selectedTahun);
      if (Number.isFinite(num) && num >= 2000 && num <= 2100) set.add(num);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [publicYears, realisasi, dpaItems, baList, selectedTahun]);

  const scopedRealisasi = useMemo(
    () => (selectedTahun === 'ALL' ? realisasi : realisasi.filter((r) => String(r.tahun) === selectedTahun)),
    [realisasi, selectedTahun],
  );

  const scopedDpaItems = useMemo(
    () => (selectedTahun === 'ALL' ? dpaItems : dpaItems.filter((d) => String(d.tahun) === selectedTahun)),
    [dpaItems, selectedTahun],
  );

  const scopedBaList = useMemo(
    () => (selectedTahun === 'ALL' ? baList : baList.filter((b) => String(b.tahun) === selectedTahun)),
    [baList, selectedTahun],
  );

  const scopedMasterSources = useMemo(() => {
    if (selectedTahun === 'ALL') return masterSources;
    const match = masterSources.filter((m) => String(m.tahun) === selectedTahun);
    return match.length > 0 ? match : masterSources;
  }, [masterSources, selectedTahun]);

  const defaultNumericTahun =
    selectedTahun !== 'ALL' && Number.isFinite(Number(selectedTahun))
      ? Number(selectedTahun)
      : new Date().getFullYear();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Menyiapkan aplikasi...
      </div>
    );
  }

  if (!profile || (!firebaseUser && !profile.isLocalAccount)) {
    if (showPortal) {
      return (
        <PortalLanding
          onSelectSystem={(sys) => {
            void handleSelectSystem(sys);
          }}
        />
      );
    }
    return (
      <LoginScreen
        onLogin={handleLogin}
        onLocalLogin={handleLocalLogin}
        loading={loginLoading}
        error={loginError}
        selectedTahun={selectedTahun}
        availableYears={availableYears}
        onChangeTahun={handleChangeTahun}
        onBackToPortal={() => setShowPortal(true)}
      />
    );
  }

  if (profile.role === 'pending') {
    return (
      <PendingApprovalScreen
        profile={profile}
        onLogout={handleLogout}
        onRefresh={() => void syncUser(firebaseUser)}
      />
    );
  }

  const isRealAdmin = profile.realRole === 'admin' && !profile.isLocalAccount;

  // Logged-in real Admin can return to Portal Utama
  if (showPortal && isRealAdmin) {
    return (
      <PortalLanding
        currentUser={profile}
        onLogout={() => void handleLogout()}
        onSelectSystem={(sys) => {
          void handleSelectSystem(sys);
        }}
      />
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
  const perluRekonCount = scopedRealisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
  const activeNavLabel = visibleNav.find((n) => n.id === activeTab)?.label || 'Dasbor Utama';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 z-30 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-72 shrink-0 bg-slate-900 text-slate-200 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-white whitespace-nowrap">
              CERMAT CLOUD
            </div>
            <div className="text-[10px] leading-snug text-slate-400 mt-0.5 truncate" title="Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud">
              Cek dan Rekonsiliasi Transaksi
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active ? 'bg-blue-700 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'rekonsiliasi' && perluRekonCount > 0 && (
                  <span className="font-mono text-xs tabular-nums text-amber-300">{perluRekonCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-sm font-semibold text-white truncate">{profile.displayName}</div>
            <div className="text-xs text-slate-400 truncate">
              {ROLE_LABELS[profile.role]}
              {profile.role === 'opd' && profile.kodeOpd ? ` · ${profile.kodeOpd}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-20 bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-600 truncate">
              <span className="font-medium text-slate-900 whitespace-nowrap">CERMAT CLOUD</span>
              <span className="text-slate-300">/</span>
              <span className="truncate">{activeNavLabel}</span>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {isRealAdmin && (
              <button
                type="button"
                onClick={() => void handleReturnToPortal()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
                title="Kembali ke Portal Utama BPKAD"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Portal Utama</span>
              </button>
            )}
            <button
              type="button"
              disabled={syncingData || loadingData}
              onClick={() => void refreshWorkspace(profile)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              title={
                lastSyncAt
                  ? `Terakhir disinkronkan pukul ${lastSyncAt.toLocaleTimeString('id-ID')}`
                  : 'Segarkan data terbaru dari server'
              }
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${syncingData ? 'animate-spin text-blue-600' : ''}`} />
              <span className="hidden md:inline">{syncingData ? 'Menyegarkan...' : 'Segarkan'}</span>
            </button>

            {isRealAdmin && (
              <label className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                <span>Simulasi Peran:</span>
                <select
                  value={testRoleValue}
                  onChange={(e) => void handleSwitchTestRole(e.target.value)}
                  className="px-2 py-1 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-md max-w-[220px] cursor-pointer"
                >
                  <option value="admin">Administrator Sistem (Asli)</option>
                  <option value="perbend">Perbendaharaan</option>
                  <option value="kasda">Kas Daerah</option>
                  {allOpdOptions.map((o) => (
                    <option key={o.kodeOpd} value={`opd:${o.kodeOpd}`}>
                      Perangkat Daerah: {o.namaOpd}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label
              className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1.5"
              title="Pindah Tahun Anggaran aktif"
            >
              <Calendar className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <select
                value={selectedTahun}
                onChange={(e) => handleChangeTahun(e.target.value)}
                className="text-xs font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
              >
                <option value="ALL">Semua Tahun</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    TA {y}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer max-w-[260px]"
              title="Buka dan lengkapi data profil pengguna"
            >
              <div className="relative shrink-0">
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                  {getInitials(profile.displayName)}
                </div>
                {isProfileIncomplete(profile) && (
                  <span
                    className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white"
                    title="Lengkapi NIP dan Jabatan"
                  />
                )}
              </div>
              <div className="hidden sm:block text-left min-w-0 leading-tight">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {profile.displayName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {profile.nip ? `NIP ${profile.nip}` : ROLE_LABELS[profile.role]}
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </div>
        </header>

        {profile.isSimulating && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span>
              Mode Simulasi Peran aktif sebagai <strong>{ROLE_LABELS[profile.role]}</strong>
              {profile.role === 'opd' && profile.namaOpd ? ` (${profile.kodeOpd} — ${profile.namaOpd})` : ''}. Hak akses dan tampilan data mengikuti peran ini.
            </span>
            <button
              type="button"
              onClick={() => void handleSwitchTestRole('admin')}
              className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded cursor-pointer"
            >
              Kembali ke Administrator
            </button>
          </div>
        )}

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              profile={profile}
              realisasi={scopedRealisasi}
              dpaItems={scopedDpaItems}
              loading={loadingData}
              onNavigate={setActiveTab}
              onSeedSample={handleSeedSample}
              seeding={seeding}
            />
          )}

          {activeTab === 'pengisian' && (
            <PengisianView
              profile={profile}
              realisasi={scopedRealisasi}
              opdList={opdList}
              masterSources={scopedMasterSources}
              onSubmitSource={handleSubmitSource}
              onSubmitBulkSources={handleSubmitBulkSources}
              onToggleLock={handleToggleLock}
            />
          )}

          {activeTab === 'rekonsiliasi' && (
            <RekonsiliasiView
              profile={profile}
              realisasi={scopedRealisasi}
              masterSources={scopedMasterSources}
              onPropose={handleProposeRekon}
              onApprove={handleApproveRekon}
              onReject={handleRejectRekon}
            />
          )}

          {activeTab === 'ba-rekon' && (
            <BaRekonView
              profile={profile}
              realisasi={scopedRealisasi}
              opdList={opdList}
              baList={scopedBaList}
              onGenerateBa={handleGenerateBa}
              onLoadBaItems={(baId) => listBaRekonItems(baId)}
              onFinalizeBa={handleFinalizeBa}
              onRejectFinalizeBa={handleRejectFinalizeBa}
              onProposeDeleteBa={handleProposeDeleteBa}
              onApproveDeleteBa={handleApproveDeleteBa}
              onRejectDeleteBa={handleRejectDeleteBa}
              defaultTahun={defaultNumericTahun}
            />
          )}

          {activeTab === 'laporan' && (
            <LaporanView
              profile={profile}
              realisasi={scopedRealisasi}
              dpaItems={scopedDpaItems}
              opdList={opdList}
              riwayat={riwayat}
              riwayatTotal={riwayatTotal}
            />
          )}

          {activeTab === 'riwayat' && (
            <RiwayatView
              initialRiwayat={riwayat}
              initialTotal={riwayatTotal}
              refreshKey={lastSyncAt?.toISOString()}
            />
          )}

          {activeTab === 'impor' && profile.role === 'admin' && (
            <ImporDataView
              profile={profile}
              dpaItems={dpaItems}
              realisasi={realisasi}
              defaultTahun={defaultNumericTahun}
              onDataImported={() => refreshWorkspace(profile, ['opd', 'sources', 'dpa', 'realisasi', 'riwayat'])}
              onSeedSample={handleSeedSample}
              seeding={seeding}
            />
          )}

          {activeTab === 'pengguna' && profile.role === 'admin' && (
            <PenggunaView
              users={users}
              opdList={opdList}
              onRefreshUsers={async () => setUsers(await listUsers())}
            />
          )}
        </main>

        <footer className="no-print border-t border-slate-200 bg-white px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>CERMAT CLOUD — Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud</span>
          <span className="font-medium text-slate-700">© lenrong_ganteng</span>
        </footer>
      </div>

      <ProfileModal
        open={profileModalOpen}
        profile={profile}
        onClose={() => setProfileModalOpen(false)}
        onSaved={(nextProfile) => setProfile(nextProfile)}
        onLogout={() => void handleLogout()}
      />
    </div>
  );
}
