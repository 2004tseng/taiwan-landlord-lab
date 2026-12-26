import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building,
  Calculator,
  CheckCircle2,
  Copy,
  Crosshair,
  Globe2,
  Info,
  Loader2,
  MapPin,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import type {
  IncomeCapResult,
  PartitionScenarioResult,
  PropertyCase,
  PropertyScoreResult,
  ScoringWeightPresetId,
  ScoringWeights,
  SpatialUpsideSync,
  TaiwanGeocodeResult,
  TownshipRecord,
} from '../types';
import type { TabId } from './Layout';

export interface DashboardOverviewProps {
  cases: PropertyCase[];
  activeCase: PropertyCase | null;
  benchmarkCase: PropertyCase | null;
  scoreResult: PropertyScoreResult | null;
  benchmarkScoreResult: PropertyScoreResult | null;
  activeScenarioResult: PartitionScenarioResult | null;
  benchmarkScenarioResult: PartitionScenarioResult | null;
  activeIncomeCapResult: IncomeCapResult | null;
  benchmarkIncomeCapResult: IncomeCapResult | null;
  activeTownship: TownshipRecord | null;
  syncedUpside: SpatialUpsideSync | null;
  weights: ScoringWeights;
  activeWeightPreset: ScoringWeightPresetId | 'custom';
  onApplyWeightPreset: (presetId: ScoringWeightPresetId) => void;
  onChangeWeights: (next: ScoringWeights) => void;
  onSelectCase: (id: string) => void;
  onDuplicateCase: (id: string) => void;
  onDeleteCase: (id: string) => void;
  onNavigateTab: (tab: TabId) => void;
  onOpenAddModal: () => void;
  onQuickAnalyzeAddress: (
    query: string,
    overrides?: { askingPriceWan?: number; totalPing?: number }
  ) => Promise<TaiwanGeocodeResult | null>;
  onQuickOverrideCaseSpecs: (patch: {
    askingPriceWan?: number;
    totalPing?: number;
    targetRooms?: number;
  }) => void;
  isGeocodingAddress: boolean;
  lastGeocodeResult: TaiwanGeocodeResult | null;
}

const EXAMPLE_ADDRESS_CHIPS = [
  '台北市大安區和平東路',
  '台中市西屯區逢甲路',
  '新竹市東區光復路',
  '高雄市左營區博愛路',
];

const WEIGHT_PRESET_BUTTONS: Array<{
  id: ScoringWeightPresetId;
  label: string;
  desc: string;
}> = [
  { id: 'balanced', label: '均衡型', desc: '收租與抗跌並重' },
  { id: 'cashflow', label: '高現金流派', desc: '重視投報率與安全邊際' },
  { id: 'appreciation', label: '長線增值派', desc: '重視空間增值與核心區位' },
  { id: 'defensive', label: '低風險穩健派', desc: '重視法規合規與抗供給' },
];

const DIMENSION_LABELS: Record<keyof ScoringWeights, string> = {
  cashflow: '現金流投報',
  valuationMargin: '估價安全邊際',
  locationDemand: '區位與產業需求',
  supplyResilience: '供給抗跌韌性',
  spatialUpside: '空間增值潛力',
  legalRisk: '法規與裝修合規',
};

const fmtPct = (v: number | null | undefined, digits = 1) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
};

const fmtWan = (v: number | null | undefined, digits = 0) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} 萬`;
};

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  cases,
  activeCase,
  benchmarkCase,
  scoreResult,
  benchmarkScoreResult,
  activeScenarioResult,
  benchmarkScenarioResult,
  activeIncomeCapResult,
  benchmarkIncomeCapResult,
  activeTownship,
  syncedUpside,
  weights,
  activeWeightPreset,
  onApplyWeightPreset,
  onChangeWeights,
  onSelectCase,
  onDuplicateCase,
  onDeleteCase,
  onNavigateTab,
  onOpenAddModal,
  onQuickAnalyzeAddress,
  onQuickOverrideCaseSpecs,
  isGeocodingAddress,
  lastGeocodeResult,
}) => {
  const [quickQuery, setQuickQuery] = useState('');
  const [quickPriceInput, setQuickPriceInput] = useState<string>('');
  const [quickPingInput, setQuickPingInput] = useState<string>('');
  const [inlinePrice, setInlinePrice] = useState<number>(activeCase?.askingPriceWan ?? 1200);
  const [inlinePing, setInlinePing] = useState<number>(activeCase?.totalPing ?? 35);
  const [inlineRooms, setInlineRooms] = useState<number>(activeCase?.targetRooms ?? 5);

  useEffect(() => {
    if (!activeCase) return;
    setInlinePrice(activeCase.askingPriceWan);
    setInlinePing(activeCase.totalPing);
    setInlineRooms(activeCase.targetRooms);
  }, [
    activeCase?.id,
    activeCase?.askingPriceWan,
    activeCase?.totalPing,
    activeCase?.targetRooms,
  ]);

  const handleQuickAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q || isGeocodingAddress) return;
    const priceVal = Number(quickPriceInput);
    const pingVal = Number(quickPingInput);
    await onQuickAnalyzeAddress(q, {
      askingPriceWan: Number.isFinite(priceVal) && priceVal >= 100 ? priceVal : undefined,
      totalPing: Number.isFinite(pingVal) && pingVal >= 8 ? pingVal : undefined,
    });
  };

  const handleExampleChip = async (chip: string) => {
    if (isGeocodingAddress) return;
    setQuickQuery(chip);
    await onQuickAnalyzeAddress(chip);
  };

  // PUBLIC PRODUCT WELCOME / ONBOARDING HERO WHEN NO CASE EXISTS YET
  if (!activeCase || !scoreResult || !activeScenarioResult || !activeIncomeCapResult) {
    return (
      <div className="space-y-6">
        <section className="rounded-3xl border border-cyan-500/30 bg-gradient-to-br from-slate-900 via-cyan-950/30 to-emerald-950/20 p-6 sm:p-10 shadow-2xl">
          <div className="max-w-4xl mx-auto text-center space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              全臺 368 鄉鎮市區官方開放資料 × 量化空間均衡模型 (QSM)
            </div>

            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-50 leading-tight">
              輸入全臺任一地址或地標，立即啟動全套包租公投資分析
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl mx-auto leading-relaxed">
              整合內政部實價登錄、戶政青壯人口、財政部所得、主計總處 16 產業普查、OSRM 實際道路通勤與臺灣最新稅貸法規，一鍵產出六維投資評分、四方案隔套財務模型與空間增值模擬。
            </p>

            {/* Primary Address Search Form */}
            <form
              onSubmit={handleQuickAnalyzeSubmit}
              className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-left pt-2"
            >
              <div className="md:col-span-6 relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-400" />
                <input
                  type="text"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="輸入門牌、路段或地標（如 台北市大安區和平東路、台中市西屯區逢甲路、竹科）"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/90 pl-10 pr-3 py-3 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="number"
                  min={100}
                  step="any"
                  value={quickPriceInput}
                  onChange={(e) => setQuickPriceInput(e.target.value)}
                  placeholder="選填開價(萬)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-3 text-sm font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="number"
                  min={8}
                  step="any"
                  value={quickPingInput}
                  onChange={(e) => setQuickPingInput(e.target.value)}
                  placeholder="選填坪數(坪)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-3 text-sm font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={isGeocodingAddress || !quickQuery.trim()}
                  className="w-full h-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-lg shadow-emerald-950/40"
                >
                  {isGeocodingAddress ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      分析中…
                    </>
                  ) : (
                    <>
                      <Crosshair className="h-4 w-4" />
                      一鍵分析
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Example Try-It Chips + Manual Add Button */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <span className="text-xs text-slate-400">點選熱門區域立即體驗：</span>
              {EXAMPLE_ADDRESS_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isGeocodingAddress}
                  onClick={() => handleExampleChip(chip)}
                  className="rounded-full border border-slate-700 bg-slate-950/80 px-3 py-1 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
              >
                <Plus className="h-3.5 w-3.5" /> 手動新增看房物件
              </button>
            </div>
          </div>
        </section>

        {/* 3 Core Platform Capabilities Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                <MapPin className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-100">
                全台 368 區實登行情與租客需求
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                即時查詢全臺各鄉鎮實價買賣中位數、套房／整層租金、20–39 歲青壯比例、家戶中位所得與 16 大產業區位商數（LQ），並支援拖曳實登 CSV 執行特徵價格 OLS 迴歸。
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('market')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200"
            >
              直接瀏覽全台 368 區行情 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
                <Calculator className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-100">
                隔套財務引擎與升息壓力測試
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                並列比較 4 組購屋與隔間方案，內建央行第七波信用管制檢核、寬限期與本息攤還現金流、房地合一稅 2.0、H-1 公安提醒、收益還原估價與 ETF 機會成本對決。
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('dynamics')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
            >
              探索 20 年租金循環與剩餘法地價 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <Globe2 className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-100">
                QSM 空間均衡模型與 3D 格局
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                以 ARSW (2015) 量化空間均衡模型結合 OSRM 實際路網通勤，匯入 KML/SHP 模擬捷運通車或園區擴建對樓地板價格的帶動，並支援 NLSC 分區圖資與 3D 樓層剖面檢視。
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('berlin')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200"
            >
              啟動全台 QSM 空間均衡模擬 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      </div>
    );
  }
  const totalWeight = Math.max(
    0.001,
    weights.cashflow +
      weights.valuationMargin +
      weights.locationDemand +
      weights.supplyResilience +
      weights.spatialUpside +
      weights.legalRisk
  );

  // SVG gauge geometry
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const clampedScore = Math.max(0, Math.min(100, scoreResult.totalScore));
  const strokeDashoffset = circumference * (1 - clampedScore / 100);

  const gaugeColor =
    scoreResult.verdictColor === 'emerald'
      ? '#10b981'
      : scoreResult.verdictColor === 'amber'
        ? '#f59e0b'
        : '#f43f5e';

  const verdictTheme = {
    emerald: {
      pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      glow: 'from-emerald-500/15 via-slate-900/80 to-slate-900/90',
      grade: 'bg-emerald-500 text-slate-950',
    },
    amber: {
      pill: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      glow: 'from-amber-500/15 via-slate-900/80 to-slate-900/90',
      grade: 'bg-amber-400 text-slate-950',
    },
    rose: {
      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      glow: 'from-rose-500/15 via-slate-900/80 to-slate-900/90',
      grade: 'bg-rose-500 text-white',
    },
  }[scoreResult.verdictColor];

  const radarData = scoreResult.dimensions.map((d) => {
    const benchDim = benchmarkScoreResult?.dimensions.find((b) => b.key === d.key);
    return {
      dimension: d.label,
      active: Math.round(d.score),
      benchmark: benchDim ? Math.round(benchDim.score) : undefined,
    };
  });

  const handleWeightSlider = (key: keyof ScoringWeights, rawVal: number) => {
    onChangeWeights({
      ...weights,
      [key]: Math.max(2, Math.round(rawVal)),
    });
  };

  const activeUnitPrice = activeCase.askingPriceWan / Math.max(1, activeCase.totalPing);
  const priceGapPct =
    activeCase.askingPriceWan > 0
      ? ((scoreResult.recommendedMaxPriceWan - activeCase.askingPriceWan) /
          activeCase.askingPriceWan) *
        100
      : 0;

  return (
    <div className="space-y-6">
      {/* 1-CLICK TAIWAN ADDRESS AUTO-ANALYSIS BAR */}
      <section className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-slate-900/95 via-cyan-950/25 to-slate-900/95 p-4 sm:p-5 shadow-lg">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 border border-cyan-500/35 text-cyan-300">
                <Crosshair className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-100">
                  輸入全台任一地址或地標 → 一鍵全套分析
                </h2>
                <p className="text-[11px] text-slate-400">
                  自動地理編碼、匹配全台 368 區實價買賣與租金中位數、即時生成六維評分、四方案財務試算與 QSM 空間目標區
                </p>
              </div>
            </div>
            {lastGeocodeResult && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                已定位至 {lastGeocodeResult.township.fullName}（
                {lastGeocodeResult.precisionLabel}）
              </span>
            )}
          </div>

          <form
            onSubmit={handleQuickAnalyzeSubmit}
            className="grid grid-cols-1 lg:grid-cols-12 gap-2.5"
          >
            <div className="lg:col-span-6 relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-400" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="輸入門牌、路段或地標（如 台北市大安區和平東路、台中市西屯區逢甲路、竹科）"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/40"
              />
            </div>
            <div className="lg:col-span-2">
              <input
                type="number"
                min={100}
                step="any"
                value={quickPriceInput}
                onChange={(e) => setQuickPriceInput(e.target.value)}
                placeholder="選填開價(萬)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <input
                type="number"
                min={8}
                step="any"
                value={quickPingInput}
                onChange={(e) => setQuickPingInput(e.target.value)}
                placeholder="選填坪數(坪)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={isGeocodingAddress || !quickQuery.trim()}
                className="w-full h-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-md shadow-cyan-950/40"
              >
                {isGeocodingAddress ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    定位分析中…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    一鍵全套分析
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Example Address Chips + Quick Inline Spec Tweak */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">熱門地址試算：</span>
              {EXAMPLE_ADDRESS_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isGeocodingAddress}
                  onClick={() => handleExampleChip(chip)}
                  className="rounded-full border border-slate-700/80 bg-slate-950/80 px-2.5 py-0.5 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 transition disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-1.5">
              <span className="text-slate-400 font-medium">快速微調本案：</span>
              <label className="inline-flex items-center gap-1 text-slate-400">
                開價
                <input
                  type="number"
                  min={100}
                  step="any"
                  value={inlinePrice}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInlinePrice(v);
                    if (v >= 100) onQuickOverrideCaseSpecs({ askingPriceWan: v });
                  }}
                  className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right font-mono text-cyan-300"
                />
                萬
              </label>
              <label className="inline-flex items-center gap-1 text-slate-400">
                坪數
                <input
                  type="number"
                  min={8}
                  step="any"
                  value={inlinePing}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInlinePing(v);
                    if (v >= 8) onQuickOverrideCaseSpecs({ totalPing: v });
                  }}
                  className="w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right font-mono text-slate-100"
                />
                坪
              </label>
              <label className="inline-flex items-center gap-1 text-slate-400">
                隔間
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={inlineRooms}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInlineRooms(v);
                    if (v >= 1 && v <= 30) onQuickOverrideCaseSpecs({ targetRooms: v });
                  }}
                  className="w-12 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right font-mono text-emerald-300"
                />
                間
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* HERO EXECUTIVE SCORECARD */}
      <section
        className={`rounded-2xl border border-slate-800 bg-gradient-to-br ${verdictTheme.glow} p-6 shadow-xl`}
      >
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
          {/* Score Gauge */}
          <div className="xl:col-span-3 flex flex-col items-center justify-center">
            <div className="relative h-36 w-36 flex items-center justify-center">
              <svg className="h-36 w-36 -rotate-90" viewBox="0 0 140 140">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="11"
                />
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[11px] font-medium text-slate-400">綜合評分</span>
                <span className="text-4xl font-extrabold tracking-tight text-slate-50 font-mono tabular-nums">
                  {scoreResult.totalScore.toFixed(0)}
                </span>
                <span
                  className={`mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-extrabold ${verdictTheme.grade}`}
                >
                  {scoreResult.grade} 級評等
                </span>
              </div>
            </div>
            <div
              className={`mt-3 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-bold ${verdictTheme.pill}`}
            >
              <Award className="h-3.5 w-3.5" />
              <span>投資判決：{scoreResult.verdict}</span>
            </div>
          </div>

          {/* Core Executive Metrics */}
          <div className="xl:col-span-9 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-50 tracking-tight">
                    {activeCase.name}
                  </h2>
                  <span className="rounded-md bg-slate-800/90 border border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                    {activeCase.buildingType} · {activeCase.ageYears}年
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  {activeCase.address}
                  {activeCase.subtitle ? ` · ${activeCase.subtitle}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateTab('finance')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
                >
                  調整隔套方案 <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('site3d')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
                >
                  3D 格局與地圖
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('berlin')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition"
                >
                  QSM 空間模擬
                </button>
              </div>
            </div>

            {/* 4 Key Verdict KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
                <div className="text-[11px] text-slate-400">
                  建議最高出價（純收益還原法）
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-300">
                  {fmtWan(scoreResult.recommendedMaxPriceWan, 0)}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500 font-mono tabular-nums">
                  NOI÷Cap {(activeIncomeCapResult.partition.incomeValue / 10000).toFixed(0)}萬 − 裝潢 {(activeIncomeCapResult.partition.renoCost / 10000).toFixed(0)}萬
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  開價 {fmtWan(activeCase.askingPriceWan, 0)}（
                  <span
                    className={
                      priceGapPct >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
                    }
                  >
                    {priceGapPct >= 0
                      ? `折價空間 +${priceGapPct.toFixed(1)}%`
                      : `建議議價 -${scoreResult.requiredDiscountPct.toFixed(1)}%`}
                  </span>
                  ）
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
                <div className="text-[11px] text-slate-400">
                  現行方案 IRR / 現金投報率
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-cyan-300">
                  {fmtPct(activeScenarioResult.irr, 1)}
                  <span className="text-xs text-slate-500 font-normal mx-1">/</span>
                  <span className="text-base text-slate-200">
                    {fmtPct(activeScenarioResult.cashOnCashYield, 1)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400 truncate">
                  方案：{activeScenarioResult.name}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
                <div className="text-[11px] text-slate-400">自有資金門檻 & 償債比 DSCR</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-100">
                  {fmtWan(activeScenarioResult.ownCapitalWan, 0)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  DSCR{' '}
                  <span
                    className={
                      activeScenarioResult.dscr >= 1.25
                        ? 'text-emerald-400 font-semibold'
                        : activeScenarioResult.dscr >= 1.0
                          ? 'text-amber-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                    }
                  >
                    {activeScenarioResult.dscr.toFixed(2)}x
                  </span>{' '}
                  · 總投報 {fmtPct(activeScenarioResult.totalRoi, 1)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
                <div className="text-[11px] text-slate-400">區域行情 vs 本案開價單價</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-100">
                  {activeUnitPrice.toFixed(1)}{' '}
                  <span className="text-xs font-normal text-slate-400">萬/坪</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  {activeTownship
                    ? `${activeTownship.town}中位 ${activeTownship.saleUnitPriceMedian.toFixed(1)} 萬/坪`
                    : '尚無該區實價中位數'}
                </div>
              </div>
            </div>

            {syncedUpside && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-cyan-200">
                  <Sparkles className="h-4 w-4 text-cyan-400 shrink-0" />
                  <span>
                    已連動量化空間均衡模型 QSM（{syncedUpside.townshipName}
                    {syncedUpside.sourceLabel ? ` · ${syncedUpside.sourceLabel}` : ''}）：樓地板價格{' '}
                    <strong className="font-mono">
                      {syncedUpside.floorPricePct >= 0 ? '+' : ''}
                      {syncedUpside.floorPricePct.toFixed(2)}%
                    </strong>
                    ，居住人口{' '}
                    <strong className="font-mono">
                      {syncedUpside.populationPct >= 0 ? '+' : ''}
                      {syncedUpside.populationPct.toFixed(2)}%
                    </strong>
                  </span>
                </div>
                <span className="text-[11px] text-cyan-300/80">已計入「空間增值潛力」維度</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* RADAR CHART + WEIGHT CUSTOMIZER + DIAGNOSTIC ALERTS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: 6-Dimension Radar + Weight Controls */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
                六維投資體質雷達與客製化權重
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                依您的投資流派即時調整評分權重，同時疊加對照基準物件
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WEIGHT_PRESET_BUTTONS.map((p) => {
                const selected = activeWeightPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onApplyWeightPreset(p.id)}
                    title={p.desc}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition border ${
                      selected
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center flex-1">
            {/* Radar */}
            <div className="md:col-span-7 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData} outerRadius="74%">
                  <PolarGrid stroke="#334155" />
                  <PolarAngleAxis
                    dataKey="dimension"
                    tick={{ fill: '#cbd5e1', fontSize: 11 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 100]}
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    axisLine={false}
                  />
                  {benchmarkScoreResult && benchmarkCase && benchmarkCase.id !== activeCase.id && (
                    <Radar
                      name={benchmarkCase.name}
                      dataKey="benchmark"
                      stroke="#38bdf8"
                      fill="#38bdf8"
                      fillOpacity={0.14}
                      strokeDasharray="4 3"
                    />
                  )}
                  <Radar
                    name={activeCase.name}
                    dataKey="active"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.32}
                    strokeWidth={2}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>

            {/* Dimension Score & Weight Sliders */}
            <div className="md:col-span-5 space-y-2.5">
              {scoreResult.dimensions.map((dim) => {
                const normPct = (weights[dim.key] / totalWeight) * 100;
                const barColor =
                  dim.status === 'excellent'
                    ? 'text-emerald-400'
                    : dim.status === 'good'
                      ? 'text-cyan-300'
                      : dim.status === 'caution'
                        ? 'text-amber-300'
                        : 'text-rose-400';
                return (
                  <div
                    key={dim.key}
                    className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-200">
                        {DIMENSION_LABELS[dim.key]}
                      </span>
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span className="text-[10px] text-slate-500">
                          權重 {normPct.toFixed(0)}%
                        </span>
                        <span className={`font-bold ${barColor}`}>
                          {dim.score.toFixed(0)}分
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={50}
                      step={1}
                      value={weights[dim.key]}
                      onChange={(e) => handleWeightSlider(dim.key, Number(e.target.value))}
                      className="mt-1.5 w-full accent-emerald-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                      aria-label={`${DIMENSION_LABELS[dim.key]}權重`}
                    />
                    <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                      {dim.summary}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Key Diagnostic Alerts */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              關鍵投資診斷與風險警示
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              自動偵測 H-1 類組公安、央行限貸、土地價值與收租落差等實務痛點
            </p>
          </div>

          <div className="space-y-2.5 flex-1 overflow-y-auto max-h-[380px] pr-1">
            {scoreResult.diagnostics.map((diag, idx) => {
              const styleMap = {
                critical: {
                  wrap: 'border-rose-500/35 bg-rose-500/10',
                  icon: <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />,
                  title: 'text-rose-200',
                },
                warning: {
                  wrap: 'border-amber-500/35 bg-amber-500/10',
                  icon: <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />,
                  title: 'text-amber-200',
                },
                positive: {
                  wrap: 'border-emerald-500/30 bg-emerald-500/10',
                  icon: <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />,
                  title: 'text-emerald-200',
                },
                info: {
                  wrap: 'border-cyan-500/30 bg-cyan-500/10',
                  icon: <Info className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />,
                  title: 'text-cyan-200',
                },
              }[diag.severity];

              return (
                <div
                  key={`${diag.title}-${idx}`}
                  className={`rounded-xl border p-3 flex items-start gap-2.5 ${styleMap.wrap}`}
                >
                  {styleMap.icon}
                  <div className="min-w-0">
                    <div className={`text-xs font-bold ${styleMap.title}`}>{diag.title}</div>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                      {diag.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* BENCHMARK COMPARISON + CASE LIBRARY */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Side-by-Side Comparison Card */}
        <section className="xl:col-span-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Scale className="h-4 w-4 text-cyan-400" />
                物件橫向並排對比（本案 vs 對照物件）
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                對比現金流效率、土地持分保值與進場門檻差異（ETF 基準預設 5% 為臺灣 0050/0056 扣通膨保守年化參考，可於財務頁自訂）
              </p>
            </div>
          </div>

          {benchmarkCase && benchmarkScoreResult && benchmarkScenarioResult && benchmarkIncomeCapResult ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 text-left font-medium">評估指標</th>
                    <th className="py-2 text-right font-semibold text-emerald-300">
                      {activeCase.name}
                    </th>
                    <th className="py-2 text-right font-semibold text-cyan-300">
                      {benchmarkCase.name}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">六維綜合評分</td>
                    <td className="py-2.5 text-right font-bold text-emerald-300">
                      {scoreResult.totalScore.toFixed(0)} 分（{scoreResult.grade}）
                    </td>
                    <td className="py-2.5 text-right font-bold text-cyan-300">
                      {benchmarkScoreResult.totalScore.toFixed(0)} 分（{benchmarkScoreResult.grade}）
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">開價 / 地坪</td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtWan(activeCase.askingPriceWan)} / {activeCase.landPing}坪
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtWan(benchmarkCase.askingPriceWan)} / {benchmarkCase.landPing}坪
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">收益法合理購價</td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtWan(activeIncomeCapResult.partition.reasonablePrice / 10000, 0)}
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtWan(benchmarkIncomeCapResult.partition.reasonablePrice / 10000, 0)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">隔間數 / 自有資金</td>
                    <td className="py-2.5 text-right text-slate-200">
                      {activeCase.scenarios[activeCase.activeScenarioIndex]?.rooms ?? activeCase.targetRooms}間 /{' '}
                      {fmtWan(activeScenarioResult.ownCapitalWan)}
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
                      {benchmarkCase.scenarios[benchmarkCase.activeScenarioIndex]?.rooms ?? benchmarkCase.targetRooms}間 /{' '}
                      {fmtWan(benchmarkScenarioResult.ownCapitalWan)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">毛租金投報率</td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtPct(activeScenarioResult.grossRentYield, 2)}
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtPct(benchmarkScenarioResult.grossRentYield, 2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">現金投報率 (CoC)</td>
                    <td className="py-2.5 text-right text-emerald-300 font-semibold">
                      {fmtPct(activeScenarioResult.cashOnCashYield, 2)}
                    </td>
                    <td className="py-2.5 text-right text-cyan-300 font-semibold">
                      {fmtPct(benchmarkScenarioResult.cashOnCashYield, 2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">年化 IRR / 年化 ROI</td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtPct(activeScenarioResult.irr, 1)} / {fmtPct(activeScenarioResult.annualizedRoi, 1)}
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
                      {fmtPct(benchmarkScenarioResult.irr, 1)} / {fmtPct(benchmarkScenarioResult.annualizedRoi, 1)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 font-sans text-slate-300">vs ETF 5% 超額淨利</td>
                    <td
                      className={`py-2.5 text-right font-semibold ${
                        activeScenarioResult.realEstateVsEtfDiffWan >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {activeScenarioResult.realEstateVsEtfDiffWan >= 0 ? '+' : ''}
                      {fmtWan(activeScenarioResult.realEstateVsEtfDiffWan, 0)}
                    </td>
                    <td
                      className={`py-2.5 text-right font-semibold ${
                        benchmarkScenarioResult.realEstateVsEtfDiffWan >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {benchmarkScenarioResult.realEstateVsEtfDiffWan >= 0 ? '+' : ''}
                      {fmtWan(benchmarkScenarioResult.realEstateVsEtfDiffWan, 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center space-y-2.5">
              <p className="text-xs text-slate-300 font-medium">
                再分析第二個物件即可在此並排對比各項財務與六維評分指標
              </p>
              <p className="text-[11px] text-slate-500">
                可於上方輸入另一處台灣地址，或點擊右側卡片的「複製」建立議價版本進行橫向比較。
              </p>
            </div>
          )}
        </section>

        {/* Case Library Grid */}
        <section className="xl:col-span-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Building className="h-4 w-4 text-emerald-400" />
                看房物件資料庫（共 {cases.length} 案）
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                點擊切換目前分析標的，或複製為新談價版本（自動儲存於本機瀏覽器）
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            {cases.map((item) => {
              const isSelected = item.id === activeCase.id;
              const unitP = item.askingPriceWan / Math.max(1, item.totalPing);
              return (
                <div
                  key={item.id}
                  onClick={() => onSelectCase(item.id)}
                  className={`group cursor-pointer rounded-xl border p-3.5 transition-all flex flex-col justify-between ${
                    isSelected
                      ? 'border-emerald-500/50 bg-emerald-500/10 shadow-md shadow-emerald-950/30'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-100 truncate">
                            {item.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.county}
                          {item.township} · {item.buildingType} · {item.ageYears}年
                        </p>
                      </div>
                      {isSelected && (
                        <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-bold text-emerald-300 shrink-0">
                          檢視中
                        </span>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                      <div className="rounded-lg bg-slate-900/90 px-2 py-1.5 border border-slate-800/80">
                        <div className="text-[10px] font-sans text-slate-500">開價</div>
                        <div className="font-semibold text-slate-100">
                          {item.askingPriceWan.toLocaleString()}萬
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-900/90 px-2 py-1.5 border border-slate-800/80">
                        <div className="text-[10px] font-sans text-slate-500">單價</div>
                        <div className="font-semibold text-cyan-300">
                          {unitP.toFixed(1)}萬
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-900/90 px-2 py-1.5 border border-slate-800/80">
                        <div className="text-[10px] font-sans text-slate-500">規劃</div>
                        <div className="font-semibold text-emerald-300">
                          {item.targetRooms}間
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between">
                    <span className="text-[10px] text-slate-500 flex items-center gap-1">
                      <TrendingUp className="h-3 w-3 text-slate-500" />
                      {item.scenarios.length} 組試算方案
                    </span>
                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onDuplicateCase(item.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300 transition"
                        title="複製此物件作為新談價版本"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCase(item.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400 transition"
                        title="刪除此物件"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
