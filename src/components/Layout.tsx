import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Building2,
  Calculator,
  CheckCircle2,
  Compass,
  Crosshair,
  Database,
  ExternalLink,
  Globe2,
  Layers,
  Loader2,
  MapPin,
  Menu,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type * as GeoJSON from 'geojson';
import { FINANCIAL_ASSUMPTION_SOURCES } from '../data/presets';
import { geocodeTaiwanAddress } from '../engines/gisParser';
import type {
  BuildingType,
  DataProvenance,
  PropertyCase,
  PropertyScoreResult,
  SpatialUpsideSync,
  TaiwanGeocodeResult,
  TownshipRecord,
} from '../types';

export type TabId = 'overview' | 'site3d' | 'finance' | 'market' | 'berlin' | 'dynamics';

export interface NewPropertyFormInput {
  name: string;
  county: string;
  township: string;
  townId?: string;
  lat?: number;
  lng?: number;
  address: string;
  buildingType: BuildingType;
  askingPriceWan: number;
  totalPing: number;
  landPing: number;
  ageYears: number;
  floor: number;
  totalFloors: number;
  targetRooms: number;
  targetRentPerRoomMonthly: number;
}

interface LayoutProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  cases: PropertyCase[];
  activeCase: PropertyCase | null;
  onSelectCase: (id: string) => void;
  onCreateCase: (input: NewPropertyFormInput) => void;
  onQuickAnalyzeAddress: (query: string) => Promise<TaiwanGeocodeResult | null>;
  isGeocodingAddress: boolean;
  scoreResult: PropertyScoreResult | null;
  townships: TownshipRecord[];
  townsGeoJson: GeoJSON.FeatureCollection | null;
  datasetLoading: boolean;
  datasetUpdatedAt: string | null;
  datasetSources: string[];
  datasetProvenance?: DataProvenance | null;
  syncedUpside: SpatialUpsideSync | null;
  openAddModalSignal?: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}> = [
  {
    id: 'overview',
    label: '物件評分總覽',
    shortDesc: '六維評分雷達與投資決策',
    icon: Compass,
  },
  {
    id: 'site3d',
    label: '基地地圖與 3D 格局',
    shortDesc: 'NLSC 分區圖資與 3D 剖面',
    icon: Layers,
    badge: '3D',
  },
  {
    id: 'finance',
    label: '隔套投報與理財引擎',
    shortDesc: '四方案試算、IRR 與壓力測試',
    icon: Calculator,
  },
  {
    id: 'market',
    label: '全台 368 區行情與需求',
    shortDesc: '實價統計、LQ、特徵迴歸、591',
    icon: TrendingUp,
  },
  {
    id: 'berlin',
    label: '量化空間均衡模型 (QSM)',
    shortDesc: 'ARSW (2015) · 空間均衡與 GIS',
    icon: Globe2,
    badge: 'QSM',
  },
  {
    id: 'dynamics',
    label: '存量流量、地價與法規退場',
    shortDesc: '20年租金循環、剩餘法與都更',
    icon: Activity,
  },
];

const BUILDING_TYPES: BuildingType[] = ['透天厝', '住宅大樓', '華廈', '公寓'];

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  cases,
  activeCase,
  onSelectCase,
  onCreateCase,
  onQuickAnalyzeAddress,
  isGeocodingAddress,
  scoreResult,
  townships,
  townsGeoJson,
  datasetLoading,
  datasetUpdatedAt,
  datasetSources,
  datasetProvenance,
  syncedUpside,
  openAddModalSignal,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [sourcesModalOpen, setSourcesModalOpen] = useState(false);
  const [headerQuery, setHeaderQuery] = useState('');
  const [modalGeocoding, setModalGeocoding] = useState(false);
  const [modalGeoStatus, setModalGeoStatus] = useState<string | null>(null);
  const [formLat, setFormLat] = useState<number | undefined>(undefined);
  const [formLng, setFormLng] = useState<number | undefined>(undefined);

  const counties = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const t of townships) {
      if (!seen.has(t.county)) {
        seen.add(t.county);
        list.push(t.county);
      }
    }
    return list.length > 0 ? list : ['彰化縣', '臺中市', '臺北市', '新北市', '桃園市', '臺南市', '高雄市'];
  }, [townships]);

  const [formCounty, setFormCounty] = useState(activeCase?.county || '臺北市');
  const [formTown, setFormTown] = useState(activeCase?.township || '大安區');
  const [formName, setFormName] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formType, setFormType] = useState<BuildingType>('透天厝');
  const [formPrice, setFormPrice] = useState(1200);
  const [formPing, setFormPing] = useState(42);
  const [formLandPing, setFormLandPing] = useState(24);
  const [formAge, setFormAge] = useState(25);
  const [formFloor, setFormFloor] = useState(1);
  const [formTotalFloors, setFormTotalFloors] = useState(4);
  const [formRooms, setFormRooms] = useState(6);
  const [formRent, setFormRent] = useState(7500);

  const availableTowns = useMemo(() => {
    const filtered = townships.filter((t) => t.county === formCounty);
    return filtered;
  }, [townships, formCounty]);

  const selectedTownRecord = useMemo(() => {
    return (
      townships.find((t) => t.county === formCounty && t.town === formTown) ||
      availableTowns[0] ||
      null
    );
  }, [townships, formCounty, formTown, availableTowns]);

  const handleOpenAddModal = () => {
    const initCounty = activeCase?.county || '臺北市';
    const initTowns = townships.filter((t) => t.county === initCounty);
    const matched =
      initTowns.find((t) => t.town === (activeCase?.township || '大安區')) ||
      initTowns[0] ||
      townships[0] ||
      null;
    setFormCounty(matched?.county || initCounty);
    setFormTown(matched?.town || activeCase?.township || '大安區');
    setFormName('');
    setFormAddress('');
    setFormType('透天厝');
    setFormPrice(matched ? Math.round(matched.saleUnitPriceMedian * 35) : 1500);
    setFormPing(35);
    setFormLandPing(20);
    setFormAge(25);
    setFormFloor(1);
    setFormTotalFloors(4);
    setFormRooms(5);
    setFormRent(matched?.rentStudioMedian ? Math.round(matched.rentStudioMedian) : 10000);
    setFormLat(undefined);
    setFormLng(undefined);
    setModalGeoStatus(null);
    setAddModalOpen(true);
  };

  useEffect(() => {
    if (openAddModalSignal && openAddModalSignal > 0) {
      handleOpenAddModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openAddModalSignal]);

  const handleHeaderAddressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerQuery.trim();
    if (!q || isGeocodingAddress) return;
    const res = await onQuickAnalyzeAddress(q);
    if (res) {
      setHeaderQuery('');
    }
  };

  const handleModalAutoLocate = async () => {
    const q = (formAddress.trim() || formName.trim()).trim();
    if (!q || modalGeocoding) return;
    setModalGeocoding(true);
    setModalGeoStatus(null);
    try {
      const geo = await geocodeTaiwanAddress(q, townships, townsGeoJson);
      if (geo) {
        setFormCounty(geo.township.county);
        setFormTown(geo.township.town);
        setFormLat(geo.lat);
        setFormLng(geo.lng);
        if (!formName.trim()) setFormName(geo.shortLabel);
        if (!formAddress.trim()) setFormAddress(geo.normalizedAddress);
        if (geo.township.rentStudioMedian > 0) {
          setFormRent(Math.round(geo.township.rentStudioMedian));
        }
        if (geo.township.saleUnitPriceMedian > 0) {
          setFormPrice(Math.round(geo.township.saleUnitPriceMedian * formPing));
        }
        setModalGeoStatus(
          `已定位：${geo.township.fullName}（${geo.precisionLabel} · ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}）`
        );
      } else {
        setModalGeoStatus('找不到符合地址，請加上縣市或鄉鎮市區名稱重試');
      }
    } finally {
      setModalGeocoding(false);
    }
  };

  const handleCountyChange = (nextCounty: string) => {
    setFormCounty(nextCounty);
    const list = townships.filter((t) => t.county === nextCounty);
    if (list.length > 0) {
      setFormTown(list[0].town);
      if (list[0].rentStudioMedian > 0) {
        setFormRent(Math.round(list[0].rentStudioMedian));
      }
      if (list[0].saleUnitPriceMedian > 0) {
        setFormPrice(Math.round(list[0].saleUnitPriceMedian * formPing));
      }
    }
  };

  const handleTownChange = (nextTown: string) => {
    setFormTown(nextTown);
    const rec = townships.find((t) => t.county === formCounty && t.town === nextTown);
    if (rec) {
      if (rec.rentStudioMedian > 0) setFormRent(Math.round(rec.rentStudioMedian));
      if (rec.saleUnitPriceMedian > 0) setFormPrice(Math.round(rec.saleUnitPriceMedian * formPing));
    }
  };

  const handleSubmitNewCase = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTown = selectedTownRecord?.town || formTown;
    const cleanName =
      formName.trim() || `${resolvedTown}${formType} ${formRooms}間評估案`;
    const cleanAddress =
      formAddress.trim() || `${formCounty}${resolvedTown}`;
    onCreateCase({
      name: cleanName,
      county: formCounty,
      township: resolvedTown,
      townId: selectedTownRecord?.townId,
      lat: formLat,
      lng: formLng,
      address: cleanAddress,
      buildingType: formType,
      askingPriceWan: Math.max(100, Number(formPrice) || 800),
      totalPing: Math.max(8, Number(formPing) || 30),
      landPing: Math.max(0, Number(formLandPing) || 0),
      ageYears: Math.max(0, Number(formAge) || 0),
      floor: Math.max(1, Number(formFloor) || 1),
      totalFloors: Math.max(1, Number(formTotalFloors) || 1),
      targetRooms: Math.max(1, Math.min(30, Number(formRooms) || 5)),
      targetRentPerRoomMonthly: Math.max(2000, Number(formRent) || 7000),
    });
    setAddModalOpen(false);
  };

  const verdictBadgeStyles = scoreResult
    ? {
        emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      }[scoreResult.verdictColor]
    : 'bg-slate-800/70 text-slate-400 border-slate-700';

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 border-r border-slate-800/80">
      {/* Brand */}
      <div className="px-5 py-5 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/20 via-cyan-500/20 to-slate-900 border border-emerald-500/30 shadow-lg shadow-emerald-950/40">
            <Building2 className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold tracking-tight text-slate-100 truncate">
              包租公包租婆的小算盤
            </h1>
            <p className="text-[11px] text-slate-400 truncate">
              全台 368 區隔套收租與都市經濟分析
            </p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
        <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          分析模組
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`group w-full flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all border ${
                isActive
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200 shadow-sm shadow-emerald-950/30'
                  : 'border-transparent text-slate-400 hover:bg-slate-900/90 hover:text-slate-200'
              }`}
            >
              <Icon
                className={`mt-0.5 h-4 w-4 shrink-0 transition-colors ${
                  isActive
                    ? 'text-emerald-400'
                    : 'text-slate-500 group-hover:text-slate-300'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{item.label}</span>
                  {item.badge && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${
                        isActive
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {item.shortDesc}
                </p>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Active property quick summary */}
      <div className="p-3 border-t border-slate-800/80 space-y-2.5">
        {syncedUpside && (
          <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/25 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>QSM 空間模型連動中</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5 truncate">
              {syncedUpside.townshipName} 樓價{' '}
              <span className="font-mono font-semibold text-cyan-300">
                {syncedUpside.floorPricePct >= 0 ? '+' : ''}
                {syncedUpside.floorPricePct.toFixed(2)}%
              </span>
            </p>
          </div>
        )}

        <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              全台開放資料引擎
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                datasetLoading ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  datasetLoading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
                }`}
              />
              {datasetLoading ? '載入中' : `${townships.length} 區就緒`}
            </span>
          </div>
          <p className="mt-1.5 text-[10px] text-slate-500 leading-relaxed">
            更新日期：{datasetUpdatedAt || '即時本地基準'}
            {datasetSources.length > 0 ? ` · ${datasetSources.slice(0, 2).join(' / ')}` : ''}
          </p>
          <button
            type="button"
            onClick={() => setSourcesModalOpen(true)}
            className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700/90 bg-slate-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 hover:border-cyan-500/50 hover:bg-slate-900 transition"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>資料來源與參數出處總表</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 z-20 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label="關閉選單"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
          <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            {/* Left: mobile menu + current case selector */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
                aria-label="開啟導覽選單"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-2 min-w-0 flex-1 max-w-md">
                <MapPin className="h-4 w-4 text-emerald-400 shrink-0 hidden sm:block" />
                {cases.length > 0 && activeCase ? (
                  <select
                    value={activeCase.id}
                    onChange={(e) => onSelectCase(e.target.value)}
                    className="w-full truncate rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    aria-label="選擇分析物件"
                  >
                    {cases.map((c) => (
                      <option key={c.id} value={c.id} className="bg-slate-900 text-slate-100">
                        {c.name}（{c.county}
                        {c.township} · {c.askingPriceWan.toLocaleString()}萬）
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="w-full truncate rounded-lg border border-dashed border-slate-700/80 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-400">
                    尚未建立分析物件 — 請輸入地址或新增
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleOpenAddModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors shrink-0 shadow-sm shadow-emerald-950/40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新增看房物件</span>
              </button>
            </div>

            {/* Center: 1-Click Taiwan Address Auto-Analysis Search Bar */}
            <form
              onSubmit={handleHeaderAddressSubmit}
              className="flex items-center gap-1.5 w-full md:w-auto md:flex-1 max-w-md order-3 md:order-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-cyan-400" />
                <input
                  type="text"
                  value={headerQuery}
                  onChange={(e) => setHeaderQuery(e.target.value)}
                  placeholder="輸入全台任一地址或地標 → 一鍵全套分析"
                  aria-label="輸入全台任一地址或地標一鍵全套分析"
                  className="w-full rounded-lg border border-cyan-500/35 bg-slate-900/95 pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/40"
                />
                {headerQuery && (
                  <button
                    type="button"
                    onClick={() => setHeaderQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                    aria-label="清除地址"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={isGeocodingAddress || !headerQuery.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed transition shrink-0"
              >
                {isGeocodingAddress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Crosshair className="h-3.5 w-3.5" />
                )}
                <span>一鍵分析</span>
              </button>
            </form>

            {/* Right: quick score badge & freshness */}
            <div className="flex items-center gap-2.5 flex-wrap order-2 md:order-3">
              {activeCase && scoreResult && (
                <button
                  type="button"
                  onClick={() => onSelectTab('overview')}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:brightness-110 ${verdictBadgeStyles}`}
                  title="點擊前往物件評分總覽"
                >
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {scoreResult.totalScore.toFixed(0)}分
                  </span>
                  <span className="rounded bg-slate-950/40 px-1.5 py-0.5 text-[10px] font-bold">
                    {scoreResult.grade} 級
                  </span>
                  <span className="hidden sm:inline">{scoreResult.verdict}</span>
                </button>
              )}

              {activeCase && activeCase.targetRooms >= 6 && (
                <button
                  type="button"
                  onClick={() => onSelectTab('dynamics')}
                  className="hidden xl:inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/15"
                  title="目標隔間達 6 間以上，須注意 H-1 類組公安申報"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>H-1 公安提醒</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSourcesModalOpen(true)}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 transition"
                title="檢視完整官方資料來源與財務參數出處總表"
              >
                <BookOpen className="h-3.5 w-3.5 text-cyan-400" />
                <span className="tabular-nums">
                  {datasetLoading ? '同步圖資中…' : `資料出處 (${datasetUpdatedAt || '2026'})`}
                </span>
              </button>
            </div>
          </div>

          {/* Sub-strip showing active section + property quick facts */}
          <div className="px-4 sm:px-6 py-1.5 border-t border-slate-900 bg-slate-900/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-slate-200">{activeNavMeta.label}</span>
              <span className="text-slate-600">/</span>
              <span className="truncate">
                {activeCase
                  ? activeCase.address
                  : '尚未建立分析物件，請於上方輸入全臺任一地址或地標一鍵分析'}
              </span>
            </div>
            {activeCase && (
              <div className="flex items-center gap-3 tabular-nums shrink-0">
                <span>
                  開價{' '}
                  <strong className="text-slate-200">
                    {activeCase.askingPriceWan.toLocaleString()} 萬
                  </strong>
                </span>
                <span>
                  權狀 <strong className="text-slate-200">{activeCase.totalPing} 坪</strong>
                </span>
                <span className="hidden sm:inline">
                  單價{' '}
                  <strong className="text-cyan-300">
                    {(activeCase.askingPriceWan / Math.max(1, activeCase.totalPing)).toFixed(1)} 萬/坪
                  </strong>
                </span>
                <span>
                  規劃 <strong className="text-emerald-300">{activeCase.targetRooms} 間</strong>
                </span>
              </div>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>

        {/* Global Academic Attribution & Open-Data Footer */}
        <footer className="border-t border-slate-800/80 bg-slate-950/80 px-4 sm:px-6 py-3.5 text-[11px] text-slate-400">
          <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <p className="leading-relaxed">
              <strong className="text-slate-300">包租公包租婆的小算盤</strong>｜本平台計量模型與財務分析架構係基於
              <span className="text-cyan-300/90 font-medium">
                國立彰化師範大學 115-1《都市與區域經濟學》課程教學資料
              </span>
              （收益還原、特徵價格 OLS、存量－流量、ARSW 2015 / IGC.CSM 量化空間均衡）延伸發展，並串接全臺 368 區最新官方公開統計與 OSRM 真實路網。
            </p>
            <button
              type="button"
              onClick={() => setSourcesModalOpen(true)}
              className="shrink-0 inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-medium transition"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>完整出處與致謝</span>
            </button>
          </div>
        </footer>
      </div>

      {/* Add Property Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => setAddModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/50">
              <div>
                <h2 className="text-base font-bold text-slate-100">
                  新增看房評估物件（支援全台 368 鄉鎮市區）
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  選定行政區後將自動帶入該區實價中位數、套房租金行情與市場資本化率
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitNewCase} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Quick Address Auto-Locate Bar inside Modal */}
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 space-y-2">
                <label className="block text-xs font-semibold text-cyan-200">
                  步驟 1（選填）：輸入門牌地址或地標，一鍵自動定位行政區與座標
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="例：台中市西屯區逢甲路、台北市大安區和平東路二段..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleModalAutoLocate}
                    disabled={modalGeocoding || (!formAddress.trim() && !formName.trim())}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-50 shrink-0"
                  >
                    {modalGeocoding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Crosshair className="h-3.5 w-3.5" />
                    )}
                    <span>地址自動定位</span>
                  </button>
                </div>
                {modalGeoStatus && (
                  <p className="text-[11px] text-emerald-300 font-medium">{modalGeoStatus}</p>
                )}
              </div>

              {/* Region selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    縣市
                  </label>
                  <select
                    value={formCounty}
                    onChange={(e) => handleCountyChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {counties.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    鄉鎮市區
                  </label>
                  <select
                    value={formTown}
                    onChange={(e) => handleTownChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {availableTowns.map((t) => (
                      <option key={t.townId} value={t.town}>
                        {t.town}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Selected Township Live Benchmark Preview */}
              {selectedTownRecord && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">區域買賣中位數</div>
                    <div className="font-mono font-semibold text-cyan-300 mt-0.5">
                      {selectedTownRecord.saleUnitPriceMedian.toFixed(1)} 萬/坪
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">套房租金中位數</div>
                    <div className="font-mono font-semibold text-emerald-300 mt-0.5">
                      {Math.round(selectedTownRecord.rentStudioMedian).toLocaleString()} 元/月
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">市場 Cap Rate</div>
                    <div className="font-mono font-semibold text-amber-300 mt-0.5">
                      {(selectedTownRecord.capRate * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">區域總人口</div>
                    <div className="font-mono font-semibold text-slate-200 mt-0.5">
                      {selectedTownRecord.population.toLocaleString()} 人
                    </div>
                  </div>
                </div>
              )}

              {/* Name & Address */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    物件名稱（自訂別名）
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={`例：${formTown}學區收租透天`}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    詳細門牌 / 路段
                  </label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder={`${formCounty}${formTown}...`}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Core specs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    建物類型
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as BuildingType)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {BUILDING_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    開價（萬元）
                  </label>
                  <input
                    type="number"
                    min={100}
                    step="any"
                    value={formPrice}
                    onChange={(e) => setFormPrice(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    權狀坪數（坪）
                  </label>
                  <input
                    type="number"
                    min={5}
                    step="any"
                    value={formPing}
                    onChange={(e) => setFormPing(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    地坪/持分（坪）
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={formLandPing}
                    onChange={(e) => setFormLandPing(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    屋齡（年）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    step="any"
                    value={formAge}
                    onChange={(e) => setFormAge(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    樓層 / 總樓層
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={formFloor}
                      onChange={(e) => setFormFloor(Number(e.target.value))}
                      className="w-1/2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <span className="text-slate-500">/</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={formTotalFloors}
                      onChange={(e) => setFormTotalFloors(Number(e.target.value))}
                      className="w-1/2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    預計隔間數（間）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={formRooms}
                    onChange={(e) => setFormRooms(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    預估單間月租（元）
                  </label>
                  <input
                    type="number"
                    min={1000}
                    step="any"
                    value={formRent}
                    onChange={(e) => setFormRent(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                >
                  建立物件並開始分析
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Comprehensive Data Sources & Financial Assumptions Attribution Modal */}
      {sourcesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm"
            onClick={() => setSourcesModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-4xl rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/70">
              <div>
                <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-cyan-400" />
                  包租公包租婆的小算盤｜資料來源、官方開放 API 與財務參數出處總表
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  透明揭露本平台全台灣 368 區實價、戶政、財稅、普查、路網與各項臺灣法規參數之真實來源
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSourcesModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                aria-label="關閉視窗"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-xs">
              {/* Academic Attribution Banner */}
              <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-4 space-y-1.5">
                <div className="text-sm font-bold text-cyan-200 flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4 text-cyan-400" />
                  平台起源與課程教學延伸說明
                </div>
                <p className="text-[11px] text-slate-200 leading-relaxed">
                  本網站係基於<strong>國立彰化師範大學 115-1 學期《都市與區域經濟學》課程教材</strong>（包含不動產財務現金流試算架構、收益還原法、特徵價格迴歸 OLS、存量－流量動態模型，以及授課教師改寫之 <code className="px-1 py-0.5 rounded bg-slate-900 text-cyan-300">IGC.CSM Colab 教學版</code> 量化空間均衡引擎）延伸發展而成；在保留嚴謹學術模型基礎上，進一步整合內政部、財政部、主計總處與 OpenStreetMap/OSRM 全臺 368 鄉鎮市區最新公開資料，提供免安裝、即時互動之實務決策工具。
                </p>
              </div>

              {/* Section 1: Official Open Data Provenance */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-bold text-emerald-300 flex items-center gap-1.5">
                    <Database className="h-4 w-4" />
                    一、官方開放資料集與即時空間服務來源
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400">
                    資料批次更新：{datasetProvenance?.updatedAt?.slice(0, 10) || datasetUpdatedAt || '2026'}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-slate-950/80">
                        <th className="py-2 px-3">資料項目</th>
                        <th className="py-2 px-3">主管機關 / 來源</th>
                        <th className="py-2 px-3">資料集 / 期別</th>
                        <th className="py-2 px-3">涵蓋與透明說明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {(datasetProvenance?.items ?? []).map((item) => (
                        <tr key={item.key} className="align-top">
                          <td className="py-2.5 px-3 font-semibold text-slate-200 whitespace-nowrap">
                            <div>{item.label}</div>
                            <span
                              className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                item.isExactOfficial
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {item.isExactOfficial ? '官方實測資料' : '官方＋校準補齊'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-300">
                            <div>{item.agency}</div>
                            {item.url && (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] text-cyan-400 hover:underline mt-0.5"
                              >
                                官方連結 <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300">
                            <div className="font-medium">{item.dataset}</div>
                            <div className="text-[10px] font-mono text-cyan-300 mt-0.5">
                              {item.period}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 leading-relaxed">
                            <div className="font-mono text-slate-200">{item.coverage}</div>
                            {item.notes && (
                              <div className="text-[11px] text-slate-400 mt-0.5">{item.notes}</div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 2: Financial, Legal & Academic Model Assumptions */}
              <div>
                <h3 className="text-sm font-bold text-cyan-300 flex items-center gap-1.5 mb-3">
                  <CheckCircle2 className="h-4 w-4" />
                  二、臺灣法規、財務假設基準與學術計量模型出處
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {FINANCIAL_ASSUMPTION_SOURCES.map((src) => (
                    <div
                      key={src.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100">{src.item}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-cyan-300 shrink-0">
                          {src.defaultValue}
                        </span>
                      </div>
                      <div className="text-[11px] text-emerald-300 font-medium">
                        出處：{src.source}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {src.notes}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-[11px] text-slate-400">
              <span>所有財務假設與模型參數皆可於各分頁介面中自由修改覆寫。</span>
              <button
                type="button"
                onClick={() => setSourcesModalOpen(false)}
                className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                關閉總表
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
