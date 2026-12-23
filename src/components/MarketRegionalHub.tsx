import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  GraduationCap,
  MapPin,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { TAIWAN_LANDMARKS } from '../data/presets';
import {
  parseMoiRealEstateCsv,
  predictHedonicPrice,
  runHedonicModel1,
  runHedonicModel2,
} from '../engines/hedonicEngine';
import {
  analyze591Paste,
  computeEconomicBase,
  computeLaborMarket,
  haversineKm,
} from '../engines/regionalEngine';
import type {
  DataProvenance,
  HedonicTransaction,
  InfraTicTacToeItem,
  NationalSectorBaseline,
  PropertyCase,
  TownshipRecord,
} from '../types';

export interface MarketRegionalHubProps {
  activeCase: PropertyCase | null;
  townships: TownshipRecord[];
  nationalBaseline: NationalSectorBaseline | null;
  hedonicSample: HedonicTransaction[];
  provenance?: DataProvenance | null;
  onUpdateCase: (patch: Partial<PropertyCase>) => void;
}

const SAMPLE_591_TEXT = `分租套房\t7,500元/月\t7坪\t3F/5F\t透天厝
獨立套房\t8,500元/月\t9坪\t2F/4F\t透天厝
分租套房\t6,800元/月\t6.5坪\t4F/5F\t透天厝
分租套房\t7,200元/月\t7坪\t2F/5F\t透天厝
獨立套房\t9,000元/月\t10坪\t5F/12F\t電梯大樓
分租套房\t6,500元/月\t6坪\t3F/4F\t公寓
雅房\t4,800元/月\t5坪\t4F/4F\t公寓
獨立套房\t8,200元/月\t8.5坪\t3F/5F\t透天厝
分租套房\t7,800元/月\t7.5坪\t2F/5F\t透天厝
分租套房\t7,500元/月\t7坪\t3F/5F\t透天厝
2房\t14,500元/月\t18坪\t4F/10F\t電梯大樓
3房\t18,000元/月\t28坪\t6F/12F\t電梯大樓`;

export const MarketRegionalHub: React.FC<MarketRegionalHubProps> = ({
  activeCase,
  townships,
  nationalBaseline,
  hedonicSample,
  provenance,
  onUpdateCase,
}) => {
  const provByKey = useMemo(() => {
    const map: Record<string, { agency: string; dataset: string; period: string; coverage: string }> = {};
    for (const item of provenance?.items ?? []) {
      map[item.key] = item;
    }
    return map;
  }, [provenance]);
  // 1. 368-Township browser state (auto-synced with activeCase when present, else 臺北市大安區)
  const [selectedCounty, setSelectedCounty] = useState(activeCase?.county || '臺北市');
  const [selectedTown, setSelectedTown] = useState(activeCase?.township || '大安區');

  useEffect(() => {
    if (activeCase?.county) setSelectedCounty(activeCase.county);
    if (activeCase?.township) setSelectedTown(activeCase.township);
  }, [activeCase?.id, activeCase?.county, activeCase?.township]);

  const counties = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const t of townships) {
      if (!seen.has(t.county)) {
        seen.add(t.county);
        list.push(t.county);
      }
    }
    return list;
  }, [townships]);

  const townsInCounty = useMemo(
    () => townships.filter((t) => t.county === selectedCounty),
    [townships, selectedCounty]
  );

  const selectedTownship = useMemo(() => {
    return (
      townships.find((t) => t.county === selectedCounty && t.town === selectedTown) ||
      townsInCounty[0] ||
      townships[0] ||
      null
    );
  }, [townships, selectedCounty, selectedTown, townsInCounty]);

  // Nearest landmarks to selected township
  const nearestLandmarks = useMemo(() => {
    if (!selectedTownship) return [];
    return TAIWAN_LANDMARKS.map((lm) => ({
      ...lm,
      distKm: haversineKm(
        selectedTownship.lat,
        selectedTownship.lng,
        lm.lat,
        lm.lng
      ),
    }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 4);
  }, [selectedTownship]);

  // 2. LQ & Economic Base + Labor Market Simulator
  const [newParkJobs, setNewParkJobs] = useState(1500);
  const [laborEd, setLaborEd] = useState(0.5);
  const [laborEs, setLaborEs] = useState(2.0);
  const [inMigrantShare, setInMigrantShare] = useState(0.77);

  const econBase = useMemo(() => {
    if (!selectedTownship || !nationalBaseline) return null;
    return computeEconomicBase(
      selectedTownship.fullName,
      selectedTownship.sectors,
      selectedTownship.totalEmployment,
      nationalBaseline,
      newParkJobs
    );
  }, [selectedTownship, nationalBaseline, newParkJobs]);

  const lqChartData = useMemo(() => {
    if (!econBase) return [];
    return econBase.allSectors
      .filter((s) => s.lq !== null)
      .sort((a, b) => (b.lq ?? 0) - (a.lq ?? 0))
      .map((s) => ({
        code: s.code,
        name: `${s.code} ${s.name.slice(0, 6)}`,
        fullName: s.name,
        lq: Number((s.lq ?? 0).toFixed(2)),
        emp: s.localEmployment ?? 0,
      }));
  }, [econBase]);

  const laborResult = useMemo(() => {
    if (!selectedTownship) return null;
    return computeLaborMarket({
      baseEmployment: Math.max(5000, selectedTownship.totalEmployment),
      baseWage: Math.max(3.2, selectedTownship.avgWageWan || 4.0),
      newExportJobs: newParkJobs,
      multiplier: econBase ? Math.min(3.5, Math.max(1.05, econBase.multiplier)) : 1.5,
      demandElasticity: laborEd,
      supplyElasticity: laborEs,
      inMigrantShare,
      workersPerHousehold: 1.5,
      renterShare: 0.35,
    });
  }, [selectedTownship, newParkJobs, econBase, laborEd, laborEs, inMigrantShare]);

  // 3. Hedonic OLS Regression + CSV Drag-and-Drop
  const [customTxs, setCustomTxs] = useState<HedonicTransaction[] | null>(null);
  const [customCsvInfo, setCustomCsvInfo] = useState<string | null>(null);
  const [csvTownFilter, setCsvTownFilter] = useState('');
  const [csvDragging, setCsvDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTxs = customTxs && customTxs.length > 15 ? customTxs : hedonicSample;

  const olsModel1 = useMemo(() => runHedonicModel1(activeTxs), [activeTxs]);
  const olsModel2 = useMemo(() => runHedonicModel2(activeTxs), [activeTxs]);

  const activeAskingUnitPrice = activeCase
    ? activeCase.askingPriceWan / Math.max(1, activeCase.totalPing)
    : 0;

  const activePrediction = useMemo(() => {
    if (!activeCase || olsModel2.coefficients.length === 0) return null;
    return predictHedonicPrice(olsModel2, {
      distKm: activeCase.distToCenterKm,
      age: activeCase.ageYears,
      ping: activeCase.totalPing,
      floor: activeCase.floor,
      buildingType: activeCase.buildingType,
      askingUnitPriceWan: activeAskingUnitPrice,
    });
  }, [olsModel2, activeCase, activeAskingUnitPrice]);

  const handleMoiCsvFile = async (file: File) => {
    try {
      const text = await file.text();
      const centerLat = selectedTownship?.lat ?? activeCase?.lat ?? 25.033;
      const centerLng = selectedTownship?.lng ?? activeCase?.lng ?? 121.565;
      const { transactions, skippedCount } = parseMoiRealEstateCsv(
        text,
        centerLat,
        centerLng,
        csvTownFilter.trim() || undefined
      );
      if (transactions.length < 15) {
        setCustomCsvInfo(
          `解析完成，但符合住家用過濾條件僅 ${transactions.length} 筆（略過 ${skippedCount} 筆），不足以穩定執行 OLS 迴歸（至少需 15 筆）。`
        );
        return;
      }
      setCustomTxs(transactions);
      setCustomCsvInfo(
        `已載入「${file.name}」：有效住宅交易 ${transactions.length} 筆（排除特殊/非住家 ${skippedCount} 筆）並即時重算 OLS`
      );
    } catch {
      setCustomCsvInfo('CSV 讀取失敗，請確認檔案為 UTF-8 內政部實價登錄買賣 CSV。');
    }
  };

  // 4. 591 Quick-Paste Rental Analyzer
  const [pasteText, setPasteText] = useState(SAMPLE_591_TEXT);
  const [applied591Notice, setApplied591Notice] = useState<string | null>(null);

  const rental591 = useMemo(() => analyze591Paste(pasteText), [pasteText]);

  const handleApply591Median = (medianRent: number, roomLabel: string) => {
    if (!activeCase) {
      setApplied591Notice('請先於上方輸入地址建立看房物件，即可一鍵套用租金中位數至財務試算。');
      setTimeout(() => setApplied591Notice(null), 4000);
      return;
    }
    const rentWan = Number((medianRent / 10000).toFixed(3));
    const nextScenarios = activeCase.scenarios.map((sc, idx) =>
      idx === activeCase.activeScenarioIndex
        ? { ...sc, rentPerRoomWan: rentWan }
        : sc
    );
    onUpdateCase({
      targetRentPerRoomMonthly: Math.round(medianRent),
      scenarios: nextScenarios,
      incomeCap: {
        ...activeCase.incomeCap,
        partRentMonthly: Math.round(medianRent),
      },
    });
    setApplied591Notice(
      `已將「${roomLabel}」中位數 ${Math.round(medianRent).toLocaleString()} 元/月套用至目前方案與收益還原法！`
    );
    setTimeout(() => setApplied591Notice(null), 4000);
  };

  // 5. Infrastructure Tic-Tac-Toe (井字分析法)
  const [standaloneInfraItems, setStandaloneInfraItems] = useState<InfraTicTacToeItem[]>([
    {
      id: 'sample-infra-1',
      name: '捷運新站／轉乘節點',
      completionYears: 4,
      probability: 80,
      rationale: '已動工主體工程，屬近程高確定性利多',
      source: '示範',
    },
    {
      id: 'sample-infra-2',
      name: '科技園區二期擴建',
      completionYears: 6,
      probability: 70,
      rationale: '已通過環評與區段徵收程序',
      source: '示範',
    },
  ]);
  const infraList = activeCase ? activeCase.infraItems : standaloneInfraItems;

  const [newInfraName, setNewInfraName] = useState('');
  const [newInfraYears, setNewInfraYears] = useState(4);
  const [newInfraProb, setNewInfraProb] = useState(75);
  const [newInfraRationale, setNewInfraRationale] = useState('');

  const handleAddInfra = () => {
    if (!newInfraName.trim()) return;
    const item: InfraTicTacToeItem = {
      id: `infra-${Date.now()}`,
      name: newInfraName.trim(),
      completionYears: Math.max(0.5, Math.min(20, newInfraYears)),
      probability: Math.max(5, Math.min(100, newInfraProb)),
      rationale: newInfraRationale.trim() || '使用者新增追蹤建設',
      source: '自訂',
    };
    if (activeCase) {
      onUpdateCase({ infraItems: [...activeCase.infraItems, item] });
    } else {
      setStandaloneInfraItems((prev) => [...prev, item]);
    }
    setNewInfraName('');
    setNewInfraRationale('');
  };

  const handleUpdateInfra = (
    id: string,
    patch: Partial<InfraTicTacToeItem>
  ) => {
    if (activeCase) {
      onUpdateCase({
        infraItems: activeCase.infraItems.map((it) =>
          it.id === id ? { ...it, ...patch } : it
        ),
      });
    } else {
      setStandaloneInfraItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, ...patch } : it))
      );
    }
  };

  const handleDeleteInfra = (id: string) => {
    if (activeCase) {
      onUpdateCase({
        infraItems: activeCase.infraItems.filter((it) => it.id !== id),
      });
    } else {
      setStandaloneInfraItems((prev) => prev.filter((it) => it.id !== id));
    }
  };

  const infraScatterData = infraList.map((it) => ({
    name: it.name,
    x: it.completionYears,
    y: it.probability,
    z: 160,
    quadrant:
      it.completionYears <= 5 && it.probability >= 60
        ? '高機率近程黃金區'
        : it.probability >= 60
          ? '高機率長線題材'
          : '低機率審慎觀望',
  }));

  return (
    <div className="space-y-6">
      {/* SECTION 1: TAIWAN 368-TOWNSHIP REAL-ESTATE & DEMOGRAPHIC BROWSER */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-emerald-400" />
              全台灣 368 鄉鎮市區實價行情與人口經濟瀏覽器
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              自動同步目前分析物件所屬行政區，可自由切換全台灣任意鄉鎮檢視真實實價登錄與戶政人口
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCounty}
              onChange={(e) => {
                const c = e.target.value;
                setSelectedCounty(c);
                const first = townships.find((t) => t.county === c);
                if (first) setSelectedTown(first.town);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {counties.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={selectedTown}
              onChange={(e) => setSelectedTown(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {townsInCounty.map((t) => (
                <option key={t.townId} value={t.town}>
                  {t.town}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedTownship ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">買賣單價中位數</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-cyan-300">
                  {selectedTownship.saleUnitPriceMedian.toFixed(1)}{' '}
                  <span className="text-xs font-normal text-slate-400">萬/坪</span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  Q1 {selectedTownship.saleUnitPriceQ1.toFixed(1)} ~ Q3{' '}
                  {selectedTownship.saleUnitPriceQ3.toFixed(1)} (n={selectedTownship.saleSampleCount})
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">套房 / 整層月租中位</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-emerald-300">
                  {Math.round(selectedTownship.rentStudioMedian).toLocaleString()}
                  <span className="text-xs font-normal text-slate-500 mx-1">/</span>
                  <span className="text-sm text-slate-200">
                    {(selectedTownship.rentWholeMedian / 1000).toFixed(1)}k
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  單坪 {Math.round(selectedTownship.rentPerPingMedian)} 元 (n=
                  {selectedTownship.rentSampleCount})
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">市場 Cap Rate / 毛投報</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-amber-300">
                  {(selectedTownship.capRate * 100).toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  整層毛投報 {(selectedTownship.grossYield * 100).toFixed(2)}%
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">總人口與密度</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-slate-100">
                  {(selectedTownship.population / 10000).toFixed(2)} 萬
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  {Math.round(selectedTownship.density).toLocaleString()} 人/km² ·{' '}
                  {selectedTownship.areaKm2.toFixed(1)} km²
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">20–39歲青壯占比</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-emerald-300">
                  {(selectedTownship.youthShare * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  總就業 {selectedTownship.totalEmployment.toLocaleString()} 人
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">家戶中位所得 / 月薪</div>
                <div className="mt-1 text-lg font-extrabold font-mono text-slate-100">
                  {selectedTownship.medianIncomeWan.toFixed(0)}{' '}
                  <span className="text-xs font-normal text-slate-400">萬/年</span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                  均薪 {selectedTownship.avgWageWan.toFixed(2)} 萬/月 ·{' '}
                  {selectedTownship.censusExact ? '主計總處普查' : '官方縣市校準'}
                </div>
              </div>
            </div>

            {/* Official Open-Data Provenance Strip */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2 text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong className="text-slate-300">實價買賣/租金：</strong>
                {provByKey.realEstate
                  ? `${provByKey.realEstate.agency} ${provByKey.realEstate.period} (${provByKey.realEstate.coverage})`
                  : '內政部不動產交易實價登錄開放資料 (PLVR)'}
              </span>
              <span>
                <strong className="text-slate-300">人口與青壯比：</strong>
                {provByKey.youthShare
                  ? `${provByKey.youthShare.agency} ${provByKey.youthShare.period}`
                  : '內政部戶政司開放資料 API (RIS)'}
              </span>
              <span>
                <strong className="text-slate-300">家戶所得：</strong>
                {provByKey.income
                  ? `${provByKey.income.agency} ${provByKey.income.period}`
                  : '財政部財政資訊中心綜所稅統計'}
              </span>
            </div>

            {/* Nearest Universities & Science/Industrial Parks */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5">
              <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 mb-2.5">
                <GraduationCap className="h-4 w-4 text-cyan-400" />
                鄰近核心租客引擎（大學城 / 科學與工業園區 / 軌道樞紐）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {nearestLandmarks.map((lm) => (
                  <div
                    key={lm.id}
                    className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100 truncate">
                        {lm.name}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-cyan-300 shrink-0">
                        {lm.distKm.toFixed(1)} km
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 flex items-center justify-between">
                      <span>{lm.county}{lm.township}</span>
                      <span className="font-mono text-emerald-300">
                        約 {lm.populationCount.toLocaleString()} 人次
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-400 py-4">載入全台 368 鄉鎮資料中…</div>
        )}
      </section>

      {/* SECTION 2: LQ 16-SECTOR BAR CHART + LABOR MARKET NEW RENTAL DEMAND SIMULATOR */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LQ 16-Sector Horizontal Bar Chart */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                16 大產業區位商數（LQ）與經濟基礎乘數
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                LQ &gt; 1 代表該區具備全國專業化輸出優勢（紅線為全國平均 LQ = 1.0；來源：
                {provByKey.employment
                  ? `${provByKey.employment.agency} ${provByKey.employment.dataset}`
                  : '行政院主計總處《110年工業及服務業普查》'}
                ）
              </p>
            </div>
            {econBase && (
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 font-bold">
                  基礎乘數 {econBase.multiplier.toFixed(2)}x
                </span>
                <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300">
                  輸出就業 {Math.round(econBase.basicEmployment).toLocaleString()} 人
                </span>
              </div>
            )}
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={lqChartData}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={105}
                  tick={{ fill: '#cbd5e1', fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, _name, props) => [
                    `LQ ${value}（就業 ${(props.payload?.emp ?? 0).toLocaleString()} 人）`,
                    props.payload?.fullName ?? '區位商數',
                  ]}
                />
                <ReferenceLine x={1} stroke="#f43f5e" strokeWidth={2} strokeDasharray="4 3" />
                <Bar dataKey="lq" radius={[0, 4, 4, 0]} maxBarSize={14}>
                  {lqChartData.map((entry) => (
                    <Cell
                      key={entry.code}
                      fill={entry.lq >= 1.2 ? '#10b981' : entry.lq >= 1 ? '#06b6d4' : '#475569'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Labor Market New Rental Demand Simulator */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="mb-3">
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-cyan-400" />
              園區擴廠 → 勞動市場均衡與新增租屋戶模擬
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              結合 O&apos;Sullivan 勞動供需模型與 Bartik (1991) 外來移民 77% 經驗法則
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs mb-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <label className="text-slate-400 block mb-1">
                園區新增基礎就業（人）
              </label>
              <input
                type="number"
                step={1}
                min={100}
                max={30000}
                value={newParkJobs}
                onChange={(e) => setNewParkJobs(Math.max(100, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-emerald-300 font-bold"
              />
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <label className="text-slate-400 block mb-1">
                外來移入占比（Bartik {(inMigrantShare * 100).toFixed(0)}%）
              </label>
              <input
                type="range"
                min={0.3}
                max={0.95}
                step={0.01}
                value={inMigrantShare}
                onChange={(e) => setInMigrantShare(Number(e.target.value))}
                className="w-full accent-cyan-400 mt-2"
              />
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <label className="text-slate-400 block text-[11px]">
                勞動需求彈性 Ed = {laborEd.toFixed(1)}
              </label>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.1}
                value={laborEd}
                onChange={(e) => setLaborEd(Number(e.target.value))}
                className="w-full accent-emerald-400 mt-1"
              />
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <label className="text-slate-400 block text-[11px]">
                勞動供給彈性 Es = {laborEs.toFixed(1)}
              </label>
              <input
                type="range"
                min={0.5}
                max={4.0}
                step={0.1}
                value={laborEs}
                onChange={(e) => setLaborEs(Number(e.target.value))}
                className="w-full accent-cyan-400 mt-1"
              />
            </div>
          </div>

          {laborResult && (
            <>
              <div className="grid grid-cols-3 gap-2.5 mb-3 font-mono">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                  <div className="text-[10px] font-sans text-emerald-200">新增租屋需求戶</div>
                  <div className="text-lg font-extrabold text-emerald-300 mt-0.5">
                    +{Math.round(laborResult.newRentalHouseholds).toLocaleString()}
                    <span className="text-[10px] font-normal ml-0.5">戶</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                  <div className="text-[10px] font-sans text-slate-400">均衡薪資變動</div>
                  <div className="text-lg font-extrabold text-cyan-300 mt-0.5">
                    +{(laborResult.wageChangePct * 100).toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                  <div className="text-[10px] font-sans text-slate-400">均衡新增就業</div>
                  <div className="text-lg font-extrabold text-slate-100 mt-0.5">
                    +{Math.round(laborResult.equilibriumAddedJobs).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="h-44 w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={laborResult.curves.map((c) => ({
                      wage: Number(c.wage.toFixed(2)),
                      原需求: Math.round(c.oldDemand),
                      新需求: Math.round(c.newDemand),
                      供給: Math.round(c.supply),
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="wage" tick={{ fill: '#94a3b8', fontSize: 10 }} unit="萬" />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={52} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '0.75rem',
                        fontSize: '11px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line type="monotone" dataKey="原需求" stroke="#64748b" dot={false} strokeDasharray="4 3" />
                    <Line type="monotone" dataKey="新需求" stroke="#10b981" dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="供給" stroke="#38bdf8" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </section>
      </div>

      {/* SECTION 3: HEDONIC PRICING OLS REGRESSION + LIVE MOI CSV UPLOADER */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              特徵價格迴歸（Hedonic OLS · Rosen 1974）與本案開價溢價檢驗
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              實價登錄成屋特徵價格示範樣本（內政部 PLVR{' '}
              {provByKey.hedonic?.period || '最新期別'} 彰化市 {hedonicSample.length} 筆最新實登），支援拖曳全臺任一縣市實登 CSV 即時重跑 OLS
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={csvTownFilter}
              onChange={(e) => setCsvTownFilter(e.target.value)}
              placeholder="選填：篩選鄉鎮（如 西屯區）"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 w-44"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
            >
              <Upload className="h-3.5 w-3.5" /> 上傳實價 CSV
            </button>
            {customTxs && (
              <button
                type="button"
                onClick={() => {
                  setCustomTxs(null);
                  setCustomCsvInfo(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" /> 還原預設 {hedonicSample.length} 筆
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleMoiCsvFile(f);
              }}
            />
          </div>
        </div>

        {/* Drag-and-drop CSV zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setCsvDragging(true);
          }}
          onDragLeave={() => setCsvDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setCsvDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleMoiCsvFile(f);
          }}
          className={`mb-4 rounded-xl border border-dashed px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs transition ${
            csvDragging
              ? 'border-emerald-400 bg-emerald-500/10 text-emerald-200'
              : 'border-slate-700/80 bg-slate-950/50 text-slate-400'
          }`}
        >
          <span className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-cyan-400 shrink-0" />
            {customCsvInfo ||
              `目前樣本：內政部實價登錄彰化市住宅 ${activeTxs.length} 筆（可直接拖曳全台任一縣市 MOI 實價買賣 CSV 至此區，前端純 TypeScript 執行矩陣 OLS）`}
          </span>
          <span className="font-mono text-[11px] text-slate-300">
            Model 1 R² = {(olsModel1.rSquared * 100).toFixed(1)}% · Model 2 R² ={' '}
            {(olsModel2.rSquared * 100).toFixed(1)}%
          </span>
        </div>

        {/* Active property asking-price premium check */}
        {activePrediction && activeCase && (
          <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4 grid grid-cols-2 lg:grid-cols-5 gap-3 items-center">
            <div>
              <div className="text-[11px] text-slate-400">本案模型預測合理單價</div>
              <div className="text-xl font-extrabold font-mono text-emerald-300 mt-0.5">
                {activePrediction.predictedUnitPriceWan.toFixed(1)}{' '}
                <span className="text-xs font-normal text-slate-400">萬/坪</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">本案賣方開價單價</div>
              <div className="text-xl font-extrabold font-mono text-slate-100 mt-0.5">
                {activeAskingUnitPrice.toFixed(1)}{' '}
                <span className="text-xs font-normal text-slate-400">萬/坪</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">溢價 / 折價幅度</div>
              <div
                className={`text-xl font-extrabold font-mono mt-0.5 ${
                  activePrediction.premiumPct <= 5
                    ? 'text-emerald-400'
                    : activePrediction.premiumPct <= 15
                      ? 'text-amber-300'
                      : 'text-rose-400'
                }`}
              >
                {activePrediction.premiumPct >= 0 ? '+' : ''}
                {activePrediction.premiumPct.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">特徵模型判決</div>
              <span
                className={`mt-1 inline-block rounded-md px-2.5 py-0.5 text-xs font-bold ${
                  activePrediction.verdict === '低於行情'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : activePrediction.verdict === '合理區間'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {activePrediction.verdict}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 leading-snug">
              輸入特徵：{activeCase.buildingType} · 屋齡 {activeCase.ageYears}年 ·{' '}
              {activeCase.totalPing}坪 · 距中心 {activeCase.distToCenterKm}km
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Model 1 vs Model 2 Coefficients Table */}
          <div className="xl:col-span-7 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 text-left">迴歸變數 (ln 單價)</th>
                  <th className="py-2 text-right">M1 β (t值)</th>
                  <th className="py-2 text-right text-emerald-300">M2 β</th>
                  <th className="py-2 text-right">M2 SE</th>
                  <th className="py-2 text-right">M2 t 統計</th>
                  <th className="py-2 text-right">邊際價格影響</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {olsModel2.coefficients.map((c2) => {
                  const c1 = olsModel1.coefficients.find((c) => c.key === c2.key);
                  return (
                    <tr key={c2.key}>
                      <td className="py-2 font-sans text-slate-200">{c2.name}</td>
                      <td className="py-2 text-right text-slate-400">
                        {c1 ? `${c1.beta.toFixed(4)} (${c1.tStat.toFixed(1)})` : '—'}
                      </td>
                      <td className="py-2 text-right font-semibold text-emerald-300">
                        {c2.beta.toFixed(4)}
                        {c2.significant ? '*' : ''}
                      </td>
                      <td className="py-2 text-right text-slate-400">
                        {c2.se.toFixed(4)}
                      </td>
                      <td
                        className={`py-2 text-right ${
                          c2.significant ? 'text-cyan-300 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {c2.tStat.toFixed(2)}
                      </td>
                      <td className="py-2 text-right text-slate-200">
                        {c2.pctImpact !== null
                          ? `${c2.pctImpact >= 0 ? '+' : ''}${(c2.pctImpact * 100).toFixed(1)}%`
                          : '基準'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Scatter Plot: Price vs Distance */}
          <div className="xl:col-span-5 h-72 w-full">
            <div className="text-xs font-semibold text-slate-300 mb-1.5">
              單價 vs 距市中心距離（控制特徵前後比較）
            </div>
            <ResponsiveContainer width="100%" height="92%">
              <ScatterChart margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="distKm"
                  name="距離"
                  unit="km"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                />
                <YAxis
                  type="number"
                  dataKey="rawPrice"
                  name="單價"
                  unit="萬"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '11px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Scatter
                  name="原始成交單價"
                  data={olsModel2.adjustedPoints.slice(0, 180)}
                  fill="#38bdf8"
                  fillOpacity={0.55}
                />
                <Scatter
                  name="控制特徵後標準化單價"
                  data={olsModel2.adjustedPoints.slice(0, 180).map((p) => ({
                    ...p,
                    rawPrice: p.adjustedPrice,
                  }))}
                  fill="#10b981"
                  fillOpacity={0.65}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* SECTION 4 & 5: 591 QUICK-PASTE ANALYZER + INFRASTRUCTURE TIC-TAC-TOE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* 591 Rental Quick-Paste Analyzer */}
        <section className="xl:col-span-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <ClipboardPaste className="h-4 w-4 text-emerald-400" />
                591 租屋行情快速貼上分析器
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                貼上 591 搜尋列表自動去重、分房型計算 Q1 / 中位數 / Q3，一鍵套用至隔套試算
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPasteText(SAMPLE_591_TEXT)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              載入示範租屋清單
            </button>
          </div>

          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="貼上 591 複製的列表列（含房型、月租、坪數、樓層，支援 Tab / 逗號 / 空白分隔）..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-950 p-3 text-xs font-mono text-slate-200 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              有效樣本 <strong className="text-emerald-300">{rental591.listings.length}</strong> 筆
              （自動排除重複 {rental591.duplicatesRemoved} 筆）
            </span>
          </div>

          {applied591Notice && (
            <div className="mt-2 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              {applied591Notice}
            </div>
          )}

          {/* Room-type Summary Table */}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-sans">
                  <th className="py-1.5 text-left">房型</th>
                  <th className="py-1.5 text-right">筆數</th>
                  <th className="py-1.5 text-right">Q1</th>
                  <th className="py-1.5 text-right text-emerald-300">中位數</th>
                  <th className="py-1.5 text-right">Q3</th>
                  <th className="py-1.5 text-right">單坪</th>
                  <th className="py-1.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {rental591.summaries
                  .filter((s) => s.count > 0)
                  .map((s) => (
                    <tr key={s.roomType}>
                      <td className="py-1.5 font-sans text-slate-200">{s.roomType}</td>
                      <td className="py-1.5 text-right text-slate-400">{s.count}</td>
                      <td className="py-1.5 text-right text-slate-400">
                        {s.q1 ? Math.round(s.q1).toLocaleString() : '—'}
                      </td>
                      <td className="py-1.5 text-right font-bold text-emerald-300">
                        {s.median ? Math.round(s.median).toLocaleString() : '—'}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">
                        {s.q3 ? Math.round(s.q3).toLocaleString() : '—'}
                      </td>
                      <td className="py-1.5 text-right text-cyan-300">
                        {s.medianPerPing ? Math.round(s.medianPerPing) : '—'}
                      </td>
                      <td className="py-1.5 text-right font-sans">
                        {s.median && (
                          <button
                            type="button"
                            onClick={() => handleApply591Median(s.median!, s.roomType)}
                            className="rounded bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                          >
                            套用中位數至財務試算
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {/* Histogram */}
          {rental591.buckets.length > 0 && (
            <div className="mt-4 h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rental591.buckets}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '11px',
                    }}
                  />
                  <Bar dataKey="count" name="物件數" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Infrastructure Tic-Tac-Toe (井字分析法) */}
        <section className="xl:col-span-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="mb-3">
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Target className="h-4 w-4 text-cyan-400" />
              重大建設井字分析法（完工年期 × 實現機率四象限）
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              過濾「畫大餅題材」，鎖定左上象限（5年內完工且機率 ≥ 60%）並自動納入物件空間增值評分
            </p>
          </div>

          {/* Quadrant Scatter Chart */}
          <div className="h-52 w-full mb-4">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="x"
                  domain={[0, 15]}
                  name="預計完工"
                  unit="年"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  domain={[0, 100]}
                  name="實現機率"
                  unit="%"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                />
                <ZAxis type="number" dataKey="z" range={[110, 220]} />
                <ReferenceLine x={5} stroke="#f59e0b" strokeDasharray="4 3" />
                <ReferenceLine y={60} stroke="#10b981" strokeDasharray="4 3" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '11px',
                  }}
                  formatter={(value: number, name: string) => [
                    name === '預計完工' ? `${value} 年` : `${value}%`,
                    name,
                  ]}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.name
                      ? `${payload[0].payload.name}（${payload[0].payload.quadrant}）`
                      : ''
                  }
                />
                <Scatter name="追蹤建設" data={infraScatterData} fill="#10b981">
                  {infraScatterData.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.x <= 5 && entry.y >= 60
                          ? '#10b981'
                          : entry.y >= 60
                            ? '#38bdf8'
                            : '#f59e0b'
                      }
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>

          {/* Interactive Editable Table */}
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 text-left">建設項目</th>
                  <th className="py-1.5 text-right w-18">年期</th>
                  <th className="py-1.5 text-right w-18">機率%</th>
                  <th className="py-1.5 text-left pl-2">評估依據</th>
                  <th className="py-1.5 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {infraList.map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 pr-1">
                      <input
                        type="text"
                        value={it.name}
                        onChange={(e) =>
                          handleUpdateInfra(it.id, { name: e.target.value })
                        }
                        className="w-full bg-transparent text-slate-200 font-medium focus:outline-none focus:underline"
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        step="any"
                        min={0.5}
                        max={20}
                        value={it.completionYears}
                        onChange={(e) =>
                          handleUpdateInfra(it.id, {
                            completionYears: Number(e.target.value),
                          })
                        }
                        className="w-14 rounded bg-slate-950 border border-slate-800 px-1.5 py-0.5 text-right font-mono text-cyan-300"
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        step="any"
                        min={5}
                        max={100}
                        value={it.probability}
                        onChange={(e) =>
                          handleUpdateInfra(it.id, {
                            probability: Number(e.target.value),
                          })
                        }
                        className="w-14 rounded bg-slate-950 border border-slate-800 px-1.5 py-0.5 text-right font-mono text-emerald-300"
                      />
                    </td>
                    <td className="py-1.5 pl-2 text-[11px] text-slate-400 truncate max-w-[150px]">
                      {it.rationale}
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteInfra(it.id)}
                        className="p-1 text-slate-500 hover:text-rose-400"
                        title="刪除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add new infra item bar */}
          <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap gap-2">
            <input
              type="text"
              value={newInfraName}
              onChange={(e) => setNewInfraName(e.target.value)}
              placeholder="新增建設名稱（如 中捷綠線延伸）"
              className="flex-1 min-w-[140px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500"
            />
            <input
              type="number"
              step="any"
              value={newInfraYears}
              onChange={(e) => setNewInfraYears(Number(e.target.value))}
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-200"
              title="完工年數"
            />
            <input
              type="number"
              step="any"
              value={newInfraProb}
              onChange={(e) => setNewInfraProb(Number(e.target.value))}
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-200"
              title="實現機率 %"
            />
            <button
              type="button"
              onClick={handleAddInfra}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" /> 加入
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
