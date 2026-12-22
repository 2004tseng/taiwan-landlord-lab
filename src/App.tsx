import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, X } from 'lucide-react';
import { DashboardOverview } from './components/DashboardOverview';
import { DynamicsAndExit } from './components/DynamicsAndExit';
import { FinanceWorkbench } from './components/FinanceWorkbench';
import { Layout, type NewPropertyFormInput, type TabId } from './components/Layout';
import { MarketRegionalHub } from './components/MarketRegionalHub';
import SiteAnd3DStudio from './components/SiteAnd3DStudio';
import BerlinSimulator from './components/BerlinSimulator';
import {
  findTownshipByName,
  loadTaiwanDataset,
  normalizeTaiwanName,
} from './data/dataLoader';
import {
  DEFAULT_CASES,
  SCORING_WEIGHT_PRESETS,
  createBlankPropertyCase,
} from './data/presets';
import {
  evaluateIncomeCap,
  evaluatePartitionScenario,
} from './engines/financeEngine';
import {
  DEFAULT_SCORING_WEIGHTS,
  evaluatePropertyScore,
} from './engines/scoringEngine';
import { geocodeTaiwanAddress } from './engines/gisParser';
import type {
  PropertyCase,
  ScoringWeightPresetId,
  ScoringWeights,
  SpatialUpsideSync,
  TaiwanDataset,
  TaiwanGeocodeResult,
  TownshipRecord,
} from './types';

const STORAGE_KEY = 'taiwan-landlord-lab:state:v2';

interface PersistedState {
  cases: PropertyCase[];
  activeCaseId: string | null;
  scoringWeights: ScoringWeights;
  weightPreset: ScoringWeightPresetId | 'custom';
  berlinSyncedMap: Record<string, SpatialUpsideSync>;
  includeSpatialUpside: boolean;
}

function loadPersistedState(): PersistedState {
  const fallback: PersistedState = {
    cases: DEFAULT_CASES,
    activeCaseId: DEFAULT_CASES[0]?.id ?? null,
    scoringWeights: { ...DEFAULT_SCORING_WEIGHTS },
    weightPreset: 'balanced',
    berlinSyncedMap: {},
    includeSpatialUpside: true,
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const validCases = Array.isArray(parsed.cases) ? parsed.cases : DEFAULT_CASES;
    const activeExists = validCases.some((c) => c.id === parsed.activeCaseId);
    return {
      cases: validCases,
      activeCaseId: activeExists
        ? (parsed.activeCaseId as string)
        : (validCases[0]?.id ?? null),
      scoringWeights: parsed.scoringWeights ?? { ...DEFAULT_SCORING_WEIGHTS },
      weightPreset: parsed.weightPreset ?? 'balanced',
      berlinSyncedMap: parsed.berlinSyncedMap ?? {},
      includeSpatialUpside: parsed.includeSpatialUpside ?? true,
    };
  } catch {
    return fallback;
  }
}

export function App() {
  const initialState = useMemo(() => loadPersistedState(), []);

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [cases, setCases] = useState<PropertyCase[]>(initialState.cases);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(
    initialState.activeCaseId
  );
  const [openAddModalSignal, setOpenAddModalSignal] = useState<number>(0);
  const [scoringWeights, setScoringWeights] = useState<ScoringWeights>(
    initialState.scoringWeights
  );
  const [weightPreset, setWeightPreset] = useState<
    ScoringWeightPresetId | 'custom'
  >(initialState.weightPreset);
  const [berlinSyncedMap, setBerlinSyncedMap] = useState<
    Record<string, SpatialUpsideSync>
  >(initialState.berlinSyncedMap);
  const [includeSpatialUpside, setIncludeSpatialUpside] = useState<boolean>(
    initialState.includeSpatialUpside
  );

  const [dataset, setDataset] = useState<TaiwanDataset | null>(null);
  const [datasetLoading, setDatasetLoading] = useState<boolean>(true);
  const [datasetError, setDatasetError] = useState<string | null>(null);
  const [isGeocodingAddress, setIsGeocodingAddress] = useState<boolean>(false);
  const [lastGeocodeResult, setLastGeocodeResult] =
    useState<TaiwanGeocodeResult | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    actionTab?: TabId;
    actionLabel?: string;
  } | null>(null);

  // Load Taiwan open dataset once
  const fetchDataset = useCallback(() => {
    setDatasetLoading(true);
    setDatasetError(null);
    loadTaiwanDataset()
      .then((data) => {
        setDataset(data);
        setDatasetLoading(false);
      })
      .catch((err: unknown) => {
        setDatasetError(
          err instanceof Error ? err.message : '載入全台灣開放資料失敗'
        );
        setDatasetLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchDataset();
  }, [fetchDataset]);

  // Persist state to localStorage
  useEffect(() => {
    try {
      const payload: PersistedState = {
        cases,
        activeCaseId,
        scoringWeights,
        weightPreset,
        berlinSyncedMap,
        includeSpatialUpside,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / privacy mode storage errors
    }
  }, [
    cases,
    activeCaseId,
    scoringWeights,
    weightPreset,
    berlinSyncedMap,
    includeSpatialUpside,
  ]);

  const activeCase: PropertyCase | null = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null,
    [cases, activeCaseId]
  );

  const benchmarkCase: PropertyCase | null = useMemo(() => {
    if (!activeCase) return null;
    return cases.find((c) => c.id !== activeCase.id) ?? null;
  }, [cases, activeCase]);

  const townships = dataset?.townships ?? [];

  const activeTownship = useMemo(() => {
    if (!activeCase) return null;
    return (
      findTownshipByName(
        townships,
        activeCase.county,
        activeCase.township,
        activeCase.townId
      ) ?? null
    );
  }, [townships, activeCase]);

  const benchmarkTownship = useMemo(() => {
    if (!benchmarkCase) return null;
    return (
      findTownshipByName(
        townships,
        benchmarkCase.county,
        benchmarkCase.township,
        benchmarkCase.townId
      ) ?? null
    );
  }, [townships, benchmarkCase]);

  const lookupSyncedUpside = useCallback(
    (prop: PropertyCase, townRec: TownshipRecord | null): SpatialUpsideSync | null => {
      const candidateKeys = [
        prop.townId,
        townRec?.townId,
        normalizeTaiwanName(`${prop.county}${prop.township}`),
        townRec ? normalizeTaiwanName(townRec.fullName) : undefined,
        normalizeTaiwanName(prop.township),
      ].filter((k): k is string => Boolean(k));

      for (const k of candidateKeys) {
        if (berlinSyncedMap[k]) return berlinSyncedMap[k];
      }
      return null;
    },
    [berlinSyncedMap]
  );

  const activeSyncedUpside = useMemo(
    () => (activeCase ? lookupSyncedUpside(activeCase, activeTownship) : null),
    [lookupSyncedUpside, activeCase, activeTownship]
  );

  const benchmarkSyncedUpside = useMemo(
    () =>
      benchmarkCase
        ? lookupSyncedUpside(benchmarkCase, benchmarkTownship)
        : null,
    [lookupSyncedUpside, benchmarkCase, benchmarkTownship]
  );

  // Active case evaluations
  const activeScenario = activeCase
    ? (activeCase.scenarios[activeCase.activeScenarioIndex] ??
        activeCase.scenarios[0] ??
        null)
    : null;

  const activeUpsidePct =
    activeSyncedUpside && includeSpatialUpside
      ? activeSyncedUpside.floorPricePct
      : 0;

  const activeScenarioResult = useMemo(
    () =>
      activeScenario
        ? evaluatePartitionScenario(activeScenario, activeUpsidePct)
        : null,
    [activeScenario, activeUpsidePct]
  );

  const activeIncomeCapResult = useMemo(
    () => (activeCase ? evaluateIncomeCap(activeCase.incomeCap) : null),
    [activeCase]
  );

  const activeScoreResult = useMemo(() => {
    if (!activeCase || !activeScenarioResult || !activeIncomeCapResult) {
      return null;
    }
    return evaluatePropertyScore(
      activeCase,
      activeScenarioResult,
      activeIncomeCapResult,
      activeTownship,
      activeSyncedUpside,
      scoringWeights
    );
  }, [
    activeCase,
    activeScenarioResult,
    activeIncomeCapResult,
    activeTownship,
    activeSyncedUpside,
    scoringWeights,
  ]);

  // Benchmark case evaluations
  const benchmarkScenarioResult = useMemo(() => {
    if (!benchmarkCase) return null;
    const sc =
      benchmarkCase.scenarios[benchmarkCase.activeScenarioIndex] ??
      benchmarkCase.scenarios[0];
    if (!sc) return null;
    const upside =
      benchmarkSyncedUpside && includeSpatialUpside
        ? benchmarkSyncedUpside.floorPricePct
        : 0;
    return evaluatePartitionScenario(sc, upside);
  }, [benchmarkCase, benchmarkSyncedUpside, includeSpatialUpside]);

  const benchmarkIncomeCapResult = useMemo(
    () => (benchmarkCase ? evaluateIncomeCap(benchmarkCase.incomeCap) : null),
    [benchmarkCase]
  );

  const benchmarkScoreResult = useMemo(() => {
    if (!benchmarkCase || !benchmarkScenarioResult || !benchmarkIncomeCapResult) {
      return null;
    }
    return evaluatePropertyScore(
      benchmarkCase,
      benchmarkScenarioResult,
      benchmarkIncomeCapResult,
      benchmarkTownship,
      benchmarkSyncedUpside,
      scoringWeights
    );
  }, [
    benchmarkCase,
    benchmarkScenarioResult,
    benchmarkIncomeCapResult,
    benchmarkTownship,
    benchmarkSyncedUpside,
    scoringWeights,
  ]);

  // Handlers
  const handleUpdateActiveCase = useCallback(
    (patch: Partial<PropertyCase>) => {
      if (!activeCase) return;
      setCases((prev) =>
        prev.map((c) => (c.id === activeCase.id ? { ...c, ...patch } : c))
      );
    },
    [activeCase]
  );

  const handleSelectAddressOrPoint = useCallback(
    (lat: number, lng: number, label: string, town: TownshipRecord) => {
      const created = createBlankPropertyCase(town, {
        name: label || `${town.town}選點分析`,
        address: label || town.fullName,
        lat,
        lng,
      });
      setCases((prev) => [created, ...prev]);
      setActiveCaseId(created.id);
      setToast({
        message: `已建立「${created.name}」（${town.fullName}）並自動帶入實登均價 ${town.saleUnitPriceMedian.toFixed(1)} 萬/坪`,
        actionTab: 'overview',
        actionLabel: '檢視六維評分總覽',
      });
    },
    []
  );

  const handleCreateCase = useCallback(
    (form: NewPropertyFormInput) => {
      const matchedTown: TownshipRecord =
        findTownshipByName(townships, form.county, form.township, form.townId) ?? {
          townId: form.townId ?? 'CUSTOM',
          county: form.county,
          town: form.township,
          fullName: `${form.county}${form.township}`,
          metro: 'central',
          lat: 24.0817,
          lng: 120.5382,
          population: 100000,
          areaKm2: 50,
          density: 2000,
          youthShare: 0.25,
          medianIncomeWan: 80,
          avgWageWan: 4.0,
          totalEmployment: 40000,
          sectors: {
            C: 10000, D: 200, E: 200, F: 2000, G: 6000, H: 1500, I: 3000,
            J: 800, K: 1000, L: 500, M: 1200, N: 1200, P: 1500, Q: 2000,
            R: 500, S: 1500,
          },
          censusExact: false,
          saleUnitPriceMedian: form.askingPriceWan / Math.max(1, form.totalPing),
          saleUnitPriceQ1: (form.askingPriceWan / Math.max(1, form.totalPing)) * 0.85,
          saleUnitPriceQ3: (form.askingPriceWan / Math.max(1, form.totalPing)) * 1.15,
          saleSampleCount: 0,
          rentMonthlyMedian: form.targetRentPerRoomMonthly * 1.4,
          rentStudioMedian: form.targetRentPerRoomMonthly,
          rentWholeMedian: form.targetRentPerRoomMonthly * 2.1,
          rentPerPingMedian: 650,
          rentSampleCount: 0,
          grossYield: 0.03,
          capRate: 0.025,
        };

      const created = createBlankPropertyCase(matchedTown, {
        name: form.name,
        address: form.address,
        lat: form.lat ?? matchedTown.lat,
        lng: form.lng ?? matchedTown.lng,
        buildingType: form.buildingType,
        askingPriceWan: form.askingPriceWan,
        totalPing: form.totalPing,
        landPing: form.landPing,
        ageYears: form.ageYears,
        floor: form.floor,
        totalFloors: form.totalFloors,
        targetRooms: form.targetRooms,
        targetRentPerRoomMonthly: form.targetRentPerRoomMonthly,
      });

      setCases((prev) => [created, ...prev]);
      setActiveCaseId(created.id);
      setActiveTab('overview');
      setToast({
        message: `已建立「${created.name}」並自動套用 ${matchedTown.fullName} 實價與租金基準`,
      });
    },
    [townships]
  );

  const handleQuickAnalyzeAddress = useCallback(
    async (
      query: string,
      overrides?: { askingPriceWan?: number; totalPing?: number }
    ): Promise<TaiwanGeocodeResult | null> => {
      const clean = query.trim();
      if (!clean) return null;
      setIsGeocodingAddress(true);
      try {
        const geo = await geocodeTaiwanAddress(
          clean,
          townships,
          dataset?.townsGeoJson ?? null
        );
        if (!geo) {
          setToast({
            message: `無法辨識「${clean}」，請加上縣市或鄉鎮市區名稱（例如：台中市西屯區逢甲路）`,
          });
          return null;
        }

        const created = createBlankPropertyCase(geo.township, {
          name: geo.shortLabel,
          address: geo.normalizedAddress || clean,
          lat: geo.lat,
          lng: geo.lng,
          ...(overrides?.askingPriceWan
            ? { askingPriceWan: overrides.askingPriceWan }
            : {}),
          ...(overrides?.totalPing ? { totalPing: overrides.totalPing } : {}),
        });

        setCases((prev) => [created, ...prev]);
        setActiveCaseId(created.id);
        setLastGeocodeResult(geo);
        setToast({
          message: `已定位至 ${geo.township.fullName}（${geo.precisionLabel}）· 自動帶入實登均價 ${geo.township.saleUnitPriceMedian.toFixed(1)} 萬/坪與套房租金 ${Math.round(geo.township.rentStudioMedian).toLocaleString()} 元/月`,
          actionTab: activeTab === 'site3d' ? 'overview' : 'site3d',
          actionLabel:
            activeTab === 'site3d' ? '檢視六維評分總覽' : '在地圖與 3D 檢視基地',
        });
        return geo;
      } finally {
        setIsGeocodingAddress(false);
      }
    },
    [townships, dataset?.townsGeoJson, activeTab]
  );

  const handleQuickOverrideCaseSpecs = useCallback(
    (patch: {
      askingPriceWan?: number;
      totalPing?: number;
      targetRooms?: number;
    }) => {
      if (!activeCase) return;
      setCases((prev) =>
        prev.map((c) => {
          if (c.id !== activeCase.id) return c;
          const nextAsking = patch.askingPriceWan ?? c.askingPriceWan;
          const nextPing = patch.totalPing ?? c.totalPing;
          const nextRooms = patch.targetRooms ?? c.targetRooms;
          const nextScenarios = c.scenarios.map((sc, idx) => {
            if (idx !== c.activeScenarioIndex) return sc;
            return {
              ...sc,
              purchasePriceWan:
                patch.askingPriceWan !== undefined
                  ? nextAsking
                  : sc.purchasePriceWan,
              rooms: patch.targetRooms !== undefined ? nextRooms : sc.rooms,
              renoReviewFeeWan:
                patch.targetRooms !== undefined
                  ? nextRooms >= 6
                    ? 30
                    : 20
                  : sc.renoReviewFeeWan,
            };
          });
          return {
            ...c,
            askingPriceWan: nextAsking,
            totalPing: nextPing,
            targetRooms: nextRooms,
            scenarios: nextScenarios,
            incomeCap: {
              ...c.incomeCap,
              askingPrice: Math.round(nextAsking * 10000),
              partRooms: nextRooms,
            },
          };
        })
      );
    },
    [activeCase]
  );

  const handleDuplicateCase = useCallback(
    (id: string) => {
      const target = cases.find((c) => c.id === id);
      if (!target) return;
      const newId = `case-${Date.now()}`;
      const cloned: PropertyCase = {
        ...JSON.parse(JSON.stringify(target)),
        id: newId,
        name: `${target.name}（議價複本）`,
        isBenchmark: false,
      };
      setCases((prev) => [cloned, ...prev]);
      setActiveCaseId(newId);
    },
    [cases]
  );

  const handleDeleteCase = useCallback(
    (id: string) => {
      const remaining = cases.filter((c) => c.id !== id);
      setCases(remaining);
      if (activeCaseId === id) {
        setActiveCaseId(remaining[0]?.id ?? null);
      }
    },
    [cases, activeCaseId]
  );

  const handleOpenAddModal = useCallback(() => {
    setOpenAddModalSignal((n) => n + 1);
  }, []);

  const handleApplyWeightPreset = useCallback((presetId: ScoringWeightPresetId) => {
    setWeightPreset(presetId);
    setScoringWeights({ ...SCORING_WEIGHT_PRESETS[presetId].weights });
  }, []);

  const handleChangeWeights = useCallback((next: ScoringWeights) => {
    setWeightPreset('custom');
    setScoringWeights(next);
  }, []);

  const handleSyncSpatialUpside = useCallback(
    (payload: {
      townId?: string;
      townshipName: string;
      floorPricePct: number;
      populationPct: number;
      wagePct?: number;
      scenarioLabel?: string;
    }) => {
      const syncObj: SpatialUpsideSync = {
        townId: payload.townId,
        townshipName: payload.townshipName,
        floorPricePct: payload.floorPricePct,
        populationPct: payload.populationPct,
        wagePct: payload.wagePct,
        sourceLabel: payload.scenarioLabel,
        appliedAt: new Date().toISOString(),
      };
      setBerlinSyncedMap((prev) => {
        const next = { ...prev };
        if (payload.townId) next[payload.townId] = syncObj;
        next[normalizeTaiwanName(payload.townshipName)] = syncObj;
        return next;
      });
      setIncludeSpatialUpside(true);
      setToast({
        message: `已連動「${payload.townshipName}」量化空間均衡模型 (QSM) 結果（樓地板價 ${
          payload.floorPricePct >= 0 ? '+' : ''
        }${payload.floorPricePct.toFixed(2)}%）至財務試算與物件評分`,
        actionTab: 'finance',
        actionLabel: '前往檢視投報變化',
      });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      cases={cases}
      activeCase={activeCase}
      onSelectCase={setActiveCaseId}
      onCreateCase={handleCreateCase}
      onQuickAnalyzeAddress={handleQuickAnalyzeAddress}
      isGeocodingAddress={isGeocodingAddress}
      scoreResult={activeScoreResult}
      townships={townships}
      townsGeoJson={dataset?.townsGeoJson ?? null}
      datasetLoading={datasetLoading}
      datasetUpdatedAt={dataset?.updatedAt?.slice(0, 10) ?? null}
      datasetSources={dataset?.dataSources ?? []}
      datasetProvenance={dataset?.provenance ?? null}
      syncedUpside={activeSyncedUpside}
      openAddModalSignal={openAddModalSignal}
    >
      {datasetError && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>開放資料載入異常：{datasetError}（系統已以預設物件資料持續運作）</span>
          </div>
          <button
            type="button"
            onClick={fetchDataset}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1 font-semibold hover:bg-rose-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" /> 重新載入
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl border border-emerald-500/40 bg-slate-900/95 shadow-2xl shadow-emerald-950/50 backdrop-blur px-4 py-3 flex items-start gap-3 text-xs">
          {toast.actionTab ? (
            <Sparkles className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <p className="text-slate-100 leading-relaxed">{toast.message}</p>
            {toast.actionTab && toast.actionLabel && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab(toast.actionTab!);
                  setToast(null);
                }}
                className="mt-1.5 inline-flex items-center rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-200"
            aria-label="關閉提示"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeTab === 'overview' && (
        <DashboardOverview
          cases={cases}
          activeCase={activeCase}
          benchmarkCase={benchmarkCase}
          scoreResult={activeScoreResult}
          benchmarkScoreResult={benchmarkScoreResult}
          activeScenarioResult={activeScenarioResult}
          benchmarkScenarioResult={benchmarkScenarioResult}
          activeIncomeCapResult={activeIncomeCapResult}
          benchmarkIncomeCapResult={benchmarkIncomeCapResult}
          activeTownship={activeTownship}
          syncedUpside={activeSyncedUpside}
          weights={scoringWeights}
          activeWeightPreset={weightPreset}
          onApplyWeightPreset={handleApplyWeightPreset}
          onChangeWeights={handleChangeWeights}
          onSelectCase={setActiveCaseId}
          onDuplicateCase={handleDuplicateCase}
          onDeleteCase={handleDeleteCase}
          onNavigateTab={setActiveTab}
          onOpenAddModal={handleOpenAddModal}
          onQuickAnalyzeAddress={handleQuickAnalyzeAddress}
          onQuickOverrideCaseSpecs={handleQuickOverrideCaseSpecs}
          isGeocodingAddress={isGeocodingAddress}
          lastGeocodeResult={lastGeocodeResult}
        />
      )}

      {activeTab === 'site3d' && (
        <SiteAnd3DStudio
          activeCase={activeCase}
          onUpdateCase={handleUpdateActiveCase}
          onSelectAddressOrPoint={handleSelectAddressOrPoint}
          townships={townships}
          townsGeoJson={dataset?.townsGeoJson ?? null}
          provenance={dataset?.provenance ?? null}
        />
      )}

      {activeTab === 'finance' && (
        <FinanceWorkbench
          activeCase={activeCase}
          activeTownship={activeTownship}
          syncedUpside={activeSyncedUpside}
          includeSpatialUpside={includeSpatialUpside}
          onToggleSpatialUpside={setIncludeSpatialUpside}
          onUpdateCase={handleUpdateActiveCase}
          onNavigateTab={setActiveTab}
          onOpenAddModal={handleOpenAddModal}
          onQuickAnalyzeAddress={handleQuickAnalyzeAddress}
          isGeocodingAddress={isGeocodingAddress}
        />
      )}

      {activeTab === 'market' && (
        <MarketRegionalHub
          activeCase={activeCase}
          townships={townships}
          nationalBaseline={dataset?.nationalBaseline ?? null}
          hedonicSample={dataset?.hedonicSample ?? []}
          provenance={dataset?.provenance ?? null}
          onUpdateCase={handleUpdateActiveCase}
        />
      )}

      {activeTab === 'berlin' && (
        <BerlinSimulator
          activeCase={activeCase}
          townships={townships}
          travelTimes={dataset?.travelTimes ?? null}
          berlinDemo={dataset?.berlinDemo ?? null}
          townsGeoJson={dataset?.townsGeoJson ?? null}
          syncedUpside={activeSyncedUpside}
          provenance={dataset?.provenance ?? null}
          onSyncSpatialUpside={handleSyncSpatialUpside}
        />
      )}

      {activeTab === 'dynamics' && (
        <DynamicsAndExit
          activeCase={activeCase}
          activeTownship={activeTownship}
          onUpdateCase={handleUpdateActiveCase}
        />
      )}
    </Layout>
  );
}

export default App;
