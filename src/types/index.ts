import type * as GeoJSON from 'geojson';

// ============================================================================
// 1. Taiwan 368 Township & Spatial Open-Data Types
// ============================================================================

export type MetroId =
  | 'north'
  | 'hsinchu'
  | 'central'
  | 'south_central'
  | 'south'
  | 'east_island';

export type SectorCode =
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L'
  | 'M'
  | 'N'
  | 'P'
  | 'Q'
  | 'R'
  | 'S';

export interface TownshipRecord {
  townId: string;
  county: string;
  town: string;
  fullName: string;
  metro: MetroId;
  lat: number;
  lng: number;
  population: number;
  areaKm2: number;
  density: number;
  youthShare: number;
  medianIncomeWan: number;
  avgWageWan: number;
  totalEmployment: number;
  sectors: Record<SectorCode, number | null>;
  censusExact: boolean;
  saleUnitPriceMedian: number;
  saleUnitPriceQ1: number;
  saleUnitPriceQ3: number;
  saleSampleCount: number;
  rentMonthlyMedian: number;
  rentStudioMedian: number;
  rentWholeMedian: number;
  rentPerPingMedian: number;
  rentSampleCount: number;
  grossYield: number;
  capRate: number;
  priceSource?: string;
}

export interface NationalSectorBaseline {
  totalEmployment: number;
  sectors: Record<SectorCode, number>;
}

export interface TravelTimesMatrix {
  ids: string[];
  names: string[];
  matrix: number[][];
}

export interface TravelTimesData {
  metros: Record<MetroId, TravelTimesMatrix>;
  counties: TravelTimesMatrix;
  provenance?: Record<string, unknown>;
}

export interface ProvenanceItem {
  key: string;
  label: string;
  agency: string;
  dataset: string;
  period: string;
  coverage: string;
  url?: string;
  notes?: string;
  isExactOfficial: boolean;
}

export interface DataProvenance {
  updatedAt: string;
  items: ProvenanceItem[];
  rawTownshipsProvenance?: Record<string, unknown>;
  rawTravelTimesProvenance?: Record<string, unknown>;
  rawHedonicProvenance?: Record<string, unknown>;
}

export interface FinancialAssumptionSource {
  id: string;
  category: '金融與房貸' | '稅制與法規' | '成本與報酬基準' | '空間與經濟模型';
  item: string;
  defaultValue: string;
  source: string;
  notes: string;
}

export interface BerlinDemoData {
  zoneIds: number[];
  names: string[];
  H_R: number[];
  H_M: number[];
  K: number[];
  Q: number[];
  tau: number[][];
  tauPolicy?: number[][];
}

export interface TaiwanDataset {
  townships: TownshipRecord[];
  nationalBaseline: NationalSectorBaseline;
  travelTimes: TravelTimesData;
  hedonicSample: HedonicTransaction[];
  berlinDemo: BerlinDemoData;
  townsGeoJson: GeoJSON.FeatureCollection | null;
  updatedAt: string;
  dataSources: string[];
  provenance: DataProvenance;
}

export interface LandmarkPOI {
  id: string;
  name: string;
  category: 'university' | 'science_park' | 'industrial_park' | 'transit';
  county: string;
  township: string;
  lat: number;
  lng: number;
  populationCount: number;
  description: string;
}

// ============================================================================
// 2. Property Case, Scenarios & Legal Checklist Types
// ============================================================================

export type BuildingType = '透天厝' | '住宅大樓' | '華廈' | '公寓';
export type MortgageOrder = 1 | 2 | 3;

export interface PartitionScenarioInput {
  id: string;
  name: string;
  purchasePriceWan: number;
  ltv: number;
  mortgageOrder: MortgageOrder;
  interestRate: number;
  loanTermYears: number;
  gracePeriodYears: number;
  buyAgentFeeRate: number;
  scrivenerFeeWan: number;
  deedStampTaxWan: number;
  registrationFeeWan: number;
  renoReviewFeeWan: number;
  rooms: number;
  renoCostPerRoomWan: number;
  rentPerRoomWan: number;
  propertyTaxAnnualWan: number;
  houseTaxDeclared: boolean;
  managementFeeRate: number;
  operatingVacancyRate: number;
  noRentPeriodYears: number;
  holdingYears: number;
  exitBuyerYield: number;
  sellAgentFeeRate: number;
  sellScrivenerEscrowWan: number;
  landValueIncrementTaxWan: number;
  etfBenchmarkRate: number;
}

export interface IncomeCapInput {
  areaWholeRentMonthly: number;
  areaComparablePriceWan: number;
  areaExpenseRate: number;
  partitionRiskSpread: number;
  /** Optional direct override for market Cap Rate (e.g. 0.024 for 2.4%). Null/undefined = auto-derive from comparable rent/price. */
  manualMarketCapRate?: number | null;
  wholeRooms: number;
  wholeRentMonthly: number;
  wholeVacancyRate: number;
  wholeTaxAnnual: number;
  wholeMaintenanceRate: number;
  wholeMgmtRate: number;
  wholeUtilitiesAnnual: number;
  wholeInsuranceAnnual: number;
  partRooms: number;
  partRentMonthly: number;
  partVacancyRate: number;
  partTaxAnnual: number;
  partMaintenanceRate: number;
  partMgmtRate: number;
  partUtilitiesAnnual: number;
  partInsuranceAnnual: number;
  partRenoPerRoom: number;
  askingPrice: number;
}

export interface LegalChecklistState {
  isIndependentHouse: boolean;
  hasDownstairsConsent: boolean;
  hasInteriorRenoPermit: boolean;
  hasH1FireSafetyPlan: boolean;
  hasIllegalAdditionRisk: boolean;
  zoningCompliant: boolean;
  taxDeclaredForSubsidy: boolean;
}

export interface InfraTicTacToeItem {
  id: string;
  name: string;
  completionYears: number;
  probability: number;
  rationale: string;
  source: string;
}

export interface SpatialUpsideSync {
  townshipName: string;
  townId?: string;
  floorPricePct: number;
  populationPct: number;
  wagePct?: number;
  sourceLabel?: string;
  appliedAt: string;
}

export interface PropertyCase {
  id: string;
  name: string;
  subtitle?: string;
  isBenchmark?: boolean;
  address: string;
  county: string;
  township: string;
  townId?: string;
  lat: number;
  lng: number;
  askingPriceWan: number;
  totalPing: number;
  mainPing: number;
  landPing: number;
  ageYears: number;
  floor: number;
  totalFloors: number;
  buildingType: BuildingType;
  originalLayout: string;
  zoningType: string;
  zoningFar: number;
  zoningBcr: number;
  distToCenterKm: number;
  targetRooms: number;
  targetRentPerRoomMonthly: number;
  scenarios: PartitionScenarioInput[];
  activeScenarioIndex: number;
  incomeCap: IncomeCapInput;
  legalChecklist: LegalChecklistState;
  infraItems: InfraTicTacToeItem[];
  notes?: string;
}

// ============================================================================
// 3. Finance Engine Result Types
// ============================================================================

export interface YearlyCashflowRow {
  year: number;
  rentIncomeWan: number;
  operatingExpensesWan: number;
  noiWan: number;
  mortgagePaymentWan: number;
  interestPaidWan: number;
  principalPaidWan: number;
  remainingBalanceWan: number;
  netCashflowWan: number;
  cumulativeCashflowWan: number;
  isGracePeriod: boolean;
  propertyValueWan: number;
  netEquityWan: number;
  etfEquityWan: number;
}

export interface PartitionScenarioResult {
  id: string;
  name: string;
  loanAmountWan: number;
  downPaymentWan: number;
  escrowFeeWan: number;
  buyCostsWan: number;
  totalRenoWan: number;
  annualInterestWan: number;
  annualRentWan: number;
  annualMgmtFeeWan: number;
  ownCapitalWan: number;
  totalCostWan: number;
  grossRentYield: number;
  cashOnCashYield: number;
  exitPriceWan: number;
  sellCostsWan: number;
  capitalGainsTaxRate: number;
  capitalGainsTaxWan: number;
  netRentalProfitWan: number;
  netSaleProfitWan: number;
  totalProfitWan: number;
  totalRoi: number;
  annualizedRoi: number;
  // Upgraded Landlord Analytics
  monthlyPaymentGraceWan: number;
  monthlyPaymentPostGraceWan: number;
  annualNOIWan: number;
  irr: number | null;
  dscr: number;
  breakEvenOccupancy: number;
  h1Warning: boolean;
  centralBankWarning: string | null;
  yearlySchedule: YearlyCashflowRow[];
  etfFinalValueWan: number;
  etfProfitWan: number;
  realEstateVsEtfDiffWan: number;
  appliedSpatialUpsidePct: number;
  /** Pure rental net-income payback period (years): ownCapital / (rent - interest - tax - mgmt) + noRentPeriodYears */
  paybackYearsSimple: number | null;
  /** Real cumulative cashflow payback period (years, max 40yr), factoring in grace period & P&I amortization */
  paybackYearsCashflow: number | null;
  /** Estimated calendar year when pure rental payback breaks even */
  paybackCalendarYear: number | null;
}

export interface IncomeCapBranchResult {
  potentialRent: number;
  effectiveIncome: number;
  operatingExpenses: number;
  noi: number;
  capRate: number;
  incomeValue: number;
  renoCost: number;
  reasonablePrice: number;
  priceDiff: number;
  requiredDiscountPct: number;
  verdict: '可以考慮' | '開價太高';
}

export interface IncomeCapResult {
  marketGrossYield: number;
  marketCapRate: number;
  partitionCapRate: number;
  whole: IncomeCapBranchResult;
  partition: IncomeCapBranchResult;
  sensitivityTable: Array<{
    capRate: number;
    wholePrice: number;
    partitionReasonablePrice: number;
  }>;
}

export interface StressTestCell {
  interestRate: number;
  vacancyRate: number;
  cashOnCashYield: number;
  annualNetCashflowWan: number;
  dscr: number;
  irr: number | null;
}

export interface StressTestMatrix {
  interestRates: number[];
  vacancyRates: number[];
  cells: StressTestCell[][];
}

// ============================================================================
// 4. Berlin Model (ARSW 2015 / IGC_CSM) Types
// ============================================================================

export type BerlinPresetId = 'IGC_DEFAULT' | 'ARSW_V1' | 'ARSW_V3';

export interface BerlinParams {
  alpha: number;
  beta: number;
  epsilon: number;
  kappa: number;
  mu: number;
  lam: number;
  delta: number;
  eta: number;
  rho: number;
  etaSign: -1 | 1;
}

export interface BerlinRegionInput {
  zoneIds: string[];
  zoneNames: string[];
  H_R: number[];
  H_M: number[];
  Q: number[];
  K: number[];
  tau: number[][];
}

export interface BerlinInversionResult {
  zoneIds: string[];
  zoneNames: string[];
  H_R: number[];
  H_M: number[];
  K: number[];
  tau: number[][];
  w: number[];
  Q: number[];
  Q_mean: number;
  A: number[];
  a: number[];
  B: number[];
  b: number[];
  phi: number[];
  theta: number[];
  U: number;
  iterations: number;
  converged: boolean;
  scaleFactor: number;
}

export interface BerlinEquilibriumResult {
  H_R: number[];
  H_M: number[];
  w: number[];
  Q: number[];
  Q_real: number[];
  theta: number[];
  A: number[];
  B: number[];
  ybar: number[];
  pi: number[][];
  U: number;
  iterations: number;
  converged: boolean;
  maxDiff: number;
  diverged: boolean;
}

export interface BerlinBaselineCheckRow {
  zoneId: string;
  zoneName: string;
  H_R_data: number;
  H_R_model: number;
  H_M_data: number;
  H_M_model: number;
  Q_data: number;
  Q_model: number;
}

export interface BerlinBaselineCheck {
  maxRelError: number;
  passed: boolean;
  rows: BerlinBaselineCheckRow[];
}

export type BerlinShockType = 'commute' | 'productivity' | 'amenity' | 'density';

export interface BerlinPolicyShock {
  id: string;
  label: string;
  type: BerlinShockType;
  fromIndices?: number[];
  toIndices?: number[];
  zoneIndices?: number[];
  /** Fractional change: e.g. 0.25 for +25% (or -25% travel time cut when type === 'commute') */
  pctChange: number;
  /** Optional per-zone weight (0..1) from GIS distance-decay overlay */
  weights?: Record<number, number>;
  source?: 'manual' | 'gis';
}

export interface BerlinZoneComparison {
  zoneId: string;
  zoneName: string;
  H_R_pct: number;
  H_M_pct: number;
  w_pct: number;
  Q_pct: number;
  B_pct: number;
  A_pct: number;
  H_R_base: number;
  H_R_new: number;
  Q_base: number;
  Q_new: number;
}

export interface BerlinComparisonResult {
  zones: BerlinZoneComparison[];
  welfarePct: number;
  converged: boolean;
  diverged: boolean;
  iterations: number;
  warning?: string;
}

// ============================================================================
// 5. Hedonic OLS Regression Engine Types
// ============================================================================

export interface HedonicTransaction {
  id: string | number;
  date: string;
  buildingType: BuildingType;
  address: string;
  totalPriceWan: number;
  parkingPriceWan: number;
  unitPriceWan: number;
  distKm: number;
  age: number;
  ping: number;
  floor: number;
  lat?: number;
  lng?: number;
}

export interface RegressionCoef {
  key: string;
  name: string;
  beta: number;
  se: number;
  tStat: number;
  pctImpact: number | null;
  mean: number | null;
  significant: boolean;
}

export interface HedonicAdjustedPoint {
  id: string | number;
  distKm: number;
  rawPrice: number;
  adjustedPrice: number;
  buildingType: BuildingType;
  address: string;
}

export interface OlsResult {
  modelName: string;
  n: number;
  k: number;
  rSquared: number;
  adjRSquared: number;
  residualStdErr: number;
  coefficients: RegressionCoef[];
  adjustedPoints: HedonicAdjustedPoint[];
}

export interface HedonicPredictionInput {
  distKm: number;
  age: number;
  ping: number;
  floor: number;
  buildingType: BuildingType;
  askingUnitPriceWan: number;
}

export interface HedonicPredictionResult {
  predictedLnPrice: number;
  predictedUnitPriceWan: number;
  diffWan: number;
  premiumPct: number;
  verdict: '低於行情' | '合理區間' | '顯著溢價';
}

// ============================================================================
// 6. Stock-Flow, Residual Land Value & Urban Renewal Types
// ============================================================================

export interface StockFlowInput {
  initialStock: number;
  initialDemand: number;
  naturalVacancy: number;
  depreciationRate: number;
  interestRate: number;
  constructionCostPerUnit: number;
  demandElasticity: number;
  rentAdjustSpeed: number;
  newBuildResponse: number;
  demandGrowthRate: number;
  /** Length-20 array (year 1..20) of exogenous added rental supply units */
  addedSupplyByYear: number[];
}

export interface StockFlowYearRow {
  year: number;
  addedSupply: number;
  stock: number;
  newConstruction: number;
  monthlyRent: number;
  demandScale: number;
  occupiedUnits: number;
  vacancyRate: number;
  rentVsEqPct: number;
  isEquilibrium: boolean;
}

export interface StockFlowResult {
  annualCapitalCost: number;
  longRunEqRent: number;
  rows: StockFlowYearRow[];
  minRent: number;
  minRentYear: number;
  minRentVsEqPct: number;
  maxVacancy: number;
  firstShockYear: number | null;
  returnToEqYear: number | null;
  total20YrNewBuild: number;
  year20Stock: number;
  year20Rent: number;
}

export interface ResidualLandInput {
  siteAreaPing: number;
  baseFar: number;
  farBonusRate: number;
  bcr: number;
  salesPingFactor: number;
  expectedPricePerPingWan: number;
  constructionCostPerPingWan: number;
  overheadRate: number;
  developerProfitRate: number;
}

export interface ResidualLandResult {
  buildableFloorPing: number;
  salablePing: number;
  grossSalesWan: number;
  constructionCostWan: number;
  overheadCostWan: number;
  developerProfitWan: number;
  affordableLandTotalWan: number;
  landPricePerPingWan: number;
  landPricePerFarPingWan: number;
  landShareOfSales: number;
  estimatedFloors: number;
}

export interface ResidualComparativeRow {
  label: string;
  description: string;
  result: ResidualLandResult;
  deltaLandPerPingPct: number;
}

export interface RightsTransformOwner {
  name: string;
  preValueWan: number;
  selectedValueWan: number;
}

export interface UrbanRenewalInput {
  siteAreaPing: number;
  baseFar: number;
  farBonusRate: number;
  farTransferRate: number;
  salesPingFactor: number;
  newPricePerPingWan: number;
  constructionCostPerPingWan: number;
  overheadRate: number;
  developerProfitRate: number;
  existingUnits: number;
  existingPingPerUnit: number;
}

export interface UrbanRenewalSensitivityPoint {
  pricePerPingWan: number;
  returnedPingCurrentBonus: number;
  returnedPingMaxBonus: number;
  existingTotalPing: number;
  returnRatioCurrent: number;
  returnRatioMax: number;
}

export interface UrbanRenewalResult {
  farFloorPing: number;
  salablePing: number;
  postTotalValueWan: number;
  constructionCostWan: number;
  overheadCostWan: number;
  developerProfitWan: number;
  sharedBurdenWan: number;
  sharedBurdenRatio: number;
  ownerAllocatedValueWan: number;
  existingTotalPing: number;
  ownerReturnedTotalPing: number;
  ownerReturnedPerUnitPing: number;
  returnRatio: number;
  oneForOneBreakEvenPriceWan: number | null;
  sensitivityCurve: UrbanRenewalSensitivityPoint[];
}

// ============================================================================
// 7. Regional Economics (LQ, Multiplier, Labor, Gravity, 591 Parser) Types
// ============================================================================

export interface SectorLQRow {
  code: SectorCode;
  name: string;
  localEmployment: number | null;
  nationalEmployment: number;
  localShare: number | null;
  nationalShare: number;
  lq: number | null;
  basicEmployment: number;
  isConfidential: boolean;
}

export interface EconomicBaseResult {
  regionName: string;
  totalEmployment: number;
  basicEmployment: number;
  nonBasicEmployment: number;
  multiplier: number;
  localSpendShare: number;
  topSectors: SectorLQRow[];
  allSectors: SectorLQRow[];
  rounds: Array<{ round: number; addedJobs: number; cumulativeJobs: number }>;
}

export interface LaborMarketInput {
  baseEmployment: number;
  baseWage: number;
  newExportJobs: number;
  multiplier: number;
  demandElasticity: number;
  supplyElasticity: number;
  inMigrantShare: number;
  workersPerHousehold: number;
  renterShare: number;
}

export interface LaborMarketResult {
  demandShiftPct: number;
  wageChangePct: number;
  employmentChangePct: number;
  newWage: number;
  newEmployment: number;
  multiplierOnlyJobs: number;
  equilibriumAddedJobs: number;
  inMigrantWorkers: number;
  newRentalHouseholds: number;
  curves: Array<{
    wage: number;
    oldDemand: number;
    newDemand: number;
    supply: number;
  }>;
}

export interface CommutingGravityZone {
  id: string;
  name: string;
  wageWan: number;
  residentsWan: number;
}

export interface CommutingGravityInput {
  zones: CommutingGravityZone[];
  tau: number[][];
  epsilon: number;
  kappa: number;
}

export interface CommutingGravityResult {
  pi: number[][];
  accessibilityW: number[];
  workersByZone: number[];
}

export type RentalRoomType =
  | '雅房'
  | '獨立套房'
  | '分租套房'
  | '1房'
  | '2房'
  | '3房'
  | '4房以上';

export interface Rental591Listing {
  id: string;
  roomType: RentalRoomType;
  monthlyRent: number;
  ping: number | null;
  rentPerPing: number | null;
  floor: string;
  buildingType: string;
  rawLine: string;
}

export interface Rental591RoomSummary {
  roomType: string;
  count: number;
  min: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  max: number | null;
  medianPerPing: number | null;
}

export interface Rental591Bucket {
  label: string;
  min: number;
  max: number;
  count: number;
}

export interface Rental591Analysis {
  listings: Rental591Listing[];
  duplicatesRemoved: number;
  summaries: Rental591RoomSummary[];
  buckets: Rental591Bucket[];
}

// ============================================================================
// 8. Property Investment Scoring Engine Types
// ============================================================================

export type ScoringWeightPresetId =
  | 'balanced'
  | 'cashflow'
  | 'appreciation'
  | 'defensive';

export interface ScoringWeights {
  cashflow: number;
  valuationMargin: number;
  locationDemand: number;
  supplyResilience: number;
  spatialUpside: number;
  legalRisk: number;
}

export interface ScoringDimensionDetail {
  key: keyof ScoringWeights;
  label: string;
  score: number;
  weight: number;
  summary: string;
  status: 'excellent' | 'good' | 'caution' | 'risk';
}

export interface ScoringDiagnostic {
  severity: 'positive' | 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
}

export interface PropertyScoreResult {
  totalScore: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  verdict: '建議買進' | '議價後進場' | '建議觀望／放棄';
  verdictColor: 'emerald' | 'amber' | 'rose';
  recommendedMaxPriceWan: number;
  requiredDiscountPct: number;
  dimensions: ScoringDimensionDetail[];
  diagnostics: ScoringDiagnostic[];
}

// ============================================================================
// 9. GIS Parser & Spatial Overlay Types
// ============================================================================

export type GisLayerShockType = 'commute' | 'amenity' | 'productivity' | 'density';

export interface ParsedGisLayer {
  fileName: string;
  format: 'kml' | 'kmz' | 'shp' | 'geojson';
  geojson: GeoJSON.FeatureCollection;
  featureCount: number;
  geometryTypes: string[];
  bounds: [[number, number], [number, number]] | null;
}

export interface TownshipOverlayMatch {
  townId: string;
  fullName: string;
  county: string;
  town: string;
  distanceKm: number;
  weight: number;
  intersects: boolean;
}

export interface GisOverlayResult {
  matchedTownships: TownshipOverlayMatch[];
  shockVectorByTownId: Record<string, number>;
  shockSummary: string;
}

export type TaiwanGeocodePrecision =
  | 'exact'
  | 'street'
  | 'landmark'
  | 'township';

export interface TaiwanGeocodeResult {
  query: string;
  normalizedAddress: string;
  displayName: string;
  shortLabel: string;
  lat: number;
  lng: number;
  township: TownshipRecord;
  precision: TaiwanGeocodePrecision;
  precisionLabel: '精準門牌' | '路段定位' | '地標定位' | '鄉鎮中心';
  source: 'nominatim' | 'landmark' | 'township_fallback';
}
