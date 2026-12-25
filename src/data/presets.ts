import type {
  FinancialAssumptionSource,
  LandmarkPOI,
  MetroId,
  PartitionScenarioInput,
  PropertyCase,
  ScoringWeightPresetId,
  ScoringWeights,
  TownshipRecord,
} from '../types';
import { haversineKm, SECTOR_NAMES } from '../engines/regionalEngine';

export { SECTOR_NAMES };

export const METRO_LABELS: Record<MetroId, { name: string; subtitle: string }> = {
  central: { name: '中彰投生活圈', subtitle: '臺中市・彰化縣・南投縣' },
  north: { name: '北北基桃生活圈', subtitle: '臺北・新北・基隆・桃園' },
  hsinchu: { name: '桃竹苗生活圈', subtitle: '桃園・新竹縣市・苗栗縣' },
  south_central: { name: '雲嘉南生活圈', subtitle: '雲林・嘉義縣市・臺南市' },
  south: { name: '高屏生活圈', subtitle: '高雄市・屏東縣' },
  east_island: { name: '宜花東離島', subtitle: '宜蘭・花蓮・臺東・澎金馬' },
};

export const FINANCIAL_ASSUMPTION_SOURCES: FinancialAssumptionSource[] = [
  {
    id: 'mortgage-rate',
    category: '金融與房貸',
    item: '房貸利率基準（2.30% / 2.315%）',
    defaultValue: '2.30%（五大銀行平均 2.315%）',
    source: '中央銀行《五大銀行新承做放款平均利率》最新統計',
    notes: '依實際銀行核貸條件與個人信用評分可於財務試算表自行調整。',
  },
  {
    id: 'cbc-ltv',
    category: '金融與房貸',
    item: '貸款成數與寬限期管制（第 2 戶 7 成無寬限、第 3 戶 3 成）',
    defaultValue: '第 1 戶 8 成 / 第 2 戶 5~7 成無寬限 / 第 3 戶 3 成',
    source: '中央銀行第七波選擇性信用管制（2024/9 起現行規定）',
    notes: '自然人名下有房者購置第 2 戶無寬限期且最高貸成數受限，購置第 3 戶以上最高 3 成。',
  },
  {
    id: 'capital-gains-tax',
    category: '稅制與法規',
    item: '房地合一稅 2.0 差別稅率級距',
    defaultValue: '≤2年 45% / 2–5年 35% / 5–10年 20% / >10年 15%',
    source: '財政部《所得稅法》第 14 條之 4（房地合一稅 2.0）',
    notes: '系統依持有年限自動套用對應稅率，課稅所得已扣除取得成本、改良裝修及移轉費用。',
  },
  {
    id: 'house-tax-2',
    category: '稅制與法規',
    item: '房屋稅 2.0 差別稅率（囤房稅 2.0）',
    defaultValue: '申報租賃達標 1.5%–2.4% / 未申報非自住 2.6%–4.8%',
    source: '財政部《房屋稅條例》修正案（2024/7 施行）',
    notes: '出租申報租賃所得達當地一般租金標準可適用較低稅率；實際稅額依各縣市稅捐稽徵處核定現值為準。',
  },
  {
    id: 'h1-building-code',
    category: '稅制與法規',
    item: '室內裝修審查與 H-1 類組公安申報（6 間以上）',
    defaultValue: '5 間以下約 20 萬 / 6 間以上 H-1 約 30 萬+',
    source: '內政部 96 年台內營字令（增設兩間以上衛浴）與 107 年台內營字函釋（6 間以上或 10 床位屬 H-1 類組）',
    notes: '集合住宅增設兩間以上衛浴須取得直下層所有權人同意書；透天厝獨立產權免附同意書。',
  },
  {
    id: 'etf-benchmark',
    category: '成本與報酬基準',
    item: 'ETF 機會成本基準年化報酬率',
    defaultValue: '5.0% 年化（可自行調整）',
    source: '臺灣市值型／高股息 ETF（如 0050 / 0056）扣除通膨與稅費之保守長期年化參考值',
    notes: '用來檢驗投入同等自有資金於隔套房產是否具備足夠風險溢酬；實際市場報酬隨景氣波動。',
  },
  {
    id: 'reno-mgmt-cost',
    category: '成本與報酬基準',
    item: '隔套裝潢（35 萬／間）與代租管費率（10%）',
    defaultValue: '每間 35 萬元（含基礎家具家電）、代租管 10%',
    source: '臺灣實務包租代管與隔套工程行情預設基準（可依實際報價修改）',
    notes: '含衛浴防水、獨立電表、輕隔間與基本傢電；自行管理可將代租管費率調為 0%。',
  },
  {
    id: 'qsm-arsw-model',
    category: '空間與經濟模型',
    item: '量化空間均衡模型（QSM / ARSW 2015）',
    defaultValue: 'IGC.CSM 預設參數 / ARSW Table V(1) & V(3)',
    source: 'Ahlfeldt, Redding, Sturm & Wolf (2015), Econometrica 83(6): 2127–2189; IGC.CSM (Zarruk & Zárate)',
    notes: '以通勤重力、生產與居住外部性及樓地板市場出清求解反事實均衡（因論文以柏林圍牆作為自然實驗，學術與實務界亦常稱柏林空間模型）。',
  },
  {
    id: 'stock-flow-model',
    category: '空間與經濟模型',
    item: '租屋市場 20 年存量－流量動態模型與都更容積上限',
    defaultValue: '自然空置率 5%、折舊率 2%、都更容積獎勵上限 1.5 倍',
    source: 'McDonald & McMillen (2015) Urban Economics and Real Estate; 《都市更新條例》第 65 條容積獎勵上限規定',
    notes: '模擬社宅／重劃區供給衝擊後之租金與空置率回歸週期，以及都更權利變換一坪換一坪損益兩平售價。',
  },
];

export const SCORING_WEIGHT_PRESETS: Record<
  ScoringWeightPresetId,
  { label: string; description: string; weights: ScoringWeights }
> = {
  balanced: {
    label: '均衡型',
    description: '兼顧收租現金流、買價邊際、租客動能與法規安全',
    weights: {
      cashflow: 25,
      valuationMargin: 20,
      locationDemand: 20,
      supplyResilience: 12,
      spatialUpside: 11,
      legalRisk: 12,
    },
  },
  cashflow: {
    label: '高現金流派',
    description: '重壓租金毛投報、自有資金報酬率與償債覆蓋率',
    weights: {
      cashflow: 38,
      valuationMargin: 22,
      locationDemand: 14,
      supplyResilience: 12,
      spatialUpside: 4,
      legalRisk: 10,
    },
  },
  appreciation: {
    label: '長線增值派',
    description: '看重 QSM 量化空間外溢、重大建設題材與區位動能',
    weights: {
      cashflow: 14,
      valuationMargin: 18,
      locationDemand: 26,
      supplyResilience: 10,
      spatialUpside: 24,
      legalRisk: 8,
    },
  },
  defensive: {
    label: '低風險穩健派',
    description: '優先避開建管 H-1／違建風險，重視安全邊際與防禦力',
    weights: {
      cashflow: 18,
      valuationMargin: 22,
      locationDemand: 14,
      supplyResilience: 18,
      spatialUpside: 6,
      legalRisk: 22,
    },
  },
};

export const TAIWAN_LANDMARKS: LandmarkPOI[] = [
  {
    id: 'ncue-jinde',
    name: '國立彰化師範大學（進德校區）',
    category: 'university',
    county: '彰化縣',
    township: '彰化市',
    lat: 24.0815,
    lng: 120.5588,
    populationCount: 8500,
    description: '彰化市最核心大學城租屋剛性需求引擎，緊鄰自由街／進德路生活圈',
  },
  {
    id: 'ncue-baoshan',
    name: '國立彰化師範大學（寶山校區）',
    category: 'university',
    county: '彰化縣',
    township: '彰化市',
    lat: 24.0659,
    lng: 120.5594,
    populationCount: 4200,
    description: '工學院與管理學院所在校區，周邊多學生分租套房',
  },
  {
    id: 'changhua-station',
    name: '彰化車站（鐵路高架＋中捷綠線預定）',
    category: 'transit',
    county: '彰化縣',
    township: '彰化市',
    lat: 24.0817,
    lng: 120.5382,
    populationCount: 28000,
    description: '中彰通勤核心轉運節點，區間車 23 分直達臺中車站',
  },
  {
    id: 'ctsp-taichung',
    name: '中部科學園區（台中園區）',
    category: 'science_park',
    county: '臺中市',
    township: '西屯區',
    lat: 24.2094,
    lng: 120.6188,
    populationCount: 55000,
    description: '台積電與精密光電大廠聚落，帶動西屯／沙鹿／大雅高租金需求',
  },
  {
    id: 'nchu',
    name: '國立中興大學',
    category: 'university',
    county: '臺中市',
    township: '南區',
    lat: 24.1236,
    lng: 120.6753,
    populationCount: 16500,
    description: '台中南區學區與教職租屋市場核心',
  },
  {
    id: 'fcu',
    name: '逢甲大學',
    category: 'university',
    county: '臺中市',
    township: '西屯區',
    lat: 24.1788,
    lng: 120.6467,
    populationCount: 21000,
    description: '全台中最密集學生套房商圈之一',
  },
  {
    id: 'thu',
    name: '東海大學',
    category: 'university',
    county: '臺中市',
    township: '西屯區',
    lat: 24.1825,
    lng: 120.6026,
    populationCount: 16000,
    description: '銜接台中工業區與中科，租客結構多元',
  },
  {
    id: 'changbin-park',
    name: '彰濱工業區（線西／鹿港）',
    category: 'industrial_park',
    county: '彰化縣',
    township: '鹿港鎮',
    lat: 24.1012,
    lng: 120.4025,
    populationCount: 38000,
    description: '彰化沿海最大製造與綠能產業聚落',
  },
  {
    id: 'ntu',
    name: '國立臺灣大學',
    category: 'university',
    county: '臺北市',
    township: '大安區',
    lat: 25.0173,
    lng: 121.5398,
    populationCount: 33000,
    description: '公館核心學區，雙北最高租金防禦力地段之一',
  },
  {
    id: 'nccu',
    name: '國立政治大學',
    category: 'university',
    county: '臺北市',
    township: '文山區',
    lat: 24.9875,
    lng: 121.5761,
    populationCount: 16500,
    description: '文山指南路學區穩定學生租屋市場',
  },
  {
    id: 'neihu-tech',
    name: '內湖科技園區',
    category: 'science_park',
    county: '臺北市',
    township: '內湖區',
    lat: 25.0798,
    lng: 121.5735,
    populationCount: 165000,
    description: '台北最大上班族就業引擎，外溢至汐止／南港／松山',
  },
  {
    id: 'ncu',
    name: '國立中央大學',
    category: 'university',
    county: '桃園市',
    township: '中壢區',
    lat: 24.9681,
    lng: 121.1953,
    populationCount: 13000,
    description: '中壢／青埔周邊學區與科技業通勤支撐',
  },
  {
    id: 'hsp-hsinchu',
    name: '新竹科學園區',
    category: 'science_park',
    county: '新竹市',
    township: '東區',
    lat: 24.7819,
    lng: 121.0067,
    populationCount: 175000,
    description: '台灣半導體薪資最高聚落，竹北／東區套房租金剛性極強',
  },
  {
    id: 'nthu-nycu',
    name: '國立清華大學／陽明交大',
    category: 'university',
    county: '新竹市',
    township: '東區',
    lat: 24.7961,
    lng: 120.9967,
    populationCount: 28000,
    description: '緊鄰竹科，碩博生與工程師租屋重鎮',
  },
  {
    id: 'stsp-tainan',
    name: '南部科學園區（台南園區）',
    category: 'science_park',
    county: '臺南市',
    township: '新市區',
    lat: 23.1066,
    lng: 120.2749,
    populationCount: 92000,
    description: '南台灣先進製程中心，帶動善化／新市／永康租金成長',
  },
  {
    id: 'ncku',
    name: '國立成功大學',
    category: 'university',
    county: '臺南市',
    township: '東區',
    lat: 22.9971,
    lng: 120.2194,
    populationCount: 23000,
    description: '台南火車站旁學區，租屋去化速度快',
  },
  {
    id: 'nsysu',
    name: '國立中山大學',
    category: 'university',
    county: '高雄市',
    township: '鼓山區',
    lat: 22.6273,
    lng: 120.2643,
    populationCount: 10500,
    description: '西子灣／鹽埕生活圈學區租屋市場',
  },
  {
    id: 'nanzih-tech',
    name: '楠梓產業園區（台積電高雄廠）',
    category: 'science_park',
    county: '高雄市',
    township: '楠梓區',
    lat: 22.7128,
    lng: 120.3085,
    populationCount: 45000,
    description: '北高雄半導體S廊帶核心，推升楠梓／左營／橋頭租屋需求',
  },
];

// ============================================================================
// Default Property Cases (empty on first visit — created on-demand by user)
// ============================================================================

export const DEFAULT_CASES: PropertyCase[] = [];

/**
 * Creates a fresh, fully populated PropertyCase for ANY of Taiwan's 368 townships,
 * auto-calibrating asking price, rent, and market Cap Rate from real township stats!
 */
export function createBlankPropertyCase(
  township: TownshipRecord,
  overrides?: Partial<PropertyCase>
): PropertyCase {
  const buildingType = overrides?.buildingType ?? '公寓';
  const isHouse = buildingType === '透天厝';
  const rooms = overrides?.targetRooms ?? (isHouse ? 6 : 5);
  const totalPing = overrides?.totalPing ?? (isHouse ? 48 : 30);
  const askingPriceWan =
    overrides?.askingPriceWan ??
    Math.max(300, Math.round(township.saleUnitPriceMedian * totalPing));
  const rentMonthly =
    overrides?.targetRentPerRoomMonthly ??
    Math.max(4500, Math.round(township.rentStudioMedian / 100) * 100);

  const lat = overrides?.lat ?? township.lat;
  const lng = overrides?.lng ?? township.lng;

  // Estimate distance to nearest curated landmark or township center
  let nearestLm = TAIWAN_LANDMARKS[0];
  let minLmDist = Infinity;
  for (const lm of TAIWAN_LANDMARKS) {
    const d = haversineKm(lat, lng, lm.lat, lm.lng);
    if (d < minLmDist) {
      minLmDist = d;
      nearestLm = lm;
    }
  }
  const distToTownCenter = haversineKm(lat, lng, township.lat, township.lng);
  const distToCenterKm =
    overrides?.distToCenterKm ??
    Math.round(Math.min(distToTownCenter < 0.2 ? 1.5 : distToTownCenter, minLmDist) * 100) /
      100;

  // Realistic zoning FAR/BCR by urban tier
  const isHighDensityCore =
    township.density >= 12000 ||
    township.county === '臺北市' ||
    township.county === '新北市';
  const zoningFar = overrides?.zoningFar ?? (isHighDensityCore ? 2.4 : 2.0);
  const zoningBcr = overrides?.zoningBcr ?? (isHighDensityCore ? 0.5 : 0.6);

  const exitYield = Math.max(
    0.042,
    Math.min(0.065, Math.round((township.capRate + 0.022) * 1000) / 1000)
  );
  const annualTaxWan = Math.max(
    0.6,
    Math.round(askingPriceWan * 0.0008 * 10) / 10
  );
  const lvitWan = Math.max(3.0, Math.round(askingPriceWan * 0.004 * 10) / 10);

  const makeScenario = (
    id: string,
    name: string,
    patch: Partial<PartitionScenarioInput>
  ): PartitionScenarioInput => ({
    id,
    name,
    purchasePriceWan: askingPriceWan,
    ltv: 0.8,
    mortgageOrder: 1,
    interestRate: 0.023,
    loanTermYears: 30,
    gracePeriodYears: 2,
    buyAgentFeeRate: 0.02,
    scrivenerFeeWan: 1.5,
    deedStampTaxWan: Math.max(1.0, Math.round(askingPriceWan * 0.0015 * 10) / 10),
    registrationFeeWan: 0.6,
    renoReviewFeeWan: rooms >= 6 ? 30 : 20,
    rooms,
    renoCostPerRoomWan: 35,
    rentPerRoomWan: rentMonthly / 10000,
    propertyTaxAnnualWan: annualTaxWan,
    houseTaxDeclared: true,
    managementFeeRate: 0.1,
    operatingVacancyRate: 0.05,
    noRentPeriodYears: 0.5,
    holdingYears: 5,
    exitBuyerYield: exitYield,
    sellAgentFeeRate: 0.04,
    sellScrivenerEscrowWan: 0.8,
    landValueIncrementTaxWan: lvitWan,
    etfBenchmarkRate: 0.05,
    ...patch,
  });

  const id = `case-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const negotiatedWan = Math.round(askingPriceWan * 0.85);
  const wholeRent = Math.max(
    10000,
    Math.round(township.rentWholeMedian / 500) * 500
  );

  const autoInfra =
    minLmDist <= 8
      ? [
          {
            id: `inf-${nearestLm.id}`,
            name: `${nearestLm.name}（距 ${minLmDist.toFixed(1)} km）`,
            completionYears: 0,
            probability: 1.0,
            rationale: nearestLm.description,
            source: '系統自動偵測鄰近地標',
          },
        ]
      : [];

  return {
    id,
    name: overrides?.name ?? `${township.fullName}看房物件`,
    subtitle: `${township.fullName}｜${buildingType} ${totalPing} 坪・實登均價 ${township.saleUnitPriceMedian.toFixed(1)} 萬/坪`,
    isBenchmark: false,
    address: overrides?.address ?? `${township.fullName}`,
    county: township.county,
    township: township.town,
    townId: township.townId,
    lat,
    lng,
    askingPriceWan,
    totalPing,
    mainPing: overrides?.mainPing ?? Math.round(totalPing * 0.82 * 10) / 10,
    landPing: overrides?.landPing ?? (isHouse ? 24 : 8),
    ageYears: overrides?.ageYears ?? 25,
    floor: overrides?.floor ?? (isHouse ? 1 : 3),
    totalFloors: overrides?.totalFloors ?? (isHouse ? 4 : 5),
    buildingType,
    originalLayout: overrides?.originalLayout ?? '3房2廳2衛',
    zoningType: '住宅區',
    zoningFar,
    zoningBcr,
    distToCenterKm,
    targetRooms: rooms,
    targetRentPerRoomMonthly: rentMonthly,
    scenarios: [
      makeScenario(`${id}-a`, `A 區域估價 ${askingPriceWan} 萬隔 ${rooms} 間`, {}),
      makeScenario(
        `${id}-b`,
        `B 議價 85 折（${negotiatedWan} 萬）`,
        { purchasePriceWan: negotiatedWan }
      ),
      makeScenario(`${id}-c`, `C 增隔 ${rooms + 1} 間配置`, {
        rooms: rooms + 1,
        renoReviewFeeWan: rooms + 1 >= 6 ? 30 : 20,
        rentPerRoomWan: Math.round((rentMonthly * 0.96) / 100) / 100,
      }),
      makeScenario(`${id}-d`, 'D 第 2 戶限貸 7 成（無寬限）', {
        purchasePriceWan: negotiatedWan,
        ltv: 0.7,
        mortgageOrder: 2,
        gracePeriodYears: 0,
      }),
    ],
    activeScenarioIndex: 0,
    incomeCap: {
      areaWholeRentMonthly: wholeRent,
      areaComparablePriceWan:
        township.grossYield > 0.01 && township.grossYield < 0.12
          ? Math.max(250, Math.round((wholeRent * 12) / township.grossYield / 10000))
          : Math.max(250, Math.round(township.saleUnitPriceMedian * 28)),
      areaExpenseRate: 0.15,
      partitionRiskSpread: 0.015,
      wholeRooms: 1,
      wholeRentMonthly: wholeRent,
      wholeVacancyRate: 0.05,
      wholeTaxAnnual: Math.round(annualTaxWan * 10000),
      wholeMaintenanceRate: 0.05,
      wholeMgmtRate: 0,
      wholeUtilitiesAnnual: 0,
      wholeInsuranceAnnual: 2000,
      partRooms: rooms,
      partRentMonthly: rentMonthly,
      partVacancyRate: 0.08,
      partTaxAnnual: Math.round(annualTaxWan * 10000),
      partMaintenanceRate: 0.08,
      partMgmtRate: 0.1,
      partUtilitiesAnnual: 12000,
      partInsuranceAnnual: 3000,
      partRenoPerRoom: 350000,
      askingPrice: askingPriceWan * 10000,
    },
    legalChecklist: {
      isIndependentHouse: isHouse,
      hasDownstairsConsent: isHouse,
      hasInteriorRenoPermit: true,
      hasH1FireSafetyPlan: rooms < 6,
      hasIllegalAdditionRisk: false,
      zoningCompliant: true,
      taxDeclaredForSubsidy: true,
    },
    infraItems: autoInfra,
    notes: `自動帶入 ${township.fullName} 實登中位數（買賣 ${township.saleUnitPriceMedian.toFixed(1)} 萬/坪、套房月租 ${township.rentStudioMedian.toLocaleString()} 元、Cap Rate ${(township.capRate * 100).toFixed(2)}%）。`,
    ...overrides,
  };
}
