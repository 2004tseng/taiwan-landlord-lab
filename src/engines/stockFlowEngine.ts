import type {
  ResidualComparativeRow,
  ResidualLandInput,
  ResidualLandResult,
  RightsTransformOwner,
  StockFlowInput,
  StockFlowResult,
  StockFlowYearRow,
  UrbanRenewalInput,
  UrbanRenewalResult,
  UrbanRenewalSensitivityPoint,
} from '../types';

// ============================================================================
// 1. Week 10: McDonald & McMillen (2015) 20-Year Stock-Flow Rental Market Model
// ============================================================================

export const DEFAULT_STOCK_FLOW_INPUT: StockFlowInput = {
  initialStock: 10000,
  initialDemand: 9500,
  naturalVacancy: 0.05,
  depreciationRate: 0.02,
  interestRate: 0.03,
  constructionCostPerUnit: 1800000,
  demandElasticity: 0.5,
  rentAdjustSpeed: 2.0,
  newBuildResponse: 0.15,
  demandGrowthRate: 0,
  addedSupplyByYear: [
    500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
};

export const STOCK_FLOW_PRESETS: Record<
  string,
  { label: string; description: string; input: StockFlowInput }
> = {
  social_housing_500: {
    label: '+500 戶社宅供給衝擊（標準情境）',
    description: '第 1 年一次新增 500 戶出租住宅（占存量 5%），觀察租金與空置率回歸週期',
    input: { ...DEFAULT_STOCK_FLOW_INPUT },
  },
  redevelopment_wave: {
    label: '重劃區連續 3 年交屋潮',
    description: '第 1–3 年每年新增 350 戶投資客隔套與新成屋交屋供給',
    input: {
      ...DEFAULT_STOCK_FLOW_INPUT,
      addedSupplyByYear: [
        350, 350, 350, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ],
    },
  },
  demand_boom_2pct: {
    label: '產業進駐：需求年增 2%',
    description: '無外部供給衝擊，但園區就業帶動租屋需求每年成長 2%',
    input: {
      ...DEFAULT_STOCK_FLOW_INPUT,
      demandGrowthRate: 0.02,
      addedSupplyByYear: new Array<number>(20).fill(0),
    },
  },
  slow_supply_shock: {
    label: '高供給彈性過度建設（循環震盪）',
    description: '新建反應係數 0.45 搭配第 1 年 +500 戶，觀察蜘蛛網式週期震盪',
    input: {
      ...DEFAULT_STOCK_FLOW_INPUT,
      newBuildResponse: 0.45,
    },
  },
};

/**
 * Exact implementation of Week 10 Excel `存量流量` 20-year simulation.
 */
export function simulateStockFlow(input: StockFlowInput): StockFlowResult {
  const {
    initialStock,
    initialDemand,
    naturalVacancy,
    depreciationRate,
    interestRate,
    constructionCostPerUnit,
    demandElasticity,
    rentAdjustSpeed,
    newBuildResponse,
    demandGrowthRate,
    addedSupplyByYear,
  } = input;

  // McDonald Eq. 3: Long-run equilibrium rent
  const annualCapitalCost =
    constructionCostPerUnit * (interestRate + depreciationRate);
  const longRunEqRent = annualCapitalCost / 12 / Math.max(1 - naturalVacancy, 0.01);

  const rows: StockFlowYearRow[] = [];

  // Year 0 baseline
  const occ0 = Math.min(initialStock, initialDemand);
  const vac0 = initialStock > 0 ? 1 - occ0 / initialStock : naturalVacancy;
  rows.push({
    year: 0,
    addedSupply: 0,
    stock: initialStock,
    newConstruction: 0,
    monthlyRent: longRunEqRent,
    demandScale: initialDemand,
    occupiedUnits: occ0,
    vacancyRate: vac0,
    rentVsEqPct: 0,
    isEquilibrium: true,
  });

  let firstShockYear: number | null = null;
  for (let yr = 1; yr <= 20; yr++) {
    const added = addedSupplyByYear[yr - 1] ?? 0;
    if (added !== 0 && firstShockYear === null) {
      firstShockYear = yr;
    }
  }

  let minRent = longRunEqRent;
  let minRentYear = 0;
  let maxVacancy = vac0;
  let returnToEqYear: number | null = null;
  let total20YrNewBuild = 0;

  for (let yr = 1; yr <= 20; yr++) {
    const prev = rows[yr - 1];
    const addedSupply = addedSupplyByYear[yr - 1] ?? 0;

    // D_t = MAX(0, C_{t-1} * (depreciation + newBuildResponse * (E_{t-1}/EqRent - 1)))
    const newConstruction = Math.max(
      0,
      prev.stock *
        (depreciationRate + newBuildResponse * (prev.monthlyRent / longRunEqRent - 1))
    );
    // C_t = C_{t-1} * (1 - depreciation) + D_t + B_t
    const stock = Math.max(
      1,
      prev.stock * (1 - depreciationRate) + newConstruction + addedSupply
    );
    // E_t = E_{t-1} * (1 + rentAdjustSpeed * (naturalVacancy - H_{t-1}))
    const monthlyRent = Math.max(
      100,
      prev.monthlyRent * (1 + rentAdjustSpeed * (naturalVacancy - prev.vacancyRate))
    );
    // F_t = initialDemand * (1 + demandGrowthRate)^t
    const demandScale = initialDemand * Math.pow(1 + demandGrowthRate, yr);
    // G_t = MIN(C_t, F_t * (E_t / EqRent)^(-demandElasticity))
    const occupiedUnits = Math.min(
      stock,
      demandScale * Math.pow(monthlyRent / longRunEqRent, -demandElasticity)
    );
    const vacancyRate = 1 - occupiedUnits / stock;
    const rentVsEqPct = (monthlyRent / longRunEqRent - 1) * 100;

    const isEquilibrium =
      Math.abs(monthlyRent / longRunEqRent - 1) <= 0.01 &&
      Math.abs(vacancyRate - naturalVacancy) <= 0.005;

    if (monthlyRent < minRent) {
      minRent = monthlyRent;
      minRentYear = yr;
    }
    if (vacancyRate > maxVacancy) {
      maxVacancy = vacancyRate;
    }
    total20YrNewBuild += newConstruction;

    const shockStart = firstShockYear ?? 1;
    if (returnToEqYear === null && yr > shockStart && isEquilibrium) {
      returnToEqYear = yr;
    }

    rows.push({
      year: yr,
      addedSupply,
      stock,
      newConstruction,
      monthlyRent,
      demandScale,
      occupiedUnits,
      vacancyRate,
      rentVsEqPct,
      isEquilibrium,
    });
  }

  const last = rows[rows.length - 1];

  return {
    annualCapitalCost,
    longRunEqRent,
    rows,
    minRent,
    minRentYear,
    minRentVsEqPct: (minRent / longRunEqRent - 1) * 100,
    maxVacancy,
    firstShockYear,
    returnToEqYear,
    total20YrNewBuild,
    year20Stock: last.stock,
    year20Rent: last.monthlyRent,
  };
}

// ============================================================================
// 2. Week 5: Residual Land Value (剩餘法開發倒推地價 + 比較靜態)
// ============================================================================

export function computeResidualLandValue(
  input: ResidualLandInput
): ResidualLandResult {
  const buildableFloorPing =
    input.siteAreaPing * input.baseFar * (1 + input.farBonusRate);
  const salablePing = buildableFloorPing * input.salesPingFactor;
  const grossSalesWan = salablePing * input.expectedPricePerPingWan;
  const constructionCostWan = salablePing * input.constructionCostPerPingWan;
  const overheadCostWan = grossSalesWan * input.overheadRate;
  const developerProfitWan = grossSalesWan * input.developerProfitRate;
  const affordableLandTotalWan =
    grossSalesWan - constructionCostWan - overheadCostWan - developerProfitWan;

  const landPricePerPingWan =
    input.siteAreaPing > 0 ? affordableLandTotalWan / input.siteAreaPing : 0;
  const landPricePerFarPingWan =
    buildableFloorPing > 0 ? affordableLandTotalWan / buildableFloorPing : 0;
  const landShareOfSales =
    grossSalesWan > 0 ? affordableLandTotalWan / grossSalesWan : 0;
  const estimatedFloors =
    input.bcr > 0 ? (input.baseFar * (1 + input.farBonusRate)) / input.bcr : 0;

  return {
    buildableFloorPing,
    salablePing,
    grossSalesWan,
    constructionCostWan,
    overheadCostWan,
    developerProfitWan,
    affordableLandTotalWan,
    landPricePerPingWan,
    landPricePerFarPingWan,
    landShareOfSales,
    estimatedFloors,
  };
}

/**
 * Matches Week 5 Sheet `比較靜態` (房價 +/-10%, 營建 +20%, 容積獎勵 +20%, 容積率縮減).
 */
export function computeResidualComparativeStatics(
  baseInput: ResidualLandInput
): ResidualComparativeRow[] {
  const baseRes = computeResidualLandValue(baseInput);
  const scenarios: Array<{
    label: string;
    description: string;
    patch: Partial<ResidualLandInput>;
  }> = [
    { label: '基準情境', description: '現行參數設定', patch: {} },
    {
      label: '預期售價 +10%',
      description: '售價漲 10%（營建成本不動，地價槓桿放大）',
      patch: {
        expectedPricePerPingWan: baseInput.expectedPricePerPingWan * 1.1,
      },
    },
    {
      label: '預期售價 -10%',
      description: '售價跌 10%（檢視地價下行壓縮幅度）',
      patch: {
        expectedPricePerPingWan: baseInput.expectedPricePerPingWan * 0.9,
      },
    },
    {
      label: '營建成本 +20%',
      description: '缺工缺料導致營建單價上漲 20%',
      patch: {
        constructionCostPerPingWan: baseInput.constructionCostPerPingWan * 1.2,
      },
    },
    {
      label: '容積獎勵 +20%',
      description: '爭取危老／都更容積獎勵 +20%',
      patch: { farBonusRate: baseInput.farBonusRate + 0.2 },
    },
    {
      label: '容積率降為 80%',
      description: '比較不同分區容積管制對地價影響',
      patch: { baseFar: baseInput.baseFar * 0.8 },
    },
  ];

  return scenarios.map((sc) => {
    const res = computeResidualLandValue({ ...baseInput, ...sc.patch });
    const deltaLandPerPingPct =
      Math.abs(baseRes.landPricePerPingWan) > 1e-6
        ? (res.landPricePerPingWan / baseRes.landPricePerPingWan - 1) * 100
        : 0;
    return {
      label: sc.label,
      description: sc.description,
      result: res,
      deltaLandPerPingPct,
    };
  });
}

// ============================================================================
// 3. Week 12: Urban Renewal Rights Transformation (都更容積 + 權利變換 + 一坪換一坪)
// ============================================================================

export function computeUrbanRenewal(
  input: UrbanRenewalInput
): UrbanRenewalResult {
  const farFloorPing =
    input.siteAreaPing *
    input.baseFar *
    (1 + input.farBonusRate + input.farTransferRate);
  const salablePing = farFloorPing * input.salesPingFactor;
  const postTotalValueWan = salablePing * input.newPricePerPingWan;
  const constructionCostWan = salablePing * input.constructionCostPerPingWan;
  const overheadCostWan = postTotalValueWan * input.overheadRate;
  const developerProfitWan = postTotalValueWan * input.developerProfitRate;
  const sharedBurdenWan =
    constructionCostWan + overheadCostWan + developerProfitWan;
  const sharedBurdenRatio =
    postTotalValueWan > 0 ? sharedBurdenWan / postTotalValueWan : 1;
  const ownerAllocatedValueWan = postTotalValueWan - sharedBurdenWan;

  const existingTotalPing = input.existingUnits * input.existingPingPerUnit;
  const ownerReturnedTotalPing =
    input.newPricePerPingWan > 0
      ? ownerAllocatedValueWan / input.newPricePerPingWan
      : 0;
  const ownerReturnedPerUnitPing =
    input.existingUnits > 0
      ? ownerReturnedTotalPing / input.existingUnits
      : 0;
  const returnRatio =
    existingTotalPing > 0 ? ownerReturnedTotalPing / existingTotalPing : 0;

  // One-for-one break-even price formula (Week 12 Sheet '彰化試算' B28):
  // salablePing * (1 - overhead - profit) * P - salablePing * constructionCost = existingTotalPing * P
  const denom =
    salablePing * (1 - input.overheadRate - input.developerProfitRate) -
    existingTotalPing;
  const oneForOneBreakEvenPriceWan =
    denom > 0 ? (salablePing * input.constructionCostPerPingWan) / denom : null;

  // Price sensitivity curve: 30..90 萬/坪 (matching D4:D16 in Week 12 Excel)
  const salablePingMaxBonus =
    input.siteAreaPing *
    input.baseFar *
    (1 + 0.5 + input.farTransferRate) *
    input.salesPingFactor;

  const sensitivityCurve: UrbanRenewalSensitivityPoint[] = [];
  for (let price = 30; price <= 90; price += 5) {
    const netMarginPerPing =
      price * (1 - input.overheadRate - input.developerProfitRate) -
      input.constructionCostPerPingWan;
    const returnedPingCurrentBonus = (salablePing * netMarginPerPing) / price;
    const returnedPingMaxBonus =
      (salablePingMaxBonus * netMarginPerPing) / price;

    sensitivityCurve.push({
      pricePerPingWan: price,
      returnedPingCurrentBonus,
      returnedPingMaxBonus,
      existingTotalPing,
      returnRatioCurrent:
        existingTotalPing > 0 ? returnedPingCurrentBonus / existingTotalPing : 0,
      returnRatioMax:
        existingTotalPing > 0 ? returnedPingMaxBonus / existingTotalPing : 0,
    });
  }

  return {
    farFloorPing,
    salablePing,
    postTotalValueWan,
    constructionCostWan,
    overheadCostWan,
    developerProfitWan,
    sharedBurdenWan,
    sharedBurdenRatio,
    ownerAllocatedValueWan,
    existingTotalPing,
    ownerReturnedTotalPing,
    ownerReturnedPerUnitPing,
    returnRatio,
    oneForOneBreakEvenPriceWan,
    sensitivityCurve,
  };
}

/**
 * Matches Week 12 Sheet `權利變換` owner allocation & cash settlement (找補).
 */
export function computeRightsTransformation(
  postTotalValueWan: number,
  sharedBurdenWan: number,
  owners: RightsTransformOwner[]
) {
  const sharedBurdenRatio =
    postTotalValueWan > 0 ? sharedBurdenWan / postTotalValueWan : 0;
  const totalOwnerAllocatableWan = postTotalValueWan - sharedBurdenWan;
  const totalPreValue = owners.reduce((s, o) => s + o.preValueWan, 0);

  const allocations = owners.map((o) => {
    const share = totalPreValue > 0 ? o.preValueWan / totalPreValue : 0;
    const entitledValueWan = share * totalOwnerAllocatableWan;
    const settlementWan = entitledValueWan - o.selectedValueWan;
    return {
      ...o,
      share,
      entitledValueWan,
      settlementWan,
    };
  });

  return {
    postTotalValueWan,
    sharedBurdenWan,
    sharedBurdenRatio,
    totalOwnerAllocatableWan,
    allocations,
  };
}
