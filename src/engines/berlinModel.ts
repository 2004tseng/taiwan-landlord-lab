import type {
  BerlinBaselineCheck,
  BerlinComparisonResult,
  BerlinEquilibriumResult,
  BerlinInversionResult,
  BerlinParams,
  BerlinPolicyShock,
  BerlinPresetId,
  BerlinRegionInput,
  BerlinZoneComparison,
  MetroId,
  TownshipRecord,
  TravelTimesData,
} from '../types';

export const BERLIN_PRESETS: Record<
  BerlinPresetId,
  { label: string; description: string; params: BerlinParams }
> = {
  IGC_DEFAULT: {
    label: 'IGC.CSM (QSM) 基準預設',
    description: 'R 套件 IGC.CSM 量化空間均衡預設參數（δ、η、ρ 取自 ARSW 2015 Table V(1)）',
    params: {
      alpha: 0.7,
      beta: 0.7,
      epsilon: 7.0,
      kappa: 0.01,
      mu: 0.3,
      lam: 0.01,
      delta: 0.3585,
      eta: 0.1548,
      rho: 0.9094,
      etaSign: -1,
    },
  },
  ARSW_V1: {
    label: 'ARSW (2015) Table V(1)',
    description: 'Ahlfeldt et al. (2015) Econometrica 基準結構估計（α=0.80, β=0.75, ε=6.62, λ=0.0793）',
    params: {
      alpha: 0.8,
      beta: 0.75,
      epsilon: 6.62,
      kappa: 0.01,
      mu: 0.3,
      lam: 0.0793,
      delta: 0.3585,
      eta: 0.1548,
      rho: 0.9094,
      etaSign: -1,
    },
  },
  ARSW_V3: {
    label: 'ARSW (2015) Table V(3)',
    description: 'Ahlfeldt et al. (2015) 柏林圍牆歷史工具變數估計（ε=6.83, μ=0.25, λ=0.071, ρ=0.7595）',
    params: {
      alpha: 0.8,
      beta: 0.75,
      epsilon: 6.83,
      kappa: 0.01,
      mu: 0.25,
      lam: 0.071,
      delta: 0.3617,
      eta: 0.155,
      rho: 0.7595,
      etaSign: -1,
    },
  },
};

export const DEFAULT_BERLIN_PARAMS: BerlinParams = {
  ...BERLIN_PRESETS.IGC_DEFAULT.params,
};

function geomean(arr: number[]): number {
  let sumLog = 0;
  let count = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v > 0 && Number.isFinite(v)) {
      sumLog += Math.log(v);
      count++;
    }
  }
  return count > 0 ? Math.exp(sumLog / count) : 1;
}

function commutingShares(
  w: number[],
  d: number[][],
  epsilon: number
): { pi: number[][]; W: number[] } {
  const n = w.length;
  const pi: number[][] = new Array(n);
  const W: number[] = new Array(n);
  const wEps = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    wEps[j] = Math.pow(Math.max(w[j], 1e-15), epsilon);
  }

  for (let i = 0; i < n; i++) {
    const row = new Array<number>(n);
    let total = 0;
    const di = d[i];
    for (let j = 0; j < n; j++) {
      const val = wEps[j] * Math.pow(Math.max(di[j], 1e-15), -epsilon);
      row[j] = val;
      total += val;
    }
    const safeTotal = total > 0 ? total : 1e-30;
    for (let j = 0; j < n; j++) {
      row[j] /= safeTotal;
    }
    pi[i] = row;
    W[i] = Math.pow(safeTotal, 1 / epsilon);
  }

  return { pi, W };
}

function spillover(tau: number[][], density: number[], decay: number): number[] {
  const n = density.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    const ti = tau[i];
    for (let s = 0; s < n; s++) {
      acc += Math.exp(-decay * ti[s]) * density[s];
    }
    out[i] = Math.max(acc, 1e-15);
  }
  return out;
}

/**
 * Exact TypeScript port of ARSW (2015) / IGC.CSM `invert_model`.
 * Recovers unobserved productivity fundamentals (A, a), amenity fundamentals (B, b),
 * floor-space development density (phi), commercial share (theta), and wages (w).
 */
export function invertModel(
  region: BerlinRegionInput,
  params: BerlinParams = DEFAULT_BERLIN_PARAMS,
  options?: { nu?: number; tol?: number; maxiter?: number }
): BerlinInversionResult {
  const nu = options?.nu ?? 0.05;
  const tol = options?.tol ?? 1e-10;
  const maxiter = options?.maxiter ?? 10000;

  const n = region.H_R.length;
  const H_M = region.H_M.map((v) => Math.max(v, 1e-6));
  const Q_raw = region.Q.map((v) => Math.max(v, 1e-6));
  const K = region.K.map((v) => Math.max(v, 1e-6));
  const tau = region.tau.map((row) => row.slice());

  const sumHR = region.H_R.reduce((s, v) => s + Math.max(v, 1e-6), 0);
  const sumHM = H_M.reduce((s, v) => s + v, 0);
  const scaleFactor = sumHR > 0 ? sumHM / sumHR : 1;
  const H_R = region.H_R.map((v) => Math.max(v, 1e-6) * scaleFactor);

  const { alpha, beta, epsilon: eps, kappa, mu, lam, delta, eta, rho, etaSign } = params;

  const d: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    d[i] = new Array<number>(n);
    for (let j = 0; j < n; j++) {
      d[i][j] = Math.exp(kappa * tau[i][j]);
    }
  }

  // 1. Wage inversion loop
  let w = new Array<number>(n).fill(1);
  let pi: number[][] = [];
  let W: number[] = [];
  let iterations = 0;
  let converged = false;

  for (let it = 1; it <= maxiter; it++) {
    iterations = it;
    const res = commutingShares(w, d, eps);
    pi = res.pi;
    W = res.W;

    const H_M_model = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      const hr = H_R[i];
      const piRow = pi[i];
      for (let j = 0; j < n; j++) {
        H_M_model[j] += hr * piRow[j];
      }
    }

    let maxDiff = 0;
    const wNext = new Array<number>(n);
    for (let j = 0; j < n; j++) {
      const wNew = (H_M[j] * w[j]) / Math.max(H_M_model[j], 1e-15);
      const diff = Math.abs(w[j] - wNew);
      if (diff > maxDiff) maxDiff = diff;
      wNext[j] = (1 - nu) * w[j] + nu * wNew;
    }

    const gm = geomean(wNext);
    for (let j = 0; j < n; j++) {
      w[j] = wNext[j] / gm;
    }

    if (maxDiff <= tol) {
      converged = true;
      break;
    }
  }

  // Average income of residents in zone i
  const ybar = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < n; j++) {
      acc += pi[i][j] * w[j];
    }
    ybar[i] = acc;
  }

  // 2. Development density phi & commercial floor-space share theta
  const Q_mean = geomean(Q_raw);
  const Q_norm = Q_raw.map((v) => v / Q_mean);
  const phi = new Array<number>(n);
  const theta = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const L_M = (((1 - alpha) / alpha) * w[i] * H_M[i]) / Q_norm[i];
    const L_R = ((1 - beta) * ybar[i] * H_R[i]) / Q_norm[i];
    const L = L_M + L_R;
    phi[i] = L / Math.pow(K[i], 1 - mu);
    theta[i] = L > 0 ? L_M / L : 0.5;
  }

  // 3. Productivity A = a * Upsilon^lambda
  const empDensity = H_M.map((v, i) => v / K[i]);
  const upsilon = spillover(tau, empDensity, delta);
  const alphaConst = Math.pow(1 - alpha, 1 - alpha) * Math.pow(alpha, alpha);
  const A = new Array<number>(n);
  const a = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    A[i] = (Math.pow(Q_norm[i], 1 - alpha) * Math.pow(w[i], alpha)) / alphaConst;
    a[i] = H_M[i] > 0 ? A[i] / Math.pow(upsilon[i], lam) : 0;
  }

  // 4. Amenity B = b * Omega^(etaSign * eta)
  // Default IGC.CSM: etaSign = -1 => B = b * Omega^(-eta) => b = B * Omega^(+eta)
  // ARSW paper:      etaSign = +1 => B = b * Omega^(+eta) => b = B * Omega^(-eta)
  const resDensity = H_R.map((v, i) => v / K[i]);
  const omega = spillover(tau, resDensity, rho);
  const B = new Array<number>(n);
  const b = new Array<number>(n);
  let sumUEps = 0;

  for (let i = 0; i < n; i++) {
    B[i] = (Math.pow(H_R[i], 1 / eps) * Math.pow(Q_norm[i], 1 - beta)) / W[i];
    b[i] = H_R[i] > 0 ? B[i] * Math.pow(omega[i], -etaSign * eta) : 0;
    const u = (W[i] / Math.pow(Q_norm[i], 1 - beta)) * B[i];
    sumUEps += Math.pow(u, eps);
  }

  const U = Math.pow(sumUEps, 1 / eps);

  return {
    zoneIds: region.zoneIds.slice(),
    zoneNames: region.zoneNames.slice(),
    H_R,
    H_M,
    K,
    tau,
    w,
    Q: Q_norm,
    Q_mean,
    A,
    a,
    B,
    b,
    phi,
    theta,
    U,
    iterations,
    converged,
    scaleFactor,
  };
}

/**
 * Helper matching Colab's `faster_commute(tau, zones_from, zones_to, cut)` using 0-based indices.
 */
export function fasterCommute(
  tau: number[][],
  fromIndices: number[],
  toIndices: number[],
  cut: number
): number[][] {
  const next = tau.map((row) => row.slice());
  const mult = Math.max(0.05, 1 - cut);
  for (const i of fromIndices) {
    for (const j of toIndices) {
      if (i === j) continue;
      if (next[i] && next[i][j] !== undefined) next[i][j] *= mult;
      if (next[j] && next[j][i] !== undefined) next[j][i] *= mult;
    }
  }
  return next;
}

/**
 * Combines multiple stacked policy shocks (commute cuts, a/b/phi multipliers)
 * into counterfactual fundamentals before calling `solveModel`.
 */
export function applyShocks(
  base: BerlinInversionResult,
  shocks: BerlinPolicyShock[] = []
): { tau: number[][]; a: number[]; b: number[]; phi: number[] } {
  const n = base.H_R.length;
  let tau = base.tau.map((row) => row.slice());
  const a = base.a.slice();
  const b = base.b.slice();
  const phi = base.phi.slice();

  for (const shock of shocks) {
    if (shock.type === 'commute') {
      const from = shock.fromIndices ?? [];
      const to = shock.toIndices ?? [];
      if (from.length > 0 && to.length > 0) {
        for (const i of from) {
          for (const j of to) {
            if (i === j || i < 0 || i >= n || j < 0 || j >= n) continue;
            const wi = shock.weights?.[i] ?? 1;
            const wj = shock.weights?.[j] ?? 1;
            const effectiveCut = shock.pctChange * Math.min(1, (wi + wj) / 2);
            const mult = Math.max(0.05, 1 - effectiveCut);
            tau[i][j] *= mult;
            tau[j][i] *= mult;
          }
        }
      } else if (shock.zoneIndices && shock.zoneIndices.length >= 2) {
        // Corridor improvement: cut travel times pairwise among all impacted zones
        const zs = shock.zoneIndices;
        for (let idx1 = 0; idx1 < zs.length; idx1++) {
          for (let idx2 = idx1 + 1; idx2 < zs.length; idx2++) {
            const i = zs[idx1];
            const j = zs[idx2];
            if (i < 0 || i >= n || j < 0 || j >= n) continue;
            const wi = shock.weights?.[i] ?? 1;
            const wj = shock.weights?.[j] ?? 1;
            const effectiveCut = shock.pctChange * Math.min(1, (wi + wj) / 2);
            const mult = Math.max(0.05, 1 - effectiveCut);
            tau[i][j] *= mult;
            tau[j][i] *= mult;
          }
        }
      }
    } else if (shock.type === 'productivity') {
      const zs = shock.zoneIndices ?? [];
      for (const idx of zs) {
        if (idx >= 0 && idx < n) {
          const w = shock.weights?.[idx] ?? 1;
          a[idx] *= Math.max(0.05, 1 + shock.pctChange * w);
        }
      }
    } else if (shock.type === 'amenity') {
      const zs = shock.zoneIndices ?? [];
      for (const idx of zs) {
        if (idx >= 0 && idx < n) {
          const w = shock.weights?.[idx] ?? 1;
          b[idx] *= Math.max(0.05, 1 + shock.pctChange * w);
        }
      }
    } else if (shock.type === 'density') {
      const zs = shock.zoneIndices ?? [];
      for (const idx of zs) {
        if (idx >= 0 && idx < n) {
          const w = shock.weights?.[idx] ?? 1;
          phi[idx] *= Math.max(0.05, 1 + shock.pctChange * w);
        }
      }
    }
  }

  return { tau, a, b, phi };
}

/**
 * Exact TypeScript port of ARSW (2015) / IGC.CSM `solve_model` (closed-city equilibrium).
 * Includes divergence protection when etaSign === +1 (strong agglomeration).
 */
export function solveModel(
  base: BerlinInversionResult,
  shocks: BerlinPolicyShock[] = [],
  params: BerlinParams = DEFAULT_BERLIN_PARAMS,
  options?: {
    tauOverride?: number[][];
    aOverride?: number[];
    bOverride?: number[];
    phiOverride?: number[];
    zeta?: number;
    tol?: number;
    maxiter?: number;
  }
): BerlinEquilibriumResult {
  const zeta = options?.zeta ?? 0.95;
  const tol = options?.tol ?? 1e-10;
  const maxiter = options?.maxiter ?? 10000;

  const shocked = applyShocks(base, shocks);
  const tau = options?.tauOverride ?? shocked.tau;
  const a = options?.aOverride ?? shocked.a;
  const b = options?.bOverride ?? shocked.b;
  const phi = options?.phiOverride ?? shocked.phi;

  const n = base.H_R.length;
  const { alpha, beta, epsilon: eps, kappa, mu, lam, delta, eta, rho, etaSign } = params;
  const K = base.K;

  const d: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    d[i] = new Array<number>(n);
    for (let j = 0; j < n; j++) {
      d[i][j] = Math.exp(kappa * tau[i][j]);
    }
  }

  const L = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    L[i] = phi[i] * Math.pow(K[i], 1 - mu);
  }

  const H_bar = base.H_R.reduce((s, v) => s + v, 0);
  let share = base.H_R.map((v) => v / H_bar);
  let H_R = share.map((s) => s * H_bar);
  let w = base.w.slice();
  let Q = base.Q.slice();
  let theta = base.theta.slice();

  let H_M = new Array<number>(n).fill(0);
  let ybar = new Array<number>(n).fill(0);
  let A = new Array<number>(n).fill(0);
  let B = new Array<number>(n).fill(0);
  let pi: number[][] = [];
  let U = base.U;
  let iterations = 0;
  let converged = false;
  let diverged = false;
  let maxDiff = Infinity;

  for (let it = 1; it <= maxiter; it++) {
    iterations = it;

    // 1. Commuting choice -> employment & average resident income
    const res = commutingShares(w, d, eps);
    pi = res.pi;
    const W = res.W;

    H_M = new Array<number>(n).fill(0);
    ybar = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      const hr = H_R[i];
      const piRow = pi[i];
      let inc = 0;
      for (let j = 0; j < n; j++) {
        const p = piRow[j];
        H_M[j] += hr * p;
        inc += p * w[j];
      }
      ybar[i] = inc;
    }

    // 2. Externalities
    const empDensity = new Array<number>(n);
    const resDensity = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      empDensity[i] = H_M[i] / K[i];
      resDensity[i] = H_R[i] / K[i];
    }
    const upsilon = spillover(tau, empDensity, delta);
    const omega = spillover(tau, resDensity, rho);

    for (let i = 0; i < n; i++) {
      A[i] = a[i] * Math.pow(upsilon[i], lam);
      B[i] = b[i] * Math.pow(omega[i], etaSign * eta);
    }

    // 3. Residential location choice
    const uEps = new Array<number>(n);
    let sumUEps = 0;
    for (let i = 0; i < n; i++) {
      const u = (W[i] / Math.pow(Math.max(Q[i], 1e-15), 1 - beta)) * B[i];
      const ue = Math.pow(Math.max(u, 0), eps);
      uEps[i] = ue;
      sumUEps += ue;
    }

    if (!Number.isFinite(sumUEps) || sumUEps <= 0) {
      diverged = true;
      break;
    }

    const shareNew = uEps.map((v) => v / sumUEps);
    U = Math.pow(sumUEps, 1 / eps);

    // 4 & 5. Firms, wages, floor-space prices & commercial share
    const wNew = new Array<number>(n);
    const QNew = new Array<number>(n);
    const thetaNew = new Array<number>(n);
    let iterMaxDiff = 0;

    for (let i = 0; i < n; i++) {
      const L_M = Math.max(theta[i] * L[i], 1e-15);
      const hm = Math.max(H_M[i], 1e-15);
      const Y = A[i] * Math.pow(hm, alpha) * Math.pow(L_M, 1 - alpha);
      const q = ((1 - alpha) * Y) / L_M;
      wNew[i] = (alpha * Y) / hm;

      const L_R = Math.max((1 - theta[i]) * L[i], 1e-15);
      const Q_res = ((1 - beta) * ybar[i] * H_R[i]) / L_R;
      QNew[i] = a[i] > 0 ? q : b[i] > 0 ? Q_res : 0;
      thetaNew[i] = b[i] > 0 ? ((1 - alpha) * Y) / Math.max(q * L[i], 1e-15) : 1.0;

      if (
        !Number.isFinite(wNew[i]) ||
        !Number.isFinite(QNew[i]) ||
        !Number.isFinite(thetaNew[i]) ||
        wNew[i] <= 0 ||
        QNew[i] <= 0
      ) {
        diverged = true;
        break;
      }

      const dW = Math.abs(w[i] - wNew[i]);
      const dS = Math.abs(share[i] - shareNew[i]);
      const dQ = Math.abs(Q[i] - QNew[i]);
      const dT = Math.abs(theta[i] - thetaNew[i]);
      const localMax = Math.max(dW, dS, dQ, dT);
      if (localMax > iterMaxDiff) iterMaxDiff = localMax;
    }

    if (diverged) break;
    maxDiff = iterMaxDiff;

    // 6. Partial adjustment
    for (let i = 0; i < n; i++) {
      share[i] = zeta * share[i] + (1 - zeta) * shareNew[i];
      Q[i] = zeta * Q[i] + (1 - zeta) * QNew[i];
      w[i] = zeta * w[i] + (1 - zeta) * wNew[i];
      theta[i] = Math.min(0.999999, Math.max(0.000001, zeta * theta[i] + (1 - zeta) * thetaNew[i]));
      H_R[i] = share[i] * H_bar;
    }

    if (maxDiff <= tol) {
      converged = true;
      break;
    }
  }

  // Detect extreme corner collapse under +eta agglomeration
  if (!diverged && etaSign === 1) {
    const maxShare = Math.max(...share);
    if (maxShare > 0.85 && n >= 5) {
      diverged = !converged;
    }
  }

  return {
    H_R,
    H_M,
    w,
    Q,
    Q_real: Q.map((v) => v * base.Q_mean),
    theta,
    A,
    B,
    ybar,
    pi,
    U,
    iterations,
    converged,
    maxDiff,
    diverged,
  };
}

/**
 * Verifies that solving the model with unshocked inverted fundamentals reproduces observed data.
 */
export function verifyBaseline(
  base: BerlinInversionResult,
  baselineEq: BerlinEquilibriumResult
): BerlinBaselineCheck {
  const n = base.H_R.length;
  let maxRelError = 0;
  const rows = new Array(n);

  for (let i = 0; i < n; i++) {
    const Q_data = base.Q[i] * base.Q_mean;
    const Q_model = baselineEq.Q_real[i];
    const eHR = Math.abs(baselineEq.H_R[i] / base.H_R[i] - 1);
    const eHM = Math.abs(baselineEq.H_M[i] / base.H_M[i] - 1);
    const eQ = Math.abs(Q_model / Q_data - 1);
    const localErr = Math.max(eHR, eHM, eQ);
    if (localErr > maxRelError) maxRelError = localErr;

    rows[i] = {
      zoneId: base.zoneIds[i],
      zoneName: base.zoneNames[i],
      H_R_data: base.H_R[i],
      H_R_model: baselineEq.H_R[i],
      H_M_data: base.H_M[i],
      H_M_model: baselineEq.H_M[i],
      Q_data,
      Q_model,
    };
  }

  return {
    maxRelError,
    passed: maxRelError < 1e-6,
    rows,
  };
}

export function compareEquilibria(
  base: BerlinInversionResult,
  baselineEq: BerlinEquilibriumResult,
  scenarioEq: BerlinEquilibriumResult
): BerlinComparisonResult {
  const n = base.zoneIds.length;
  const zones: BerlinZoneComparison[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const pct = (next: number, prev: number) =>
      prev > 0 ? (next / prev - 1) * 100 : 0;

    zones[i] = {
      zoneId: base.zoneIds[i],
      zoneName: base.zoneNames[i],
      H_R_pct: pct(scenarioEq.H_R[i], baselineEq.H_R[i]),
      H_M_pct: pct(scenarioEq.H_M[i], baselineEq.H_M[i]),
      w_pct: pct(scenarioEq.w[i], baselineEq.w[i]),
      Q_pct: pct(scenarioEq.Q[i], baselineEq.Q[i]),
      B_pct: pct(scenarioEq.B[i], baselineEq.B[i]),
      A_pct: pct(scenarioEq.A[i], baselineEq.A[i]),
      H_R_base: baselineEq.H_R[i],
      H_R_new: scenarioEq.H_R[i],
      Q_base: baselineEq.Q_real[i],
      Q_new: scenarioEq.Q_real[i],
    };
  }

  const welfarePct =
    baselineEq.U > 0 ? (scenarioEq.U / baselineEq.U - 1) * 100 : 0;

  let warning: string | undefined;
  if (scenarioEq.diverged) {
    warning =
      '模型在目前參數（尤其是 +η 正向居住聚集力）下出現發散或極端集中，符合 ARSW (2015) p.2145 多重均衡現象，建議切回 -η 擁擠力或調降衝擊幅度。';
  } else if (!scenarioEq.converged) {
    warning = `求解於 ${scenarioEq.iterations} 次迭代後尚未完全達容忍誤差（目前誤差 ${scenarioEq.maxDiff.toExponential(2)}），結果僅供趨勢參考。`;
  }

  return {
    zones,
    welfarePct,
    converged: scenarioEq.converged,
    diverged: scenarioEq.diverged,
    iterations: scenarioEq.iterations,
    warning,
  };
}

function haversineKmLocal(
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
 * Estimates door-to-door commuting time (minutes) between any two Taiwan townships
 * using road circuity factor + speed scaling by distance.
 */
function estimateCommuteMinutes(a: TownshipRecord, b: TownshipRecord): number {
  if (a.townId === b.townId) {
    const radiusKm = Math.sqrt(Math.max(a.areaKm2, 1) / Math.PI);
    return Math.min(25, Math.max(8, 6 + radiusKm * 1.4));
  }
  const distKm = haversineKmLocal(a.lat, a.lng, b.lat, b.lng);
  const roadKm = distKm * 1.25;
  // Short trips ~32 km/h urban speed, medium ~50 km/h expressway, long ~75 km/h highway/rail
  const avgSpeedKmh = distKm < 12 ? 32 : distKm < 45 ? 48 : 72;
  const accessOverheadMin = 10;
  return Math.round((accessOverheadMin + (roadKm / avgSpeedKmh) * 60) * 10) / 10;
}

/**
 * Builds a BerlinRegionInput for ANY arbitrary subset of Taiwan's 368 townships,
 * using precomputed travel-time matrices when available or haversine road estimation as fallback.
 */
export function buildCustomSubmatrix(
  selectedTownships: TownshipRecord[],
  travelTimes?: TravelTimesData | null
): BerlinRegionInput {
  const n = selectedTownships.length;
  // Build lookup map from precomputed metro travel-time matrices if available
  const precomputedLookup = new Map<string, number>();
  if (travelTimes) {
    for (const metroMatrix of Object.values(travelTimes.metros)) {
      const mIds = metroMatrix.ids;
      for (let i = 0; i < mIds.length; i++) {
        for (let j = 0; j < mIds.length; j++) {
          precomputedLookup.set(`${mIds[i]}|${mIds[j]}`, metroMatrix.matrix[i][j]);
        }
      }
    }
  }

  const tau: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    tau[i] = new Array<number>(n);
    for (let j = 0; j < n; j++) {
      const key = `${selectedTownships[i].townId}|${selectedTownships[j].townId}`;
      const cached = precomputedLookup.get(key);
      tau[i][j] =
        cached !== undefined && cached > 0
          ? cached
          : estimateCommuteMinutes(selectedTownships[i], selectedTownships[j]);
    }
  }

  return {
    zoneIds: selectedTownships.map((t) => t.townId),
    zoneNames: selectedTownships.map((t) => t.fullName),
    H_R: selectedTownships.map((t) => Math.max(t.population / 1000, 0.5)),
    H_M: selectedTownships.map((t) => Math.max(t.totalEmployment / 1000, 0.2)),
    Q: selectedTownships.map((t) => Math.max(t.saleUnitPriceMedian, 5)),
    K: selectedTownships.map((t) => Math.max(t.areaKm2, 0.5)),
    tau,
  };
}

/**
 * Builds a BerlinRegionInput for one of the 6 Taiwan metro life-circles.
 */
export function buildMetroRegion(
  townships: TownshipRecord[],
  travelTimes: TravelTimesData | null,
  metroId: MetroId
): BerlinRegionInput {
  const byId = new Map(townships.map((t) => [t.townId, t]));
  const byFull = new Map(townships.map((t) => [t.fullName, t]));

  const metroMat = travelTimes?.metros?.[metroId];
  if (metroMat && metroMat.ids.length >= 2) {
    const matched: TownshipRecord[] = [];
    const matchedIndices: number[] = [];
    for (let i = 0; i < metroMat.ids.length; i++) {
      const rec = byId.get(metroMat.ids[i]) ?? byFull.get(metroMat.names[i]);
      if (rec) {
        matched.push(rec);
        matchedIndices.push(i);
      }
    }
    if (matched.length >= 2) {
      const tau = matchedIndices.map((rIdx) =>
        matchedIndices.map((cIdx) => metroMat.matrix[rIdx][cIdx])
      );
      return {
        zoneIds: matched.map((t) => t.townId),
        zoneNames: matched.map((t) => t.fullName),
        H_R: matched.map((t) => Math.max(t.population / 1000, 0.5)),
        H_M: matched.map((t) => Math.max(t.totalEmployment / 1000, 0.2)),
        Q: matched.map((t) => Math.max(t.saleUnitPriceMedian, 5)),
        K: matched.map((t) => Math.max(t.areaKm2, 0.5)),
        tau,
      };
    }
  }

  // Fallback: top 25 townships by population in this metro
  const subset = townships
    .filter((t) => t.metro === metroId)
    .sort((a, b) => b.population - a.population)
    .slice(0, 25);
  return buildCustomSubmatrix(subset, travelTimes);
}

/**
 * Builds a 22-county macro Taiwan BerlinRegionInput.
 */
export function buildCountyRegion(
  townships: TownshipRecord[],
  travelTimes: TravelTimesData | null
): BerlinRegionInput {
  const grouped = new Map<
    string,
    {
      county: string;
      pop: number;
      emp: number;
      area: number;
      priceWeighted: number;
      latSum: number;
      lngSum: number;
      count: number;
    }
  >();

  for (const t of townships) {
    const g = grouped.get(t.county) ?? {
      county: t.county,
      pop: 0,
      emp: 0,
      area: 0,
      priceWeighted: 0,
      latSum: 0,
      lngSum: 0,
      count: 0,
    };
    g.pop += t.population;
    g.emp += t.totalEmployment;
    g.area += t.areaKm2;
    g.priceWeighted += t.saleUnitPriceMedian * Math.max(t.population, 1);
    g.latSum += t.lat * Math.max(t.population, 1);
    g.lngSum += t.lng * Math.max(t.population, 1);
    g.count += 1;
    grouped.set(t.county, g);
  }

  const countyMat = travelTimes?.counties;
  const countyList = Array.from(grouped.values());

  if (countyMat && countyMat.names.length >= 2) {
    const ordered: typeof countyList = [];
    const indices: number[] = [];
    for (let i = 0; i < countyMat.names.length; i++) {
      const rec = grouped.get(countyMat.names[i]);
      if (rec) {
        ordered.push(rec);
        indices.push(i);
      }
    }
    if (ordered.length >= 2) {
      return {
        zoneIds: ordered.map((c) => c.county),
        zoneNames: ordered.map((c) => c.county),
        H_R: ordered.map((c) => Math.max(c.pop / 1000, 1)),
        H_M: ordered.map((c) => Math.max(c.emp / 1000, 1)),
        Q: ordered.map((c) => Math.max(c.priceWeighted / Math.max(c.pop, 1), 10)),
        K: ordered.map((c) => Math.max(c.area, 1)),
        tau: indices.map((r) => indices.map((c) => countyMat.matrix[r][c])),
      };
    }
  }

  const n = countyList.length;
  const tau: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    tau[i] = new Array<number>(n);
    const latI = countyList[i].latSum / Math.max(countyList[i].pop, 1);
    const lngI = countyList[i].lngSum / Math.max(countyList[i].pop, 1);
    for (let j = 0; j < n; j++) {
      if (i === j) {
        tau[i][j] = 20;
      } else {
        const latJ = countyList[j].latSum / Math.max(countyList[j].pop, 1);
        const lngJ = countyList[j].lngSum / Math.max(countyList[j].pop, 1);
        const dist = haversineKmLocal(latI, lngI, latJ, lngJ);
        tau[i][j] = Math.round((15 + (dist * 1.2) / 75 * 60) * 10) / 10;
      }
    }
  }

  return {
    zoneIds: countyList.map((c) => c.county),
    zoneNames: countyList.map((c) => c.county),
    H_R: countyList.map((c) => Math.max(c.pop / 1000, 1)),
    H_M: countyList.map((c) => Math.max(c.emp / 1000, 1)),
    Q: countyList.map((c) => Math.max(c.priceWeighted / Math.max(c.pop, 1), 10)),
    K: countyList.map((c) => Math.max(c.area, 1)),
    tau,
  };
}
