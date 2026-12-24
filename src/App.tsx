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
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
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
  decideReconciliation,
  ensureUserProfile,
  finalizeBaRekon,
  generateBaRekon,
  listBaRekon,
  listBaRekonItems,
  listDpaItems,
  listMasterSumberDana,
  listOpd,
  listRealisasi,
  listRiwayat,
  listUsers,
  seedSampleDataset,
  submitRoleFundingSource,
  toggleSp2dLock,
} from './lib/firestoreService';
import { LoginScreen, PendingApprovalScreen } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { PengisianView } from './components/PengisianView';
import { RekonsiliasiView } from './components/RekonsiliasiView';
import { BaRekonView } from './components/BaRekonView';
import { LaporanView } from './components/LaporanView';
import { RiwayatView } from './components/RiwayatView';
import { ImporDataView, KlasikView, PenggunaView } from './components/AdminViews';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard; roles: UserProfile['role'][] }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'pengisian', label: 'Pengisian SP2D', icon: ClipboardEdit, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'rekonsiliasi', label: 'Rekonsiliasi', icon: Scale, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'ba-rekon', label: 'BA Rekon', icon: FileCheck2, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'laporan', label: 'Multi Laporan', icon: Download, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'riwayat', label: 'Riwayat Audit', icon: History, roles: ['admin', 'opd', 'perbend', 'kasda'] },
  { id: 'impor', label: 'Impor Data', icon: Upload, roles: ['admin'] },
  { id: 'pengguna', label: 'Pengguna & Role', icon: Users, roles: ['admin'] },
  { id: 'klasik', label: 'Excel Cepat', icon: FileSpreadsheet, roles: ['admin', 'perbend', 'kasda'] },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [opdList, setOpdList] = useState<OpdItem[]>([]);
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
      const [opds, sources, dpa, rl, ba, logs] = await Promise.all([
        listOpd(p),
        listMasterSumberDana(),
        listDpaItems(p),
        listRealisasi(p),
        listBaRekon(p),
        listRiwayat(p),
      ]);
      setOpdList(opds);
      setMasterSources(sources);
      setDpaItems(dpa);
      setRealisasi(rl);
      setBaList(ba);
      setRiwayat(logs);
      if (p.role === 'admin') {
        const uList = await listUsers();
        setUsers(uList);
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  const syncUser = useCallback(
    async (user: User | null) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const p = await ensureUserProfile(user.uid, user.email || '', user.displayName || 'Pengguna');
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
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    await signOut(auth);
    setProfile(null);
    setRealisasi([]);
    setDpaItems([]);
    setOpdList([]);
    setBaList([]);
    setRiwayat([]);
  }

  async function handleSeedSample() {
    if (!profile) return;
    setSeeding(true);
    try {
      await seedSampleDataset(profile);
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
    const res = await submitRoleFundingSource(rows, sumberDana, level, profile, catatan);
    await loadWorkspace(profile);
    return res;
  }

  async function handleToggleLock(rows: RealisasiItem[], lock: boolean, reason: string) {
    if (!profile) throw new Error('Belum masuk.');
    await toggleSp2dLock(rows, lock, reason, profile);
    await loadWorkspace(profile);
  }

  async function handleDecideRekon(row: RealisasiItem, finalSumberDana: string, catatanRekon: string) {
    if (!profile) throw new Error('Belum masuk.');
    await decideReconciliation(row, finalSumberDana, catatanRekon, profile);
    await loadWorkspace(profile);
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
    penandatanganAdmin: string;
    catatan: string;
  }) {
    if (!profile) throw new Error('Belum masuk.');
    const baId = await generateBaRekon({
      ...params,
      existingCount: baList.length,
      actor: profile,
    });
    await loadWorkspace(profile);
    return baId;
  }

  async function handleFinalizeBa(baId: string) {
    if (!profile) return;
    await finalizeBaRekon(baId);
    await loadWorkspace(profile);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Menyiapkan aplikasi...
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return <LoginScreen onLogin={handleLogin} loading={loginLoading} error={loginError} />;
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

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
  const perluRekonCount = realisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
  const activeNavLabel = visibleNav.find((n) => n.id === activeTab)?.label || 'Dashboard';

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
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 bg-slate-900 text-slate-200 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-white whitespace-nowrap">
              CERMAT CLOUD
            </div>
            <div className="text-[10px] leading-snug text-slate-400 mt-0.5 truncate" title="Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud">
              Cek & Rekonsiliasi Transaksi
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
          <div className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            {ROLE_LABELS[profile.role]}
            {profile.role === 'opd' && profile.namaOpd ? ` · ${profile.namaOpd}` : ''}
          </div>
        </header>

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
              onDecide={handleDecideRekon}
            />
          )}

          {activeTab === 'ba-rekon' && (
            <BaRekonView
              profile={profile}
              realisasi={realisasi}
              opdList={opdList}
              baList={baList}
              onGenerateBa={handleGenerateBa}
              onLoadBaItems={(baId) => listBaRekonItems(baId, profile)}
              onFinalizeBa={handleFinalizeBa}
            />
          )}

          {activeTab === 'laporan' && (
            <LaporanView
              profile={profile}
              realisasi={realisasi}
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
    </div>
  );
}
