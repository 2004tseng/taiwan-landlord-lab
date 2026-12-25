import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  Flame,
  Info,
  Layers,
  Plus,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeStressTestMatrix,
  evaluateIncomeCap,
  evaluatePartitionScenario,
} from '../engines/financeEngine';
import type {
  IncomeCapInput,
  MortgageOrder,
  PartitionScenarioInput,
  PropertyCase,
  SpatialUpsideSync,
  TaiwanGeocodeResult,
  TownshipRecord,
} from '../types';
import type { TabId } from './Layout';

export interface FinanceWorkbenchProps {
  activeCase: PropertyCase | null;
  activeTownship: TownshipRecord | null;
  syncedUpside: SpatialUpsideSync | null;
  includeSpatialUpside: boolean;
  onToggleSpatialUpside: (include: boolean) => void;
  onUpdateCase: (patch: Partial<PropertyCase>) => void;
  onNavigateTab: (tab: TabId) => void;
  onOpenAddModal: () => void;
  onQuickAnalyzeAddress: (query: string) => Promise<TaiwanGeocodeResult | null>;
  isGeocodingAddress: boolean;
}

type StressMetric = 'coc' | 'cashflow' | 'dscr' | 'irr';

const fmtPct = (v: number | null | undefined, digits = 1) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
};

const fmtWan = (v: number | null | undefined, digits = 1) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
};

export const FinanceWorkbench: React.FC<FinanceWorkbenchProps> = ({
  activeCase,
  activeTownship,
  syncedUpside,
  includeSpatialUpside,
  onToggleSpatialUpside,
  onUpdateCase,
  onNavigateTab,
  onOpenAddModal,
  onQuickAnalyzeAddress,
  isGeocodingAddress,
}) => {
  const [stressMetric, setStressMetric] = useState<StressMetric>('coc');
  const [showScheduleTable, setShowScheduleTable] = useState(false);

  const effectiveUpsidePct =
    syncedUpside && includeSpatialUpside ? syncedUpside.floorPricePct : 0;

  const scenarios = activeCase?.scenarios ?? [];

  const scenarioResults = useMemo(
    () =>
      scenarios.map((s) =>
        evaluatePartitionScenario(s, effectiveUpsidePct)
      ),
    [scenarios, effectiveUpsidePct]
  );

  const safeActiveIdx = Math.min(
    Math.max(0, activeCase?.activeScenarioIndex ?? 0),
    Math.max(0, scenarios.length - 1)
  );
  const activeScenario = scenarios[safeActiveIdx];
  const activeResult = scenarioResults[safeActiveIdx];

  const incomeCapResult = useMemo(
    () => (activeCase ? evaluateIncomeCap(activeCase.incomeCap) : null),
    [activeCase]
  );

  const stressMatrix = useMemo(() => {
    if (!activeScenario) return null;
    return computeStressTestMatrix(
      activeScenario,
      [0.02, 0.023, 0.026, 0.03, 0.035],
      [0.0, 0.05, 0.1, 0.15, 0.25],
      effectiveUpsidePct
    );
  }, [activeScenario, effectiveUpsidePct]);

  const updateScenarioField = <K extends keyof PartitionScenarioInput>(
    idx: number,
    key: K,
    value: PartitionScenarioInput[K]
  ) => {
    if (!activeCase) return;
    const nextScenarios = activeCase.scenarios.map((sc, i) =>
      i === idx ? { ...sc, [key]: value } : sc
    );
    const patch: Partial<PropertyCase> = { scenarios: nextScenarios };
    if (idx === safeActiveIdx) {
      if (key === 'rooms') {
        patch.targetRooms = Number(value);
      } else if (key === 'rentPerRoomWan') {
        patch.targetRentPerRoomMonthly = Math.round(Number(value) * 10000);
      }
    }
    onUpdateCase(patch);
  };

  const updateIncomeCapField = <K extends keyof IncomeCapInput>(
    key: K,
    value: IncomeCapInput[K]
  ) => {
    if (!activeCase) return;
    onUpdateCase({
      incomeCap: {
        ...activeCase.incomeCap,
        [key]: value,
      },
    });
  };

  const handleApplyTownshipToIncomeCap = () => {
    if (!activeCase || !activeTownship) return;
    const refPing = Math.max(20, activeCase.totalPing);
    const estCompPrice = Math.max(
      200,
      Math.round(activeTownship.saleUnitPriceMedian * refPing)
    );
    // Keep numerator (whole-building rent) and denominator (comparable price) on the SAME ping scale
    // so large houses (e.g. 60-ping 透天) do not divide a 25-ping apartment median rent by a 60-ping price!
    const safeGrossYield =
      activeTownship.grossYield > 0.01 && activeTownship.grossYield < 0.12
        ? activeTownship.grossYield
        : 0.027;
    const scaledWholeRent =
      Math.round(((estCompPrice * 10000 * safeGrossYield) / 12) / 500) * 500;
    const wholeRent = Math.max(
      10000,
      scaledWholeRent > 0
        ? scaledWholeRent
        : activeTownship.rentWholeMedian > 0
        ? Math.round(activeTownship.rentWholeMedian)
        : Math.round(activeTownship.rentMonthlyMedian * 1.4)
    );
    const studioRent =
      activeTownship.rentStudioMedian > 0
        ? Math.round(activeTownship.rentStudioMedian)
        : Math.round(activeTownship.rentMonthlyMedian);

    onUpdateCase({
      incomeCap: {
        ...activeCase.incomeCap,
        areaComparablePriceWan: estCompPrice,
        areaWholeRentMonthly: wholeRent,
        wholeRentMonthly: wholeRent,
        partRentMonthly: studioRent,
        askingPrice: Math.round(activeCase.askingPriceWan * 10000),
      },
    });
  };

  const cashflowChartData = useMemo(() => {
    if (!activeResult) return [];
    return activeResult.yearlySchedule.map((row) => ({
      name: `第${row.year}年`,
      year: row.year,
      NOI: Number(row.noiWan.toFixed(1)),
      房貸支出: Number(row.mortgagePaymentWan.toFixed(1)),
      年淨現金流: Number(row.netCashflowWan.toFixed(1)),
      累計現金流: Number(row.cumulativeCashflowWan.toFixed(1)),
      隔套淨資產: Number(row.netEquityWan.toFixed(1)),
      ETF複利淨值: Number(row.etfEquityWan.toFixed(1)),
      isGracePeriod: row.isGracePeriod,
    }));
  }, [activeResult]);

  const getStressCellColor = (
    metric: StressMetric,
    cell: {
      cashOnCashYield: number;
      annualNetCashflowWan: number;
      dscr: number;
      irr: number | null;
    }
  ) => {
    if (metric === 'coc') {
      if (cell.cashOnCashYield >= 0.08) return 'bg-emerald-500/25 text-emerald-200 border-emerald-500/40';
      if (cell.cashOnCashYield >= 0.04) return 'bg-cyan-500/20 text-cyan-200 border-cyan-500/35';
      if (cell.cashOnCashYield >= 0) return 'bg-amber-500/20 text-amber-200 border-amber-500/35';
      return 'bg-rose-500/25 text-rose-200 border-rose-500/40';
    }
    if (metric === 'cashflow') {
      if (cell.annualNetCashflowWan >= 25) return 'bg-emerald-500/25 text-emerald-200 border-emerald-500/40';
      if (cell.annualNetCashflowWan >= 5) return 'bg-cyan-500/20 text-cyan-200 border-cyan-500/35';
      if (cell.annualNetCashflowWan >= 0) return 'bg-amber-500/20 text-amber-200 border-amber-500/35';
      return 'bg-rose-500/25 text-rose-200 border-rose-500/40';
    }
    if (metric === 'dscr') {
      if (cell.dscr >= 1.3) return 'bg-emerald-500/25 text-emerald-200 border-emerald-500/40';
      if (cell.dscr >= 1.1) return 'bg-cyan-500/20 text-cyan-200 border-cyan-500/35';
      if (cell.dscr >= 1.0) return 'bg-amber-500/20 text-amber-200 border-amber-500/35';
      return 'bg-rose-500/25 text-rose-200 border-rose-500/40';
    }
    const irr = cell.irr ?? -1;
    if (irr >= 0.12) return 'bg-emerald-500/25 text-emerald-200 border-emerald-500/40';
    if (irr >= 0.06) return 'bg-cyan-500/20 text-cyan-200 border-cyan-500/35';
    if (irr >= 0) return 'bg-amber-500/20 text-amber-200 border-amber-500/35';
    return 'bg-rose-500/25 text-rose-200 border-rose-500/40';
  };

  if (!activeCase || !activeScenario || !activeResult || !incomeCapResult) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900/90 via-cyan-950/20 to-slate-900/90 p-8 sm:p-10 text-center max-w-2xl mx-auto my-6 space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
          <Calculator className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-100">
            尚未建立分析物件，暫無隔套財務試算方案
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
            請於上方搜尋列輸入全臺任一門牌地址，或點選下方熱門示範路段，系統將立即依該區最新實價登錄均價與租金中位數自動生成四組隔套試算方案、收益還原估價與升息壓力測試。
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {[
            '台北市大安區和平東路',
            '台中市西屯區逢甲路',
            '新竹市東區光復路',
            '高雄市左營區博愛路',
          ].map((addr) => (
            <button
              key={addr}
              type="button"
              disabled={isGeocodingAddress}
              onClick={() => onQuickAnalyzeAddress(addr)}
              className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              試算：{addr}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigateTab('overview')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            前往首頁輸入地址 <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> 手動新增看房物件
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* BERLIN SPATIAL UPSIDE SYNC BANNER */}
      {syncedUpside ? (
        <div className="rounded-2xl border border-cyan-500/35 bg-gradient-to-r from-cyan-500/15 via-slate-900/90 to-slate-900/90 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-cyan-500/20 p-2 text-cyan-300 border border-cyan-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-cyan-200">
                  量化空間均衡模型 (QSM) 連動：{syncedUpside.townshipName}
                </h3>
                {syncedUpside.sourceLabel && (
                  <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                    {syncedUpside.sourceLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                ARSW (2015) 模擬樓地板價格變動{' '}
                <strong className="font-mono text-cyan-300">
                  {syncedUpside.floorPricePct >= 0 ? '+' : ''}
                  {syncedUpside.floorPricePct.toFixed(2)}%
                </strong>
                ，居住人口變動{' '}
                <strong className="font-mono text-emerald-300">
                  {syncedUpside.populationPct >= 0 ? '+' : ''}
                  {syncedUpside.populationPct.toFixed(2)}%
                </strong>
                。開啟連動後將同步反映於持有期滿之租金成長與出場估價。
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2">
            <input
              type="checkbox"
              checked={includeSpatialUpside}
              onChange={(e) => onToggleSpatialUpside(e.target.checked)}
              className="h-4 w-4 rounded accent-cyan-400"
            />
            <span className="text-xs font-semibold text-slate-200">
              {includeSpatialUpside ? '已套用至出場與投報試算' : '暫不計入（純基準試算）'}
            </span>
          </label>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-400">
            <Info className="h-4 w-4 text-cyan-400 shrink-0" />
            <span>
              尚未連動量化空間均衡模型 (QSM / ARSW 2015)。若您想評估捷運延伸、重劃或園區進駐對本案租金與出場價的空間紅利，可前往模擬器一鍵同步。
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('berlin')}
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 shrink-0"
          >
            前往 QSM 空間模擬 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI STRIP FOR ACTIVE SCENARIO */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-7 gap-3">
        {/* Standout Payback Period KPI Card */}
        <div
          className="col-span-2 md:col-span-1 rounded-xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 via-slate-900/90 to-slate-900/90 p-3.5"
          title="計算公式：投入自有資金 ÷ 年度淨租金收益（扣除利息、稅金與代管費）＋ 裝潢招租期；另列寬限期後含本息攤還之實質現金流回收期"
        >
          <div className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>預估回本年限</span>
          </div>
          <div
            className={`mt-1 font-extrabold font-mono tabular-nums ${
              activeResult.paybackYearsSimple === null
                ? 'text-base leading-tight text-rose-400 pt-1'
                : activeResult.paybackYearsSimple <= 10
                  ? 'text-2xl text-emerald-300'
                  : activeResult.paybackYearsSimple <= 18
                    ? 'text-2xl text-amber-300'
                    : 'text-2xl text-rose-300'
            }`}
          >
            {activeResult.paybackYearsSimple !== null
              ? `${activeResult.paybackYearsSimple.toFixed(1)} 年`
              : '無法僅靠收租回本'}
          </div>
          <div className="mt-1 text-[10px] text-slate-400 leading-snug">
            {activeResult.paybackCalendarYear !== null ? (
              <>
                約 <span className="font-mono text-slate-200">{activeResult.paybackCalendarYear}</span> 年起淨賺
              </>
            ) : (
              <span>純收租現金流為負</span>
            )}
            {' · '}
            {activeResult.paybackYearsCashflow !== null ? (
              <span>
                含本息回本{' '}
                <strong className="font-mono text-cyan-300">
                  {activeResult.paybackYearsCashflow.toFixed(1)} 年
                </strong>
              </span>
            ) : (
              <span className="text-rose-300/90">
                本息攤還吃掉現金流，需靠議價或出場增值回本
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">年化內部報酬率 (IRR)</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-emerald-300">
            {fmtPct(activeResult.irr, 1)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            含本息攤還與出場稅後
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">償債覆蓋率 (DSCR)</div>
          <div
            className={`mt-1 text-2xl font-extrabold font-mono tabular-nums ${
              activeResult.dscr >= 1.25
                ? 'text-emerald-300'
                : activeResult.dscr >= 1.0
                  ? 'text-amber-300'
                  : 'text-rose-400'
            }`}
          >
            {activeResult.dscr.toFixed(2)}x
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            寬限期後本息覆蓋倍數
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">現金投報率 (CoC)</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-cyan-300">
            {fmtPct(activeResult.cashOnCashYield, 2)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            毛租金投報 {fmtPct(activeResult.grossRentYield, 2)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">持有期總投報 / 年化</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-slate-100">
            {fmtPct(activeResult.totalRoi, 1)}
          </div>
          <div className="mt-0.5 text-[10px] text-emerald-400 font-mono">
            年化 {fmtPct(activeResult.annualizedRoi, 1)}（{activeScenario.holdingYears}年）
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">寬限期後月繳本息</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-slate-100">
            {activeResult.monthlyPaymentPostGraceWan.toFixed(2)}
            <span className="text-xs font-normal text-slate-400 ml-1">萬</span>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 font-mono">
            寬限期 {activeResult.monthlyPaymentGraceWan.toFixed(2)} 萬/月
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <div className="text-[11px] text-slate-400">損益兩平出租率</div>
          <div
            className={`mt-1 text-2xl font-extrabold font-mono tabular-nums ${
              activeResult.breakEvenOccupancy <= 0.75
                ? 'text-emerald-300'
                : activeResult.breakEvenOccupancy <= 0.9
                  ? 'text-amber-300'
                  : 'text-rose-400'
            }`}
          >
            {fmtPct(activeResult.breakEvenOccupancy, 1)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            房地合一稅 {(activeResult.capitalGainsTaxRate * 100).toFixed(0)}%
          </div>
        </div>
      </section>

      {/* 4-SCENARIO SIDE-BY-SIDE EDITABLE COMPARISON TABLE */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Calculator className="h-4 w-4 text-emerald-400" />
              四方案隔套投報並列試算表（含央行限貸、房地合一稅 2.0 與 H-1 檢核）
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              點擊任一方案標題切換為「主評分方案」，下方藍字欄位均可直接修改並即時重算所有指標與圖表
            </p>
          </div>
          <div className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
            主評分方案：
            <strong className="text-emerald-300 ml-1">{activeScenario.name}</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="py-2.5 px-3 text-left font-semibold text-slate-400 w-52 bg-slate-950/60">
                  參數 / 財務指標
                </th>
                {activeCase.scenarios.map((sc, idx) => {
                  const isActive = idx === safeActiveIdx;
                  const res = scenarioResults[idx];
                  return (
                    <th
                      key={sc.id}
                      onClick={() => onUpdateCase({ activeScenarioIndex: idx })}
                      className={`py-2.5 px-3 text-right cursor-pointer transition border-l border-slate-800/70 ${
                        isActive
                          ? 'bg-emerald-500/15 text-emerald-200'
                          : 'bg-slate-950/40 text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        {isActive && (
                          <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        )}
                        <input
                          type="text"
                          value={sc.name}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateScenarioField(idx, 'name', e.target.value)
                          }
                          className="bg-transparent text-right font-bold focus:outline-none focus:underline w-full"
                        />
                      </div>
                      <div className="mt-1 flex items-center justify-end gap-1 flex-wrap">
                        {res.h1Warning && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                            H-1 公安
                          </span>
                        )}
                        {res.centralBankWarning && (
                          <span
                            className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300"
                            title={res.centralBankWarning}
                          >
                            限貸警示
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
              {/* Group 1: Editable Acquisition & Financing Inputs */}
              <tr className="bg-slate-950/70">
                <td
                  colSpan={activeCase.scenarios.length + 1}
                  className="py-1.5 px-3 font-sans text-[11px] font-bold text-cyan-300 tracking-wide"
                >
                  一、購屋、融資與裝修參數（可直接輸入調整）
                </td>
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">購屋總價（萬）</td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      step="any"
                      value={sc.purchasePriceWan}
                      onChange={(e) =>
                        updateScenarioField(idx, 'purchasePriceWan', Number(e.target.value))
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">貸款成數 LTV（%）</td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={85}
                      value={Number((sc.ltv * 100).toFixed(2))}
                      onChange={(e) =>
                        updateScenarioField(idx, 'ltv', Number(e.target.value) / 100)
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">
                  <div>央行房貸順位（第幾戶）</div>
                  <div className="text-[10px] text-slate-500">央行第7波信用管制（2024/9起）</div>
                </td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <select
                      value={sc.mortgageOrder}
                      onChange={(e) =>
                        updateScenarioField(
                          idx,
                          'mortgageOrder',
                          Number(e.target.value) as MortgageOrder
                        )
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none font-sans"
                    >
                      <option value={1}>第 1 戶</option>
                      <option value={2}>第 2 戶</option>
                      <option value={3}>第 3 戶+</option>
                    </select>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">
                  <div>房貸年利率（%）</div>
                  <div className="text-[10px] text-slate-500">預設 2.315%：央行五大銀行均利</div>
                </td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      step="any"
                      min={1}
                      max={8}
                      value={Number((sc.interestRate * 100).toFixed(3))}
                      onChange={(e) =>
                        updateScenarioField(idx, 'interestRate', Number(e.target.value) / 100)
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">寬限期 / 貸款年限（年）</td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={sc.gracePeriodYears}
                        onChange={(e) =>
                          updateScenarioField(idx, 'gracePeriodYears', Number(e.target.value))
                        }
                        className="w-11 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                      <span className="text-slate-500">/</span>
                      <input
                        type="number"
                        min={10}
                        max={40}
                        value={sc.loanTermYears}
                        onChange={(e) =>
                          updateScenarioField(idx, 'loanTermYears', Number(e.target.value))
                        }
                        className="w-12 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">隔間數（間）</td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={sc.rooms}
                      onChange={(e) =>
                        updateScenarioField(idx, 'rooms', Number(e.target.value))
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-emerald-300 font-semibold focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">
                  <div>每間裝修成本（萬）</div>
                  <div className="text-[10px] text-slate-500">實務隔套預設 35 萬/間（可自訂）</div>
                </td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={sc.renoCostPerRoomWan}
                      onChange={(e) =>
                        updateScenarioField(idx, 'renoCostPerRoomWan', Number(e.target.value))
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">單間月租金（萬/月）</td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <input
                      type="number"
                      step="any"
                      min={0.2}
                      value={Number(sc.rentPerRoomWan.toFixed(4))}
                      onChange={(e) =>
                        updateScenarioField(idx, 'rentPerRoomWan', Number(e.target.value))
                      }
                      className="w-24 rounded bg-slate-950 border border-slate-700/80 px-2 py-1 text-right text-emerald-300 font-semibold focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">
                  <div>代管費率 / 空置率（%）</div>
                  <div className="text-[10px] text-slate-500">實務代租管預設 10%（可依報價改）</div>
                </td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        step="any"
                        min={0}
                        max={25}
                        value={Number((sc.managementFeeRate * 100).toFixed(2))}
                        onChange={(e) =>
                          updateScenarioField(
                            idx,
                            'managementFeeRate',
                            Number(e.target.value) / 100
                          )
                        }
                        className="w-11 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                      <span className="text-slate-500">/</span>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        max={50}
                        value={Number((sc.operatingVacancyRate * 100).toFixed(2))}
                        onChange={(e) =>
                          updateScenarioField(
                            idx,
                            'operatingVacancyRate',
                            Number(e.target.value) / 100
                          )
                        }
                        className="w-11 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-300">
                  持有年數 / 出場買家投報（%）
                </td>
                {activeCase.scenarios.map((sc, idx) => (
                  <td key={sc.id} className="py-1.5 px-3 text-right border-l border-slate-800/50">
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={sc.holdingYears}
                        onChange={(e) =>
                          updateScenarioField(idx, 'holdingYears', Number(e.target.value))
                        }
                        className="w-11 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                      <span className="text-slate-500">/</span>
                      <input
                        type="number"
                        step="any"
                        min={2}
                        max={15}
                        value={Number((sc.exitBuyerYield * 100).toFixed(2))}
                        onChange={(e) =>
                          updateScenarioField(
                            idx,
                            'exitBuyerYield',
                            Number(e.target.value) / 100
                          )
                        }
                        className="w-13 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-right text-cyan-300 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </td>
                ))}
              </tr>

              {/* Group 2: Computed Financial Summary */}
              <tr className="bg-slate-950/70">
                <td
                  colSpan={activeCase.scenarios.length + 1}
                  className="py-1.5 px-3 font-sans text-[11px] font-bold text-emerald-300 tracking-wide"
                >
                  二、資金門檻、現金流與出場報酬分析（自動計算）
                </td>
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">貸款金額 / 自備款（萬）</td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-slate-300 border-l border-slate-800/50">
                    {fmtWan(r.loanAmountWan, 0)} / {fmtWan(r.downPaymentWan, 0)}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">總裝潢費 + 買入成本（萬）</td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-slate-300 border-l border-slate-800/50">
                    {fmtWan(r.totalRenoWan, 0)} + {fmtWan(r.buyCostsWan, 1)}
                  </td>
                ))}
              </tr>

              <tr className="bg-slate-800/30">
                <td className="py-2 px-3 font-sans font-semibold text-slate-100">
                  總投入自有資金（萬）
                </td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right font-bold text-slate-100 border-l border-slate-800/50">
                    {fmtWan(r.ownCapitalWan, 1)} 萬
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">年毛租金 / 年 NOI（萬）</td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-slate-200 border-l border-slate-800/50">
                    {fmtWan(r.annualRentWan, 1)} /{' '}
                    <span className="text-emerald-300">{fmtWan(r.annualNOIWan, 1)}</span>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">毛租金投報率 / CoC</td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right border-l border-slate-800/50">
                    <span className="text-slate-300">{fmtPct(r.grossRentYield, 2)}</span> /{' '}
                    <span className="font-bold text-cyan-300">{fmtPct(r.cashOnCashYield, 2)}</span>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">
                  期滿出場售價（萬）
                </td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-slate-200 border-l border-slate-800/50">
                    {fmtWan(r.exitPriceWan, 0)} 萬
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">
                  <div>房地合一稅 2.0（稅率 / 稅額）</div>
                  <div className="text-[10px] text-slate-500">《所得稅法》§14-4（45/35/20/15%）</div>
                </td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-amber-300 border-l border-slate-800/50">
                    {(r.capitalGainsTaxRate * 100).toFixed(0)}% / {fmtWan(r.capitalGainsTaxWan, 1)} 萬
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">租賃淨利 + 轉手淨利（萬）</td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right text-slate-300 border-l border-slate-800/50">
                    {fmtWan(r.netRentalProfitWan, 0)} + {fmtWan(r.netSaleProfitWan, 0)}
                  </td>
                ))}
              </tr>

              <tr className="bg-emerald-500/10">
                <td className="py-2.5 px-3 font-sans font-bold text-emerald-200">
                  稅後總淨利 / 總投報率
                </td>
                {scenarioResults.map((r) => (
                  <td
                    key={r.id}
                    className={`py-2.5 px-3 text-right font-bold border-l border-slate-800/50 ${
                      r.totalProfitWan >= 0 ? 'text-emerald-300' : 'text-rose-400'
                    }`}
                  >
                    {fmtWan(r.totalProfitWan, 0)} 萬（{fmtPct(r.totalRoi, 1)}）
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans font-semibold text-slate-200">
                  年化 ROI / 內部報酬 IRR / DSCR
                </td>
                {scenarioResults.map((r) => (
                  <td key={r.id} className="py-2 px-3 text-right border-l border-slate-800/50">
                    <span className="text-slate-200">{fmtPct(r.annualizedRoi, 1)}</span> /{' '}
                    <span className="font-bold text-emerald-300">{fmtPct(r.irr, 1)}</span> /{' '}
                    <span className={r.dscr >= 1.1 ? 'text-cyan-300' : 'text-rose-400'}>
                      {r.dscr.toFixed(2)}x
                    </span>
                  </td>
                ))}
              </tr>

              <tr className="bg-slate-800/35">
                <td
                  className="py-2 px-3 font-sans font-semibold text-slate-200"
                  title="投入自有資金 ÷ 年度淨租金收益 ＋ 裝潢招租期（左：純收租回本 / 右：含寬限期後本息攤還實質回本）"
                >
                  <div>預估回本年限（純收租 / 含本息）</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    自有資金 ÷ 年淨租金收益 ＋ 裝潢招租期
                  </div>
                </td>
                {scenarioResults.map((r) => {
                  const simpleColor =
                    r.paybackYearsSimple === null
                      ? 'text-rose-400'
                      : r.paybackYearsSimple <= 10
                        ? 'text-emerald-300'
                        : r.paybackYearsSimple <= 18
                          ? 'text-amber-300'
                          : 'text-rose-400';
                  const cfColor =
                    r.paybackYearsCashflow === null
                      ? 'text-rose-400'
                      : r.paybackYearsCashflow <= 10
                        ? 'text-emerald-300'
                        : r.paybackYearsCashflow <= 18
                          ? 'text-amber-300'
                          : 'text-rose-400';
                  return (
                    <td
                      key={r.id}
                      className="py-2 px-3 text-right font-semibold border-l border-slate-800/50"
                    >
                      <span className={simpleColor}>
                        {r.paybackYearsSimple !== null
                          ? `${r.paybackYearsSimple.toFixed(1)} 年`
                          : '無法回本'}
                      </span>
                      <span className="text-slate-600 mx-1">/</span>
                      <span className={cfColor}>
                        {r.paybackYearsCashflow !== null
                          ? `${r.paybackYearsCashflow.toFixed(1)} 年`
                          : '無法回本'}
                      </span>
                    </td>
                  );
                })}
              </tr>

              <tr>
                <td className="py-2 px-3 font-sans text-slate-400">
                  vs ETF 機會成本超額利潤
                </td>
                {scenarioResults.map((r) => (
                  <td
                    key={r.id}
                    className={`py-2 px-3 text-right font-semibold border-l border-slate-800/50 ${
                      r.realEstateVsEtfDiffWan >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {r.realEstateVsEtfDiffWan >= 0 ? '+' : ''}
                    {fmtWan(r.realEstateVsEtfDiffWan, 0)} 萬
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        {/* Central Bank / H-1 warnings for active scenario */}
        {(activeResult.centralBankWarning || activeResult.h1Warning) && (
          <div className="mt-4 flex flex-wrap gap-3">
            {activeResult.centralBankWarning && (
              <div className="flex-1 min-w-[260px] rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-200">
                <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  <strong>央行選擇性信用管制警示：</strong>
                  {activeResult.centralBankWarning}
                </span>
              </div>
            )}
            {activeResult.h1Warning && (
              <div className="flex-1 min-w-[260px] rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong>建築物公共安全 H-1 類組提醒（內政部 96 年令與 107 年函釋）：</strong>
                  本方案隔間達 {activeScenario.rooms} 間（≥ 6 間），須依法辦理室內裝修審查、防火區劃與定期公安申報。
                </span>
              </div>
            )}
          </div>
        )}

        {/* Explicit Regulatory & Market Assumptions Attribution Bar */}
        <div className="mt-4 rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5 text-[11px] text-slate-400 space-y-1.5">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-cyan-400" />
            財務模型法規與預設參數出處說明（點擊上方表格數值均可依個人條件覆寫）
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 leading-relaxed">
            <span>• <strong className="text-slate-300">房貸利率基準（2.315%）</strong>：中央銀行五大銀行最新新承做購屋貸款平均利率</span>
            <span>• <strong className="text-slate-300">貸款成數限制</strong>：央行第七波選擇性信用管制（2024/9起：第2戶7成無寬限、第3戶3成）</span>
            <span>• <strong className="text-slate-300">房地合一稅 2.0</strong>：財政部《所得稅法》第14條之4（≤2年45%、2–5年35%、5–10年20%、&gt;10年15%）</span>
            <span>• <strong className="text-slate-300">房屋稅 2.0</strong>：財政部《房屋稅條例》修正案（2024/7施行：申報達標1.5% / 非自住2.6%–4.8%）</span>
            <span>• <strong className="text-slate-300">裝修審查與 H-1 類組</strong>：內政部 96 年令（增設2間以上衛浴）與 107 年函釋（≥6間屬 H-1 供公眾使用）</span>
            <span>• <strong className="text-slate-300">裝潢 35 萬/間、代租管 0%–10%</strong>：臺灣實務隔套行情預設基準（屋主自租自管可設代管 0%，委託包租代管約 10%）</span>
          </div>
        </div>
      </section>

      {/* RENOVATION & H-1 COMPLIANCE BUDGET BREAKDOWN (DONUT + PROGRESS BARS) */}
      {(() => {
        const hardRenoTotal = Math.max(0, activeScenario.rooms * activeScenario.renoCostPerRoomWan);
        const reviewTotal = Math.max(0, activeScenario.renoReviewFeeWan);
        const totalReno = Math.max(1, hardRenoTotal + reviewTotal);
        // Proportions based on itemized Taiwan partition renovation benchmarks (PRO360 / 100室內設計 / IKEA / 建築師公會)
        const baseEngWan = Number((hardRenoTotal * (115 / 280)).toFixed(1));
        const finishEngWan = Number((hardRenoTotal * (110 / 280)).toFixed(1));
        const softEquipWan = Number((hardRenoTotal - baseEngWan - finishEngWan).toFixed(1));
        const renoBreakdown = [
          {
            name: '基礎工程',
            detail: '拆除清運、全棟水電重拉、衛浴防水',
            value: baseEngWan,
            pct: (baseEngWan / totalReno) * 100,
            color: '#38bdf8',
          },
          {
            name: '裝修工程',
            detail: '耐燃一級防火輕隔間、磁磚衛浴、超耐磨地板',
            value: finishEngWan,
            pct: (finishEngWan / totalReno) * 100,
            color: '#10b981',
          },
          {
            name: '軟裝家電',
            detail: '一級變頻冷氣、床衣桌椅、電熱水器、冰洗機',
            value: softEquipWan,
            pct: (softEquipWan / totalReno) * 100,
            color: '#a78bfa',
          },
          {
            name: '室裝與 H-1 審查',
            detail: '公會審查規費、建築師簽證、H-1 消防與首次公安申報',
            value: Number(reviewTotal.toFixed(1)),
            pct: (reviewTotal / totalReno) * 100,
            color: '#f59e0b',
          },
        ];

        return (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                  <Layers className="h-4 w-4 text-cyan-400" />
                  裝潢與法規審查預算結構拆解（{activeScenario.name} · 總計 {totalReno.toFixed(1)} 萬）
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  隨上方「間數 × 單間裝潢費 ＋ 室裝審查費」即時連動；分項占比參考 PRO360、100 室內設計、IKEA／特力屋與地方建築師公會公開行情
                </p>
              </div>
              <span className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-mono text-cyan-300">
                平均 {(totalReno / Math.max(1, activeScenario.rooms)).toFixed(1)} 萬 / 間
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-4 h-56 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={renoBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={86}
                      paddingAngle={3}
                      stroke="#0f172a"
                      strokeWidth={2}
                    >
                      {renoBreakdown.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                      formatter={(val: number, name: string) => [
                        `${val.toFixed(1)} 萬 (${((val / totalReno) * 100).toFixed(1)}%)`,
                        name,
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[10px] text-slate-400">總預算</span>
                  <span className="text-xl font-extrabold font-mono text-slate-50">
                    {totalReno.toFixed(0)} <span className="text-xs font-normal text-slate-400">萬</span>
                  </span>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-3">
                {renoBreakdown.map((item) => (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-bold text-slate-100 shrink-0">{item.name}</span>
                        <span className="text-slate-400 truncate text-[11px]">{item.detail}</span>
                      </div>
                      <span className="font-mono font-bold text-slate-100 shrink-0">
                        {item.value.toFixed(1)} 萬
                        <span className="text-slate-400 font-normal ml-1.5">
                          ({item.pct.toFixed(1)}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(2, item.pct))}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      })()}

      {/* ANNUAL CASHFLOW CHART + ETF OPPORTUNITY COST */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Annual Cashflow (Grace vs Post-Grace P&I) */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                逐年現金流與寬限期壓力檢視（{activeScenario.name}）
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                清楚對比寬限期（前 {activeScenario.gracePeriodYears} 年僅繳息）與寬限期結束後本息攤還之現金流變化
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowScheduleTable((v) => !v)}
              className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              {showScheduleTable ? '收合逐年明細表' : '展開逐年明細表'}
            </button>
          </div>

          {/* Own-Capital Recovery Progress Bar during Planned Holding Period */}
          {(() => {
            const finalRow =
              activeResult.yearlySchedule[activeResult.yearlySchedule.length - 1];
            const cumRentCash = finalRow ? finalRow.cumulativeCashflowWan : 0;
            const rawRecoveryPct =
              activeResult.ownCapitalWan > 0
                ? (cumRentCash / activeResult.ownCapitalWan) * 100
                : 0;
            const barPct = Math.max(0, Math.min(100, rawRecoveryPct));
            return (
              <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950/65 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-emerald-400" />
                    自有資金回本進度條（持有 {activeScenario.holdingYears} 年收租累計回收）
                  </span>
                  <span className="font-mono tabular-nums text-[11px]">
                    累計實質現金流{' '}
                    <strong
                      className={
                        cumRentCash >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }
                    >
                      {cumRentCash >= 0 ? '+' : ''}
                      {fmtWan(cumRentCash, 1)} 萬
                    </strong>{' '}
                    / 自有資金 {fmtWan(activeResult.ownCapitalWan, 0)} 萬（
                    <strong
                      className={
                        rawRecoveryPct >= 100
                          ? 'text-emerald-300'
                          : rawRecoveryPct > 0
                            ? 'text-cyan-300'
                            : 'text-rose-400'
                      }
                    >
                      {rawRecoveryPct.toFixed(1)}%
                    </strong>
                    ）
                  </span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      rawRecoveryPct >= 100
                        ? 'bg-emerald-400'
                        : rawRecoveryPct > 0
                          ? 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                          : 'bg-rose-500/60'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>
            );
          })()}

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={cashflowChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  unit="萬"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <ReferenceLine y={0} stroke="#475569" />
                <Bar dataKey="NOI" fill="#06b6d4" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="房貸支出" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="年淨現金流" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Line
                  type="monotone"
                  dataKey="累計現金流"
                  stroke="#a78bfa"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {showScheduleTable && (
            <div className="mt-4 overflow-x-auto border-t border-slate-800 pt-3">
              <table className="w-full text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-1.5 text-left font-sans">年度</th>
                    <th className="py-1.5 text-right">階段</th>
                    <th className="py-1.5 text-right">年租金</th>
                    <th className="py-1.5 text-right">NOI</th>
                    <th className="py-1.5 text-right">房貸繳款</th>
                    <th className="py-1.5 text-right">淨現金流</th>
                    <th className="py-1.5 text-right">剩餘本金</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {activeResult.yearlySchedule.map((row) => (
                    <tr key={row.year}>
                      <td className="py-1.5 text-slate-300">第 {row.year} 年</td>
                      <td className="py-1.5 text-right font-sans">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            row.isGracePeriod
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {row.isGracePeriod ? '寬限期' : '本息攤還'}
                        </span>
                      </td>
                      <td className="py-1.5 text-right text-slate-300">
                        {row.rentIncomeWan.toFixed(1)}
                      </td>
                      <td className="py-1.5 text-right text-cyan-300">
                        {row.noiWan.toFixed(1)}
                      </td>
                      <td className="py-1.5 text-right text-amber-300">
                        {row.mortgagePaymentWan.toFixed(1)}
                      </td>
                      <td
                        className={`py-1.5 text-right font-semibold ${
                          row.netCashflowWan >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {row.netCashflowWan >= 0 ? '+' : ''}
                        {row.netCashflowWan.toFixed(1)}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">
                        {row.remainingBalanceWan.toFixed(0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ETF Opportunity Cost Card */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Scale className="h-4 w-4 text-cyan-400" />
                機會成本對決：隔套收租 vs 指數 ETF（{(activeScenario.etfBenchmarkRate * 100).toFixed(1)}%）
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                臺灣市值型／高股息 ETF（如 0050 / 0056）扣除通膨與稅費之保守長期年化參考值（可自行調整）
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 shrink-0">
              <span>ETF 年化</span>
              <input
                type="number"
                step="any"
                min={1}
                max={15}
                value={Number((activeScenario.etfBenchmarkRate * 100).toFixed(2))}
                onChange={(e) =>
                  updateScenarioField(
                    safeActiveIdx,
                    'etfBenchmarkRate',
                    Math.max(0.01, Number(e.target.value) / 100)
                  )
                }
                className="w-12 bg-transparent text-right font-mono font-bold text-cyan-300 focus:outline-none"
              />
              <span>%</span>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5 mb-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[10px] text-slate-400">隔套稅後淨利</div>
              <div className="text-base font-bold font-mono text-emerald-300 mt-0.5">
                {fmtWan(activeResult.totalProfitWan, 0)} 萬
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[10px] text-slate-400">ETF 複利淨利</div>
              <div className="text-base font-bold font-mono text-cyan-300 mt-0.5">
                {fmtWan(activeResult.etfProfitWan, 0)} 萬
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[10px] text-slate-400">包租公超額 Alpha</div>
              <div
                className={`text-base font-bold font-mono mt-0.5 ${
                  activeResult.realEstateVsEtfDiffWan >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {activeResult.realEstateVsEtfDiffWan >= 0 ? '+' : ''}
                {fmtWan(activeResult.realEstateVsEtfDiffWan, 0)} 萬
              </div>
            </div>
          </div>

          <div className="h-56 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cashflowChartData}>
                <defs>
                  <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="etfGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="萬" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Area
                  type="monotone"
                  dataKey="隔套淨資產"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#eqGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="ETF複利淨值"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="url(#etfGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* INCOME CAPITALIZATION PANEL (整層 vs 隔套) */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-400" />
              收益還原法估價引擎（整層出租 vs 隔套收租 · 反推最高合理買價）
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              以區域資本化率（Cap Rate）加上隔套風險貼水，計算扣除裝潢成本後的最高合理出價與應議價幅
            </p>
          </div>
          {activeTownship && (
            <button
              type="button"
              onClick={handleApplyTownshipToIncomeCap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
            >
              帶入 {activeTownship.town} 實價行情基準
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Market Cap Rate & Risk Spread Inputs */}
          <div className="xl:col-span-4 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
              <div className="text-xs font-bold text-cyan-300">1. 區域市場資本化率反推</div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">區域同類整層月租(元)</label>
                  <input
                    type="number"
                    step="any"
                    value={activeCase.incomeCap.areaWholeRentMonthly}
                    onChange={(e) =>
                      updateIncomeCapField('areaWholeRentMonthly', Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">區域可比成交價(萬)</label>
                  <input
                    type="number"
                    step="any"
                    value={activeCase.incomeCap.areaComparablePriceWan}
                    onChange={(e) =>
                      updateIncomeCapField('areaComparablePriceWan', Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">
                    市場費用率（{(activeCase.incomeCap.areaExpenseRate * 100).toFixed(0)}%）
                  </label>
                  <input
                    type="range"
                    min={0.05}
                    max={0.35}
                    step={0.01}
                    value={activeCase.incomeCap.areaExpenseRate}
                    onChange={(e) =>
                      updateIncomeCapField('areaExpenseRate', Number(e.target.value))
                    }
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">
                    隔套風險貼水（+{(activeCase.incomeCap.partitionRiskSpread * 100).toFixed(2)}%）
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={0.03}
                    step={0.0025}
                    value={activeCase.incomeCap.partitionRiskSpread}
                    onChange={(e) =>
                      updateIncomeCapField('partitionRiskSpread', Number(e.target.value))
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-center font-mono">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">市場毛投報</div>
                  <div className="text-sm font-bold text-slate-200">
                    {fmtPct(incomeCapResult.marketGrossYield, 2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">整層 Cap Rate</div>
                  <div className="text-sm font-bold text-cyan-300">
                    {fmtPct(incomeCapResult.marketCapRate, 2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">隔套 Cap Rate</div>
                  <div className="text-sm font-bold text-emerald-300">
                    {fmtPct(incomeCapResult.partitionCapRate, 2)}
                  </div>
                </div>
              </div>

              {/* Direct manual Cap Rate override */}
              <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-400">
                    直接指定整層 Cap Rate（%）
                  </label>
                  {activeCase.incomeCap.manualMarketCapRate != null && (
                    <button
                      type="button"
                      onClick={() => updateIncomeCapField('manualMarketCapRate', null)}
                      className="text-[10px] text-cyan-400 hover:text-cyan-300 underline"
                    >
                      還原自動反推
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    min={0.5}
                    max={15}
                    placeholder={`自動：${(incomeCapResult.marketCapRate * 100).toFixed(2)}%`}
                    value={
                      activeCase.incomeCap.manualMarketCapRate != null
                        ? Number((activeCase.incomeCap.manualMarketCapRate * 100).toFixed(3))
                        : ''
                    }
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') {
                        updateIncomeCapField('manualMarketCapRate', null);
                      } else {
                        const num = Number(raw);
                        if (Number.isFinite(num) && num > 0) {
                          updateIncomeCapField('manualMarketCapRate', num / 100);
                        }
                      }
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-cyan-300 placeholder:text-slate-500"
                  />
                  <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                    ＋貼水 ＝ {fmtPct(incomeCapResult.partitionCapRate, 2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3 text-xs">
              <div className="text-xs font-bold text-emerald-300">2. 本案隔套與開價參數</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-400 block mb-1">賣方開價（萬）</label>
                  <input
                    type="number"
                    step="any"
                    value={Number((activeCase.incomeCap.askingPrice / 10000).toFixed(2))}
                    onChange={(e) =>
                      updateIncomeCapField('askingPrice', Number(e.target.value) * 10000)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">整層月租（元）</label>
                  <input
                    type="number"
                    step="any"
                    value={activeCase.incomeCap.wholeRentMonthly}
                    onChange={(e) =>
                      updateIncomeCapField('wholeRentMonthly', Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">隔套間數（間）</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={activeCase.incomeCap.partRooms}
                    onChange={(e) =>
                      updateIncomeCapField('partRooms', Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-emerald-300"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">單間月租（元）</label>
                  <input
                    type="number"
                    step="any"
                    value={activeCase.incomeCap.partRentMonthly}
                    onChange={(e) =>
                      updateIncomeCapField('partRentMonthly', Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-emerald-300"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">單間裝潢費（萬）</label>
                  <input
                    type="number"
                    step="any"
                    value={Number((activeCase.incomeCap.partRenoPerRoom / 10000).toFixed(2))}
                    onChange={(e) =>
                      updateIncomeCapField('partRenoPerRoom', Number(e.target.value) * 10000)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">隔套空置率（%）</label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    max={40}
                    value={Number((activeCase.incomeCap.partVacancyRate * 100).toFixed(2))}
                    onChange={(e) =>
                      updateIncomeCapField('partVacancyRate', Number(e.target.value) / 100)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div className="col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-400">隔套代管費率（%）</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateIncomeCapField('partMgmtRate', 0)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium border transition ${
                          activeCase.incomeCap.partMgmtRate === 0
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        自租自管 0%
                      </button>
                      <button
                        type="button"
                        onClick={() => updateIncomeCapField('partMgmtRate', 0.1)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium border transition ${
                          Math.abs(activeCase.incomeCap.partMgmtRate - 0.1) < 0.001
                            ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        外部代管 10%
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    max={30}
                    value={Number((activeCase.incomeCap.partMgmtRate * 100).toFixed(2))}
                    onChange={(e) =>
                      updateIncomeCapField('partMgmtRate', Number(e.target.value) / 100)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Middle: Whole vs Partition Result Cards */}
          <div className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                title: '整層出租策略',
                badge: `Cap ${fmtPct(incomeCapResult.whole.capRate, 2)}`,
                branch: incomeCapResult.whole,
                accent: 'cyan',
              },
              {
                title: `隔成 ${activeCase.incomeCap.partRooms} 間套房策略`,
                badge: `Cap ${fmtPct(incomeCapResult.partition.capRate, 2)}`,
                branch: incomeCapResult.partition,
                accent: 'emerald',
              },
            ].map(({ title, badge, branch, accent }) => {
              const isOk = branch.verdict === '可以考慮';
              return (
                <div
                  key={title}
                  className={`rounded-xl border p-4 flex flex-col justify-between ${
                    isOk
                      ? 'border-emerald-500/35 bg-emerald-500/5'
                      : 'border-rose-500/35 bg-rose-500/5'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-100">{title}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-mono font-semibold ${
                          accent === 'emerald'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-cyan-500/20 text-cyan-300'
                        }`}
                      >
                        {badge}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2 text-xs font-mono tabular-nums">
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-400">有效年租金</span>
                        <span className="text-slate-200">
                          {(branch.effectiveIncome / 10000).toFixed(1)} 萬
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-400">年營運費用</span>
                        <span className="text-slate-300">
                          -{(branch.operatingExpenses / 10000).toFixed(1)} 萬
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-1.5">
                        <span className="font-sans font-semibold text-slate-200">
                          年淨營運收入 (NOI)
                        </span>
                        <span className="font-bold text-cyan-300">
                          {(branch.noi / 10000).toFixed(1)} 萬
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-400">收益還原總價</span>
                        <span className="text-slate-200">
                          {(branch.incomeValue / 10000).toFixed(0)} 萬
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-400">扣除裝潢成本</span>
                        <span className="text-amber-300">
                          -{(branch.renoCost / 10000).toFixed(0)} 萬
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-800">
                    <div className="text-[11px] text-slate-400">最高合理買價（不虧本出價上限）</div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-50 mt-0.5">
                      {(branch.reasonablePrice / 10000).toFixed(0)}{' '}
                      <span className="text-xs font-normal text-slate-400">萬</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-bold ${
                          isOk
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {isOk ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {branch.verdict}
                      </span>
                      <span className="font-mono text-slate-300">
                        {branch.requiredDiscountPct > 0
                          ? `需議價 -${branch.requiredDiscountPct.toFixed(1)}%`
                          : `安全邊際 +${((branch.priceDiff / Math.max(1, activeCase.incomeCap.askingPrice)) * 100).toFixed(1)}%`}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Cap Rate Sensitivity Table */}
          <div className="xl:col-span-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs font-bold text-slate-200 mb-2.5">
              Cap Rate 敏感度對照表
            </div>
            <table className="w-full text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 text-left">Cap Rate</th>
                  <th className="py-1.5 text-right">整層估價</th>
                  <th className="py-1.5 text-right">隔套合理價</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {incomeCapResult.sensitivityTable.map((row) => {
                  const isNearCurrent =
                    Math.abs(row.capRate - incomeCapResult.partitionCapRate) < 0.003;
                  return (
                    <tr
                      key={row.capRate}
                      className={isNearCurrent ? 'bg-emerald-500/15 font-bold' : ''}
                    >
                      <td className="py-1.5 text-slate-300">
                        {(row.capRate * 100).toFixed(1)}%
                      </td>
                      <td className="py-1.5 text-right text-slate-400">
                        {(row.wholePrice / 10000).toFixed(0)} 萬
                      </td>
                      <td
                        className={`py-1.5 text-right ${
                          row.partitionReasonablePrice >= activeCase.incomeCap.askingPrice
                            ? 'text-emerald-300'
                            : 'text-rose-300'
                        }`}
                      >
                        {(row.partitionReasonablePrice / 10000).toFixed(0)} 萬
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 2D STRESS-TEST HEATMAP (INTEREST RATE x VACANCY RATE) */}
      {stressMatrix && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Flame className="h-4 w-4 text-amber-400" />
                二維升息 × 空置率壓力測試熱力圖（{activeScenario.name}）
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                模擬央行升息至 3.5% 與區域競爭導致空置率攀升至 25% 時的極端生存能力
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'coc', label: '現金投報率 CoC' },
                  { id: 'cashflow', label: '最終年淨現金流(萬)' },
                  { id: 'dscr', label: '償債比 DSCR' },
                  { id: 'irr', label: '年化 IRR' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setStressMetric(m.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition ${
                    stressMetric === m.id
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-separate border-spacing-1.5 min-w-[540px]">
              <thead>
                <tr>
                  <th className="p-2 text-left text-slate-400 font-medium">
                    房貸利率 ＼ 空置率
                  </th>
                  {stressMatrix.vacancyRates.map((v) => (
                    <th
                      key={v}
                      className="p-2 text-center font-mono font-semibold text-slate-300"
                    >
                      空置 {(v * 100).toFixed(0)}%
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stressMatrix.interestRates.map((rate, rIdx) => (
                  <tr key={rate}>
                    <td className="p-2 font-mono font-semibold text-slate-300 whitespace-nowrap">
                      利率 {(rate * 100).toFixed(2)}%
                    </td>
                    {stressMatrix.cells[rIdx].map((cell, cIdx) => {
                      const isClosestBase =
                        Math.abs(cell.interestRate - activeScenario.interestRate) < 0.002 &&
                        Math.abs(cell.vacancyRate - activeScenario.operatingVacancyRate) < 0.03;
                      const valText =
                        stressMetric === 'coc'
                          ? fmtPct(cell.cashOnCashYield, 1)
                          : stressMetric === 'cashflow'
                            ? `${cell.annualNetCashflowWan >= 0 ? '+' : ''}${cell.annualNetCashflowWan.toFixed(1)}萬`
                            : stressMetric === 'dscr'
                              ? `${cell.dscr.toFixed(2)}x`
                              : fmtPct(cell.irr, 1);

                      return (
                        <td
                          key={`${rIdx}-${cIdx}`}
                          className={`rounded-lg border p-2.5 text-center font-mono font-bold tabular-nums transition ${getStressCellColor(
                            stressMetric,
                            cell
                          )} ${isClosestBase ? 'ring-2 ring-white/70' : ''}`}
                        >
                          <div>{valText}</div>
                          {isClosestBase && (
                            <div className="text-[9px] font-sans font-semibold opacity-90 mt-0.5">
                              現行基準
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
