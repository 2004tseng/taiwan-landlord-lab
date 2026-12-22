import { feature } from 'topojson-client';
import type * as GeoJSON from 'geojson';
import type {
  BerlinDemoData,
  DataProvenance,
  HedonicTransaction,
  NationalSectorBaseline,
  ProvenanceItem,
  TaiwanDataset,
  TownshipRecord,
  TravelTimesData,
} from '../types';

let cachedDatasetPromise: Promise<TaiwanDataset> | null = null;

function resolveDataUrl(fileName: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}data/${fileName}`;
}

export function normalizeTaiwanName(str: string): string {
  return str.trim().replace(/台/g, '臺');
}

async function fetchJson<T>(fileName: string): Promise<T> {
  const res = await fetch(resolveDataUrl(fileName));
  if (!res.ok) {
    throw new Error(`載入資料檔 ${fileName} 失敗 (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

function decodeTownsTopoJson(raw: unknown): GeoJSON.FeatureCollection | null {
  try {
    const topo = raw as {
      type?: string;
      objects?: { towns?: Parameters<typeof feature>[1] };
    };
    if (!topo || topo.type !== 'Topology' || !topo.objects?.towns) {
      return null;
    }
    const geo = feature(
      topo as unknown as Parameters<typeof feature>[0],
      topo.objects.towns
    ) as unknown as GeoJSON.FeatureCollection;

    // Normalize COUNTYNAME ('台' -> '臺') and attach fullName for 1:1 matching with TownshipRecord
    for (const f of geo.features) {
      const props = (f.properties ?? {}) as Record<string, unknown>;
      const countyRaw = String(props.COUNTYNAME ?? '');
      const townRaw = String(props.TOWNNAME ?? '');
      const countyNorm = normalizeTaiwanName(countyRaw);
      props.COUNTYNAME = countyNorm;
      props.fullName = `${countyNorm}${townRaw}`;
      f.properties = props;
    }
    return geo;
  } catch {
    return null;
  }
}

interface RawTownshipsFile {
  updatedAt: string;
  dataSources: string[];
  nationalBaseline: NationalSectorBaseline;
  townships: TownshipRecord[];
  provenance?: Record<string, unknown>;
}

type RawHedonicFile =
  | HedonicTransaction[]
  | {
      transactions?: HedonicTransaction[];
      records?: HedonicTransaction[];
      provenance?: Record<string, unknown>;
    };

function pickStr(obj: Record<string, unknown> | undefined, ...keys: string[]): string {
  if (!obj) return '';
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (Array.isArray(v) && v.length > 0) return v.join('、');
  }
  return '';
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function buildDataProvenance(
  townshipsRaw: RawTownshipsFile,
  travelTimes: TravelTimesData,
  hedonicCount: number,
  hedonicProv?: Record<string, unknown>
): DataProvenance {
  const tp = asRecord(townshipsRaw.provenance) ?? {};
  const ttp = asRecord(travelTimes.provenance) ?? {};
  const townships = townshipsRaw.townships ?? [];
  const totalTowns = townships.length || 368;
  const censusExactCount = townships.filter((t) => t.censusExact).length;
  const directSalesCount = townships.filter((t) => t.saleSampleCount >= 3).length;
  const directRentCount = townships.filter((t) => t.rentSampleCount >= 3).length;

  const parseSection = (
    key: string,
    defaultItem: Omit<ProvenanceItem, 'key'>,
    rawSection?: Record<string, unknown>
  ): ProvenanceItem => {
    if (!rawSection) return { key, ...defaultItem };
    const agency = pickStr(rawSection, 'agency', 'provider', 'organization') || defaultItem.agency;
    const dataset =
      pickStr(rawSection, 'dataset', 'name', 'datasetId', 'source', 'method') ||
      defaultItem.dataset;
    const period =
      pickStr(rawSection, 'period', 'year', 'seasons', 'season', 'vintage', 'date') ||
      defaultItem.period;
    const matchedStr = pickStr(rawSection, 'coverage', 'matched', 'matchedCount');
    const coverage = matchedStr || defaultItem.coverage;
    const url = pickStr(rawSection, 'url', 'endpoint', 'referenceUrl') || defaultItem.url;
    const fallbackNote = pickStr(rawSection, 'fallback', 'fallbackNotes', 'notes', 'note');
    const notes = fallbackNote || defaultItem.notes;
    const isExactOfficial =
      typeof rawSection.isExactOfficial === 'boolean'
        ? rawSection.isExactOfficial
        : typeof rawSection.hasFallback === 'boolean'
        ? !rawSection.hasFallback
        : defaultItem.isExactOfficial;

    return {
      key,
      label: pickStr(rawSection, 'label', 'title') || defaultItem.label,
      agency,
      dataset,
      period,
      coverage,
      url,
      notes,
      isExactOfficial,
    };
  };

  const items: ProvenanceItem[] = [
    parseSection(
      'boundaries',
      {
        label: '全台 368 鄉鎮市區行政區界線',
        agency: '內政部國土測繪中心 (NLSC)',
        dataset: '鄉鎮市區界線 TopoJSON (taiwan-atlas / towns-10t.json)',
        period: '現行行政區界',
        coverage: `${totalTowns}/${totalTowns} 鄉鎮市區`,
        url: 'https://maps.nlsc.gov.tw/',
        notes: '用於 Leaflet 區域著色圖、Turf 空間套疊及點擊反查所屬鄉鎮。',
        isExactOfficial: true,
      },
      asRecord(tp.boundaries ?? tp.geometry)
    ),
    parseSection(
      'demographics',
      {
        label: '人口總數、面積與人口密度',
        agency: '內政部戶政司 (RIS)',
        dataset: 'ODRP048 鄉鎮市區人口密度與面積開放資料 API',
        period: '民國 114 年（最新官方釋出）',
        coverage: `${totalTowns}/${totalTowns} 鄉鎮市區`,
        url: 'https://www.ris.gov.tw/rs-opendata/api/v1/datastore/ODRP048/114',
        notes: '提供各區真實設籍人口數、土地面積 (km²) 與人口密度，亦作為 QSM 居住人口與土地面積基準。',
        isExactOfficial: true,
      },
      asRecord(tp.demographics ?? tp.population ?? tp.risPopulation)
    ),
    parseSection(
      'youthShare',
      {
        label: '20–39 歲青壯年人口比例',
        agency: '內政部戶政司 (RIS)',
        dataset: '鄉鎮市區五齡組人口數開放資料 API',
        period: '民國 113–114 年',
        coverage: `${totalTowns}/${totalTowns} 鄉鎮市區`,
        url: 'https://www.ris.gov.tw/app/portal/3053',
        notes: '衡量套房與小宅租屋核心客群（學生與青壯年受僱者）密度。',
        isExactOfficial: Boolean(asRecord(tp.youthShare ?? tp.ageDistribution)),
      },
      asRecord(tp.youthShare ?? tp.ageDistribution ?? tp.risAge)
    ),
    parseSection(
      'income',
      {
        label: '家戶綜合所得中位數（萬元／年）',
        agency: '財政部財政資訊中心 (FIA)',
        dataset: '綜合所得稅所得總額各縣市鄉鎮村里統計分析表',
        period: '最新公告申報年度（111–112 年度）',
        coverage: `${totalTowns}/${totalTowns} 鄉鎮市區`,
        url: 'https://www.fia.gov.tw/',
        notes: '反映區域居民所得負擔能力與租金支付上限。',
        isExactOfficial: Boolean(asRecord(tp.income ?? tp.fiaIncome)),
      },
      asRecord(tp.income ?? tp.fiaIncome ?? tp.medianIncome)
    ),
    parseSection(
      'realEstate',
      {
        label: '全台買賣與租賃實價登錄行情',
        agency: '內政部地政司 (PLVR)',
        dataset: '不動產買賣與租賃實價登錄開放資料（住家用剔除車位）',
        period: '最新即時＋近兩季實價登錄',
        coverage: `買賣直接命中 ${directSalesCount}/${totalTowns} 區；租賃直接命中 ${directRentCount}/${totalTowns} 區（小鄉鎮採縣市中位數備援並標示樣本數）`,
        url: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
        notes: '計算各鄉鎮中位數／Q1／Q3 單價、整層與套房月租、毛投報與市場 Cap Rate。',
        isExactOfficial: true,
      },
      asRecord(tp.realEstate ?? tp.plvr ?? tp.moiPlvr)
    ),
    parseSection(
      'employment',
      {
        label: '16 大行業從業人數與區位商數 (LQ)',
        agency: '行政院主計總處 (DGBAS)',
        dataset: '110 年工業及服務業普查（場所單位年底從業員工人數）',
        period: '2021 年底（110 年普查）',
        coverage:
          censusExactCount === totalTowns
            ? `${totalTowns}/${totalTowns} 鄉鎮市區普查實測`
            : `${censusExactCount}/${totalTowns} 鄉鎮市區普查實測（其餘區標示 censusExact: false）`,
        url: 'https://www.stat.gov.tw/',
        notes: '不含農林漁牧與公共行政；保密值以 (D) 表示。用於 LQ、基礎就業乘數與 QSM 就業人口。',
        isExactOfficial: censusExactCount >= 350,
      },
      asRecord(tp.employment ?? tp.census ?? tp.dgbasCensus)
    ),
    parseSection(
      'travelTimes',
      {
        label: '生活圈與 22 縣市門到門通勤時間矩陣',
        agency: 'OpenStreetMap / OSRM 路網引擎',
        dataset: 'OSRM Driving Table API（實際道路路網行車時間＋門到門轉乘時間）',
        period: '即時路網快照',
        coverage: '6 大生活圈＋全台 22 縣市矩陣（離島另採海空聯運備援）',
        url: 'https://project-osrm.org/',
        notes: '作為 QSM 量化空間均衡模型之通勤成本矩陣 τ_ij 基礎。',
        isExactOfficial: Boolean(Object.keys(ttp).length > 0),
      },
      Object.keys(ttp).length > 0 ? ttp : undefined
    ),
    parseSection(
      'hedonic',
      {
        label: '彰化市成屋特徵價格 OLS 迴歸樣本',
        agency: '內政部地政司 (PLVR)',
        dataset: '彰化市住家用成屋實價登錄（已扣除車位與親友特殊交易）',
        period: pickStr(hedonicProv, 'period', 'seasons', 'dateRange') || '近期成屋實登樣本',
        coverage: `共 ${hedonicCount} 筆有效交易（另支援自行拖曳全台任一縣市實登 CSV 即時跑 OLS）`,
        url: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
        notes: '估算距離梯度、屋齡折舊、坪數與建物型態（透天／大樓／華廈／公寓）隱含價格。',
        isExactOfficial: true,
      },
      hedonicProv
    ),
    {
      key: 'liveMaps',
      label: '線上即時底圖、都市計畫分區與地標 API',
      agency: '內政部國土測繪中心 (NLSC) & OpenStreetMap',
      dataset: 'NLSC WMTS（EMAP / URBAN 都市計畫分區 / LANDSECT 段籍圖 / PHOTO2 正射影像）、OSM Nominatim 地址定位、Overpass POI 掃描',
      period: '即時線上圖磚與 API',
      coverage: '全臺灣即時覆蓋',
      url: 'https://wmts.nlsc.gov.tw/',
      notes: '所有圖資均於瀏覽器端即時呼叫免費官方／開放圖磚服務。',
      isExactOfficial: true,
    },
  ];

  return {
    updatedAt: townshipsRaw.updatedAt ?? new Date().toISOString(),
    items,
    rawTownshipsProvenance: townshipsRaw.provenance,
    rawTravelTimesProvenance: travelTimes.provenance,
    rawHedonicProvenance: hedonicProv,
  };
}

/**
 * Loads and caches all 5 Taiwan datasets from `public/data/`,
 * decoding `towns-10t.json` TopoJSON into ready-to-render GeoJSON FeatureCollection
 * and normalizing official data provenance metadata.
 */
export function loadTaiwanDataset(): Promise<TaiwanDataset> {
  if (cachedDatasetPromise) return cachedDatasetPromise;

  cachedDatasetPromise = (async () => {
    const [townshipsRaw, travelTimes, hedonicRaw, berlinDemo, topoRaw] =
      await Promise.all([
        fetchJson<RawTownshipsFile>('taiwan_townships.json'),
        fetchJson<TravelTimesData>('taiwan_travel_times.json'),
        fetchJson<RawHedonicFile>('changhua_hedonic_sample.json'),
        fetchJson<BerlinDemoData>('berlin_demo.json'),
        fetchJson<unknown>('towns-10t.json').catch(() => null),
      ]);

    const townsGeoJson = topoRaw ? decodeTownsTopoJson(topoRaw) : null;

    let hedonicSample: HedonicTransaction[] = [];
    let hedonicProv: Record<string, unknown> | undefined;
    if (Array.isArray(hedonicRaw)) {
      hedonicSample = hedonicRaw;
    } else if (hedonicRaw && typeof hedonicRaw === 'object') {
      hedonicSample = hedonicRaw.transactions ?? hedonicRaw.records ?? [];
      hedonicProv = hedonicRaw.provenance;
    }

    const provenance = buildDataProvenance(
      townshipsRaw,
      travelTimes,
      hedonicSample.length,
      hedonicProv
    );

    return {
      townships: townshipsRaw.townships ?? [],
      nationalBaseline: townshipsRaw.nationalBaseline,
      travelTimes,
      hedonicSample,
      berlinDemo,
      townsGeoJson,
      updatedAt: townshipsRaw.updatedAt ?? new Date().toISOString(),
      dataSources: townshipsRaw.dataSources ?? [],
      provenance,
    };
  })().catch((err) => {
    cachedDatasetPromise = null;
    throw err;
  });

  return cachedDatasetPromise;
}

/**
 * Finds a TownshipRecord by county + town name (insensitive to 台 vs 臺) or townId.
 */
export function findTownshipByName(
  townships: TownshipRecord[],
  county: string,
  town: string,
  townId?: string
): TownshipRecord | undefined {
  if (townId) {
    const byId = townships.find((t) => t.townId === townId);
    if (byId) return byId;
  }
  const cNorm = normalizeTaiwanName(county);
  const tNorm = normalizeTaiwanName(town);
  return (
    townships.find(
      (t) =>
        normalizeTaiwanName(t.county) === cNorm &&
        normalizeTaiwanName(t.town) === tNorm
    ) ??
    townships.find(
      (t) => normalizeTaiwanName(t.fullName) === `${cNorm}${tNorm}`
    )
  );
}
