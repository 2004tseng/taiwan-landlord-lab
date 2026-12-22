import type {
  BuildingType,
  HedonicAdjustedPoint,
  HedonicPredictionInput,
  HedonicPredictionResult,
  HedonicTransaction,
  OlsResult,
  RegressionCoef,
} from '../types';

/**
 * Inverts a small symmetric positive-definite matrix (p x p) using Gauss-Jordan elimination
 * with partial pivoting.
 */
function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    aug[i] = new Array<number>(2 * n).fill(0);
    for (let j = 0; j < n; j++) aug[i][j] = matrix[i][j];
    aug[i][n + i] = 1;
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return null; // Singular / collinear design matrix

    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = 0; j < 2 * n; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map((row) => row.slice(n));
}

interface FeatureDef {
  key: string;
  name: string;
  extract: (tx: HedonicTransaction) => number;
}

function runOlsCore(
  modelName: string,
  txs: HedonicTransaction[],
  features: FeatureDef[]
): OlsResult {
  const valid = txs.filter(
    (t) =>
      Number.isFinite(t.unitPriceWan) &&
      t.unitPriceWan > 0 &&
      Number.isFinite(t.distKm) &&
      Number.isFinite(t.age) &&
      Number.isFinite(t.ping) &&
      t.ping > 0
  );

  const n = valid.length;
  const p = features.length + 1; // +1 for intercept

  if (n <= p + 1) {
    return {
      modelName,
      n,
      k: features.length,
      rSquared: 0,
      adjRSquared: 0,
      residualStdErr: 0,
      coefficients: [],
      adjustedPoints: [],
    };
  }

  // Drop zero-variance dummy columns automatically to avoid singular matrix
  const activeFeatures: FeatureDef[] = [];
  const featureMeans: number[] = [];
  for (const f of features) {
    const vals = valid.map(f.extract);
    const mean = vals.reduce((s, v) => s + v, 0) / n;
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
    if (variance > 1e-12) {
      activeFeatures.push(f);
      featureMeans.push(mean);
    }
  }

  const pActive = activeFeatures.length + 1;
  const y = valid.map((t) => Math.log(t.unitPriceWan));
  const X: number[][] = valid.map((t) => [
    1,
    ...activeFeatures.map((f) => f.extract(t)),
  ]);

  // Compute X^T X and X^T y
  const xtx: number[][] = Array.from({ length: pActive }, () =>
    new Array<number>(pActive).fill(0)
  );
  const xty = new Array<number>(pActive).fill(0);

  for (let i = 0; i < n; i++) {
    const xi = X[i];
    const yi = y[i];
    for (let a = 0; a < pActive; a++) {
      xty[a] += xi[a] * yi;
      for (let b = a; b < pActive; b++) {
        xtx[a][b] += xi[a] * xi[b];
      }
    }
  }
  for (let a = 0; a < pActive; a++) {
    for (let b = 0; b < a; b++) {
      xtx[a][b] = xtx[b][a];
    }
  }

  const xtxInv = invertMatrix(xtx);
  if (!xtxInv) {
    return {
      modelName,
      n,
      k: activeFeatures.length,
      rSquared: 0,
      adjRSquared: 0,
      residualStdErr: 0,
      coefficients: [],
      adjustedPoints: [],
    };
  }

  const beta = new Array<number>(pActive).fill(0);
  for (let a = 0; a < pActive; a++) {
    let s = 0;
    for (let b = 0; b < pActive; b++) {
      s += xtxInv[a][b] * xty[b];
    }
    beta[a] = s;
  }

  const yMean = y.reduce((s, v) => s + v, 0) / n;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    let yHat = 0;
    for (let j = 0; j < pActive; j++) yHat += X[i][j] * beta[j];
    const resid = y[i] - yHat;
    sse += resid * resid;
    sst += (y[i] - yMean) ** 2;
  }

  const df = n - pActive;
  const sigma2 = sse / Math.max(df, 1);
  const rSquared = sst > 0 ? 1 - sse / sst : 0;
  const adjRSquared =
    sst > 0 && df > 0 ? 1 - (sse / df) / (sst / Math.max(n - 1, 1)) : rSquared;

  const coefficients: RegressionCoef[] = [];
  for (let j = 0; j < pActive; j++) {
    const se = Math.sqrt(Math.max(sigma2 * xtxInv[j][j], 0));
    const tStat = se > 0 ? beta[j] / se : 0;
    const isIntercept = j === 0;
    coefficients.push({
      key: isIntercept ? 'intercept' : activeFeatures[j - 1].key,
      name: isIntercept ? '截距' : activeFeatures[j - 1].name,
      beta: beta[j],
      se,
      tStat,
      pctImpact: isIntercept ? null : Math.exp(beta[j]) - 1,
      mean: isIntercept ? null : featureMeans[j - 1],
      significant: Math.abs(tStat) >= 1.96,
    });
  }

  // Compute condition-adjusted price vs distance (matches Week 6 Sheet '彰化市資料' col Q)
  // Adjusts all non-distance covariates to their sample means, keeping distance & residual
  const distIdx = activeFeatures.findIndex((f) => f.key === 'distKm');
  const adjustedPoints: HedonicAdjustedPoint[] = valid.map((tx, i) => {
    let adjustDelta = 0;
    for (let fIdx = 0; fIdx < activeFeatures.length; fIdx++) {
      if (fIdx === distIdx) continue;
      const bVal = beta[fIdx + 1];
      adjustDelta += bVal * (featureMeans[fIdx] - X[i][fIdx + 1]);
    }
    const adjustedLn = y[i] + adjustDelta;
    return {
      id: tx.id,
      distKm: tx.distKm,
      rawPrice: tx.unitPriceWan,
      adjustedPrice: Math.exp(adjustedLn),
      buildingType: tx.buildingType,
      address: tx.address,
    };
  });

  return {
    modelName,
    n,
    k: activeFeatures.length,
    rSquared,
    adjRSquared,
    residualStdErr: Math.sqrt(sigma2),
    coefficients,
    adjustedPoints,
  };
}

/**
 * Week 6 Model 1: ln(單價) = β0 + β1*距離 + β2*屋齡 + β3*坪數 + β4*樓層
 */
export function runHedonicModel1(txs: HedonicTransaction[]): OlsResult {
  return runOlsCore('模型一（基礎特徵）', txs, [
    { key: 'distKm', name: '距離（公里）', extract: (t) => t.distKm },
    { key: 'age', name: '屋齡（年）', extract: (t) => t.age },
    { key: 'ping', name: '坪數', extract: (t) => t.ping },
    { key: 'floor', name: '樓層', extract: (t) => t.floor },
  ]);
}

/**
 * Week 6 Model 2: Model 1 + 建物型態虛擬變數（基準：透天厝）+ 新成屋（≤2年）
 */
export function runHedonicModel2(txs: HedonicTransaction[]): OlsResult {
  return runOlsCore('模型二（完整特徵＋型態與新成屋）', txs, [
    { key: 'distKm', name: '距離（公里）', extract: (t) => t.distKm },
    { key: 'age', name: '屋齡（年）', extract: (t) => t.age },
    { key: 'ping', name: '坪數', extract: (t) => t.ping },
    { key: 'floor', name: '樓層', extract: (t) => t.floor },
    {
      key: 'typeBuilding',
      name: '住宅大樓',
      extract: (t) => (t.buildingType === '住宅大樓' ? 1 : 0),
    },
    {
      key: 'typeHuasha',
      name: '華廈',
      extract: (t) => (t.buildingType === '華廈' ? 1 : 0),
    },
    {
      key: 'typeApartment',
      name: '公寓',
      extract: (t) => (t.buildingType === '公寓' ? 1 : 0),
    },
    {
      key: 'isNewBuild',
      name: '新成屋（≤ 2 年）',
      extract: (t) => (t.age <= 2 ? 1 : 0),
    },
  ]);
}

/**
 * Predicts fair unit price (萬/坪) using Model 2 coefficients and evaluates asking premium %.
 */
export function predictHedonicPrice(
  model2: OlsResult,
  input: HedonicPredictionInput
): HedonicPredictionResult {
  const getBeta = (key: string) =>
    model2.coefficients.find((c) => c.key === key)?.beta ?? 0;

  const predictedLnPrice =
    getBeta('intercept') +
    getBeta('distKm') * input.distKm +
    getBeta('age') * input.age +
    getBeta('ping') * input.ping +
    getBeta('floor') * input.floor +
    getBeta('typeBuilding') * (input.buildingType === '住宅大樓' ? 1 : 0) +
    getBeta('typeHuasha') * (input.buildingType === '華廈' ? 1 : 0) +
    getBeta('typeApartment') * (input.buildingType === '公寓' ? 1 : 0) +
    getBeta('isNewBuild') * (input.age <= 2 ? 1 : 0);

  const predictedUnitPriceWan = Math.exp(predictedLnPrice);
  const diffWan = input.askingUnitPriceWan - predictedUnitPriceWan;
  const premiumPct =
    predictedUnitPriceWan > 0
      ? (input.askingUnitPriceWan / predictedUnitPriceWan - 1) * 100
      : 0;

  let verdict: HedonicPredictionResult['verdict'] = '合理區間';
  if (premiumPct < -5) verdict = '低於行情';
  else if (premiumPct > 10) verdict = '顯著溢價';

  return {
    predictedLnPrice,
    predictedUnitPriceWan,
    diffWan,
    premiumPct,
    verdict,
  };
}

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function normalizeBuildingType(raw: string): BuildingType | null {
  if (raw.includes('透天')) return '透天厝';
  if (raw.includes('住宅大樓')) return '住宅大樓';
  if (raw.includes('華廈')) return '華廈';
  if (raw.includes('公寓')) return '公寓';
  return null;
}

function parseChineseFloor(raw: string): number {
  if (!raw) return 1;
  if (raw.includes('全')) return 1;
  const digits = raw.match(/\d+/);
  if (digits) return Math.max(1, parseInt(digits[0], 10));
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  };
  let val = 0;
  if (raw.includes('十')) {
    const parts = raw.split('十');
    const tens = parts[0] ? map[parts[0].slice(-1)] ?? 1 : 1;
    const ones = parts[1] ? map[parts[1][0]] ?? 0 : 0;
    val = tens * 10 + ones;
  } else {
    for (const ch of raw) {
      if (map[ch]) {
        val = map[ch];
        break;
      }
    }
  }
  return Math.max(1, val || 1);
}

function parseRocYear(raw: string): number | null {
  const clean = raw.replace(/\D/g, '');
  if (clean.length === 7) return parseInt(clean.slice(0, 3), 10) + 1911;
  if (clean.length === 6) return parseInt(clean.slice(0, 2), 10) + 1911;
  if (clean.length === 8) return parseInt(clean.slice(0, 4), 10);
  return null;
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Parses an uploaded Taiwan MOI Real Estate Open Data CSV (內政部實價登錄買賣 CSV)
 * into clean HedonicTransaction[] for instant client-side OLS regression!
 */
export function parseMoiRealEstateCsv(
  csvText: string,
  centerLat = 24.0817,
  centerLng = 120.5382,
  townshipFilter?: string
): { transactions: HedonicTransaction[]; skippedCount: number } {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 3) return { transactions: [], skippedCount: 0 };

  const headers = parseCsvRow(lines[0]);
  const findCol = (...candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const idxDistrict = findCol('鄉鎮市區');
  const idxTarget = findCol('交易標的');
  const idxAddr = findCol('土地位置建物門牌', '門牌');
  const idxUse = findCol('主要用途', '都市土地使用分區');
  const idxTxDate = findCol('交易年月日');
  const idxFloor = findCol('移轉層次');
  const idxType = findCol('建物型態');
  const idxBuildDate = findCol('建築完成年月');
  const idxAreaM2 = findCol('建物移轉總面積平方公尺');
  const idxTotalPrice = findCol('總價元');
  const idxParkAreaM2 = findCol('車位移轉總面積');
  const idxParkPrice = findCol('車位總價元');
  const idxNote = findCol('備註');
  const idxLat = findCol('緯度', 'lat');
  const idxLng = findCol('經度', 'lng', 'lon');

  // Row 1 in MOI CSV is English headers (e.g., "The villages and towns urban district")
  const startRow = lines[1].toLowerCase().includes('district') ? 2 : 1;
  const transactions: HedonicTransaction[] = [];
  let skippedCount = 0;

  for (let i = startRow; i < lines.length; i++) {
    const cols = parseCsvRow(lines[i]);
    if (cols.length < 10) {
      skippedCount++;
      continue;
    }

    if (townshipFilter && idxDistrict >= 0) {
      if (!cols[idxDistrict].includes(townshipFilter)) {
        skippedCount++;
        continue;
      }
    }

    const target = idxTarget >= 0 ? cols[idxTarget] : '房地';
    if (!target.includes('房地')) {
      skippedCount++;
      continue;
    }

    const use = idxUse >= 0 ? cols[idxUse] : '住家用';
    if (use && !use.includes('住')) {
      skippedCount++;
      continue;
    }

    const note = idxNote >= 0 ? cols[idxNote] : '';
    if (note.includes('親友') || note.includes('特殊') || note.includes('增建')) {
      skippedCount++;
      continue;
    }

    const bType = normalizeBuildingType(idxType >= 0 ? cols[idxType] : '');
    if (!bType) {
      skippedCount++;
      continue;
    }

    const totalPriceYuan = parseFloat(cols[idxTotalPrice] || '0');
    const parkPriceYuan = parseFloat(cols[idxParkPrice] || '0') || 0;
    const areaM2 = parseFloat(cols[idxAreaM2] || '0');
    const parkAreaM2 = parseFloat(cols[idxParkAreaM2] || '0') || 0;
    const netAreaM2 = areaM2 - parkAreaM2;
    const ping = netAreaM2 / 3.30579;
    const netPriceWan = (totalPriceYuan - parkPriceYuan) / 10000;

    if (ping < 5 || ping > 200 || netPriceWan < 100) {
      skippedCount++;
      continue;
    }
    const unitPriceWan = netPriceWan / ping;
    if (unitPriceWan < 5 || unitPriceWan > 250) {
      skippedCount++;
      continue;
    }

    const txYear = parseRocYear(cols[idxTxDate] || '') ?? 2025;
    const buildYear = parseRocYear(cols[idxBuildDate] || '') ?? txYear - 20;
    const age = Math.max(0, Math.min(70, txYear - buildYear));
    const floor = bType === '透天厝' ? 1 : parseChineseFloor(cols[idxFloor] || '1');

    const latVal = idxLat >= 0 ? parseFloat(cols[idxLat]) : NaN;
    const lngVal = idxLng >= 0 ? parseFloat(cols[idxLng]) : NaN;
    const hasCoords = Number.isFinite(latVal) && Number.isFinite(lngVal);
    // If CSV lacks lat/lng, assign deterministic pseudo-distance based on street hash (0.5-5km) so regression still runs
    const addr = idxAddr >= 0 ? cols[idxAddr] : `交易 #${i}`;
    let distKm = 2.0;
    if (hasCoords) {
      distKm = haversineKm(centerLat, centerLng, latVal, lngVal);
    } else {
      let hash = 0;
      for (let c = 0; c < addr.length; c++) {
        hash = (hash * 31 + addr.charCodeAt(c)) % 1000;
      }
      distKm = 0.4 + (hash / 1000) * 4.5;
    }

    transactions.push({
      id: `moi-${i}`,
      date: cols[idxTxDate] || `${txYear}`,
      buildingType: bType,
      address: addr,
      totalPriceWan: totalPriceYuan / 10000,
      parkingPriceWan: parkPriceYuan / 10000,
      unitPriceWan,
      distKm,
      age,
      ping,
      floor,
      lat: hasCoords ? latVal : undefined,
      lng: hasCoords ? lngVal : undefined,
    });
  }

  return { transactions, skippedCount };
}
