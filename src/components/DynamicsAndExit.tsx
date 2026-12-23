import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Landmark,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_STOCK_FLOW_INPUT,
  STOCK_FLOW_PRESETS,
  computeResidualComparativeStatics,
  computeResidualLandValue,
  computeRightsTransformation,
  computeUrbanRenewal,
  simulateStockFlow,
} from '../engines/stockFlowEngine';
import type {
  LegalChecklistState,
  PropertyCase,
  ResidualLandInput,
  RightsTransformOwner,
  StockFlowInput,
  TownshipRecord,
  UrbanRenewalInput,
} from '../types';

export interface DynamicsAndExitProps {
  activeCase: PropertyCase | null;
  activeTownship: TownshipRecord | null;
  onUpdateCase: (patch: Partial<PropertyCase>) => void;
}

const DEFAULT_LEGAL_CHECKLIST: LegalChecklistState = {
  isIndependentHouse: false,
  hasDownstairsConsent: false,
  hasInteriorRenoPermit: true,
  hasH1FireSafetyPlan: false,
  hasIllegalAdditionRisk: false,
  zoningCompliant: true,
  taxDeclaredForSubsidy: true,
};

const DEFAULT_OWNERS: RightsTransformOwner[] = [
  { name: '地主 A（原臨路店面）', preValueWan: 2400, selectedValueWan: 3200 },
  { name: '地主 B（本案透天持分）', preValueWan: 1800, selectedValueWan: 2200 },
  { name: '地主 C（後棟老公寓）', preValueWan: 1200, selectedValueWan: 1650 },
];

export const DynamicsAndExit: React.FC<DynamicsAndExitProps> = ({
  activeCase,
  activeTownship,
  onUpdateCase,
}) => {
  // 1. 20-Year Stock-Flow Rental Market Simulator
  const [sfPresetKey, setSfPresetKey] = useState<string>('social_housing_500');
  const [sfInput, setSfInput] = useState<StockFlowInput>({
    ...DEFAULT_STOCK_FLOW_INPUT,
    addedSupplyByYear: [...DEFAULT_STOCK_FLOW_INPUT.addedSupplyByYear],
  });
  const [customShockYear, setCustomShockYear] = useState(1);
  const [customShockUnits, setCustomShockUnits] = useState(500);

  const sfResult = useMemo(() => simulateStockFlow(sfInput), [sfInput]);

  const handleSelectSfPreset = (key: string) => {
    const preset = STOCK_FLOW_PRESETS[key];
    if (!preset) return;
    setSfPresetKey(key);
    setSfInput({
      ...preset.input,
      addedSupplyByYear: [...preset.input.addedSupplyByYear],
    });
  };

  const handleApplyCustomYearShock = () => {
    const next = [...sfInput.addedSupplyByYear];
    const idx = Math.max(0, Math.min(19, customShockYear - 1));
    next[idx] = Math.max(0, customShockUnits);
    setSfPresetKey('custom');
    setSfInput((prev) => ({ ...prev, addedSupplyByYear: next }));
  };

  const handleClearShocks = () => {
    setSfPresetKey('custom');
    setSfInput((prev) => ({
      ...prev,
      addedSupplyByYear: new Array<number>(20).fill(0),
    }));
  };

  // 2. Residual Land Value (auto-preloaded from activeCase + activeTownship, or general Taiwan defaults)
  const buildDefaultResidual = (): ResidualLandInput => ({
    siteAreaPing: Math.max(15, activeCase?.landPing || 30),
    baseFar: Math.max(1.0, activeCase?.zoningFar || 2.0),
    farBonusRate: 0.2,
    bcr: Math.max(0.3, Math.min(0.8, activeCase?.zoningBcr || 0.6)),
    salesPingFactor: 1.55,
    expectedPricePerPingWan: Math.max(
      25,
      Math.round((activeTownship?.saleUnitPriceMedian ?? 38) * 1.35)
    ),
    constructionCostPerPingWan: 16,
    overheadRate: 0.12,
    developerProfitRate: 0.15,
  });

  const [residualInput, setResidualInput] = useState<ResidualLandInput>(
    buildDefaultResidual
  );

  useEffect(() => {
    setResidualInput(buildDefaultResidual());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCase?.id, activeCase?.landPing, activeCase?.zoningFar, activeTownship?.townId]);

  const residualResult = useMemo(
    () => computeResidualLandValue(residualInput),
    [residualInput]
  );

  const residualCompRows = useMemo(
    () => computeResidualComparativeStatics(residualInput),
    [residualInput]
  );

  // 3. Urban Renewal & Rights Transformation
  const [renewalInput, setRenewalInput] = useState<UrbanRenewalInput>({
    siteAreaPing: Math.max(120, Math.round((activeCase?.landPing || 30) * 8)),
    baseFar: Math.max(1.5, activeCase?.zoningFar || 2.4),
    farBonusRate: 0.35,
    farTransferRate: 0.15,
    salesPingFactor: 1.6,
    newPricePerPingWan: Math.max(
      35,
      Math.round((activeTownship?.saleUnitPriceMedian ?? 38) * 1.55)
    ),
    constructionCostPerPingWan: 20,
    overheadRate: 0.12,
    developerProfitRate: 0.15,
    existingUnits: 12,
    existingPingPerUnit: 30,
  });

  const [owners, setOwners] = useState<RightsTransformOwner[]>(DEFAULT_OWNERS);
  const [standaloneChecklist, setStandaloneChecklist] =
    useState<LegalChecklistState>(DEFAULT_LEGAL_CHECKLIST);

  const currentChecklist = activeCase?.legalChecklist ?? standaloneChecklist;

  const renewalResult = useMemo(
    () => computeUrbanRenewal(renewalInput),
    [renewalInput]
  );

  const rightsResult = useMemo(
    () =>
      computeRightsTransformation(
        renewalResult.postTotalValueWan,
        renewalResult.sharedBurdenWan,
        owners
      ),
    [renewalResult.postTotalValueWan, renewalResult.sharedBurdenWan, owners]
  );

  // 4. Legal Checklist Handler
  const toggleChecklist = (key: keyof LegalChecklistState) => {
    const next = {
      ...currentChecklist,
      [key]: !currentChecklist[key],
    };
    if (key === 'isIndependentHouse' && next.isIndependentHouse) {
      next.hasDownstairsConsent = true;
    }
    if (activeCase) {
      onUpdateCase({ legalChecklist: next });
    } else {
      setStandaloneChecklist(next);
    }
  };

  const activeRooms =
    activeCase?.scenarios[activeCase.activeScenarioIndex]?.rooms ??
    activeCase?.targetRooms ??
    5;

  const legalItems: Array<{
    key: keyof LegalChecklistState;
    title: string;
    desc: string;
    isRiskFlag?: boolean;
    highlightWarn?: boolean;
  }> = [
    {
      key: 'isIndependentHouse',
      title: '獨立產權透天厝（無直下層爭議）',
      desc: '整棟單一產權透天免附區分所有權人直下層同意書，大幅降低鄰損與裝修檢舉阻力。',
    },
    {
      key: 'hasDownstairsConsent',
      title: '已取得直下層所有權人同意書（內政部 96 年令）',
      desc: '集合住宅／公寓增設兩間以上衛浴或更動隔間，依內政部 96 年台內營字第 0960801151 號令與地方建管規定須檢附直下層同意書。',
      highlightWarn:
        !currentChecklist.isIndependentHouse &&
        !currentChecklist.hasDownstairsConsent,
    },
    {
      key: 'hasInteriorRenoPermit',
      title: '已規劃合法室內裝修審查許可（《建築法》§77-2）',
      desc: '六層以上集合住宅或供公眾使用建築進行隔間變更，須由開業建築師簽證送審並取得室內裝修合格證。',
      highlightWarn: !currentChecklist.hasInteriorRenoPermit,
    },
    {
      key: 'hasH1FireSafetyPlan',
      title: 'H-1 類組公安申報與防火區劃（內政部 107 年函釋 · ≥ 6 間強制）',
      desc: `目前規劃 ${activeRooms} 間。依內政部 107 年函釋，隔成 6 間以上或達 10 床即屬 H-1 供公眾使用建築物，須採耐燃一級材料、防火門與定期公安申報。`,
      highlightWarn:
        activeRooms >= 6 && !currentChecklist.hasH1FireSafetyPlan,
    },
    {
      key: 'hasIllegalAdditionRisk',
      title: '存在既有頂加／陽台外推／夾層違建風險',
      desc: '若將既有違建一併隔套出租，除面臨即報即拆外，亦會影響銀行核貸成數與保險理賠。',
      isRiskFlag: true,
      highlightWarn: currentChecklist.hasIllegalAdditionRisk,
    },
    {
      key: 'zoningCompliant',
      title: '符合都市計畫使用分區規範',
      desc: '確認標的位於住宅區或商業區，避免工業宅／乙工違法隔套遭勒令停用與連續罰鍰。',
      highlightWarn: !currentChecklist.zoningCompliant,
    },
    {
      key: 'taxDeclaredForSubsidy',
      title: '已納入誠實報稅、租金補貼與房屋稅 2.0 試算（《房屋稅條例》2024/7施行）',
      desc: '財政部房屋稅 2.0 規定出租申報達租金標準享 1.5% 優惠稅率（非自住囤房稅為 2.6%–4.8%），且 300 億租金補貼免房東同意，誠實申報為長期穩健之道。',
    },
  ];

  const sfChartData = sfResult.rows.map((r) => ({
    name: `Y${r.year}`,
    月租: Math.round(r.monthlyRent),
    空置率: Number((r.vacancyRate * 100).toFixed(2)),
    外生新增供給: r.addedSupply,
  }));

  const renewalCurveData = renewalResult.sensitivityCurve.map((pt) => ({
    price: pt.pricePerPingWan,
    現行獎勵分回坪數: Number(pt.returnedPingCurrentBonus.toFixed(0)),
    上限50獎勵分回坪數: Number(pt.returnedPingMaxBonus.toFixed(0)),
    既有總坪數門檻: Number(pt.existingTotalPing.toFixed(0)),
  }));

  return (
    <div className="space-y-6">
      {/* SECTION 1: 20-YEAR STOCK-FLOW RENTAL & VACANCY SHOCK SIMULATOR */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              20 年租屋市場存量流量衝擊模擬器（McDonald &amp; McMillen, 2015）
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              模型出處：McDonald &amp; McMillen (2015)《Urban Economics and Real Estate》動態存量流量模型；模擬社宅、重劃交屋潮或園區需求對租金與空置率之衝擊
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(STOCK_FLOW_PRESETS).map(([key, p]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectSfPreset(key)}
                title={p.description}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition ${
                  sfPresetKey === key
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4 font-mono tabular-nums">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[10px] font-sans text-slate-400">長期均衡月租 R*</div>
            <div className="text-lg font-extrabold text-cyan-300 mt-0.5">
              {Math.round(sfResult.longRunEqRent).toLocaleString()} 元
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[10px] font-sans text-slate-400">衝擊最低月租</div>
            <div className="text-lg font-extrabold text-rose-300 mt-0.5">
              {Math.round(sfResult.minRent).toLocaleString()} 元
            </div>
            <div className="text-[10px] font-sans text-slate-500">
              第 {sfResult.minRentYear} 年（{sfResult.minRentVsEqPct.toFixed(1)}%）
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[10px] font-sans text-slate-400">峰值空置率</div>
            <div className="text-lg font-extrabold text-amber-300 mt-0.5">
              {(sfResult.maxVacancy * 100).toFixed(2)}%
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[10px] font-sans text-slate-400">租金回歸均衡年度</div>
            <div className="text-lg font-extrabold text-emerald-300 mt-0.5">
              {sfResult.returnToEqYear ? `第 ${sfResult.returnToEqYear} 年` : '未回歸'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[10px] font-sans text-slate-400">第 20 年總存量</div>
            <div className="text-lg font-extrabold text-slate-100 mt-0.5">
              {Math.round(sfResult.year20Stock).toLocaleString()} 戶
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Controls */}
          <div className="xl:col-span-4 space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
            <div className="font-bold text-slate-200">動態結構參數與自訂年度衝擊</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">
                  需求年成長率 ({(sfInput.demandGrowthRate * 100).toFixed(1)}%)
                </label>
                <input
                  type="range"
                  min={-0.02}
                  max={0.05}
                  step={0.005}
                  value={sfInput.demandGrowthRate}
                  onChange={(e) =>
                    setSfInput((p) => ({ ...p, demandGrowthRate: Number(e.target.value) }))
                  }
                  className="w-full accent-emerald-400"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">
                  新建反應係數 ({sfInput.newBuildResponse.toFixed(2)})
                </label>
                <input
                  type="range"
                  min={0.05}
                  max={0.6}
                  step={0.05}
                  value={sfInput.newBuildResponse}
                  onChange={(e) =>
                    setSfInput((p) => ({ ...p, newBuildResponse: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">
                  租金調整速度 ({sfInput.rentAdjustSpeed.toFixed(1)})
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={4.0}
                  step={0.1}
                  value={sfInput.rentAdjustSpeed}
                  onChange={(e) =>
                    setSfInput((p) => ({ ...p, rentAdjustSpeed: Number(e.target.value) }))
                  }
                  className="w-full accent-amber-400"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">
                  自然空置率 ({(sfInput.naturalVacancy * 100).toFixed(0)}%)
                </label>
                <input
                  type="range"
                  min={0.02}
                  max={0.12}
                  step={0.01}
                  value={sfInput.naturalVacancy}
                  onChange={(e) =>
                    setSfInput((p) => ({ ...p, naturalVacancy: Number(e.target.value) }))
                  }
                  className="w-full accent-slate-400"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-cyan-300">
                自訂特定年度新增供給衝擊（如社宅／交屋潮）
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">第</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={customShockYear}
                  onChange={(e) => setCustomShockYear(Number(e.target.value))}
                  className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
                <span className="text-slate-400">年 +</span>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={5000}
                  value={customShockUnits}
                  onChange={(e) => setCustomShockUnits(Number(e.target.value))}
                  className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-amber-300"
                />
                <span className="text-slate-400">戶</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleApplyCustomYearShock}
                  className="flex-1 rounded-lg bg-cyan-500/20 border border-cyan-500/40 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30"
                >
                  寫入該年度衝擊
                </button>
                <button
                  type="button"
                  onClick={handleClearShocks}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-400 hover:bg-slate-800"
                >
                  歸零
                </button>
              </div>
            </div>
          </div>

          {/* Dual-axis Chart */}
          <div className="xl:col-span-8 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={sfChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis
                  yAxisId="rent"
                  tick={{ fill: '#10b981', fontSize: 11 }}
                  domain={['auto', 'auto']}
                  unit="元"
                />
                <YAxis
                  yAxisId="vac"
                  orientation="right"
                  tick={{ fill: '#f59e0b', fontSize: 11 }}
                  unit="%"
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
                <ReferenceLine
                  yAxisId="rent"
                  y={Math.round(sfResult.longRunEqRent)}
                  stroke="#38bdf8"
                  strokeDasharray="4 3"
                  label={{
                    value: '均衡租金 R*',
                    fill: '#38bdf8',
                    fontSize: 10,
                    position: 'insideTopRight',
                  }}
                />
                <Bar
                  yAxisId="vac"
                  dataKey="外生新增供給"
                  fill="#6366f1"
                  fillOpacity={0.28}
                  maxBarSize={18}
                  hide
                />
                <Line
                  yAxisId="rent"
                  type="monotone"
                  dataKey="月租"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 2.5 }}
                />
                <Line
                  yAxisId="vac"
                  type="monotone"
                  dataKey="空置率"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* SECTION 2: RESIDUAL LAND VALUE + COMPARATIVE STATICS */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-cyan-400" />
              剩餘法倒推土地價值（Residual Land Value · 自動帶入本案地坪與容積）
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              以建商開發角度倒推 {residualInput.siteAreaPing} 坪土地的合理地價底線，驗證透天厝土地保值支撐力
            </p>
          </div>
          <button
            type="button"
            onClick={() => setResidualInput(buildDefaultResidual())}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> 重新同步本案地坪
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Inputs */}
          <div className="xl:col-span-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-slate-400 block mb-1">基地地坪（坪）</label>
              <input
                type="number"
                step="any"
                value={residualInput.siteAreaPing}
                onChange={(e) =>
                  setResidualInput((p) => ({ ...p, siteAreaPing: Number(e.target.value) }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-cyan-300"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">法定容積率（%）</label>
              <input
                type="number"
                step="any"
                value={Number((residualInput.baseFar * 100).toFixed(2))}
                onChange={(e) =>
                  setResidualInput((p) => ({ ...p, baseFar: Number(e.target.value) / 100 }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-cyan-300"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">容積獎勵（%）</label>
              <input
                type="number"
                step="any"
                value={Number((residualInput.farBonusRate * 100).toFixed(2))}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    farBonusRate: Number(e.target.value) / 100,
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">銷坪係數</label>
              <input
                type="number"
                step="any"
                value={residualInput.salesPingFactor}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    salesPingFactor: Number(e.target.value),
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">新案預期售價（萬/坪）</label>
              <input
                type="number"
                step="any"
                value={residualInput.expectedPricePerPingWan}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    expectedPricePerPingWan: Number(e.target.value),
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-emerald-300"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">直接營造單價（萬/坪）</label>
              <input
                type="number"
                step="any"
                value={residualInput.constructionCostPerPingWan}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    constructionCostPerPingWan: Number(e.target.value),
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-amber-300"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">管銷稅費率（%）</label>
              <input
                type="number"
                step="any"
                value={Number((residualInput.overheadRate * 100).toFixed(2))}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    overheadRate: Number(e.target.value) / 100,
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">建商利潤率（%）</label>
              <input
                type="number"
                step="any"
                value={Number((residualInput.developerProfitRate * 100).toFixed(2))}
                onChange={(e) =>
                  setResidualInput((p) => ({
                    ...p,
                    developerProfitRate: Number(e.target.value) / 100,
                  }))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
          </div>

          {/* Results + Comparative Statics */}
          <div className="xl:col-span-8 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="text-[10px] font-sans text-emerald-200">
                  建商可負擔土地總價
                </div>
                <div className="text-xl font-extrabold text-emerald-300 mt-0.5">
                  {Math.round(residualResult.affordableLandTotalWan).toLocaleString()} 萬
                </div>
                <div className="text-[10px] font-sans text-slate-400">
                  {activeCase && activeCase.askingPriceWan > 0
                    ? `占本案開價 ${((residualResult.affordableLandTotalWan / activeCase.askingPriceWan) * 100).toFixed(0)}%`
                    : `基地 ${residualInput.siteAreaPing} 坪試算`}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[10px] font-sans text-slate-400">每坪可負擔地價</div>
                <div className="text-xl font-extrabold text-cyan-300 mt-0.5">
                  {residualResult.landPricePerPingWan.toFixed(1)} 萬/坪
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  每容積坪 {residualResult.landPricePerFarPingWan.toFixed(1)} 萬
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[10px] font-sans text-slate-400">可售總坪 / 預估總銷</div>
                <div className="text-xl font-extrabold text-slate-100 mt-0.5">
                  {residualResult.salablePing.toFixed(0)} 坪
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  總銷 {Math.round(residualResult.grossSalesWan).toLocaleString()} 萬
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[10px] font-sans text-slate-400">土地占總銷比 / 樓層</div>
                <div className="text-xl font-extrabold text-amber-300 mt-0.5">
                  {(residualResult.landShareOfSales * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  推估約 {residualResult.estimatedFloors.toFixed(1)} 層
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs font-bold text-slate-200 mb-2">
                比較靜態敏感度分析（房價、造價與容積獎勵變動對地價之槓桿效應）
              </div>
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-sans">
                    <th className="py-1.5 text-left">比較情境</th>
                    <th className="py-1.5 text-left">假設變動</th>
                    <th className="py-1.5 text-right">可負擔總地價</th>
                    <th className="py-1.5 text-right">每坪地價</th>
                    <th className="py-1.5 text-right">地價變動幅</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {residualCompRows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-1.5 font-sans font-semibold text-slate-200">
                        {row.label}
                      </td>
                      <td className="py-1.5 font-sans text-slate-400">{row.description}</td>
                      <td className="py-1.5 text-right text-slate-200">
                        {Math.round(row.result.affordableLandTotalWan).toLocaleString()} 萬
                      </td>
                      <td className="py-1.5 text-right text-cyan-300">
                        {row.result.landPricePerPingWan.toFixed(1)} 萬
                      </td>
                      <td
                        className={`py-1.5 text-right font-bold ${
                          row.deltaLandPerPingPct > 0
                            ? 'text-emerald-400'
                            : row.deltaLandPerPingPct < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.deltaLandPerPingPct > 0 ? '+' : ''}
                        {row.deltaLandPerPingPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: URBAN RENEWAL RIGHTS TRANSFORMATION + BREAK-EVEN CURVE */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="mb-4">
          <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Building2 className="h-4 w-4 text-emerald-400" />
            都更危老容積試算、權利變換與「一坪換一坪」損益兩平曲線
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            法源依據：《都市更新條例》第65條（容積獎勵上限 1.5 倍法定容積）與權利變換實施辦法；評估共同負擔比、地主分回坪數與一坪換一坪所需區域房價門檻
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Renewal Inputs + KPIs */}
          <div className="xl:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">整合基地(坪)</label>
                <input
                  type="number"
                  step="any"
                  value={renewalInput.siteAreaPing}
                  onChange={(e) =>
                    setRenewalInput((p) => ({ ...p, siteAreaPing: Number(e.target.value) }))
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">法定容積(%)</label>
                <input
                  type="number"
                  step="any"
                  value={Number((renewalInput.baseFar * 100).toFixed(2))}
                  onChange={(e) =>
                    setRenewalInput((p) => ({ ...p, baseFar: Number(e.target.value) / 100 }))
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">容積獎勵(%)</label>
                <input
                  type="number"
                  step="any"
                  value={Number((renewalInput.farBonusRate * 100).toFixed(2))}
                  onChange={(e) =>
                    setRenewalInput((p) => ({
                      ...p,
                      farBonusRate: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-emerald-300"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">更新單價(萬/坪)</label>
                <input
                  type="number"
                  step="any"
                  value={renewalInput.newPricePerPingWan}
                  onChange={(e) =>
                    setRenewalInput((p) => ({
                      ...p,
                      newPricePerPingWan: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-cyan-300"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">營造造價(萬/坪)</label>
                <input
                  type="number"
                  step="any"
                  value={renewalInput.constructionCostPerPingWan}
                  onChange={(e) =>
                    setRenewalInput((p) => ({
                      ...p,
                      constructionCostPerPingWan: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-amber-300"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">既有戶數 / 坪</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    step={1}
                    value={renewalInput.existingUnits}
                    onChange={(e) =>
                      setRenewalInput((p) => ({
                        ...p,
                        existingUnits: Number(e.target.value),
                      }))
                    }
                    className="w-1/2 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-slate-100"
                  />
                  <input
                    type="number"
                    step="any"
                    value={renewalInput.existingPingPerUnit}
                    onChange={(e) =>
                      setRenewalInput((p) => ({
                        ...p,
                        existingPingPerUnit: Number(e.target.value),
                      }))
                    }
                    className="w-1/2 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[10px] font-sans text-slate-400">
                  一坪換一坪損益兩平售價
                </div>
                <div className="text-xl font-extrabold text-amber-300 mt-0.5">
                  {renewalResult.oneForOneBreakEvenPriceWan
                    ? `${renewalResult.oneForOneBreakEvenPriceWan.toFixed(1)} 萬/坪`
                    : '無法達成'}
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  現行假設 {renewalInput.newPricePerPingWan} 萬/坪
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[10px] font-sans text-slate-400">
                  地主實際分回比 / 每戶坪
                </div>
                <div
                  className={`text-xl font-extrabold mt-0.5 ${
                    renewalResult.returnRatio >= 1 ? 'text-emerald-300' : 'text-rose-400'
                  }`}
                >
                  {(renewalResult.returnRatio * 100).toFixed(0)}%
                  <span className="text-xs text-slate-400 font-normal ml-1.5">
                    ({renewalResult.ownerReturnedPerUnitPing.toFixed(1)}坪)
                  </span>
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  共同負擔比 {(renewalResult.sharedBurdenRatio * 100).toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Rights Transformation Owners Table */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5 mb-2">
                <Scale className="h-3.5 w-3.5 text-cyan-400" />
                權利變換分配與差額找補試算（總可分權值{' '}
                {Math.round(rightsResult.totalOwnerAllocatableWan).toLocaleString()} 萬）
              </div>
              <table className="w-full text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-sans">
                    <th className="py-1 text-left">所有權人</th>
                    <th className="py-1 text-right">權值比</th>
                    <th className="py-1 text-right">應分配(萬)</th>
                    <th className="py-1 text-right">選配(萬)</th>
                    <th className="py-1 text-right">找補(萬)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {rightsResult.allocations.map((a, idx) => (
                    <tr key={a.name}>
                      <td className="py-1.5 font-sans text-slate-200">{a.name}</td>
                      <td className="py-1.5 text-right text-slate-400">
                        {(a.share * 100).toFixed(1)}%
                      </td>
                      <td className="py-1.5 text-right text-cyan-300">
                        {Math.round(a.entitledValueWan).toLocaleString()}
                      </td>
                      <td className="py-1.5 text-right">
                        <input
                          type="number"
                          step="any"
                          value={a.selectedValueWan}
                          onChange={(e) =>
                            setOwners((prev) =>
                              prev.map((o, i) =>
                                i === idx
                                  ? { ...o, selectedValueWan: Number(e.target.value) }
                                  : o
                              )
                            )
                          }
                          className="w-16 rounded border border-slate-800 bg-slate-900 px-1 py-0.5 text-right text-slate-200"
                        />
                      </td>
                      <td
                        className={`py-1.5 text-right font-bold ${
                          a.settlementWan >= 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {a.settlementWan >= 0 ? '領+' : '補'}
                        {Math.round(a.settlementWan).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Break-Even Sensitivity Curve */}
          <div className="xl:col-span-7 flex flex-col">
            <div className="text-xs font-semibold text-slate-300 mb-2">
              新案售價（30–90 萬/坪）vs 地主分回總坪數曲線（交叉點即一坪換一坪門檻）
            </div>
            <div className="h-80 w-full flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={renewalCurveData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="price"
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    unit="萬"
                  />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="坪" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line
                    type="monotone"
                    dataKey="現行獎勵分回坪數"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="上限50獎勵分回坪數"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="既有總坪數門檻"
                    stroke="#f43f5e"
                    strokeDasharray="5 4"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: INTERACTIVE LANDLORD LEGAL & POLICY RISK CHECKLIST */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              包租公法規合規與政策風險檢核表（即時連動物件評分）
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              勾選確認本案實際建管與稅務條件，將即時重算總覽頁的「法規建管安全」維度分數與投資判決
            </p>
          </div>
          {activeRooms >= 6 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              本案隔間 {activeRooms} 間已達 H-1 類組（≥ 6 間）門檻
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {legalItems.map((item) => {
            const checked = currentChecklist[item.key];
            const isDanger = item.isRiskFlag ? checked : item.highlightWarn;
            return (
              <label
                key={item.key}
                className={`cursor-pointer rounded-xl border p-3.5 flex items-start gap-3 transition ${
                  isDanger
                    ? 'border-rose-500/40 bg-rose-500/10'
                    : checked && !item.isRiskFlag
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleChecklist(item.key)}
                  className={`mt-0.5 h-4 w-4 rounded ${
                    item.isRiskFlag ? 'accent-rose-500' : 'accent-emerald-500'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-100">
                      {item.title}
                    </span>
                    {isDanger ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                    ) : checked && !item.isRiskFlag ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : null}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
};
