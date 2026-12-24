import { useCallback, useEffect, useState } from 'react';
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
  FileSpreadsheet,
  LogOut,
  Menu,
  X,
  ChevronDown,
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
  fetchWorkspace,
  finalizeBaRekon,
  generateBaRekon,
  listBaRekonItems,
  listUsers,
  loginWithLocalAccount,
  logoutLocalAccount,
  proposeDeleteBaDraft,
  proposeReconciliation,
  rejectDeleteBaDraft,
  rejectReconciliation,
  seedSampleDataset,
  submitRoleFundingSource,
  toggleSp2dLock,
} from './lib/apiService';
import { LoginScreen, PendingApprovalScreen } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { PengisianView } from './components/PengisianView';
import { RekonsiliasiView } from './components/RekonsiliasiView';
import { BaRekonView } from './components/BaRekonView';
import { LaporanView } from './components/LaporanView';
import { RiwayatView } from './components/RiwayatView';
import { ImporDataView, KlasikView, PenggunaView } from './components/AdminViews';
import { ProfileModal, getInitials, isProfileIncomplete } from './components/ProfileModal';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard; roles: UserProfile['role'][] }[] = [
  { id: 'dashboard', label: 'Dasbor Utama', icon: LayoutDashboard, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'pengisian', label: 'Pengisian Sumber Dana', icon: ClipboardEdit, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'rekonsiliasi', label: 'Rekonsiliasi Selisih', icon: Scale, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'ba-rekon', label: 'Berita Acara Rekonsiliasi', icon: FileCheck2, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'laporan', label: 'Laporan dan Ekspor Data', icon: Download, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'riwayat', label: 'Riwayat Jejak Audit', icon: History, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'impor', label: 'Impor Data Anggaran', icon: Upload, roles: ['admin'] },
  { id: 'pengguna', label: 'Manajemen Pengguna & Peran', icon: Users, roles: ['admin'] },
  { id: 'klasik', label: 'Pemetaan Excel Cepat', icon: FileSpreadsheet, roles: ['admin', 'perbend', 'kasda'] },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [opdList, setOpdList] = useState<OpdItem[]>([]);
  const [allOpdOptions, setAllOpdOptions] = useState<OpdItem[]>([]);
  const [testRoleValue, setTestRoleValue] = useState<string>('admin');
  const [masterSources, setMasterSources] = useState<MasterSumberDana[]>([]);
  const [dpaItems, setDpaItems] = useState<DpaItem[]>([]);
  const [realisasi, setRealisasi] = useState<RealisasiItem[]>([]);
  const [baList, setBaList] = useState<BaRekon[]>([]);
  const [riwayat, setRiwayat] = useState<RiwayatLog[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);

  const loadWorkspace = useCallback(async (p: UserProfile) => {
    if (p.role === 'pending') return;
    setLoadingData(true);
    try {
      const data = await fetchWorkspace();
      setOpdList(data.opdList);
      if (data.allOpdOptions && data.allOpdOptions.length > 0) {
        setAllOpdOptions(data.allOpdOptions);
      } else if (p.role !== 'opd') {
        setAllOpdOptions(data.opdList);
      }
      setMasterSources(data.masterSources);
      setDpaItems(data.dpaItems);
      setRealisasi(data.realisasi);
      setBaList(data.baList);
      setRiwayat(data.riwayat);
      if (p.role === 'admin') {
        setUsers(data.users);
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal memuat data workspace.');
    } finally {
      setLoadingData(false);
    }
  }, []);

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
        setAuthReady(true);
        if (p.role !== 'pending') {
          await loadWorkspace(p);
        }
      } catch (err) {
        setLoginError(err instanceof Error ? err.message : 'Gagal memuat profil pengguna.');
        setAuthReady(true);
      }
    },
    [loadWorkspace],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      void syncUser(u);
    });
    return unsub;
  }, [syncUser]);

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
      const allowedTabs = NAV_ITEMS.filter((n) => n.roles.includes(nextProfile.role)).map((n) => n.id);
      if (!allowedTabs.includes(activeTab)) {
        setActiveTab('dashboard');
      }
      await loadWorkspace(nextProfile);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal mengganti peran simulasi.');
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
    setUsers([]);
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
    await loadWorkspace(profile);
    return res;
  }

  async function handleToggleLock(rows: RealisasiItem[], lock: boolean, reason: string) {
    if (!profile) throw new Error('Belum masuk.');
    await toggleSp2dLock(rows, lock, reason);
    await loadWorkspace(profile);
  }

  async function handleProposeRekon(ids: string[], finalSumberDana: string, catatan: string) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await proposeReconciliation(ids, finalSumberDana, catatan);
    await loadWorkspace(profile);
    return res;
  }

  async function handleApproveRekon(ids: string[]) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await approveReconciliation(ids);
    await loadWorkspace(profile);
    return res;
  }

  async function handleRejectRekon(ids: string[], catatan: string) {
    if (!profile) throw new Error('Belum masuk.');
    const res = await rejectReconciliation(ids, catatan);
    await loadWorkspace(profile);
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
    await loadWorkspace(profile);
    return baId;
  }

  async function handleFinalizeBa(baId: string) {
    if (!profile) return;
    await finalizeBaRekon(baId);
    await loadWorkspace(profile);
  }

  async function handleProposeDeleteBa(baId: string, alasan: string) {
    if (!profile) return;
    await proposeDeleteBaDraft(baId, alasan);
    await loadWorkspace(profile);
  }

  async function handleApproveDeleteBa(baId: string) {
    if (!profile) return { deleted: false };
    const res = await approveDeleteBaDraft(baId);
    await loadWorkspace(profile);
    return { deleted: res.deleted };
  }

  async function handleRejectDeleteBa(baId: string, alasan?: string) {
    if (!profile) return;
    await rejectDeleteBaDraft(baId, alasan);
    await loadWorkspace(profile);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Menyiapkan aplikasi...
      </div>
    );
  }

  if (!profile || (!firebaseUser && !profile.isLocalAccount)) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onLocalLogin={handleLocalLogin}
        loading={loginLoading}
        error={loginError}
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

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
  const perluRekonCount = realisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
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
          <div className="flex items-center gap-3 shrink-0">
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
              realisasi={realisasi}
              dpaItems={dpaItems}
              loading={loadingData}
              onNavigate={setActiveTab}
              onSeedSample={handleSeedSample}
              seeding={seeding}
            />
          )}

          {activeTab === 'pengisian' && (
            <PengisianView
              profile={profile}
              realisasi={realisasi}
              opdList={opdList}
              masterSources={masterSources}
              onSubmitSource={handleSubmitSource}
              onToggleLock={handleToggleLock}
            />
          )}

          {activeTab === 'rekonsiliasi' && (
            <RekonsiliasiView
              profile={profile}
              realisasi={realisasi}
              masterSources={masterSources}
              onPropose={handleProposeRekon}
              onApprove={handleApproveRekon}
              onReject={handleRejectRekon}
            />
          )}

          {activeTab === 'ba-rekon' && (
            <BaRekonView
              profile={profile}
              realisasi={realisasi}
              opdList={opdList}
              baList={baList}
              onGenerateBa={handleGenerateBa}
              onLoadBaItems={(baId) => listBaRekonItems(baId)}
              onFinalizeBa={handleFinalizeBa}
              onProposeDeleteBa={handleProposeDeleteBa}
              onApproveDeleteBa={handleApproveDeleteBa}
              onRejectDeleteBa={handleRejectDeleteBa}
            />
          )}

          {activeTab === 'laporan' && (
            <LaporanView
              profile={profile}
              realisasi={realisasi}
              dpaItems={dpaItems}
              opdList={opdList}
              riwayat={riwayat}
            />
          )}

          {activeTab === 'riwayat' && <RiwayatView riwayat={riwayat} />}

          {activeTab === 'impor' && profile.role === 'admin' && (
            <ImporDataView
              profile={profile}
              dpaItems={dpaItems}
              realisasi={realisasi}
              onDataImported={() => loadWorkspace(profile)}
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

          {activeTab === 'klasik' && profile.role !== 'opd' && <KlasikView />}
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
