import type {
  IncomeCapResult,
  PartitionScenarioResult,
  PropertyCase,
  PropertyScoreResult,
  ScoringDiagnostic,
  ScoringDimensionDetail,
  ScoringWeights,
  SpatialUpsideSync,
  TownshipRecord,
} from '../types';
import { TAIWAN_LANDMARKS } from '../data/presets';
import { haversineKm } from './regionalEngine';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  cashflow: 25,
  valuationMargin: 20,
  locationDemand: 20,
  supplyResilience: 12,
  spatialUpside: 11,
  legalRisk: 12,
};

function clamp(v: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, v));
}

function statusFromScore(score: number): ScoringDimensionDetail['status'] {
  if (score >= 80) return 'excellent';
  if (score >= 65) return 'good';
  if (score >= 48) return 'caution';
  return 'risk';
}

/**
 * Computes the 6-dimension 0-100 Landlord Investment Health Score:
 * 1. cashflow (現金流與槓桿投報): CoC yield, gross yield, DSCR, IRR vs ETF
 * 2. valuationMargin (估價安全邊際): Asking price vs Income Cap reasonable price & market unit price
 * 3. locationDemand (區位與租客動能): Youth share, population/jobs, proximity to university/park
 * 4. supplyResilience (供給防禦力): Rental yield structure, room count competitiveness, vacancy buffer
 * 5. spatialUpside (空間均衡潛力): Berlin model floor-price upside + Infrastructure Tic-Tac-Toe expected value
 * 6. legalRisk (法規與建管風險): Independent house / downstairs consent, H-1 >=6 rooms, reno permit, illegal addition
 */
export function evaluatePropertyScore(
  propCase: PropertyCase,
  scenario: PartitionScenarioResult,
  incomeCap: IncomeCapResult,
  township?: TownshipRecord | null,
  spatialUpside?: SpatialUpsideSync | null,
  weights: ScoringWeights = DEFAULT_SCORING_WEIGHTS
): PropertyScoreResult {
  const diagnostics: ScoringDiagnostic[] = [];

  // 1. Cashflow & Leverage (0-100)
  // Benchmark from Week 10: Outer county gross yield >= 8%, Cash-on-Cash 12-15%, DSCR >= 1.25
  const grossScore = clamp((scenario.grossRentYield / 0.085) * 40, 0, 40);
  const cocScore = clamp((scenario.cashOnCashYield / 0.14) * 35, 0, 35);
  const dscrScore = clamp(((scenario.dscr - 0.8) / 0.7) * 25, 0, 25);
  const cashflowScore = clamp(Math.round(grossScore + cocScore + dscrScore));

  if (scenario.grossRentYield < 0.05) {
    diagnostics.push({
      severity: 'critical',
      title: '總價租金報酬率偏低',
      detail: `目前總成本毛投報僅 ${(scenario.grossRentYield * 100).toFixed(2)}%，遠低於中南部隔套 6~8% 經驗門檻，需議價或提高坪效。`,
    });
  } else if (scenario.grossRentYield >= 0.07) {
    diagnostics.push({
      severity: 'positive',
      title: '具備優秀收租投報水準',
      detail: `總成本毛投報達 ${(scenario.grossRentYield * 100).toFixed(2)}%、自有資金報酬率 ${(scenario.cashOnCashYield * 100).toFixed(1)}%，現金流支撐力強。`,
    });
  }

  if (scenario.dscr < 1.05) {
    diagnostics.push({
      severity: 'warning',
      title: '寬限期後本息攤還壓力大（DSCR < 1.05）',
      detail: `償債覆蓋率 DSCR 為 ${scenario.dscr.toFixed(2)}，寬限期結束後每月需還款 ${scenario.monthlyPaymentPostGraceWan.toFixed(2)} 萬，遇空置恐出現負現金流。`,
    });
  }

  if (scenario.realEstateVsEtfDiffWan < 0) {
    diagnostics.push({
      severity: 'warning',
      title: '風險調整後收益落後被動 ETF 基準',
      detail: `以自有資金 ${scenario.ownCapitalWan.toFixed(0)} 萬投入 5% 年化 ETF 相比，本方案總利潤少約 ${Math.abs(scenario.realEstateVsEtfDiffWan).toFixed(0)} 萬，應透過議價拉開超額報酬。`,
    });
  }

  // 2. Valuation Margin (0-100)
  const reasonableWan = Math.max(0, incomeCap.partition.reasonablePrice / 10000);
  const activeScenario = propCase.scenarios[propCase.activeScenarioIndex] ?? propCase.scenarios[0];
  const currentPriceWan = activeScenario?.purchasePriceWan ?? propCase.askingPriceWan;
  const priceRatio =
    currentPriceWan > 0 ? reasonableWan / currentPriceWan : 0;

  // If reasonable price >= purchase price => 80-100; 0.75 => 55; 0.5 => 25
  let valuationScore = clamp(Math.round(priceRatio * 82), 10, 96);

  // Bonus if land value backs up the property (especially for 透天厝!)
  const askingUnitPing =
    propCase.totalPing > 0 ? currentPriceWan / propCase.totalPing : 0;
  if (propCase.buildingType === '透天厝' && propCase.landPing >= 25) {
    valuationScore = clamp(valuationScore + 10);
    diagnostics.push({
      severity: 'info',
      title: '透天高地坪具土地保值底價',
      detail: `本案擁有 ${propCase.landPing.toFixed(1)} 坪獨立土地持分，雖然純收益還原合理價為 ${reasonableWan.toFixed(0)} 萬，但土地價值提供長期下檔保護。`,
    });
  } else if (priceRatio < 0.85) {
    diagnostics.push({
      severity: 'warning',
      title: '開價高於收益還原合理買價',
      detail: `依隔套 NOI 與風險加碼後 Cap Rate (${(incomeCap.partitionCapRate * 100).toFixed(2)}%) 換算，純收租合理買價約 ${reasonableWan.toFixed(0)} 萬，建議議價空間 ${Math.max(0, (1 - priceRatio) * 100).toFixed(1)}%。`,
    });
  }

  if (township && askingUnitPing > 0) {
    const mktDiffPct =
      (askingUnitPing / Math.max(township.saleUnitPriceMedian, 1) - 1) * 100;
    if (mktDiffPct > 25) {
      valuationScore = clamp(valuationScore - 8);
    } else if (mktDiffPct < -10) {
      valuationScore = clamp(valuationScore + 6);
    }
  }

  // 3. Location & Tenant Demand (0-100)
  let nearestLandmark = TAIWAN_LANDMARKS[0];
  let minLandmarkDist = Infinity;
  for (const lm of TAIWAN_LANDMARKS) {
    const d = haversineKm(propCase.lat, propCase.lng, lm.lat, lm.lng);
    if (d < minLandmarkDist) {
      minLandmarkDist = d;
      nearestLandmark = lm;
    }
  }

  const distScore =
    minLandmarkDist <= 1.2
      ? 45
      : minLandmarkDist <= 2.5
      ? 36
      : minLandmarkDist <= 5
      ? 26
      : 16;
  const youthScore = township
    ? clamp(((township.youthShare - 0.18) / 0.14) * 28, 8, 28)
    : 18;
  const scaleScore = township
    ? clamp((Math.log10(Math.max(township.population, 5000)) - 3.7) * 18, 8, 27)
    : 16;
  const locationDemandScore = clamp(
    Math.round(distScore + youthScore + scaleScore)
  );

  if (minLandmarkDist <= 2.0) {
    diagnostics.push({
      severity: 'positive',
      title: `緊鄰剛性租客引擎：${nearestLandmark.name}`,
      detail: `距 ${nearestLandmark.name} 僅約 ${minLandmarkDist.toFixed(2)} 公里（規模約 ${nearestLandmark.populationCount.toLocaleString()} 人），套房招租去化具備強勁學區／就業支撐。`,
    });
  }

  // 4. Supply Resilience (0-100)
  // Evaluates break-even occupancy cushion + rental per ping competitiveness
  const occupancyCushion = 1 - scenario.breakEvenOccupancy;
  const cushionScore = clamp((occupancyCushion / 0.45) * 55, 10, 55);
  const mktCap = township?.capRate ?? 0.028;
  const yieldSpread = scenario.grossRentYield - mktCap;
  const spreadScore = clamp((yieldSpread / 0.05) * 30, 5, 30);
  const densityScore =
    township && township.density > 2500
      ? 15
      : township && township.density > 1000
      ? 11
      : 7;
  const supplyResilienceScore = clamp(
    Math.round(cushionScore + spreadScore + densityScore)
  );

  // 5. Spatial Upside (0-100)
  // Combines Berlin model synced floor price % change + Infrastructure Tic-Tac-Toe expected value
  let spatialScore = 52;
  if (spatialUpside) {
    // +1% floor price -> +4.5 pts, -1% -> -4.5 pts
    spatialScore += clamp(spatialUpside.floorPricePct * 4.5, -25, 34);
    if (spatialUpside.floorPricePct > 1.5) {
      diagnostics.push({
        severity: 'positive',
        title: `量化空間均衡模型 (QSM) 顯示正向外溢（+${spatialUpside.floorPricePct.toFixed(2)}%）`,
        detail: `已套用 ${spatialUpside.townshipName} QSM 空間模擬結果，居住人口變動 ${spatialUpside.populationPct >= 0 ? '+' : ''}${spatialUpside.populationPct.toFixed(2)}%，有利中長期租金與退場估值。`,
      });
    }
  }

  // Factor in Infrastructure Tic-Tac-Toe near-term high-probability catalysts
  if (propCase.infraItems.length > 0) {
    const infraEv = propCase.infraItems.reduce((acc, item) => {
      const timeDiscount = 1 / (1 + Math.max(0, item.completionYears) * 0.15);
      return acc + item.probability * timeDiscount;
    }, 0);
    spatialScore += clamp(infraEv * 8, 0, 18);
  }
  const spatialUpsideScore = clamp(Math.round(spatialScore));

  // 6. Legal & Regulatory Risk (0-100, higher = safer)
  const lc = propCase.legalChecklist;
  const rooms = activeScenario?.rooms ?? propCase.targetRooms;
  let legalScore = 92;

  if (!lc.isIndependentHouse && !lc.hasDownstairsConsent) {
    legalScore -= 28;
    diagnostics.push({
      severity: 'critical',
      title: '集合住宅未取得直下層同意書風險',
      detail: '公寓／大樓增設兩間以上衛浴需依規定取得直下層所有權人同意書，否則無法合法申請室內裝修許可。',
    });
  } else if (lc.isIndependentHouse) {
    diagnostics.push({
      severity: 'positive',
      title: '獨立產權透天：免直下層同意書',
      detail: '透天厝整棟單一產權無樓下鄰居同意書門檻，規劃合法套房與管線配置彈性顯著高於公寓華廈。',
    });
  }

  if (rooms >= 6) {
    if (!lc.hasH1FireSafetyPlan) {
      legalScore -= 24;
      diagnostics.push({
        severity: 'critical',
        title: `隔間達 ${rooms} 間：觸發 H-1 類組公安申報門檻`,
        detail: '依內政部 107 年函釋，隔間 6 間以上或達 10 床位即屬 H-1 類組，需辦理建築物公共安全與消防申報並納入額外審查費用（建議編列 ≥30 萬）。',
      });
    } else {
      legalScore -= 8;
      diagnostics.push({
        severity: 'info',
        title: `已納管 H-1 公安申報（${rooms} 間）`,
        detail: '已將 6 間以上 H-1 類組消防、防火建材與定期公安申報納入規劃與預算。',
      });
    }
  }

  if (!lc.hasInteriorRenoPermit) legalScore -= 18;
  if (lc.hasIllegalAdditionRisk) {
    legalScore -= 16;
    diagnostics.push({
      severity: 'warning',
      title: '既有增建／違建潛在拆除風險',
      detail: '若套房收益高度依賴頂樓加蓋或法定空地違建，一旦遭檢舉即面臨強制拆除與投報崩跌。',
    });
  }
  if (!lc.zoningCompliant) legalScore -= 15;
  if (!lc.taxDeclaredForSubsidy) legalScore -= 5;
  if (scenario.centralBankWarning) {
    legalScore -= 6;
    diagnostics.push({
      severity: 'warning',
      title: '央行信用管制核貸成數風險',
      detail: scenario.centralBankWarning,
    });
  }

  const legalRiskScore = clamp(Math.round(legalScore));

  // Weighted total score
  const wSum =
    weights.cashflow +
    weights.valuationMargin +
    weights.locationDemand +
    weights.supplyResilience +
    weights.spatialUpside +
    weights.legalRisk;
  const norm = wSum > 0 ? wSum : 100;

  const dimensions: ScoringDimensionDetail[] = [
    {
      key: 'cashflow',
      label: '現金流投報',
      score: cashflowScore,
      weight: Math.round((weights.cashflow / norm) * 100),
      summary: `毛投報 ${(scenario.grossRentYield * 100).toFixed(1)}% / CoC ${(scenario.cashOnCashYield * 100).toFixed(1)}% / DSCR ${scenario.dscr.toFixed(2)}`,
      status: statusFromScore(cashflowScore),
    },
    {
      key: 'valuationMargin',
      label: '估價安全邊際',
      score: valuationScore,
      weight: Math.round((weights.valuationMargin / norm) * 100),
      summary: `收益還原合理價 ${reasonableWan.toFixed(0)} 萬 vs 買價 ${currentPriceWan.toFixed(0)} 萬`,
      status: statusFromScore(valuationScore),
    },
    {
      key: 'locationDemand',
      label: '區位租客動能',
      score: locationDemandScore,
      weight: Math.round((weights.locationDemand / norm) * 100),
      summary: `距 ${nearestLandmark.name} ${minLandmarkDist.toFixed(1)} km`,
      status: statusFromScore(locationDemandScore),
    },
    {
      key: 'supplyResilience',
      label: '供給防禦力',
      score: supplyResilienceScore,
      weight: Math.round((weights.supplyResilience / norm) * 100),
      summary: `損益兩平出租率 ${(scenario.breakEvenOccupancy * 100).toFixed(0)}%`,
      status: statusFromScore(supplyResilienceScore),
    },
    {
      key: 'spatialUpside',
      label: '空間均衡潛力',
      score: spatialUpsideScore,
      weight: Math.round((weights.spatialUpside / norm) * 100),
      summary: spatialUpside
        ? `QSM 空間樓價 ${spatialUpside.floorPricePct >= 0 ? '+' : ''}${spatialUpside.floorPricePct.toFixed(2)}%`
        : '尚未連動 QSM 空間模擬（依區域建設題材計分）',
      status: statusFromScore(spatialUpsideScore),
    },
    {
      key: 'legalRisk',
      label: '法規建管安全',
      score: legalRiskScore,
      weight: Math.round((weights.legalRisk / norm) * 100),
      summary:
        rooms >= 6
          ? `隔 ${rooms} 間（H-1 門檻）`
          : `隔 ${rooms} 間（低於 H-1 門檻）`,
      status: statusFromScore(legalRiskScore),
    },
  ];

  const totalScore = Math.round(
    (cashflowScore * weights.cashflow +
      valuationScore * weights.valuationMargin +
      locationDemandScore * weights.locationDemand +
      supplyResilienceScore * weights.supplyResilience +
      spatialUpsideScore * weights.spatialUpside +
      legalRiskScore * weights.legalRisk) /
      norm
  );

  let grade: PropertyScoreResult['grade'] = 'C';
  if (totalScore >= 85) grade = 'S';
  else if (totalScore >= 75) grade = 'A';
  else if (totalScore >= 62) grade = 'B';
  else if (totalScore >= 48) grade = 'C';
  else grade = 'D';

  let verdict: PropertyScoreResult['verdict'] = '議價後進場';
  let verdictColor: PropertyScoreResult['verdictColor'] = 'amber';
  if (totalScore >= 76 && legalRiskScore >= 55 && scenario.dscr >= 1.1) {
    verdict = '建議買進';
    verdictColor = 'emerald';
  } else if (totalScore < 54 || legalRiskScore < 40) {
    verdict = '建議觀望／放棄';
    verdictColor = 'rose';
  }

  // Blend income-cap price with land-backed floor (for 透天厝) to give realistic max offer recommendation
  const recommendedMaxPriceWan =
    propCase.buildingType === '透天厝' && propCase.landPing > 20
      ? Math.round(
          Math.max(reasonableWan, Math.min(propCase.askingPriceWan * 0.82, reasonableWan * 1.18))
        )
      : Math.round(reasonableWan);

  const requiredDiscountPct =
    propCase.askingPriceWan > 0
      ? Math.max(0, (1 - recommendedMaxPriceWan / propCase.askingPriceWan) * 100)
      : 0;

  return {
    totalScore,
    grade,
    verdict,
    verdictColor,
    recommendedMaxPriceWan,
    requiredDiscountPct,
    dimensions,
    diagnostics,
  };
}
