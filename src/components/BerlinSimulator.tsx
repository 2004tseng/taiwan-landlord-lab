import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type * as GeoJSON from 'geojson';
import L from 'leaflet';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  Globe2,
  Sliders,
  Zap,
  Upload,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ArrowRightCircle,
  Map as MapIcon,
  BarChart3,
  Table2,
  Layers,
  Train,
  Factory,
  Trees,
  Building,
  Sparkles,
  Search,
  X,
  Info,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';
import type {
  BerlinDemoData,
  BerlinParams,
  BerlinPolicyShock,
  BerlinPresetId,
  BerlinRegionInput,
  BerlinShockType,
  DataProvenance,
  GisLayerShockType,
  GisOverlayResult,
  MetroId,
  ParsedGisLayer,
  PropertyCase,
  SpatialUpsideSync,
  TownshipRecord,
  TravelTimesData,
} from '../types';
import {
  BERLIN_PRESETS,
  buildCountyRegion,
  buildCustomSubmatrix,
  buildMetroRegion,
  compareEquilibria,
  invertModel,
  solveModel,
  verifyBaseline,
} from '../engines/berlinModel';
import {
  compileGisOverlayToShock,
  overlayGisWithTownships,
  parseGisFile,
} from '../engines/gisParser';
import { METRO_LABELS } from '../data/presets';

export interface BerlinSimulatorProps {
  activeCase: PropertyCase | null;
  townships: TownshipRecord[];
  travelTimes: TravelTimesData | null;
  berlinDemo?: BerlinDemoData | null;
  townsGeoJson: GeoJSON.FeatureCollection | null;
  syncedUpside?: SpatialUpsideSync | null;
  provenance?: DataProvenance | null;
  onSyncSpatialUpside: (payload: {
    townId?: string;
    townshipName: string;
    floorPricePct: number;
    populationPct: number;
    wagePct?: number;
    scenarioLabel?: string;
  }) => void;
}

type RegionMode = MetroId | 'counties' | 'custom' | 'csv';
type MapMetricKey = 'Q_pct' | 'H_R_pct' | 'H_M_pct' | 'w_pct';

const METRIC_META: Record<
  MapMetricKey,
  { label: string; shortLabel: string; color: string }
> = {
  Q_pct: { label: '樓地板價格 Q%', shortLabel: '樓地板價 Q%', color: '#10b981' },
  H_R_pct: { label: '居住人口 H_R%', shortLabel: '居住人口 H_R%', color: '#06b6d4' },
  H_M_pct: { label: '就業人口 H_M%', shortLabel: '就業人口 H_M%', color: '#f59e0b' },
  w_pct: { label: '工資水準 w%', shortLabel: '工資 w%', color: '#a78bfa' },
};

const PARAM_SPECS: Array<{
  key: Exclude<keyof BerlinParams, 'etaSign'>;
  symbol: string;
  label: string;
  min: number;
  max: number;
  step: number;
  tooltip: string;
}> = [
  {
    key: 'alpha',
    symbol: 'α',
    label: '勞動投入份額',
    min: 0.5,
    max: 0.9,
    step: 0.01,
    tooltip: '企業生產函數中勞動力成本占比（1-α 為商業樓地板份額）。',
  },
  {
    key: 'beta',
    symbol: 'β',
    label: '非住房消費份額',
    min: 0.5,
    max: 0.9,
    step: 0.01,
    tooltip: '家戶所得中用於一般商品的比例（1-β 為住房支出占比）。',
  },
  {
    key: 'epsilon',
    symbol: 'ε',
    label: '區位選擇彈性',
    min: 2.0,
    max: 12.0,
    step: 0.1,
    tooltip: 'Fréchet 偏好離散度；越大代表居民與通勤者對房價、工資與通勤時間越敏感。',
  },
  {
    key: 'kappa',
    symbol: 'κ',
    label: '通勤冰山係數',
    min: 0.002,
    max: 0.04,
    step: 0.001,
    tooltip: '每增加 1 分鐘通勤時間所折損的有效所得比率（d_ij = exp(κ·τ_ij)）。',
  },
  {
    key: 'mu',
    symbol: 'μ',
    label: '營建資本份額',
    min: 0.1,
    max: 0.5,
    step: 0.01,
    tooltip: '樓地板供給函數中非土地資本份額（L_i = φ_i · K_i^(1-μ)）。',
  },
  {
    key: 'lam',
    symbol: 'λ',
    label: '生產力聚集彈性',
    min: 0.0,
    max: 0.15,
    step: 0.005,
    tooltip: '周邊就業密度外溢對企業生產力 A_i 的提升彈性。',
  },
  {
    key: 'delta',
    symbol: 'δ',
    label: '生產力衰減率',
    min: 0.05,
    max: 1.0,
    step: 0.01,
    tooltip: '生產力外溢隨通勤時間指數衰減的速度（越大越局部化）。',
  },
  {
    key: 'eta',
    symbol: 'η',
    label: '居住外部性彈性',
    min: 0.0,
    max: 0.3,
    step: 0.005,
    tooltip: '周邊居住密度對宜居性 B_i 的外部性強度（正負方向由下方切換決定）。',
  },
  {
    key: 'rho',
    symbol: 'ρ',
    label: '居住外溢衰減率',
    min: 0.1,
    max: 1.5,
    step: 0.01,
    tooltip: '居住密度外部性隨通勤時間衰減的速度。',
  },
];

const GIS_SHOCK_OPTIONS: Array<{
  type: GisLayerShockType;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    type: 'commute',
    label: '軌道／交通升級',
    desc: '縮短沿線交集區間通勤時間 τ',
    icon: Train,
  },
  {
    type: 'amenity',
    label: '公共設施升級',
    desc: '提升受影響區域居住基本面 b',
    icon: Trees,
  },
  {
    type: 'productivity',
    label: '產業園區進駐',
    desc: '提升受影響區域企業生產力 a',
    icon: Factory,
  },
  {
    type: 'density',
    label: 'TOD 容積放寬',
    desc: '提升受影響區域開發密度 φ',
    icon: Building,
  },
];

function normalizeTwName(s: string): string {
  return s.trim().replace(/台/g, '臺');
}

function getDivergingColor(pct: number): string {
  if (!Number.isFinite(pct) || Math.abs(pct) < 0.05) return '#334155';
  if (pct > 0) {
    if (pct >= 8) return '#059669';
    if (pct >= 4) return '#10b981';
    if (pct >= 1.5) return '#34d399';
    if (pct >= 0.4) return '#06b6d4';
    return '#38bdf8';
  }
  if (pct <= -8) return '#be123c';
  if (pct <= -4) return '#e11d48';
  if (pct <= -1.5) return '#f43f5e';
  if (pct <= -0.4) return '#fb7185';
  return '#fda4af';
}

function formatSignedPct(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function parseCsvRows(text: string): string[][] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));
}

export const BerlinSimulator: React.FC<BerlinSimulatorProps> = ({
  activeCase,
  townships,
  travelTimes,
  townsGeoJson,
  syncedUpside,
  provenance,
  onSyncSpatialUpside,
}) => {
  // Resolve active case's metro when available, default to 北北基桃生活圈 ('north') when no case exists
  const activeCaseMetro = useMemo<MetroId | null>(() => {
    if (!activeCase || townships.length === 0) return null;
    const match =
      (activeCase.townId
        ? townships.find((t) => t.townId === activeCase.townId)
        : undefined) ??
      townships.find(
        (t) =>
          normalizeTwName(t.county) === normalizeTwName(activeCase.county) &&
          normalizeTwName(t.town) === normalizeTwName(activeCase.township)
      );
    return match?.metro ?? null;
  }, [activeCase, townships]);

  // --- Region & Mode State ---
  const [regionMode, setRegionMode] = useState<RegionMode>(() => activeCaseMetro ?? 'north');
  const lastAutoCaseIdRef = useRef<string | null>(activeCase?.id ?? null);
  useEffect(() => {
    if (activeCase && activeCaseMetro && lastAutoCaseIdRef.current !== activeCase.id) {
      lastAutoCaseIdRef.current = activeCase.id;
      setRegionMode(activeCaseMetro);
    }
  }, [activeCase, activeCaseMetro]);

  const [customTownIds, setCustomTownIds] = useState<string[]>([]);
  const [customSearch, setCustomSearch] = useState<string>('');
  const [customCountyFilter, setCustomCountyFilter] = useState<string>('全部縣市');

  // Advanced Custom CSV region uploader (Chars.csv + TravelTimes.csv)
  const [customCsvRegion, setCustomCsvRegion] = useState<BerlinRegionInput | null>(null);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const [pendingCharsCsv, setPendingCharsCsv] = useState<string | null>(null);
  const [pendingTauCsv, setPendingTauCsv] = useState<string | null>(null);

  // --- Structural Parameters ---
  const [activePreset, setActivePreset] = useState<BerlinPresetId | 'CUSTOM'>('IGC_DEFAULT');
  const [params, setParams] = useState<BerlinParams>({
    ...BERLIN_PRESETS.IGC_DEFAULT.params,
  });
  const deferredParams = useDeferredValue(params);
  const [showAllParams, setShowAllParams] = useState<boolean>(false);

  // --- Policy Shocks (Stackable) ---
  const [shocks, setShocks] = useState<BerlinPolicyShock[]>([]);
  const [builderTab, setBuilderTab] = useState<'manual' | 'gis'>('manual');
  const [manualShockType, setManualShockType] = useState<BerlinShockType>('commute');
  const [manualFromIds, setManualFromIds] = useState<string[]>([]);
  const [manualToIds, setManualToIds] = useState<string[]>([]);
  const [manualZoneIds, setManualZoneIds] = useState<string[]>([]);
  const [manualPct, setManualPct] = useState<number>(25);

  // --- GIS KML/KMZ/SHP/GeoJSON Importer State ---
  const gisFileInputRef = useRef<HTMLInputElement | null>(null);
  const [gisLayer, setGisLayer] = useState<ParsedGisLayer | null>(null);
  const [gisShockType, setGisShockType] = useState<GisLayerShockType>('commute');
  const [gisBufferKm, setGisBufferKm] = useState<number>(2.5);
  const [gisIntensityPct, setGisIntensityPct] = useState<number>(25);
  const [gisError, setGisError] = useState<string | null>(null);
  const [isParsingGis, setIsParsingGis] = useState<boolean>(false);
  const [isGisDragOver, setIsGisDragOver] = useState<boolean>(false);

  // --- Results Visualization State ---
  const [mapMetric, setMapMetric] = useState<MapMetricKey>('Q_pct');
  const [resultView, setResultView] = useState<'map' | 'chart' | 'table' | 'fundamentals'>('map');
  const [syncTargetZoneId, setSyncTargetZoneId] = useState<string>('');
  const [syncJustApplied, setSyncJustApplied] = useState<boolean>(false);

  // --- Leaflet Choropleth Map Refs ---
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const choroplethLayerRef = useRef<L.GeoJSON | null>(null);
  const gisOverlayLayerRef = useRef<L.GeoJSON | null>(null);
  const activeMarkerRef = useRef<L.LayerGroup | null>(null);

  // Initialize default custom townships once townships load
  useEffect(() => {
    if (customTownIds.length === 0 && townships.length > 0) {
      const targetMetro: MetroId = activeCaseMetro ?? 'north';
      const defaults = townships
        .filter((t) => t.metro === targetMetro)
        .sort((a, b) => b.population - a.population)
        .slice(0, 12)
        .map((t) => t.townId);
      if (defaults.length >= 5) {
        setCustomTownIds(defaults);
      }
    }
  }, [townships, customTownIds.length, activeCaseMetro]);

  // Unique counties for custom selector filter
  const countyList = useMemo(() => {
    const set = new Set<string>();
    townships.forEach((t) => set.add(t.county));
    return ['全部縣市', ...Array.from(set)];
  }, [townships]);

  // Filtered townships for custom 368 multi-selector
  const filteredTownships = useMemo(() => {
    const q = normalizeTwName(customSearch.toLowerCase());
    return townships.filter((t) => {
      if (customCountyFilter !== '全部縣市' && t.county !== customCountyFilter) {
        return false;
      }
      if (!q) return true;
      return normalizeTwName(t.fullName.toLowerCase()).includes(q);
    });
  }, [townships, customSearch, customCountyFilter]);

  // ============================================================================
  // Build Active BerlinRegionInput from Region Mode
  // ============================================================================
  const activeRegion = useMemo<BerlinRegionInput | null>(() => {
    if (regionMode === 'csv') {
      return customCsvRegion;
    }

    if (townships.length === 0) return null;

    if (regionMode === 'counties') {
      return buildCountyRegion(townships, travelTimes);
    }

    if (regionMode === 'custom') {
      const selected = townships.filter((t) => customTownIds.includes(t.townId));
      if (selected.length < 2) return null;
      return buildCustomSubmatrix(selected, travelTimes);
    }

    return buildMetroRegion(townships, travelTimes, regionMode);
  }, [regionMode, townships, travelTimes, customCsvRegion, customTownIds]);

  // Clear incompatible shocks when region mode changes (different zone indices)
  const prevRegionKeyRef = useRef<string>('');
  const pendingShockRef = useRef<BerlinPolicyShock | null>(null);
  useEffect(() => {
    const key = activeRegion ? `${regionMode}:${activeRegion.zoneIds.join(',')}` : regionMode;
    if (prevRegionKeyRef.current && prevRegionKeyRef.current !== key) {
      if (pendingShockRef.current) {
        setShocks([pendingShockRef.current]);
        pendingShockRef.current = null;
      } else {
        setShocks([]);
      }
      setManualFromIds([]);
      setManualToIds([]);
      setManualZoneIds([]);
    }
    prevRegionKeyRef.current = key;
  }, [regionMode, activeRegion]);

  // Preload default "中捷綠線延伸彰化" shock on initial Central load? Better: keep baseline clean
  // and provide 1-click preset button so users can immediately inspect baseline error AND click to shock!

  // ============================================================================
  // Compute GIS Spatial Overlay whenever gisLayer / buffer / intensity changes
  // ============================================================================
  const gisOverlay = useMemo<GisOverlayResult | null>(() => {
    if (!gisLayer || townships.length === 0) return null;
    try {
      return overlayGisWithTownships(
        gisLayer,
        townships,
        townsGeoJson,
        gisBufferKm,
        gisIntensityPct
      );
    } catch {
      return null;
    }
  }, [gisLayer, townships, townsGeoJson, gisBufferKm, gisIntensityPct]);

  // ============================================================================
  // Run QSM Inversion + Baseline Verification + Counterfactual Equilibrium
  // ============================================================================
  const simulation = useMemo(() => {
    if (!activeRegion || activeRegion.zoneIds.length < 2) return null;

    const base = invertModel(activeRegion, deferredParams);
    const baselineEq = solveModel(base, [], deferredParams);
    const baselineCheck = verifyBaseline(base, baselineEq);

    const hasActiveShock = shocks.length > 0;

    const scenarioEq = hasActiveShock
      ? solveModel(base, shocks, deferredParams)
      : baselineEq;

    const comparison = compareEquilibria(base, baselineEq, scenarioEq);

    return {
      base,
      baselineEq,
      baselineCheck,
      scenarioEq,
      comparison,
      hasActiveShock,
    };
  }, [activeRegion, deferredParams, shocks]);

  // Auto-select default sync target zone (activeCase's township if in region, else top zone)
  useEffect(() => {
    if (!simulation) return;
    const zones = simulation.comparison.zones;
    if (zones.length === 0) return;

    const stillExists = zones.some((z) => z.zoneId === syncTargetZoneId);
    if (stillExists) return;

    if (activeCase) {
      const caseFull = normalizeTwName(`${activeCase.county}${activeCase.township}`);
      const matchByCase = zones.find(
        (z) =>
          (activeCase.townId && z.zoneId === activeCase.townId) ||
          normalizeTwName(z.zoneName) === caseFull ||
          normalizeTwName(z.zoneName) === normalizeTwName(activeCase.county)
      );
      if (matchByCase) {
        setSyncTargetZoneId(matchByCase.zoneId);
        return;
      }
    }

    setSyncTargetZoneId(zones[0].zoneId);
  }, [simulation, activeCase, syncTargetZoneId]);

  const selectedSyncZone = useMemo(() => {
    if (!simulation) return null;
    return (
      simulation.comparison.zones.find((z) => z.zoneId === syncTargetZoneId) ??
      simulation.comparison.zones[0] ??
      null
    );
  }, [simulation, syncTargetZoneId]);

  // ============================================================================
  // Handlers: Presets, Shocks, GIS Importer, Demo CSV, Sync
  // ============================================================================
  const applyPreset = (id: BerlinPresetId) => {
    setActivePreset(id);
    setParams({ ...BERLIN_PRESETS[id].params });
  };

  const updateParam = <K extends keyof BerlinParams>(key: K, val: BerlinParams[K]) => {
    setActivePreset('CUSTOM');
    setParams((prev) => ({ ...prev, [key]: val }));
  };

  // 1-Click Preset: 中捷綠線延伸彰化（彰化市 ↔ 臺中市區 -25%）
  const handleApplyTaichungMrtPreset = useCallback(() => {
    const buildShockForRegion = (reg: BerlinRegionInput): BerlinPolicyShock | null => {
      const changhuaIndices: number[] = [];
      const taichungCoreIndices: number[] = [];
      const coreNames = ['西屯區', '南屯區', '北屯區', '西區', '北區', '南區', '中區', '烏日區'];

      reg.zoneNames.forEach((name, idx) => {
        if (name.includes('彰化市') || name.includes('彰化縣')) {
          changhuaIndices.push(idx);
        }
        if (name.includes('臺中市') || name.includes('台中市')) {
          if (coreNames.some((c) => name.includes(c)) || name === '臺中市' || name === '台中市') {
            taichungCoreIndices.push(idx);
          }
        }
      });

      if (changhuaIndices.length === 0 || taichungCoreIndices.length === 0) {
        return null;
      }

      return {
        id: `mrt-changhua-${Date.now()}`,
        label: '中捷綠線延伸彰化：彰化市 ↔ 臺中市核心區通勤時間 -25%',
        type: 'commute',
        fromIndices: changhuaIndices,
        toIndices: taichungCoreIndices,
        pctChange: 0.25,
        source: 'manual',
      };
    };

    if (regionMode !== 'central') {
      const centralReg = buildMetroRegion(townships, travelTimes, 'central');
      const shock = buildShockForRegion(centralReg);
      if (shock) pendingShockRef.current = shock;
      setRegionMode('central');
    } else if (activeRegion) {
      const shock = buildShockForRegion(activeRegion);
      if (shock) {
        setShocks((prev) => [...prev.filter((s) => !s.id.startsWith('mrt-changhua-')), shock]);
      }
    }
  }, [regionMode, activeRegion, townships, travelTimes]);

  // Add manual stacked shock
  const handleAddManualShock = () => {
    if (!activeRegion) return;
    const idToIdx = new Map(activeRegion.zoneIds.map((id, i) => [id, i]));

    if (manualShockType === 'commute') {
      const fromIdx = manualFromIds
        .map((id) => idToIdx.get(id))
        .filter((v): v is number => v !== undefined);
      const toIdx = manualToIds
        .map((id) => idToIdx.get(id))
        .filter((v): v is number => v !== undefined);
      if (fromIdx.length === 0 || toIdx.length === 0) return;

      const fromLabel =
        fromIdx.length <= 2
          ? fromIdx.map((i) => activeRegion.zoneNames[i]).join('、')
          : `${activeRegion.zoneNames[fromIdx[0]]} 等 ${fromIdx.length} 區`;
      const toLabel =
        toIdx.length <= 2
          ? toIdx.map((i) => activeRegion.zoneNames[i]).join('、')
          : `${activeRegion.zoneNames[toIdx[0]]} 等 ${toIdx.length} 區`;

      const shock: BerlinPolicyShock = {
        id: `manual-${Date.now()}`,
        label: `交通改善：${fromLabel} ↔ ${toLabel}（-${Math.abs(manualPct)}%）`,
        type: 'commute',
        fromIndices: fromIdx,
        toIndices: toIdx,
        pctChange: Math.abs(manualPct) / 100,
        source: 'manual',
      };
      setShocks((prev) => [...prev, shock]);
      return;
    }

    const zIdx = manualZoneIds
      .map((id) => idToIdx.get(id))
      .filter((v): v is number => v !== undefined);
    if (zIdx.length === 0) return;

    const typeName =
      manualShockType === 'productivity'
        ? '生產力基本面 a'
        : manualShockType === 'amenity'
        ? '居住宜居性 b'
        : '容積開發密度 φ';
    const zoneLabel =
      zIdx.length <= 2
        ? zIdx.map((i) => activeRegion.zoneNames[i]).join('、')
        : `${activeRegion.zoneNames[zIdx[0]]} 等 ${zIdx.length} 區`;
    const signStr = manualPct >= 0 ? `+${manualPct}%` : `${manualPct}%`;

    const shock: BerlinPolicyShock = {
      id: `manual-${Date.now()}`,
      label: `${typeName}：${zoneLabel}（${signStr}）`,
      type: manualShockType,
      zoneIndices: zIdx,
      pctChange: manualPct / 100,
      source: 'manual',
    };
    setShocks((prev) => [...prev, shock]);
  };

  // GIS File Upload Handler
  const handleGisFile = async (file: File) => {
    setIsParsingGis(true);
    setGisError(null);
    try {
      const parsed = await parseGisFile(file);
      setGisLayer(parsed);
      setBuilderTab('gis');
    } catch (err) {
      setGisError(
        err instanceof Error ? err.message : '無法解析 GIS 圖資檔案，請確認格式為 KML/KMZ/SHP(.zip)/GeoJSON。'
      );
    } finally {
      setIsParsingGis(false);
    }
  };

  // Compile GIS Overlay into a stacked BerlinPolicyShock
  const handleCompileGisShock = () => {
    if (!gisLayer || !gisOverlay || !activeRegion) return;
    const shock = compileGisOverlayToShock(
      gisLayer.fileName,
      gisShockType,
      gisOverlay,
      activeRegion.zoneIds,
      gisIntensityPct
    );
    if (!shock) {
      setGisError(
        '目前模擬生活圈內未包含此圖資交集的行政區！請切換至對應生活圈，或點選下方「以受影響區建立自訂範圍」。'
      );
      return;
    }
    setGisError(null);
    setShocks((prev) => [...prev, shock]);
  };

  // Switch to Custom Region populated with GIS-matched townships + neighbors
  const handleSwitchRegionToGisMatched = () => {
    if (!gisOverlay || gisOverlay.matchedTownships.length === 0) return;
    const matchedIds = gisOverlay.matchedTownships.map((m) => m.townId);
    const matchedSet = new Set(matchedIds);
    // Ensure at least 6 zones so equilibrium has realistic spatial context
    const primaryMetro = townships.find((t) => matchedSet.has(t.townId))?.metro ?? 'central';
    const extras = townships
      .filter((t) => t.metro === primaryMetro && !matchedSet.has(t.townId))
      .sort((a, b) => b.population - a.population)
      .slice(0, Math.max(0, 10 - matchedIds.length))
      .map((t) => t.townId);

    const combined = Array.from(new Set([...matchedIds, ...extras])).slice(0, 40);
    setCustomTownIds(combined);
    setRegionMode('custom');
    setGisError(null);
  };

  // Custom CSV Mode: Parse uploaded Chars.csv & TravelTimes.csv
  const tryBuildCustomFromCsv = useCallback((charsText: string | null, tauText: string | null) => {
    if (!charsText || !tauText) return;
    try {
      const charRows = parseCsvRows(charsText);
      const tauRows = parseCsvRows(tauText);
      if (charRows.length < 3 || tauRows.length < 3) {
        setCsvStatus('CSV 列數不足，請確認包含標頭列與至少 2 個分區。');
        return;
      }

      const header = charRows[0].map((h) => h.toLowerCase());
      const findCol = (candidates: string[], fallbackIdx: number) => {
        const idx = header.findIndex((h) => candidates.some((c) => h.includes(c)));
        return idx >= 0 ? idx : fallbackIdx;
      };

      const colId = findCol(['zone', 'id', 'name'], 0);
      const colHR = findCol(['h_r', 'res', 'pop'], 1);
      const colHM = findCol(['h_m', 'emp', 'work'], 2);
      const colK = findCol(['k', 'area', 'land'], 3);
      const colQ = findCol(['q', 'price', 'rent'], 4);

      const dataRows = charRows.slice(1);
      const n = dataRows.length;
      const zoneIds: string[] = [];
      const zoneNames: string[] = [];
      const H_R: number[] = [];
      const H_M: number[] = [];
      const K: number[] = [];
      const Q: number[] = [];

      for (let i = 0; i < n; i++) {
        const r = dataRows[i];
        const zid = r[colId] || String(i + 1);
        zoneIds.push(zid);
        zoneNames.push(`分區 ${zid}`);
        H_R.push(Number(r[colHR]) || 1);
        H_M.push(Number(r[colHM]) || 1);
        K.push(Number(r[colK]) || 1);
        Q.push(Number(r[colQ]) || 1);
      }

      // Parse TravelTimes.csv (supports either N x N matrix or Origin,Dest,Time long format)
      const tau: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(20));
      const tauBody = tauRows.slice(1);
      if (tauBody.length === n && tauBody[0].length >= n) {
        const offset = tauBody[0].length === n + 1 ? 1 : 0;
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            tau[i][j] = Number(tauBody[i][j + offset]) || 20;
          }
        }
      } else {
        const idxMap = new Map(zoneIds.map((id, i) => [id, i]));
        for (const r of tauBody) {
          const i = idxMap.get(r[0]);
          const j = idxMap.get(r[1]);
          const v = Number(r[2]);
          if (i !== undefined && j !== undefined && Number.isFinite(v)) {
            tau[i][j] = v;
          }
        }
      }

      setCustomCsvRegion({ zoneIds, zoneNames, H_R, H_M, K, Q, tau });
      setCsvStatus(`已載入自訂分區資料（${n} 個分區），空間均衡反推驗證已完成！`);
    } catch {
      setCsvStatus('CSV 解析失敗，請確認 Chars.csv（Zone, H_R, H_M, K, Q）與 TravelTimes.csv 格式正確。');
    }
  }, []);

  // Sync Target Zone Spatial Upside to Finance Workbench
  const handleSyncToFinance = (zone?: {
    zoneId: string;
    zoneName: string;
    Q_pct: number;
    H_R_pct: number;
    w_pct: number;
  }) => {
    if (!activeCase) return;
    const target = zone ?? selectedSyncZone;
    if (!target) return;
    const scenarioLabel =
      shocks.length > 0
        ? shocks.map((s) => s.label).join(' ＋ ')
        : '量化空間均衡模型 (QSM) 基準';

    onSyncSpatialUpside({
      townId: target.zoneId,
      townshipName: target.zoneName,
      floorPricePct: Number(target.Q_pct.toFixed(2)),
      populationPct: Number(target.H_R_pct.toFixed(2)),
      wagePct: Number(target.w_pct.toFixed(2)),
      scenarioLabel,
    });
    setSyncJustApplied(true);
    window.setTimeout(() => setSyncJustApplied(false), 3000);
  };

  // ============================================================================
  // Leaflet Choropleth Map Lifecycle & StrictMode Cleanup
  // ============================================================================
  const showGeoMap = resultView === 'map' && regionMode !== 'csv';

  useEffect(() => {
    if (!showGeoMap) return;
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [activeCase?.lat ?? 25.033, activeCase?.lng ?? 121.565],
      zoom: 10,
      zoomControl: true,
      preferCanvas: true,
    });
    mapRef.current = map;

    const baseTile = L.tileLayer(
      'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
      {
        attribution: '&copy; 內政部國土測繪中心 NLSC',
        maxZoom: 18,
      }
    ).addTo(map);
    const baseContainer = baseTile.getContainer();
    if (baseContainer) {
      baseContainer.style.filter =
        'invert(1) hue-rotate(180deg) brightness(0.82) contrast(1.05) saturate(0.55)';
    }

    activeMarkerRef.current = L.layerGroup().addTo(map);

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      map.off();
      map.remove();
      mapRef.current = null;
      choroplethLayerRef.current = null;
      gisOverlayLayerRef.current = null;
      activeMarkerRef.current = null;
    };
    // Re-init only when map visibility mounts/unmounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showGeoMap]);

  // Render Choropleth Polygons + Active Case Marker + Uploaded GIS Layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !showGeoMap || !simulation) return;

    // 1. Remove previous choropleth
    if (choroplethLayerRef.current) {
      map.removeLayer(choroplethLayerRef.current);
      choroplethLayerRef.current = null;
    }

    const byId = new Map(simulation.comparison.zones.map((z) => [z.zoneId, z]));
    const byNormName = new Map(
      simulation.comparison.zones.map((z) => [normalizeTwName(z.zoneName), z])
    );

    if (townsGeoJson && townsGeoJson.features.length > 0) {
      const matchedFeatures: GeoJSON.Feature[] = [];

      for (const feat of townsGeoJson.features) {
        const props = (feat.properties ?? {}) as Record<string, unknown>;
        const townId = String(props.TOWNID ?? props.townId ?? '');
        const county = String(props.COUNTYNAME ?? props.county ?? '');
        const town = String(props.TOWNNAME ?? props.town ?? '');
        const fullNorm = normalizeTwName(`${county}${town}`);
        const countyNorm = normalizeTwName(county);

        const zone =
          byId.get(townId) ??
          byNormName.get(fullNorm) ??
          (regionMode === 'counties' ? byNormName.get(countyNorm) : undefined);

        if (zone) {
          matchedFeatures.push({
            ...feat,
            properties: {
              ...props,
              __berlinZone: zone,
            },
          });
        }
      }

      if (matchedFeatures.length > 0) {
        const fc: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: matchedFeatures,
        };

        const layer = L.geoJSON(fc, {
          style: (feature) => {
            const z = (feature?.properties as { __berlinZone?: typeof simulation.comparison.zones[number] })
              ?.__berlinZone;
            const val = z ? z[mapMetric] : 0;
            const isTarget = z?.zoneId === syncTargetZoneId;
            return {
              fillColor: getDivergingColor(val),
              fillOpacity: simulation.hasActiveShock ? 0.72 : 0.35,
              color: isTarget ? '#fbbf24' : '#0f172a',
              weight: isTarget ? 2.8 : 1,
            };
          },
          onEachFeature: (feature, featureLayer) => {
            const z = (feature.properties as { __berlinZone?: typeof simulation.comparison.zones[number] })
              ?.__berlinZone;
            if (!z) return;
            featureLayer.bindTooltip(
              `<div style="font-size:12px;line-height:1.5;">
                <div style="font-weight:700;margin-bottom:2px;">${z.zoneName}</div>
                <div>樓地板價格 Q：<b>${formatSignedPct(z.Q_pct)}</b></div>
                <div>居住人口 H_R：<b>${formatSignedPct(z.H_R_pct)}</b></div>
                <div>就業人口 H_M：<b>${formatSignedPct(z.H_M_pct)}</b></div>
                <div>工資水準 w：<b>${formatSignedPct(z.w_pct)}</b></div>
              </div>`,
              { sticky: true }
            );
            featureLayer.on('click', () => {
              setSyncTargetZoneId(z.zoneId);
            });
          },
        }).addTo(map);

        choroplethLayerRef.current = layer;
        const bounds = layer.getBounds();
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [24, 24], maxZoom: 12 });
        }
      }
    }

    // 2. Render active property beacon (only when a case is active)
    if (activeMarkerRef.current) {
      activeMarkerRef.current.clearLayers();
      if (activeCase) {
        const beacon = L.divIcon({
          className: 'berlin-case-beacon',
          html: `<div style="width:14px;height:14px;border-radius:9999px;background:#fbbf24;border:2.5px solid #ffffff;box-shadow:0 0 12px rgba(251,191,36,0.95);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        L.marker([activeCase.lat, activeCase.lng], { icon: beacon })
          .bindTooltip(`目前分析物件：${activeCase.name}`, { direction: 'top' })
          .addTo(activeMarkerRef.current);
      }
    }

    // 3. Render uploaded KML/KMZ/SHP/GeoJSON overlay layer in bright neon yellow/cyan
    if (gisOverlayLayerRef.current) {
      map.removeLayer(gisOverlayLayerRef.current);
      gisOverlayLayerRef.current = null;
    }
    if (gisLayer && gisLayer.geojson.features.length > 0) {
      const overlay = L.geoJSON(gisLayer.geojson, {
        style: {
          color: '#facc15',
          weight: 3.5,
          opacity: 0.95,
          fillColor: '#facc15',
          fillOpacity: 0.25,
          dashArray: '6 4',
        },
        pointToLayer: (_feat, latlng) =>
          L.circleMarker(latlng, {
            radius: 7,
            color: '#0f172a',
            weight: 1.5,
            fillColor: '#facc15',
            fillOpacity: 0.95,
          }),
      }).addTo(map);
      overlay.bringToFront();
      gisOverlayLayerRef.current = overlay;
    }
  }, [
    showGeoMap,
    simulation,
    townsGeoJson,
    mapMetric,
    regionMode,
    syncTargetZoneId,
    activeCase,
    gisLayer,
  ]);

  // Prepare Recharts grouped bar data (sorted by absolute Q_pct change when shocked, top 16 zones)
  const chartData = useMemo(() => {
    if (!simulation) return [];
    const list = simulation.comparison.zones.slice();
    if (simulation.hasActiveShock && list.length > 14) {
      list.sort((a, b) => Math.abs(b.Q_pct) - Math.abs(a.Q_pct));
    }
    return list.slice(0, 16).map((z) => ({
      name: z.zoneName.replace(/^.{2}[縣市]/, '') || z.zoneName,
      fullName: z.zoneName,
      Q_pct: Number(z.Q_pct.toFixed(2)),
      H_R_pct: Number(z.H_R_pct.toFixed(2)),
      H_M_pct: Number(z.H_M_pct.toFixed(2)),
      w_pct: Number(z.w_pct.toFixed(2)),
    }));
  }, [simulation]);

  const toggleIdInArray = (id: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4">
      {/* ====================================================================
          HEADER + REGION / MODE SELECTOR
         ==================================================================== */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <Globe2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                全臺灣量化空間均衡模型模擬器（QSM · ARSW 2015 ＋ KML／SHP 重大建設匯入）
              </h2>
              <p className="text-xs text-slate-400">
                ARSW (2015) · IGC Cities Spatial Model：反推空間基本面（A, a, B, b, φ, θ, w）→ 疊加重大建設衝擊 → 求解新均衡並連動至財務試算
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                註：模型基於 Ahlfeldt, Redding, Sturm &amp; Wolf (2015, Econometrica) 量化空間均衡理論（Quantitative Spatial Model, QSM），該文以柏林圍牆作為自然實驗驗證城市聚集與通勤外溢效應。
              </p>
            </div>
          </div>

          {/* Baseline Inversion Verification Badge */}
          {simulation && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                simulation.baselineCheck.passed
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  基準反推驗證：{simulation.baselineCheck.passed ? '通過' : '注意'}
                </div>
                <div className="text-[10px] font-mono opacity-85">
                  Max Rel Err: {simulation.baselineCheck.maxRelError.toExponential(2)} ·{' '}
                  {simulation.base.iterations} iter · {activeRegion?.zoneIds.length ?? 0} 區
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Region / Mode Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'north', label: METRO_LABELS.north.name },
              { id: 'hsinchu', label: METRO_LABELS.hsinchu.name },
              { id: 'central', label: METRO_LABELS.central.name },
              { id: 'south_central', label: METRO_LABELS.south_central.name },
              { id: 'south', label: METRO_LABELS.south.name },
              { id: 'east_island', label: METRO_LABELS.east_island.name },
              { id: 'counties', label: '全臺 22 縣市宏觀' },
              { id: 'custom', label: '自選 368 鄉鎮 (5–40 區)' },
              { id: 'csv', label: '自訂分區資料 (CSV)' },
            ] as Array<{ id: RegionMode; label: string }>
          ).map((item) => {
            const active = regionMode === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setRegionMode(item.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200 shadow-sm'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Custom 368-Township Multi-Selector Drawer */}
        {regionMode === 'custom' && (
          <div className="rounded-lg border border-cyan-500/30 bg-slate-950/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-cyan-300">
                自訂全臺 368 鄉鎮市區空間均衡範圍（建議 5–40 區，目前已選{' '}
                <span className="font-mono text-emerald-300">{customTownIds.length}</span> 區）
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={customCountyFilter}
                  onChange={(e) => setCustomCountyFilter(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
                >
                  {countyList.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2 top-1.5" />
                  <input
                    type="text"
                    value={customSearch}
                    onChange={(e) => setCustomSearch(e.target.value)}
                    placeholder="搜尋鄉鎮市區…"
                    className="rounded-md border border-slate-700 bg-slate-900 pl-7 pr-2 py-1 text-xs text-slate-200 w-40 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                {activeCase && (
                  <button
                    onClick={() => {
                      const sameCounty = townships
                        .filter((t) => t.county === activeCase.county)
                        .slice(0, 26)
                        .map((t) => t.townId);
                      if (sameCounty.length >= 2) setCustomTownIds(sameCounty);
                    }}
                    className="rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-slate-200"
                  >
                    快選 {activeCase.county} 全縣市
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
              {filteredTownships.slice(0, 90).map((t) => {
                const picked = customTownIds.includes(t.townId);
                return (
                  <button
                    key={t.townId}
                    onClick={() => {
                      if (picked) {
                        if (customTownIds.length <= 2) return;
                        setCustomTownIds((prev) => prev.filter((id) => id !== t.townId));
                      } else if (customTownIds.length < 40) {
                        setCustomTownIds((prev) => [...prev, t.townId]);
                      }
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                      picked
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 font-medium'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.fullName}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Advanced Custom CSV Upload Mode (Chars.csv & TravelTimes.csv) */}
        {regionMode === 'csv' && (
          <div className="rounded-lg border border-cyan-500/30 bg-slate-950/80 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                自訂分區資料匯入（進階研究模式）
              </div>
              <p className="text-[11px] text-slate-400">
                上傳自訂 <code className="text-amber-200">Chars.csv</code>（欄位：Zone, H_R, H_M, K, Q）與{' '}
                <code className="text-amber-200">TravelTimes.csv</code>（N×N 或 Origin, Dest, Time 矩陣），即可於瀏覽器即時求解自訂城市空間均衡。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300">
                上傳 Chars.csv
                <input
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const txt = await f.text();
                    setPendingCharsCsv(txt);
                    setCsvStatus(`已讀取 ${f.name}${pendingTauCsv ? '' : '，請再上傳 TravelTimes.csv'}`);
                    tryBuildCustomFromCsv(txt, pendingTauCsv);
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300">
                上傳 TravelTimes.csv
                <input
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const txt = await f.text();
                    setPendingTauCsv(txt);
                    setCsvStatus(`已讀取 ${f.name}${pendingCharsCsv ? '' : '，請再上傳 Chars.csv'}`);
                    tryBuildCustomFromCsv(pendingCharsCsv, txt);
                    e.target.value = '';
                  }}
                />
              </label>
              {customCsvRegion && (
                <button
                  onClick={() => {
                    setCustomCsvRegion(null);
                    setPendingCharsCsv(null);
                    setPendingTauCsv(null);
                    setCsvStatus(null);
                  }}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] text-slate-300"
                >
                  清除重傳
                </button>
              )}
            </div>
            {csvStatus && (
              <div className="w-full text-[11px] text-cyan-300">{csvStatus}</div>
            )}
          </div>
        )}
      </div>

      {/* ====================================================================
          DIVERGENCE / +ETA STATUS BANNER
         ==================================================================== */}
      {(params.etaSign === 1 || simulation?.comparison.warning) && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            simulation?.comparison.diverged || !simulation?.comparison.converged
              ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {simulation?.comparison.diverged || !simulation?.comparison.converged ? (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                {simulation?.comparison.diverged || !simulation?.comparison.converged
                  ? '數值求解發散／多重均衡警示（ARSW 2015 p.2145）'
                  : `溫和正向居住聚集模式（+η = ${params.eta.toFixed(3)}，已穩定收斂）`}
              </div>
              <p className="opacity-90 leading-relaxed">
                {simulation?.comparison.warning ??
                  '目前呈現「階段一：初期人口聚集」樣態（正向生活機能聚集大於擁擠成本）；可與預設 -η 擁擠力（「階段二：飽和後商業擠出與郊區化」）對照觀察都市先聚後散生命週期。'}
              </p>
            </div>
          </div>
          {(simulation?.comparison.diverged || !simulation?.comparison.converged) &&
            params.etaSign === 1 && (
              <button
                type="button"
                onClick={() => {
                  setParams((prev) => ({ ...prev, etaSign: 1, eta: 0.03 }));
                  setActivePreset('CUSTOM');
                }}
                className="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30 transition"
              >
                改用溫和聚集 (+η=0.03)
              </button>
            )}
        </div>
      )}

      {/* ====================================================================
          MAIN 2-COLUMN WORKBENCH: LEFT CONTROLS (5) | RIGHT RESULTS (7)
         ==================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT COLUMN: ARSW PARAMETERS + POLICY SHOCK BUILDER + GIS IMPORTER */}
        <div className="xl:col-span-5 space-y-4">
          {/* Card 1: ARSW Structural Parameters */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Sliders className="h-4 w-4 text-cyan-400" />
                ARSW 結構參數設定（9 項參數）
              </h3>
              <button
                onClick={() => setShowAllParams((v) => !v)}
                className="text-[11px] text-cyan-400 hover:text-cyan-300"
              >
                {showAllParams ? '精簡顯示' : '展開全部 9 項'}
              </button>
            </div>

            {/* 1-Click Parameter Presets */}
            <div className="grid grid-cols-3 gap-1.5">
              {(['IGC_DEFAULT', 'ARSW_V1', 'ARSW_V3'] as BerlinPresetId[]).map((pid) => (
                <button
                  key={pid}
                  onClick={() => applyPreset(pid)}
                  title={BERLIN_PRESETS[pid].description}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    activePreset === pid
                      ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {pid === 'IGC_DEFAULT'
                    ? 'IGC.CSM 標準預設'
                    : pid === 'ARSW_V1'
                    ? 'ARSW Table V(1)'
                    : 'ARSW Table V(3)'}
                </button>
              ))}
            </div>

            {/* Residential Externality Sign Toggle (-η vs mild +η vs ARSW +η) */}
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>居住外部性模式（B = b · Ω^(±η)）</span>
                <span className="font-mono text-cyan-300">
                  目前：{params.etaSign === -1 ? `-η=${params.eta.toFixed(3)} 擁擠外移` : `+η=${params.eta.toFixed(3)} 正向聚集`}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => {
                    setParams((prev) => ({ ...prev, etaSign: -1, eta: 0.1548 }));
                    setActivePreset('CUSTOM');
                  }}
                  title="IGC.CSM 標準擁擠力：模擬飽和成熟後之商業擠出與居住郊區化（唯一穩定解）"
                  className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                    params.etaSign === -1
                      ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  -η 擁擠外移（預設）
                </button>
                <button
                  onClick={() => {
                    setParams((prev) => ({ ...prev, etaSign: 1, eta: 0.03 }));
                    setActivePreset('CUSTOM');
                  }}
                  title="溫和正向聚集（+η=0.03，滿足 ε·η < 1 穩定條件）：模擬軌道通車初期人口先聚集樣態"
                  className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                    params.etaSign === 1 && params.eta <= 0.06
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  +η 溫和聚集 (0.03)
                </button>
                <button
                  onClick={() => {
                    setParams((prev) => ({ ...prev, etaSign: 1, eta: 0.1548 }));
                    setActivePreset('CUSTOM');
                  }}
                  title="ARSW 原文強聚集參數（+η=0.155）：鄉鎮尺度下 ε·η > 1，展示論文 p.2145 多重均衡極端集中現象"
                  className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                    params.etaSign === 1 && params.eta > 0.06
                      ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  +η 論文原值 (0.155)
                </button>
              </div>
            </div>

            {/* 9 Parameter Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(showAllParams ? PARAM_SPECS : PARAM_SPECS.slice(0, 4)).map((spec) => (
                <div
                  key={spec.key}
                  className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-2 space-y-1"
                  title={spec.tooltip}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 flex items-center gap-1">
                      <span className="font-serif font-bold text-cyan-300">{spec.symbol}</span>
                      <span>{spec.label}</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-100">
                      {params[spec.key].toFixed(spec.step < 0.01 ? 4 : 2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={params[spec.key]}
                    onChange={(e) => updateParam(spec.key, Number(e.target.value))}
                    className="w-full accent-cyan-400 cursor-pointer h-1.5"
                  />
                  <div className="text-[10px] text-slate-500 leading-tight line-clamp-2">
                    {spec.tooltip}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Policy Shock Builder (Manual + KML/KMZ/SHP Importer) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Zap className="h-4 w-4 text-amber-400" />
                空間政策與重大建設衝擊建構器
              </h3>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                <button
                  onClick={() => setBuilderTab('manual')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    builderTab === 'manual'
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  手動設定衝擊
                </button>
                <button
                  onClick={() => setBuilderTab('gis')}
                  className={`rounded-md px-2.5 py-1 font-medium transition flex items-center gap-1 ${
                    builderTab === 'gis'
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Upload className="h-3 w-3" />
                  匯入 KML / SHP
                </button>
              </div>
            </div>

            {/* 1-Click Showcase Preset: 中捷綠線延伸彰化 */}
            <button
              onClick={handleApplyTaichungMrtPreset}
              className="w-full flex items-center justify-between rounded-lg border border-emerald-500/40 bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-slate-900 px-3 py-2 text-left transition hover:border-emerald-400/70"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-emerald-200">
                    範例衝擊：中捷延伸彰化（彰化市 ↔ 臺中市區通勤縮短 25%）
                  </div>
                  <div className="text-[10px] text-slate-400">
                    模擬軌道通車對各區樓地板價格 Q、居住人口與工資分布的空間均衡影響
                  </div>
                </div>
              </div>
              <Plus className="h-4 w-4 text-emerald-300 shrink-0" />
            </button>

            {builderTab === 'manual' ? (
              <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                {/* 4 Manual Shock Types */}
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'commute', label: '1. 交通改善（降 τ）' },
                      { id: 'productivity', label: '2. 生產力衝擊（a）' },
                      { id: 'amenity', label: '3. 居住宜居性（b）' },
                      { id: 'density', label: '4. 容積開發密度（φ）' },
                    ] as Array<{ id: BerlinShockType; label: string }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        setManualShockType(t.id);
                        if (t.id === 'commute' && manualPct < 0) setManualPct(25);
                      }}
                      className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition ${
                        manualShockType === t.id
                          ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* Zone Multi-Selectors */}
                {activeRegion && manualShockType === 'commute' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[11px] text-slate-400 mb-1">
                        起點區域（已選 {manualFromIds.length}）
                      </div>
                      <div className="max-h-28 overflow-y-auto rounded-md border border-slate-800 bg-slate-900 p-1.5 space-y-1">
                        {activeRegion.zoneIds.map((zid, idx) => {
                          const checked = manualFromIds.includes(zid);
                          return (
                            <button
                              key={zid}
                              onClick={() => toggleIdInArray(zid, setManualFromIds)}
                              className={`w-full text-left rounded px-2 py-0.5 text-[11px] transition ${
                                checked
                                  ? 'bg-emerald-500/25 text-emerald-200 font-medium'
                                  : 'text-slate-400 hover:bg-slate-800'
                              }`}
                            >
                              {activeRegion.zoneNames[idx]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 mb-1">
                        終點區域（已選 {manualToIds.length}）
                      </div>
                      <div className="max-h-28 overflow-y-auto rounded-md border border-slate-800 bg-slate-900 p-1.5 space-y-1">
                        {activeRegion.zoneIds.map((zid, idx) => {
                          const checked = manualToIds.includes(zid);
                          return (
                            <button
                              key={zid}
                              onClick={() => toggleIdInArray(zid, setManualToIds)}
                              className={`w-full text-left rounded px-2 py-0.5 text-[11px] transition ${
                                checked
                                  ? 'bg-cyan-500/25 text-cyan-200 font-medium'
                                  : 'text-slate-400 hover:bg-slate-800'
                              }`}
                            >
                              {activeRegion.zoneNames[idx]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : activeRegion ? (
                  <div>
                    <div className="text-[11px] text-slate-400 mb-1">
                      選擇受衝擊區域（已選 {manualZoneIds.length}）
                    </div>
                    <div className="max-h-28 overflow-y-auto rounded-md border border-slate-800 bg-slate-900 p-1.5 flex flex-wrap gap-1">
                      {activeRegion.zoneIds.map((zid, idx) => {
                        const checked = manualZoneIds.includes(zid);
                        return (
                          <button
                            key={zid}
                            onClick={() => toggleIdInArray(zid, setManualZoneIds)}
                            className={`rounded border px-2 py-0.5 text-[11px] transition ${
                              checked
                                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 font-medium'
                                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {activeRegion.zoneNames[idx]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Shock Magnitude Slider + Add Button */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">
                      {manualShockType === 'commute' ? '通勤時間縮短幅度' : '基本面變動幅度'}
                    </span>
                    <span className="font-mono font-bold text-amber-300">
                      {manualShockType === 'commute'
                        ? `-${Math.abs(manualPct)}%`
                        : `${manualPct >= 0 ? '+' : ''}${manualPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={manualShockType === 'commute' ? 5 : -40}
                    max={manualShockType === 'commute' ? 60 : 80}
                    step={5}
                    value={manualShockType === 'commute' ? Math.abs(manualPct) : manualPct}
                    onChange={(e) => setManualPct(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                  <button
                    onClick={handleAddManualShock}
                    disabled={
                      manualShockType === 'commute'
                        ? manualFromIds.length === 0 || manualToIds.length === 0
                        : manualZoneIds.length === 0
                    }
                    className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 py-2 text-xs font-semibold text-white transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    加入政策衝擊堆疊
                  </button>
                </div>
              </div>
            ) : (
              /* ============================================================
                 KML / KMZ / SHP(.zip) / GeoJSON SPATIAL UPGRADE IMPORTER
                 ============================================================ */
              <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-slate-950/70 p-3">
                <input
                  ref={gisFileInputRef}
                  type="file"
                  accept=".kml,.kmz,.zip,.geojson,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleGisFile(f);
                    e.target.value = '';
                  }}
                />
                <div
                  onClick={() => gisFileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsGisDragOver(true);
                  }}
                  onDragLeave={() => setIsGisDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsGisDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleGisFile(f);
                  }}
                  className={`cursor-pointer rounded-lg border-2 border-dashed p-4 text-center transition ${
                    isGisDragOver
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-slate-700 hover:border-emerald-500/50 bg-slate-900/60'
                  }`}
                >
                  <Upload className="h-6 w-6 text-emerald-400 mx-auto mb-1.5" />
                  <div className="text-xs font-semibold text-slate-200">
                    {isParsingGis
                      ? '正在解析 GIS 空間圖層並比對全臺 368 鄉鎮邊界…'
                      : '拖曳或點擊上傳 KML / KMZ / SHP(.zip) / GeoJSON'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    自動交集臺灣鄉鎮市區多邊形、繪製於地圖並編譯為 QSM 空間政策衝擊
                  </div>
                </div>

                {/* GIS Layer Type Selector */}
                <div className="grid grid-cols-2 gap-1.5">
                  {GIS_SHOCK_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = gisShockType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        onClick={() => setGisShockType(opt.type)}
                        className={`rounded-lg border p-2 text-left transition ${
                          active
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <Icon className="h-3.5 w-3.5" />
                          {opt.label}
                        </div>
                        <div className="text-[10px] opacity-80 mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Buffer Radius & Intensity Sliders */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                      <span>影響緩衝半徑</span>
                      <span className="font-mono text-cyan-300">{gisBufferKm.toFixed(1)} km</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={10}
                      step={0.5}
                      value={gisBufferKm}
                      onChange={(e) => setGisBufferKm(Number(e.target.value))}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                      <span>空間衝擊強度</span>
                      <span className="font-mono text-emerald-300">
                        {gisShockType === 'commute' ? `-${gisIntensityPct}%` : `+${gisIntensityPct}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={5}
                      value={gisIntensityPct}
                      onChange={(e) => setGisIntensityPct(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>
                </div>

                {gisError && (
                  <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
                    {gisError}
                  </div>
                )}

                {gisLayer && gisOverlay && (
                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-emerald-300 truncate">
                        已解析：{gisLayer.fileName}（{gisLayer.featureCount} 圖徵）
                      </span>
                      <button
                        onClick={() => setGisLayer(null)}
                        className="text-slate-500 hover:text-slate-200"
                        title="清除圖資"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-400">{gisOverlay.shockSummary}</div>

                    {gisOverlay.matchedTownships.length > 0 && (
                      <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                        {gisOverlay.matchedTownships.map((m) => (
                          <span
                            key={m.townId}
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-200"
                          >
                            {m.fullName}
                            <span className="font-mono text-emerald-400">
                              {Math.round(m.weight * 100)}%
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        onClick={handleCompileGisShock}
                        disabled={gisOverlay.matchedTownships.length === 0}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 py-1.5 text-xs font-semibold text-white transition"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        編譯並加入政策衝擊
                      </button>
                      <button
                        onClick={handleSwitchRegionToGisMatched}
                        disabled={gisOverlay.matchedTownships.length === 0}
                        className="rounded-md border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1.5 text-[11px] text-cyan-200 transition"
                        title="將受此 GIS 圖資影響的鄉鎮自動設為自訂模擬範圍"
                      >
                        鎖定受影響區
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Stacked Active Shocks List */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">
                  已堆疊政策衝擊（{shocks.length} 項）
                </span>
                {shocks.length > 0 && (
                  <button
                    onClick={() => setShocks([])}
                    className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                  >
                    <RefreshCw className="h-3 w-3" />
                    清空重置基準
                  </button>
                )}
              </div>

              {shocks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 px-3 py-2.5 text-[11px] text-slate-500 text-center">
                  尚未加入空間政策衝擊（目前顯示基準均衡 Δ=0%）。請點選上方一鍵預設、手動新增或匯入 KML/SHP！
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {shocks.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                            s.source === 'gis'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {s.source === 'gis' ? 'GIS' : '手動'}
                        </span>
                        <span className="text-slate-200 truncate">{s.label}</span>
                      </div>
                      <button
                        onClick={() => setShocks((prev) => prev.filter((x) => x.id !== s.id))}
                        className="text-slate-500 hover:text-rose-400 shrink-0"
                        title="移除此衝擊"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ==================================================================
            RIGHT COLUMN: KPI STRIP + SYNC CTA + MAP / CHART / TABLE / FUNDAMENTALS
           ================================================================== */}
        <div className="xl:col-span-7 space-y-4">
          {/* KPI Summary Strip */}
          {simulation && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-[11px] text-slate-400">整體都市福利 ΔU%</div>
                <div
                  className={`text-xl font-bold font-mono mt-1 ${
                    simulation.comparison.welfarePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatSignedPct(simulation.comparison.welfarePct, 3)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  收斂 {simulation.comparison.iterations} 次迭代
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-[11px] text-slate-400 truncate">
                  目標區樓地板價 Q%
                </div>
                <div
                  className={`text-xl font-bold font-mono mt-1 ${
                    (selectedSyncZone?.Q_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatSignedPct(selectedSyncZone?.Q_pct ?? 0)}
                </div>
                <div className="text-[10px] text-cyan-300 truncate mt-0.5">
                  {selectedSyncZone?.zoneName ?? '—'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-[11px] text-slate-400 truncate">
                  目標區居住人口 H_R%
                </div>
                <div
                  className={`text-xl font-bold font-mono mt-1 ${
                    (selectedSyncZone?.H_R_pct ?? 0) >= 0 ? 'text-cyan-400' : 'text-rose-400'
                  }`}
                >
                  {formatSignedPct(selectedSyncZone?.H_R_pct ?? 0)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  租屋客群遷入動能
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-[11px] text-slate-400 truncate">
                  目標區工資水準 w%
                </div>
                <div
                  className={`text-xl font-bold font-mono mt-1 ${
                    (selectedSyncZone?.w_pct ?? 0) >= 0 ? 'text-violet-400' : 'text-rose-400'
                  }`}
                >
                  {formatSignedPct(selectedSyncZone?.w_pct ?? 0)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  就業人口 {formatSignedPct(selectedSyncZone?.H_M_pct ?? 0)}
                </div>
              </div>
            </div>
          )}

          {/* PROMINENT ONE-CLICK FINANCE SYNC CTA */}
          {simulation && selectedSyncZone && (
            <div className="rounded-xl border border-emerald-500/45 bg-gradient-to-r from-emerald-950/70 via-slate-900 to-cyan-950/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 flex-1 min-w-[220px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-emerald-300">
                    財務模型空間連動目標區：
                  </span>
                  <select
                    value={syncTargetZoneId}
                    onChange={(e) => setSyncTargetZoneId(e.target.value)}
                    className="rounded-md border border-emerald-500/40 bg-slate-950 px-2 py-1 text-xs font-semibold text-slate-100"
                  >
                    {simulation.comparison.zones.map((z) => (
                      <option key={z.zoneId} value={z.zoneId}>
                        {z.zoneName}（Q {formatSignedPct(z.Q_pct)} / H_R {formatSignedPct(z.H_R_pct)}）
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-[11px] text-slate-300">
                  將 <strong className="text-white">{selectedSyncZone.zoneName}</strong> 模擬的樓地板價格變動{' '}
                  <strong className="font-mono text-emerald-300">
                    {formatSignedPct(selectedSyncZone.Q_pct)}
                  </strong>{' '}
                  與人口變動{' '}
                  <strong className="font-mono text-cyan-300">
                    {formatSignedPct(selectedSyncZone.H_R_pct)}
                  </strong>{' '}
                  同步至「隔套投報與理財引擎」及物件綜合評分。
                </div>
                {syncedUpside && (
                  <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    目前已連動：{syncedUpside.townshipName}（Q {formatSignedPct(syncedUpside.floorPricePct)}）
                  </div>
                )}
              </div>

              {activeCase ? (
                <button
                  onClick={() => handleSyncToFinance()}
                  className="flex items-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition shrink-0"
                >
                  <ArrowRightCircle className="h-4 w-4" />
                  {syncJustApplied
                    ? '✓ 已同步至財務試算！'
                    : '一鍵將目標區樓地板價格變動連動至財務試算'}
                </button>
              ) : (
                <button
                  disabled
                  className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-[11px] font-medium text-slate-400 cursor-not-allowed shrink-0"
                >
                  <Info className="h-3.5 w-3.5 text-slate-500" />
                  請先於總覽頁輸入地址建立物件，即可一鍵連動模擬結果
                </button>
              )}
            </div>
          )}

          {/* Visualization Workspace Card */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden">
            {/* View Tabs + Metric Selector */}
            <div className="border-b border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                {(
                  [
                    { id: 'map', label: '空間變動地圖', icon: MapIcon },
                    { id: 'chart', label: '四指標比較圖', icon: BarChart3 },
                    { id: 'table', label: '各區變動明細', icon: Table2 },
                    { id: 'fundamentals', label: '反推基本面表', icon: Info },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setResultView(t.id)}
                      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                        resultView === t.id
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {resultView === 'map' && (
                <div className="flex items-center gap-1">
                  {(Object.keys(METRIC_META) as MapMetricKey[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMapMetric(m)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                        mapMetric === m
                          ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {METRIC_META[m].shortLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* VIEW 1: CHOROPLETH MAP (OR ABSTRACT GRID FOR CUSTOM CSV MODE) */}
            {resultView === 'map' && (
              <div>
                {regionMode === 'csv' ? (
                  simulation ? (
                    <div className="p-4 space-y-3">
                      <div className="text-xs text-slate-400">
                        自訂 CSV 分區無地理邊界座標，以下以色階矩陣呈現各分區{' '}
                        <strong className="text-cyan-300">{METRIC_META[mapMetric].label}</strong> 變動（點擊卡片切換目標區）：
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {simulation.comparison.zones.map((z) => {
                          const val = z[mapMetric];
                          const isSel = z.zoneId === syncTargetZoneId;
                          return (
                            <button
                              key={z.zoneId}
                              onClick={() => setSyncTargetZoneId(z.zoneId)}
                              className={`rounded-xl border p-3 text-left transition ${
                                isSel
                                  ? 'border-amber-400 ring-1 ring-amber-400/50'
                                  : 'border-slate-800 hover:border-slate-600'
                              }`}
                              style={{
                                backgroundColor: `${getDivergingColor(val)}26`,
                              }}
                            >
                              <div className="text-xs font-bold text-slate-100">{z.zoneName}</div>
                              <div
                                className="text-lg font-bold font-mono mt-1"
                                style={{ color: val >= 0 ? '#34d399' : '#fb7185' }}
                              >
                                {formatSignedPct(val)}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-1 space-y-0.5 font-mono">
                                <div>Q: {formatSignedPct(z.Q_pct, 1)}</div>
                                <div>H_R: {formatSignedPct(z.H_R_pct, 1)}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="h-[340px] flex flex-col items-center justify-center p-6 text-center space-y-2 text-slate-400">
                      <FileSpreadsheet className="h-9 w-9 text-cyan-400/70" />
                      <div className="text-sm font-semibold text-slate-200">
                        尚未上傳自訂分區 CSV 資料
                      </div>
                      <p className="text-xs max-w-md leading-relaxed">
                        請於上方工具列上傳 <code className="text-amber-200">Chars.csv</code> 與{' '}
                        <code className="text-amber-200">TravelTimes.csv</code>，或直接點選上方全臺六大生活圈即時進行空間均衡模擬。
                      </p>
                    </div>
                  )
                ) : (
                  <div className="relative h-[440px] w-full bg-slate-950">
                    <div ref={mapContainerRef} className="h-full w-full z-0" />

                    {/* Color Scale Legend */}
                    <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border border-slate-700/80 bg-slate-950/90 px-3 py-2 text-[10px] text-slate-300 backdrop-blur-sm space-y-1">
                      <div className="font-semibold text-slate-200">
                        {METRIC_META[mapMetric].label}（點擊區域切換目標）
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-rose-300 font-mono">-8%</span>
                        <span className="h-2.5 w-4 rounded-xs bg-[#be123c]" />
                        <span className="h-2.5 w-4 rounded-xs bg-[#f43f5e]" />
                        <span className="h-2.5 w-4 rounded-xs bg-[#334155]" />
                        <span className="h-2.5 w-4 rounded-xs bg-[#06b6d4]" />
                        <span className="h-2.5 w-4 rounded-xs bg-[#10b981]" />
                        <span className="h-2.5 w-4 rounded-xs bg-[#059669]" />
                        <span className="text-emerald-300 font-mono">+8%</span>
                      </div>
                      {gisLayer && (
                        <div className="flex items-center gap-1.5 text-amber-300 pt-0.5">
                          <span className="inline-block h-0.5 w-4 bg-yellow-400" />
                          <span>匯入圖層：{gisLayer.fileName}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* VIEW 2: RECHARTS GROUPED BAR CHART */}
            {resultView === 'chart' && (
              <div className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs text-slate-300 font-medium">
                    空間均衡四項核心變數變動（%）：樓地板價格 Q、居住人口 H_R、就業人口 H_M、工資 w
                  </div>
                  <span className="text-[11px] text-slate-500">
                    顯示影響最顯著前 {chartData.length} 區
                  </span>
                </div>
                <div className="h-[400px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartData}
                      margin={{ top: 12, right: 16, left: 0, bottom: 36 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        angle={-30}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <ReferenceLine y={0} stroke="#475569" />
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        labelFormatter={(label, payload) =>
                          String(payload?.[0]?.payload?.fullName ?? label ?? '')
                        }
                        formatter={(value, name) => {
                          const num = Number(value);
                          return [
                            Number.isFinite(num) ? `${num > 0 ? '+' : ''}${num.toFixed(2)}%` : '—',
                            String(name ?? ''),
                          ];
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                      <Bar dataKey="Q_pct" name="樓地板價 Q%" fill="#10b981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="H_R_pct" name="居住人口 H_R%" fill="#06b6d4" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="H_M_pct" name="就業人口 H_M%" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="w_pct" name="工資 w%" fill="#a78bfa" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* VIEW 3: FULL ZONE COMPARISON TABLE */}
            {resultView === 'table' && simulation && (
              <div className="max-h-[440px] overflow-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2.5">分區名稱</th>
                      <th className="px-2.5 py-2.5 text-right">樓地板 Q%</th>
                      <th className="px-2.5 py-2.5 text-right">居住 H_R%</th>
                      <th className="px-2.5 py-2.5 text-right">就業 H_M%</th>
                      <th className="px-2.5 py-2.5 text-right">工資 w%</th>
                      <th className="px-2.5 py-2.5 text-right">生產力 A%</th>
                      <th className="px-2.5 py-2.5 text-right">宜居 B%</th>
                      <th className="px-2.5 py-2.5 text-center">連動</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {simulation.comparison.zones
                      .slice()
                      .sort((a, b) => b.Q_pct - a.Q_pct)
                      .map((z) => (
                        <tr
                          key={z.zoneId}
                          className={`hover:bg-slate-800/50 transition ${
                            z.zoneId === syncTargetZoneId ? 'bg-emerald-500/10' : ''
                          }`}
                        >
                          <td className="px-3 py-2 font-medium text-slate-200">{z.zoneName}</td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono font-semibold ${
                              z.Q_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(z.Q_pct)}
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono ${
                              z.H_R_pct >= 0 ? 'text-cyan-400' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(z.H_R_pct)}
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono ${
                              z.H_M_pct >= 0 ? 'text-amber-300' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(z.H_M_pct)}
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono ${
                              z.w_pct >= 0 ? 'text-violet-300' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(z.w_pct)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono text-slate-400">
                            {formatSignedPct(z.A_pct)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono text-slate-400">
                            {formatSignedPct(z.B_pct)}
                          </td>
                          <td className="px-2.5 py-2 text-center">
                            <button
                              disabled={!activeCase}
                              title={activeCase ? '將此區樓地板價變動連動至財務試算' : '請先建立分析物件'}
                              onClick={() => {
                                setSyncTargetZoneId(z.zoneId);
                                handleSyncToFinance(z);
                              }}
                              className="rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/30 disabled:opacity-35 disabled:cursor-not-allowed px-2 py-0.5 text-[10px] font-semibold text-emerald-300 transition"
                            >
                              連動
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* VIEW 4: INVERTED FUNDAMENTALS TABLE (A, a, B, b, φ, θ, w) */}
            {resultView === 'fundamentals' && simulation && (
              <div className="max-h-[440px] overflow-auto">
                <div className="px-3 py-2 bg-slate-950/60 border-b border-slate-800 text-[11px] text-slate-400">
                  由觀測資料（H_R, H_M, Q, K, τ）精確反推之結構基本面：總生產力 A、內生基本生產力 a、總宜居性 B、內生宜居性 b、開發密度 φ、商用樓地板比 θ、均衡相對工資 w。
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2">分區名稱</th>
                      <th className="px-2 py-2 text-right">w (工資)</th>
                      <th className="px-2 py-2 text-right">A (總生產力)</th>
                      <th className="px-2 py-2 text-right">a (基本生產力)</th>
                      <th className="px-2 py-2 text-right">B (總宜居性)</th>
                      <th className="px-2 py-2 text-right">b (基本宜居性)</th>
                      <th className="px-2 py-2 text-right">φ (開發密度)</th>
                      <th className="px-2 py-2 text-right">θ (商用比)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono">
                    {simulation.base.zoneIds.map((zid, i) => (
                      <tr key={zid} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-sans font-medium text-slate-200">
                          {simulation.base.zoneNames[i]}
                        </td>
                        <td className="px-2 py-2 text-right text-violet-300">
                          {simulation.base.w[i].toFixed(3)}
                        </td>
                        <td className="px-2 py-2 text-right text-amber-300">
                          {simulation.base.A[i].toFixed(3)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-300">
                          {simulation.base.a[i].toFixed(3)}
                        </td>
                        <td className="px-2 py-2 text-right text-cyan-300">
                          {simulation.base.B[i].toFixed(3)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-300">
                          {simulation.base.b[i].toFixed(3)}
                        </td>
                        <td className="px-2 py-2 text-right text-emerald-300">
                          {simulation.base.phi[i].toFixed(2)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-400">
                          {(simulation.base.theta[i] * 100).toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Transparent Academic & Official Spatial Data Provenance Card */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-4 py-3 text-[11px] text-slate-400 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-300 flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-cyan-400" />
                QSM 理論基礎與官方空間資料來源出處
              </div>
              {provenance?.updatedAt && (
                <span className="text-[10px] font-mono text-slate-500">
                  資料快照：{provenance.updatedAt.slice(0, 10)}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5 leading-relaxed">
              <div>
                <span className="text-slate-300 font-medium">• 結構均衡模型：</span>
                Ahlfeldt, Redding, Sturm &amp; Wolf (2015), <em>Econometrica</em> 83(6), Table V(1) &amp; V(3)；IGC Cities Spatial Model (IGC.CSM) 閉鎖城市均衡算法。
              </div>
              <div>
                <span className="text-slate-300 font-medium">• 跨區通勤矩陣：</span>
                {provenance?.items.find((i) => i.key === 'travelTimes')
                  ? `${provenance.items.find((i) => i.key === 'travelTimes')!.agency}｜${provenance.items.find((i) => i.key === 'travelTimes')!.dataset}（${provenance.items.find((i) => i.key === 'travelTimes')!.coverage}）`
                  : 'OSRM（OpenStreetMap 實際道路路網行車時間計算，含區內通勤時間校正）。'}
              </div>
              {provenance && provenance.items.length > 0 ? (
                provenance.items
                  .filter((i) =>
                    ['demographics', 'employment', 'realEstate', 'boundaries'].includes(i.key)
                  )
                  .map((item) => (
                    <div key={item.key}>
                      <span className="text-slate-300 font-medium">• {item.label}：</span>
                      {item.agency}｜{item.dataset}（{item.period} · {item.coverage}）
                      {!item.isExactOfficial && (
                        <span className="ml-1 text-amber-400">[含部分推估/備援]</span>
                      )}
                    </div>
                  ))
              ) : (
                <>
                  <div>
                    <span className="text-slate-300 font-medium">• 人口、就業與樓地板價：</span>
                    內政部戶政司公開 API、行政院主計總處《110 年工業及服務業普查》、內政部不動產交易實價登錄（PLVR）。
                  </div>
                  <div>
                    <span className="text-slate-300 font-medium">• 行政區界與底圖：</span>
                    內政部國土測繪中心（NLSC）全臺 368 鄉鎮市區邊界（<code className="text-slate-300">towns-10t</code>）與通用版電子地圖 WMTS（<code className="text-slate-300">EMAP</code>）。
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BerlinSimulator;
