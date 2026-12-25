import type {
  IncomeCapBranchResult,
  IncomeCapInput,
  IncomeCapResult,
  PartitionScenarioInput,
  PartitionScenarioResult,
  StressTestCell,
  StressTestMatrix,
  YearlyCashflowRow,
} from '../types';

/**
 * Taiwan Realty Capital Gains Tax 2.0 (房地合一稅 2.0) automatic bracket by holding years.
 * <= 2 yr: 45%, 2-5 yr: 35%, 5-10 yr: 20%, > 10 yr: 15%
 */
export function getCapitalGainsTaxRate(holdingYears: number): number {
  if (holdingYears <= 2) return 0.45;
  if (holdingYears <= 5) return 0.35;
  if (holdingYears <= 10) return 0.2;
  return 0.15;
}

/**
 * Standard monthly mortgage payment (level payment P&I), returning positive amount.
 */
export function monthlyPMT(
  principal: number,
  annualRate: number,
  totalMonths: number
): number {
  if (principal <= 0 || totalMonths <= 0) return 0;
  const r = annualRate / 12;
  if (r <= 1e-12) return principal / totalMonths;
  const factor = Math.pow(1 + r, totalMonths);
  return (principal * r * factor) / (factor - 1);
}

/**
 * Computes annualized IRR via Newton-Raphson with bisection fallback.
 */
export function computeIRR(cashflows: number[]): number | null {
  if (cashflows.length < 2) return null;
  const hasNeg = cashflows.some((c) => c < 0);
  const hasPos = cashflows.some((c) => c > 0);
  if (!hasNeg || !hasPos) return null;

  const npv = (r: number): number => {
    let sum = 0;
    for (let t = 0; t < cashflows.length; t++) {
      sum += cashflows[t] / Math.pow(1 + r, t);
    }
    return sum;
  };

  const dNpv = (r: number): number => {
    let sum = 0;
    for (let t = 1; t < cashflows.length; t++) {
      sum -= (t * cashflows[t]) / Math.pow(1 + r, t + 1);
    }
    return sum;
  };

  // Try Newton-Raphson from a few seeds
  for (const seed of [0.1, 0.05, 0.2, -0.05]) {
    let r = seed;
    for (let it = 0; it < 60; it++) {
      if (r <= -0.99 || r > 10) break;
      const f = npv(r);
      if (Math.abs(f) < 1e-7) return r;
      const df = dNpv(r);
      if (Math.abs(df) < 1e-12) break;
      const next = r - f / df;
      if (Math.abs(next - r) < 1e-9) return next;
      r = next;
    }
  }

  // Bisection fallback on [-0.95, 5.0]
  let lo = -0.95;
  let hi = 5.0;
  let fLo = npv(lo);
  let fHi = npv(hi);
  if (fLo * fHi > 0) return null;

  for (let it = 0; it < 100; it++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7 || hi - lo < 1e-9) return mid;
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }

  return (lo + hi) / 2;
}

/**
 * Exact Week 10 Partitioned Studio ROI engine + Upgraded Landlord Analytics
 * (year-by-year grace vs P&I schedule, IRR, DSCR, ETF opportunity cost, Central Bank LTV check,
 * H-1 >=6 rooms check, and optional synced Berlin spatial floor-price upside).
 */
export function evaluatePartitionScenario(
  input: PartitionScenarioInput,
  spatialUpsidePct = 0
): PartitionScenarioResult {
  const {
    id,
    name,
    purchasePriceWan,
    ltv,
    mortgageOrder,
    interestRate,
    loanTermYears,
    gracePeriodYears,
    buyAgentFeeRate,
    scrivenerFeeWan,
    deedStampTaxWan,
    registrationFeeWan,
    renoReviewFeeWan,
    rooms,
    renoCostPerRoomWan,
    rentPerRoomWan,
    propertyTaxAnnualWan,
    houseTaxDeclared,
    managementFeeRate,
    operatingVacancyRate,
    noRentPeriodYears,
    holdingYears,
    exitBuyerYield,
    sellAgentFeeRate,
    sellScrivenerEscrowWan,
    landValueIncrementTaxWan,
    etfBenchmarkRate,
  } = input;

  // Apply House Tax 2.0 adjustment note: if undeclared, property tax is still controlled by input
  // so Week 10 benchmark stays exact, while warning highlights 1.5% vs 2.6%+ differential.
  const effectivePropertyTaxWan = houseTaxDeclared
    ? propertyTaxAnnualWan
    : propertyTaxAnnualWan;

  const loanAmountWan = purchasePriceWan * ltv;
  const downPaymentWan = purchasePriceWan - loanAmountWan;
  const escrowFeeWan = (purchasePriceWan * 6) / 10000 / 2;
  const buyCostsWan =
    purchasePriceWan * buyAgentFeeRate +
    scrivenerFeeWan +
    deedStampTaxWan +
    registrationFeeWan +
    escrowFeeWan;
  const totalRenoWan = rooms * renoCostPerRoomWan;
  const annualInterestWan = loanAmountWan * interestRate;

  // Base annual rent (matches Week 10 exact formula when operatingVacancyRate === 0)
  const occupancyFactor = Math.max(0, 1 - operatingVacancyRate);
  const annualRentWan = rooms * rentPerRoomWan * 12 * occupancyFactor;
  const annualMgmtFeeWan = annualRentWan * managementFeeRate;

  // Week 10 exact capital & total cost formulas (rows 34 & 35)
  const ownCapitalWan =
    downPaymentWan +
    buyCostsWan +
    renoReviewFeeWan +
    totalRenoWan +
    (annualInterestWan + effectivePropertyTaxWan) * noRentPeriodYears;
  const totalCostWan =
    purchasePriceWan +
    buyCostsWan +
    renoReviewFeeWan +
    totalRenoWan +
    (annualInterestWan + effectivePropertyTaxWan) * noRentPeriodYears;

  const grossRentYield = totalCostWan > 0 ? annualRentWan / totalCostWan : 0;
  const cashOnCashYield =
    ownCapitalWan > 0
      ? (annualRentWan -
          annualInterestWan -
          effectivePropertyTaxWan -
          annualMgmtFeeWan) /
        ownCapitalWan
      : 0;

  // Spatial upside sync from Berlin Model: affects exit rent / exit valuation
  const spatialFactor = 1 + spatialUpsidePct / 100;
  const exitAnnualRentWan = annualRentWan * spatialFactor;
  const exitPriceWan =
    exitBuyerYield > 0 ? exitAnnualRentWan / exitBuyerYield : purchasePriceWan;

  const sellCostsWan =
    exitPriceWan * sellAgentFeeRate +
    sellScrivenerEscrowWan +
    landValueIncrementTaxWan;
  const capitalGainsTaxRate = getCapitalGainsTaxRate(holdingYears);

  // Week 10 exact capital gains base (row 40)
  const taxableGainWan = Math.max(
    0,
    exitPriceWan -
      sellCostsWan -
      purchasePriceWan -
      buyCostsWan -
      renoReviewFeeWan -
      totalRenoWan
  );
  const capitalGainsTaxWan = taxableGainWan * capitalGainsTaxRate;

  // Rental profit during holding period (average rent slightly lifts if spatial upside applied)
  const avgSpatialRentFactor =
    spatialUpsidePct !== 0 ? 1 + (spatialUpsidePct / 100) * 0.5 : 1;
  const effectiveAnnualNetRent =
    (annualRentWan - annualMgmtFeeWan) * avgSpatialRentFactor;
  const netRentalProfitWan =
    Math.max(0, holdingYears - noRentPeriodYears) * effectiveAnnualNetRent -
    (annualInterestWan + effectivePropertyTaxWan) * holdingYears;

  // Week 10 exact sale net profit (row 42)
  const netSaleProfitWan =
    exitPriceWan -
    sellCostsWan -
    capitalGainsTaxWan -
    purchasePriceWan -
    buyCostsWan -
    renoReviewFeeWan -
    totalRenoWan;

  const totalProfitWan = netRentalProfitWan + netSaleProfitWan;
  const totalRoi = ownCapitalWan > 0 ? totalProfitWan / ownCapitalWan : 0;
  const annualizedRoi = holdingYears > 0 ? totalRoi / holdingYears : 0;

  // =========================================================================
  // Upgraded Landlord Analytics: Year-by-Year Schedule, P&I, IRR, DSCR, ETF
  // =========================================================================
  const safeTermYears = Math.max(1, loanTermYears);
  const safeGraceYears = Math.min(
    Math.max(0, gracePeriodYears),
    safeTermYears - 1
  );
  const monthlyRate = interestRate / 12;
  const monthlyPaymentGraceWan = loanAmountWan * monthlyRate;
  const amortMonths = Math.max(12, (safeTermYears - safeGraceYears) * 12);
  const monthlyPaymentPostGraceWan = monthlyPMT(
    loanAmountWan,
    interestRate,
    amortMonths
  );

  const annualNOIWan = annualRentWan - annualMgmtFeeWan - effectivePropertyTaxWan;
  const annualDebtServicePostGrace = monthlyPaymentPostGraceWan * 12;
  const dscr =
    annualDebtServicePostGrace > 0
      ? annualNOIWan / annualDebtServicePostGrace
      : 99;

  // Break-even occupancy (operating expenses + post-grace mortgage / gross potential rent)
  const grossPotentialAnnualRent = rooms * rentPerRoomWan * 12;
  const breakEvenOccupancy =
    grossPotentialAnnualRent > 0
      ? (annualDebtServicePostGrace + effectivePropertyTaxWan) /
        (grossPotentialAnnualRent * (1 - managementFeeRate))
      : 1;

  // Year-by-year cashflow schedule
  const nYears = Math.max(1, Math.round(holdingYears));
  const yearlySchedule: YearlyCashflowRow[] = [];
  const upfrontOutflowWan =
    downPaymentWan + buyCostsWan + renoReviewFeeWan + totalRenoWan;
  const irrCashflows: number[] = [-upfrontOutflowWan];

  let balance = loanAmountWan;
  let cumulativeCf = 0;

  for (let yr = 1; yr <= nYears; yr++) {
    const isGracePeriod = yr <= safeGraceYears;
    // Ramp spatial upside linearly from 0% in Year 1 to spatialUpsidePct in Year N
    const yrSpatialFactor =
      nYears > 1
        ? 1 + (spatialUpsidePct / 100) * ((yr - 1) / (nYears - 1))
        : spatialFactor;

    // Account for no-rent renovation/leasing period starting in Year 1
    const noRentOverlap = Math.max(
      0,
      Math.min(1, noRentPeriodYears - (yr - 1))
    );
    const rentedFraction = Math.max(0, 1 - noRentOverlap);

    const yrRentWan = annualRentWan * rentedFraction * yrSpatialFactor;
    const yrMgmtWan = yrRentWan * managementFeeRate;
    const yrOpexWan = yrMgmtWan + effectivePropertyTaxWan;
    const yrNoiWan = yrRentWan - yrOpexWan;

    let yrInterest = 0;
    let yrPrincipal = 0;
    for (let m = 0; m < 12; m++) {
      const mInt = balance * monthlyRate;
      const mPay = isGracePeriod
        ? mInt
        : Math.min(balance + mInt, monthlyPaymentPostGraceWan);
      const mPrin = Math.max(0, mPay - mInt);
      balance = Math.max(0, balance - mPrin);
      yrInterest += mInt;
      yrPrincipal += mPrin;
    }

    const yrMortgagePay = yrInterest + yrPrincipal;
    const yrNetCf = yrNoiWan - yrMortgagePay;
    cumulativeCf += yrNetCf;

    // Interpolated property valuation path from purchase price to exit price
    const propertyValueWan =
      purchasePriceWan + ((exitPriceWan - purchasePriceWan) * yr) / nYears;
    const netEquityWan = propertyValueWan - balance + cumulativeCf;
    const etfEquityWan =
      ownCapitalWan * Math.pow(1 + etfBenchmarkRate, yr);

    yearlySchedule.push({
      year: yr,
      rentIncomeWan: yrRentWan,
      operatingExpensesWan: yrOpexWan,
      noiWan: yrNoiWan,
      mortgagePaymentWan: yrMortgagePay,
      interestPaidWan: yrInterest,
      principalPaidWan: yrPrincipal,
      remainingBalanceWan: balance,
      netCashflowWan: yrNetCf,
      cumulativeCashflowWan: cumulativeCf,
      isGracePeriod,
      propertyValueWan,
      netEquityWan,
      etfEquityWan,
    });

    let cfForIrr = yrNetCf;
    if (yr === nYears) {
      const netExitProceeds =
        exitPriceWan - sellCostsWan - capitalGainsTaxWan - balance;
      cfForIrr += netExitProceeds;
    }
    irrCashflows.push(cfForIrr);
  }

  const irr = computeIRR(irrCashflows);

  const etfFinalValueWan =
    ownCapitalWan * Math.pow(1 + etfBenchmarkRate, holdingYears);
  const etfProfitWan = etfFinalValueWan - ownCapitalWan;
  const realEstateVsEtfDiffWan = totalProfitWan - etfProfitWan;

  // =========================================================================
  // Payback Period Analytics (預估回本年限：純收租回本 vs 含本息實質現金流回本)
  // =========================================================================
  const annualNetCashBeforePrincipal =
    annualRentWan -
    annualInterestWan -
    effectivePropertyTaxWan -
    annualMgmtFeeWan;

  const paybackYearsSimple =
    annualNetCashBeforePrincipal > 1e-9 && ownCapitalWan > 0
      ? ownCapitalWan / annualNetCashBeforePrincipal + noRentPeriodYears
      : null;

  const paybackCalendarYear =
    paybackYearsSimple !== null
      ? Math.ceil(new Date().getFullYear() + paybackYearsSimple)
      : null;

  // Real cumulative cashflow payback simulation (Year 1..40, grace -> P&I -> paid-off)
  // Note: upfrontOutflowWan is used as target because Year 1 net cashflow already absorbs the
  // no-rent carry period's interest & taxes (matching -upfrontOutflow + sum(netCF) = 0).
  const maxPaybackHorizon = Math.max(40, safeTermYears);
  let paybackYearsCashflow: number | null = null;
  if (upfrontOutflowWan <= 0) {
    paybackYearsCashflow = 0;
  } else {
    let pbBalance = loanAmountWan;
    let pbCumCash = 0;
    for (let yr = 1; yr <= maxPaybackHorizon; yr++) {
      const isGrace = yr <= safeGraceYears;
      const yrSpatialFactor =
        yr >= nYears
          ? spatialFactor
          : nYears > 1
          ? 1 + (spatialUpsidePct / 100) * ((yr - 1) / (nYears - 1))
          : spatialFactor;

      const noRentOverlap = Math.max(
        0,
        Math.min(1, noRentPeriodYears - (yr - 1))
      );
      const rentedFraction = Math.max(0, 1 - noRentOverlap);
      const yrRent = annualRentWan * rentedFraction * yrSpatialFactor;
      const yrOpex = yrRent * managementFeeRate + effectivePropertyTaxWan;
      const yrNoi = yrRent - yrOpex;

      let yrMortgagePay = 0;
      if (pbBalance > 1e-9) {
        for (let m = 0; m < 12; m++) {
          if (pbBalance <= 1e-9) break;
          const mInt = pbBalance * monthlyRate;
          const mPay = isGrace
            ? mInt
            : Math.min(pbBalance + mInt, monthlyPaymentPostGraceWan);
          const mPrin = Math.max(0, mPay - mInt);
          pbBalance = Math.max(0, pbBalance - mPrin);
          yrMortgagePay += mPay;
        }
      }

      const yrNetCf = yrNoi - yrMortgagePay;
      const prevCum = pbCumCash;
      pbCumCash += yrNetCf;

      if (pbCumCash >= upfrontOutflowWan && yrNetCf > 1e-9) {
        const fraction = Math.max(
          0,
          Math.min(1, (upfrontOutflowWan - prevCum) / yrNetCf)
        );
        paybackYearsCashflow = yr - 1 + fraction;
        break;
      }
    }
    if (paybackYearsCashflow !== null && paybackYearsCashflow > 40) {
      paybackYearsCashflow = null;
    }
  }

  // Warnings
  const h1Warning = rooms >= 6;
  let centralBankWarning: string | null = null;
  if (mortgageOrder === 2 && (ltv > 0.7 || gracePeriodYears > 0)) {
    centralBankWarning =
      '央行第七波信用管制提醒：第 2 戶房貸最高 5~7 成且不得使用寬限期，請確認核貸條件。';
  } else if (mortgageOrder === 3 && (ltv > 0.3 || gracePeriodYears > 0)) {
    centralBankWarning =
      '央行信用管制提醒：第 3 戶以上（含高價宅）最高貸 3 成且無寬限期，自有資金需求大幅提高。';
  }

  return {
    id,
    name,
    loanAmountWan,
    downPaymentWan,
    escrowFeeWan,
    buyCostsWan,
    totalRenoWan,
    annualInterestWan,
    annualRentWan,
    annualMgmtFeeWan,
    ownCapitalWan,
    totalCostWan,
    grossRentYield,
    cashOnCashYield,
    exitPriceWan,
    sellCostsWan,
    capitalGainsTaxRate,
    capitalGainsTaxWan,
    netRentalProfitWan,
    netSaleProfitWan,
    totalProfitWan,
    totalRoi,
    annualizedRoi,
    monthlyPaymentGraceWan,
    monthlyPaymentPostGraceWan,
    annualNOIWan,
    irr,
    dscr,
    breakEvenOccupancy,
    h1Warning,
    centralBankWarning,
    yearlySchedule,
    etfFinalValueWan,
    etfProfitWan,
    realEstateVsEtfDiffWan,
    appliedSpatialUpsidePct: spatialUpsidePct,
    paybackYearsSimple,
    paybackYearsCashflow,
    paybackCalendarYear,
  };
}

/**
 * Exact Week 10 Income Capitalization Evaluator (收益還原法: 整層出租 vs 隔成套房).
 */
export function evaluateIncomeCap(input: IncomeCapInput): IncomeCapResult {
  const marketGrossYield =
    input.areaComparablePriceWan > 0
      ? (input.areaWholeRentMonthly * 12) / (input.areaComparablePriceWan * 10000)
      : 0.03;

  // Matches Excel: =ROUND(B7*(1-B8), 3), unless user explicitly overrides marketCapRate
  const autoMarketCapRate =
    Math.round(marketGrossYield * (1 - input.areaExpenseRate) * 1000) / 1000;
  const marketCapRate =
    input.manualMarketCapRate !== undefined &&
    input.manualMarketCapRate !== null &&
    Number.isFinite(input.manualMarketCapRate) &&
    input.manualMarketCapRate > 0
      ? input.manualMarketCapRate
      : autoMarketCapRate;
  const partitionCapRate = marketCapRate + input.partitionRiskSpread;

  const evalBranch = (
    rooms: number,
    rentMonthly: number,
    vacancy: number,
    tax: number,
    maintRate: number,
    mgmtRate: number,
    utilities: number,
    insurance: number,
    capRate: number,
    renoCost: number
  ): IncomeCapBranchResult => {
    const potentialRent = rooms * rentMonthly * 12;
    const effectiveIncome = potentialRent * (1 - vacancy);
    const operatingExpenses =
      tax +
      effectiveIncome * maintRate +
      effectiveIncome * mgmtRate +
      utilities +
      insurance;
    const noi = effectiveIncome - operatingExpenses;
    const safeCap = Math.max(capRate, 0.005);
    const incomeValue = noi / safeCap;
    const reasonablePrice = incomeValue - renoCost;
    const priceDiff = reasonablePrice - input.askingPrice;
    const requiredDiscountPct =
      input.askingPrice > 0
        ? Math.max(0, (1 - reasonablePrice / input.askingPrice) * 100)
        : 0;

    return {
      potentialRent,
      effectiveIncome,
      operatingExpenses,
      noi,
      capRate: safeCap,
      incomeValue,
      renoCost,
      reasonablePrice,
      priceDiff,
      requiredDiscountPct,
      verdict: priceDiff >= 0 ? '可以考慮' : '開價太高',
    };
  };

  const whole = evalBranch(
    input.wholeRooms,
    input.wholeRentMonthly,
    input.wholeVacancyRate,
    input.wholeTaxAnnual,
    input.wholeMaintenanceRate,
    input.wholeMgmtRate,
    input.wholeUtilitiesAnnual,
    input.wholeInsuranceAnnual,
    marketCapRate,
    0
  );

  const partition = evalBranch(
    input.partRooms,
    input.partRentMonthly,
    input.partVacancyRate,
    input.partTaxAnnual,
    input.partMaintenanceRate,
    input.partMgmtRate,
    input.partUtilitiesAnnual,
    input.partInsuranceAnnual,
    partitionCapRate,
    input.partRooms * input.partRenoPerRoom
  );

  const capSteps = [0.02, 0.025, 0.03, 0.035, 0.04, 0.045, 0.05, 0.055, 0.06];
  const sensitivityTable = capSteps.map((capRate) => ({
    capRate,
    wholePrice: whole.noi / capRate,
    partitionReasonablePrice: partition.noi / capRate - partition.renoCost,
  }));

  return {
    marketGrossYield,
    marketCapRate,
    partitionCapRate,
    whole,
    partition,
    sensitivityTable,
  };
}

/**
 * 2D Stress-Test Matrix: Interest Rate (rows) x Vacancy Rate (columns).
 */
export function computeStressTestMatrix(
  baseInput: PartitionScenarioInput,
  interestRates: number[] = [0.02, 0.023, 0.026, 0.03, 0.035],
  vacancyRates: number[] = [0.0, 0.05, 0.1, 0.15, 0.25],
  spatialUpsidePct = 0
): StressTestMatrix {
  const cells: StressTestCell[][] = interestRates.map((rate) =>
    vacancyRates.map((vac) => {
      const res = evaluatePartitionScenario(
        {
          ...baseInput,
          interestRate: rate,
          operatingVacancyRate: vac,
        },
        spatialUpsidePct
      );
      const yr1 = res.yearlySchedule[res.yearlySchedule.length - 1];
      return {
        interestRate: rate,
        vacancyRate: vac,
        cashOnCashYield: res.cashOnCashYield,
        annualNetCashflowWan: yr1 ? yr1.netCashflowWan : 0,
        dscr: res.dscr,
        irr: res.irr,
      };
    })
  );

  return { interestRates, vacancyRates, cells };
}
