import type {
  CommutingGravityInput,
  CommutingGravityResult,
  EconomicBaseResult,
  LaborMarketInput,
  LaborMarketResult,
  NationalSectorBaseline,
  Rental591Analysis,
  Rental591Bucket,
  Rental591Listing,
  Rental591RoomSummary,
  RentalRoomType,
  SectorCode,
  SectorLQRow,
} from '../types';

export const SECTOR_ORDER: SectorCode[] = [
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'P',
  'Q',
  'R',
  'S',
];

export const SECTOR_NAMES: Record<SectorCode, string> = {
  C: '製造業',
  D: '電力及燃氣供應業',
  E: '用水供應及污染整治業',
  F: '營建工程業',
  G: '批發及零售業',
  H: '運輸及倉儲業',
  I: '住宿及餐飲業',
  J: '出版影音及資通訊業',
  K: '金融及保險業',
  L: '不動產業',
  M: '專業、科學及技術服務業',
  N: '支援服務業',
  P: '教育業（補習班/幼教）',
  Q: '醫療保健及社會工作服務業',
  R: '藝術、娛樂及休閒服務業',
  S: '其他服務業',
};

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Week 4 & Week 9: 16-sector Location Quotient (LQ) & Economic Base Multiplier.
 * LQ = (e_ik / e_i) / (E_k / E)
 * Basic Employment_k = max(0, e_ik - e_i * (E_k / E))
 * Multiplier = Total Employment / Basic Employment (capped cleanly if basic = 0)
 */
export function computeEconomicBase(
  regionName: string,
  localSectors: Record<SectorCode, number | null>,
  localTotalEmp: number,
  nationalBaseline: NationalSectorBaseline,
  exportJobShock = 1000
): EconomicBaseResult {
  const natTotal = Math.max(nationalBaseline.totalEmployment, 1);
  const safeLocalTotal = Math.max(localTotalEmp, 1);

  const allSectors: SectorLQRow[] = SECTOR_ORDER.map((code) => {
    const localEmp = localSectors[code];
    const natEmp = nationalBaseline.sectors[code] ?? 0;
    const natShare = natEmp / natTotal;

    if (localEmp === null || localEmp === undefined || Number.isNaN(localEmp)) {
      return {
        code,
        name: SECTOR_NAMES[code],
        localEmployment: null,
        nationalEmployment: natEmp,
        localShare: null,
        nationalShare: natShare,
        lq: null,
        basicEmployment: 0,
        isConfidential: true,
      };
    }

    const localShare = localEmp / safeLocalTotal;
    const lq = natShare > 0 ? localShare / natShare : 0;
    const basicEmployment = Math.max(0, localEmp - safeLocalTotal * natShare);

    return {
      code,
      name: SECTOR_NAMES[code],
      localEmployment: localEmp,
      nationalEmployment: natEmp,
      localShare,
      nationalShare: natShare,
      lq,
      basicEmployment,
      isConfidential: false,
    };
  });

  const basicEmployment = allSectors.reduce(
    (sum, r) => sum + r.basicEmployment,
    0
  );
  const nonBasicEmployment = Math.max(0, safeLocalTotal - basicEmployment);
  const rawMultiplier =
    basicEmployment > 0 ? safeLocalTotal / basicEmployment : 2.0;
  // Reasonable safeguard for display while preserving exact formula on valid census rows
  const multiplier = Math.min(8, Math.max(1.05, rawMultiplier));
  const localSpendShare = 1 - 1 / multiplier;

  const topSectors = allSectors
    .filter((r) => r.lq !== null)
    .sort((a, b) => (b.lq ?? 0) - (a.lq ?? 0));

  // 12-round multiplier iteration (matches Week 9 Sheet `乘數`)
  const rounds: Array<{ round: number; addedJobs: number; cumulativeJobs: number }> = [];
  let current = exportJobShock;
  let cumulative = 0;
  for (let r = 1; r <= 12; r++) {
    cumulative += current;
    rounds.push({
      round: r,
      addedJobs: current,
      cumulativeJobs: cumulative,
    });
    current *= localSpendShare;
  }

  return {
    regionName,
    totalEmployment: safeLocalTotal,
    basicEmployment,
    nonBasicEmployment,
    multiplier,
    localSpendShare,
    topSectors,
    allSectors,
    rounds,
  };
}

/**
 * Week 9: Urban Labor Market Equilibrium (O'Sullivan 8e Fig. 5-4 & Bartik 1991).
 */
export function computeLaborMarket(input: LaborMarketInput): LaborMarketResult {
  const {
    baseEmployment,
    baseWage,
    newExportJobs,
    multiplier,
    demandElasticity,
    supplyElasticity,
    inMigrantShare,
    workersPerHousehold,
    renterShare,
  } = input;

  const safeEmp = Math.max(baseEmployment, 1);
  const multiplierOnlyJobs = newExportJobs * multiplier;
  const demandShiftPct = multiplierOnlyJobs / safeEmp;
  const denom = Math.max(demandElasticity + supplyElasticity, 0.1);
  const wageChangePct = demandShiftPct / denom;
  const employmentChangePct = supplyElasticity * wageChangePct;

  const newWage = baseWage * (1 + wageChangePct);
  const newEmployment = safeEmp * (1 + employmentChangePct);
  const equilibriumAddedJobs = newEmployment - safeEmp;
  const inMigrantWorkers = equilibriumAddedJobs * inMigrantShare;
  const newRentalHouseholds =
    (inMigrantWorkers / Math.max(workersPerHousehold, 0.5)) * renterShare;

  // Generate curves from 0.94*baseWage to 1.10*baseWage (matching Week 9 Sheet `勞動市場`)
  const curves = [];
  for (let step = 0; step <= 16; step++) {
    const wage = baseWage * (0.94 + step * 0.01);
    const ratio = wage / Math.max(baseWage, 0.01);
    const oldDemand = safeEmp * Math.pow(ratio, -demandElasticity);
    const newDemand =
      safeEmp * (1 + demandShiftPct) * Math.pow(ratio, -demandElasticity);
    const supply = safeEmp * Math.pow(ratio, supplyElasticity);
    curves.push({ wage, oldDemand, newDemand, supply });
  }

  return {
    demandShiftPct,
    wageChangePct,
    employmentChangePct,
    newWage,
    newEmployment,
    multiplierOnlyJobs,
    equilibriumAddedJobs,
    inMigrantWorkers,
    newRentalHouseholds,
    curves,
  };
}

/**
 * Week 9: Multi-Zone Commuting Gravity Model (π_ij, accessibility W_i, employment by zone).
 */
export function computeCommutingGravity(
  input: CommutingGravityInput
): CommutingGravityResult {
  const { zones, tau, epsilon, kappa } = input;
  const n = zones.length;
  const pi: number[][] = new Array(n);
  const accessibilityW: number[] = new Array(n);
  const workersByZone: number[] = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const row = new Array<number>(n);
    let denom = 0;
    for (let j = 0; j < n; j++) {
      const d = Math.exp(kappa * (tau[i]?.[j] ?? 30));
      const val = Math.pow(zones[j].wageWan / d, epsilon);
      row[j] = val;
      denom += val;
    }
    const safeDenom = denom > 0 ? denom : 1e-30;
    for (let j = 0; j < n; j++) {
      row[j] /= safeDenom;
      workersByZone[j] += zones[i].residentsWan * row[j];
    }
    pi[i] = row;
    accessibilityW[i] = Math.pow(safeDenom, 1 / epsilon);
  }

  return { pi, accessibilityW, workersByZone };
}

// ============================================================================
// Week 9: 591 Rental Quick-Paste Analyzer
// ============================================================================

const ROOM_TYPES_ORDER: RentalRoomType[] = [
  '雅房',
  '分租套房',
  '獨立套房',
  '1房',
  '2房',
  '3房',
  '4房以上',
];

function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function detectRoomType(text: string): RentalRoomType {
  if (text.includes('雅房')) return '雅房';
  if (text.includes('分租套房')) return '分租套房';
  if (text.includes('獨立套房') || text.includes('套房')) return '獨立套房';
  if (/[4-9]\s*房|四房|五房|整棟|透天/.test(text)) return '4房以上';
  if (/3\s*房|三房/.test(text)) return '3房';
  if (/2\s*房|二房|兩房/.test(text)) return '2房';
  if (/1\s*房|一房/.test(text)) return '1房';
  return '獨立套房';
}

function parseNumberFromToken(tok: string): number | null {
  const cleaned = tok.replace(/[,元/月坪\s]/g, '');
  const m = cleaned.match(/^\d+(\.\d+)?$/);
  return m ? parseFloat(m[0]) : null;
}

/**
 * Parses pasted 591 rental listings (TSV / CSV / space-separated or raw 591 text lines),
 * deduplicates identical (roomType + rent + ping + floor) rows, computes room-type
 * Q1 / median / Q3 / per-ping stats, and builds Week 9 histogram buckets.
 */
export function analyze591Paste(rawText: string): Rental591Analysis {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const seen = new Set<string>();
  const listings: Rental591Listing[] = [];
  let duplicatesRemoved = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    // Skip header lines
    if (
      line.includes('房型') &&
      (line.includes('月租') || line.includes('租金'))
    ) {
      continue;
    }

    const parts = line.includes('\t')
      ? line.split('\t').map((s) => s.trim())
      : line.includes(',')
      ? line.split(',').map((s) => s.trim())
      : line.split(/\s+/);

    const roomType = detectRoomType(line);

    // Extract rent (expected between 2,000 and 150,000) and ping (expected between 3 and 120)
    let monthlyRent: number | null = null;
    let ping: number | null = null;
    let floor = '-';
    let buildingType = '住宅';

    // Explicit regex first (e.g., "6,500元", "8.5坪", "3F/5F")
    const rentMatch = line.match(/(\d{1,3}(?:,\d{3})+|\d{4,6})\s*元/);
    if (rentMatch) {
      monthlyRent = parseFloat(rentMatch[1].replace(/,/g, ''));
    }
    const pingMatch = line.match(/(\d+(?:\.\d+)?)\s*坪/);
    if (pingMatch) {
      ping = parseFloat(pingMatch[1]);
    }
    const floorMatch = line.match(/(\d+\s*[Ff樓](?:\/\d+\s*[Ff樓])?)/);
    if (floorMatch) {
      floor = floorMatch[1].replace(/\s+/g, '');
    }
    if (line.includes('透天')) buildingType = '透天厝';
    else if (line.includes('大樓') || line.includes('電梯')) buildingType = '住宅大樓';
    else if (line.includes('華廈')) buildingType = '華廈';
    else if (line.includes('公寓')) buildingType = '公寓';

    // Tabular fallback if explicit units absent
    if (monthlyRent === null || ping === null) {
      for (const tok of parts) {
        const val = parseNumberFromToken(tok);
        if (val === null) continue;
        if (monthlyRent === null && val >= 2000 && val <= 150000) {
          monthlyRent = val;
        } else if (ping === null && val >= 2 && val <= 150) {
          ping = val;
        }
      }
    }

    if (monthlyRent === null || monthlyRent < 1500 || monthlyRent > 200000) {
      continue;
    }

    const dedupKey = `${roomType}|${Math.round(monthlyRent)}|${ping ? ping.toFixed(1) : 'na'}|${floor}`;
    if (seen.has(dedupKey)) {
      duplicatesRemoved++;
      continue;
    }
    seen.add(dedupKey);

    listings.push({
      id: `r591-${idx}`,
      roomType,
      monthlyRent,
      ping,
      rentPerPing: ping && ping > 0 ? monthlyRent / ping : null,
      floor,
      buildingType,
      rawLine: line,
    });
  }

  const summarize = (label: string, subset: Rental591Listing[]): Rental591RoomSummary => {
    const rents = subset.map((l) => l.monthlyRent).sort((a, b) => a - b);
    const perPings = subset
      .map((l) => l.rentPerPing)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    return {
      roomType: label,
      count: subset.length,
      min: rents.length > 0 ? rents[0] : null,
      q1: quantile(rents, 0.25),
      median: quantile(rents, 0.5),
      q3: quantile(rents, 0.75),
      max: rents.length > 0 ? rents[rents.length - 1] : null,
      medianPerPing: quantile(perPings, 0.5),
    };
  };

  const summaries: Rental591RoomSummary[] = [
    ...ROOM_TYPES_ORDER.map((rt) =>
      summarize(
        rt,
        listings.filter((l) => l.roomType === rt)
      )
    ),
    summarize('全部', listings),
  ];

  // Standard monthly rent distribution buckets (TWD/month)
  const bucketDefs: Array<{ label: string; min: number; max: number }> = [
    { label: '0–4,999', min: 0, max: 5000 },
    { label: '5,000–7,499', min: 5000, max: 7500 },
    { label: '7,500–9,999', min: 7500, max: 10000 },
    { label: '10,000–12,499', min: 10000, max: 12500 },
    { label: '12,500–14,999', min: 12500, max: 15000 },
    { label: '15,000–19,999', min: 15000, max: 20000 },
    { label: '20,000–24,999', min: 20000, max: 25000 },
    { label: '25,000–29,999', min: 25000, max: 30000 },
    { label: '30,000–39,999', min: 30000, max: 40000 },
    { label: '40,000 以上', min: 40000, max: Infinity },
  ];

  const buckets: Rental591Bucket[] = bucketDefs.map((b) => ({
    ...b,
    count: listings.filter(
      (l) => l.monthlyRent >= b.min && l.monthlyRent < b.max
    ).length,
  }));

  return {
    listings,
    duplicatesRemoved,
    summaries,
    buckets,
  };
}
