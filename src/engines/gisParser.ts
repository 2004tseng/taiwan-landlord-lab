import * as toGeoJSON from '@tmcw/togeojson';
import * as turf from '@turf/turf';
import JSZip from 'jszip';
import shp from 'shpjs';
import type * as GeoJSON from 'geojson';
import type {
  BerlinPolicyShock,
  GisLayerShockType,
  GisOverlayResult,
  ParsedGisLayer,
  TaiwanGeocodePrecision,
  TaiwanGeocodeResult,
  TownshipOverlayMatch,
  TownshipRecord,
} from '../types';
import { TAIWAN_LANDMARKS } from '../data/presets';
import { haversineKm } from './regionalEngine';

function computeBounds(
  fc: GeoJSON.FeatureCollection
): [[number, number], [number, number]] | null {
  try {
    if (!fc.features.length) return null;
    const bbox = turf.bbox(fc);
    if (bbox.every((n) => Number.isFinite(n))) {
      // Leaflet bounds: [[southLat, westLng], [northLat, eastLng]]
      return [
        [bbox[1], bbox[0]],
        [bbox[3], bbox[2]],
      ];
    }
  } catch {
    // ignore invalid geometry bbox
  }
  return null;
}

function collectGeometryTypes(fc: GeoJSON.FeatureCollection): string[] {
  const set = new Set<string>();
  for (const f of fc.features) {
    if (f.geometry?.type) set.add(f.geometry.type);
  }
  return Array.from(set);
}

function normalizeToFeatureCollection(raw: unknown): GeoJSON.FeatureCollection {
  if (!raw || typeof raw !== 'object') {
    return { type: 'FeatureCollection', features: [] };
  }
  if (Array.isArray(raw)) {
    const features: GeoJSON.Feature[] = [];
    for (const item of raw) {
      const fc = normalizeToFeatureCollection(item);
      features.push(...fc.features);
    }
    return { type: 'FeatureCollection', features };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    return {
      type: 'FeatureCollection',
      features: (obj.features as GeoJSON.Feature[]).filter((f) => Boolean(f?.geometry)),
    };
  }
  if (obj.type === 'Feature' && obj.geometry) {
    return { type: 'FeatureCollection', features: [obj as unknown as GeoJSON.Feature] };
  }
  if (typeof obj.type === 'string' && 'coordinates' in obj) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: obj as unknown as GeoJSON.Geometry,
        },
      ],
    };
  }
  return { type: 'FeatureCollection', features: [] };
}

/**
 * Parses uploaded KML, KMZ, SHP (.zip), or GeoJSON (.geojson/.json) directly in the browser.
 */
export async function parseGisFile(file: File): Promise<ParsedGisLayer> {
  const lower = file.name.toLowerCase();
  let geojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [],
  };
  let format: ParsedGisLayer['format'] = 'geojson';

  if (lower.endsWith('.kml')) {
    format = 'kml';
    const text = await file.text();
    const dom = new DOMParser().parseFromString(text, 'text/xml');
    geojson = normalizeToFeatureCollection(toGeoJSON.kml(dom));
  } else if (lower.endsWith('.kmz')) {
    format = 'kmz';
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const kmlFile = Object.values(zip.files).find(
      (f) => !f.dir && f.name.toLowerCase().endsWith('.kml')
    );
    if (!kmlFile) {
      throw new Error('KMZ 壓縮檔中找不到 .kml 檔案');
    }
    const text = await kmlFile.async('text');
    const dom = new DOMParser().parseFromString(text, 'text/xml');
    geojson = normalizeToFeatureCollection(toGeoJSON.kml(dom));
  } else if (lower.endsWith('.zip')) {
    format = 'shp';
    const buf = await file.arrayBuffer();
    const parsed = await shp(buf);
    geojson = normalizeToFeatureCollection(parsed);
  } else if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    format = 'geojson';
    const text = await file.text();
    geojson = normalizeToFeatureCollection(JSON.parse(text));
  } else {
    throw new Error(
      '不支援的檔案格式，請上傳 .kml、.kmz、Shapefile .zip 或 .geojson'
    );
  }

  if (geojson.features.length === 0) {
    throw new Error('圖資檔案內沒有可解析的空間幾何圖徵（Point / LineString / Polygon）');
  }

  return {
    fileName: file.name,
    format,
    geojson,
    featureCount: geojson.features.length,
    geometryTypes: collectGeometryTypes(geojson),
    bounds: computeBounds(geojson),
  };
}

/**
 * Computes minimum distance (km) from a point [lng, lat] to any feature in a FeatureCollection.
 */
function minDistanceToLayerKm(
  lat: number,
  lng: number,
  fc: GeoJSON.FeatureCollection
): { distanceKm: number; intersects: boolean } {
  const pt = turf.point([lng, lat]);
  let minKm = Infinity;
  let intersects = false;

  for (const feat of fc.features) {
    const geom = feat.geometry;
    if (!geom) continue;
    try {
      if (geom.type === 'Point') {
        const d = turf.distance(pt, geom as GeoJSON.Point, { units: 'kilometers' });
        if (d < minKm) minKm = d;
        if (d < 0.05) intersects = true;
      } else if (geom.type === 'MultiPoint') {
        for (const coord of geom.coordinates) {
          const d = haversineKm(lat, lng, coord[1], coord[0]);
          if (d < minKm) minKm = d;
        }
      } else if (geom.type === 'LineString') {
        const d = turf.pointToLineDistance(pt, geom as GeoJSON.LineString, {
          units: 'kilometers',
        });
        if (d < minKm) minKm = d;
        if (d < 0.1) intersects = true;
      } else if (geom.type === 'MultiLineString') {
        for (const coords of geom.coordinates) {
          if (coords.length < 2) continue;
          const d = turf.pointToLineDistance(pt, turf.lineString(coords), {
            units: 'kilometers',
          });
          if (d < minKm) minKm = d;
        }
      } else if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
        const inside = turf.booleanPointInPolygon(
          pt,
          feat as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
        );
        if (inside) {
          intersects = true;
          minKm = 0;
          break;
        }
        const line = turf.polygonToLine(
          feat as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
        );
        if (line.type === 'Feature') {
          if (line.geometry.type === 'LineString') {
            const d = turf.pointToLineDistance(pt, line.geometry, {
              units: 'kilometers',
            });
            if (d < minKm) minKm = d;
          } else if (line.geometry.type === 'MultiLineString') {
            for (const c of line.geometry.coordinates) {
              if (c.length < 2) continue;
              const d = turf.pointToLineDistance(pt, turf.lineString(c), {
                units: 'kilometers',
              });
              if (d < minKm) minKm = d;
            }
          }
        } else if (line.type === 'FeatureCollection') {
          for (const lf of line.features) {
            if (lf.geometry.type === 'LineString') {
              const d = turf.pointToLineDistance(pt, lf.geometry, {
                units: 'kilometers',
              });
              if (d < minKm) minKm = d;
            }
          }
        }
      }
    } catch {
      // fallback to centroid distance if geometry is malformed
      try {
        const c = turf.centroid(feat);
        const [clng, clat] = c.geometry.coordinates;
        const d = haversineKm(lat, lng, clat, clng);
        if (d < minKm) minKm = d;
      } catch {
        // skip broken geometry
      }
    }
  }

  return { distanceKm: minKm, intersects };
}

/**
 * Overlays an uploaded KML/KMZ/SHP/GeoJSON layer against Taiwan's 368 township polygons
 * (or centroid fallback) and returns matched townships with distance-decayed shock weights.
 */
export function overlayGisWithTownships(
  layer: ParsedGisLayer,
  townships: TownshipRecord[],
  townsGeoJson: GeoJSON.FeatureCollection | null,
  bufferKm = 3.0,
  intensityPct = 15
): GisOverlayResult {
  const safeBuffer = Math.max(0.2, bufferKm);
  const polyByTownId = new Map<string, GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>();
  const polyByName = new Map<string, GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>();

  if (townsGeoJson) {
    for (const f of townsGeoJson.features) {
      if (
        f.geometry &&
        (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')
      ) {
        const props = (f.properties ?? {}) as Record<string, string>;
        const tid = props.TOWNID || props.TOWNCODE || '';
        const cname = props.COUNTYNAME || '';
        const tname = props.TOWNNAME || '';
        const poly = f as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
        if (tid) polyByTownId.set(tid, poly);
        if (cname && tname) polyByName.set(`${cname}${tname}`, poly);
      }
    }
  }

  const matchedTownships: TownshipOverlayMatch[] = [];
  const shockVectorByTownId: Record<string, number> = {};

  // Fast bbox pre-filter around uploaded layer
  const layerBounds = layer.bounds;
  const degPad = safeBuffer / 111 + 0.12;

  for (const t of townships) {
    if (layerBounds) {
      const [[sLat, wLng], [nLat, eLng]] = layerBounds;
      if (
        t.lat < sLat - degPad ||
        t.lat > nLat + degPad ||
        t.lng < wLng - degPad ||
        t.lng > eLng + degPad
      ) {
        continue;
      }
    }

    const poly = polyByTownId.get(t.townId) ?? polyByName.get(t.fullName);
    let directIntersect = false;

    if (poly) {
      for (const feat of layer.geojson.features) {
        if (!feat.geometry) continue;
        try {
          if (turf.booleanIntersects(feat, poly)) {
            directIntersect = true;
            break;
          }
        } catch {
          // ignore edge cases
        }
      }
    }

    const { distanceKm, intersects: ptIntersect } = minDistanceToLayerKm(
      t.lat,
      t.lng,
      layer.geojson
    );

    const intersects = directIntersect || ptIntersect;
    if (!intersects && distanceKm > safeBuffer) continue;

    // Smooth Gaussian/linear hybrid decay weight: direct intersection = 1.0, decays to 0.2 at buffer edge
    const weight = intersects
      ? 1.0
      : Math.max(0.15, Math.exp(-1.5 * (distanceKm / safeBuffer)));

    matchedTownships.push({
      townId: t.townId,
      fullName: t.fullName,
      county: t.county,
      town: t.town,
      distanceKm: intersects ? 0 : Math.round(distanceKm * 100) / 100,
      weight: Math.round(weight * 1000) / 1000,
      intersects,
    });
    shockVectorByTownId[t.townId] = (intensityPct / 100) * weight;
  }

  matchedTownships.sort((a, b) => b.weight - a.weight || a.distanceKm - b.distanceKm);

  const topNames = matchedTownships
    .slice(0, 5)
    .map((m) => m.fullName)
    .join('、');
  const shockSummary =
    matchedTownships.length > 0
      ? `空間套疊命中 ${matchedTownships.length} 個鄉鎮市區（含 ${topNames}${matchedTownships.length > 5 ? ' 等' : ''}）`
      : '上傳圖資未與台灣鄉鎮區界產生交集（請確認座標系統為 WGS84 經緯度或擴大緩衝半徑）';

  return {
    matchedTownships,
    shockVectorByTownId,
    shockSummary,
  };
}

/**
 * Compiles a GIS spatial overlay result into a BerlinPolicyShock ready for `solveModel()`.
 */
export function compileGisOverlayToShock(
  layerName: string,
  shockType: GisLayerShockType,
  overlay: GisOverlayResult,
  regionZoneIds: string[],
  intensityPct: number
): BerlinPolicyShock | null {
  const idToIdx = new Map<string, number>();
  regionZoneIds.forEach((id, idx) => idToIdx.set(id, idx));

  const zoneIndices: number[] = [];
  const weights: Record<number, number> = {};

  for (const m of overlay.matchedTownships) {
    const idx = idToIdx.get(m.townId) ?? idToIdx.get(m.fullName);
    if (idx !== undefined) {
      zoneIndices.push(idx);
      weights[idx] = m.weight;
    }
  }

  if (zoneIndices.length === 0) return null;

  const typeLabel: Record<GisLayerShockType, string> = {
    commute: '交通廊道通勤縮短',
    amenity: '公共設施宜居性 b',
    productivity: '產業進駐生產力 a',
    density: 'TOD 容積開發密度 φ',
  };

  return {
    id: `gis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `[GIS] ${layerName}｜${typeLabel[shockType]} ${shockType === 'commute' ? '-' : '+'}${Math.abs(intensityPct)}%（${zoneIndices.length}區）`,
    type: shockType,
    zoneIndices,
    pctChange:
      shockType === 'commute' ? Math.abs(intensityPct) / 100 : intensityPct / 100,
    weights,
    source: 'gis',
  };
}

/**
 * Reverse-identifies which of Taiwan's 368 townships contains a clicked [lat, lng] point
 * using Turf point-in-polygon against decoded NLSC towns-10t GeoJSON (with nearest-centroid fallback).
 */
export function findTownshipAtPoint(
  lat: number,
  lng: number,
  townships: TownshipRecord[],
  townsGeoJson: GeoJSON.FeatureCollection | null
): TownshipRecord | null {
  if (townsGeoJson && townsGeoJson.features.length > 0) {
    const pt = turf.point([lng, lat]);
    const byId = new Map(townships.map((t) => [t.townId, t]));
    const byName = new Map(townships.map((t) => [t.fullName, t]));

    for (const feat of townsGeoJson.features) {
      if (
        !feat.geometry ||
        (feat.geometry.type !== 'Polygon' && feat.geometry.type !== 'MultiPolygon')
      ) {
        continue;
      }
      try {
        if (
          turf.booleanPointInPolygon(
            pt,
            feat as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
          )
        ) {
          const props = (feat.properties ?? {}) as Record<string, string>;
          const tid = props.TOWNID || props.TOWNCODE || '';
          const full = `${props.COUNTYNAME || ''}${props.TOWNNAME || ''}`;
          const rec = byId.get(tid) ?? byName.get(full);
          if (rec) return rec;
        }
      } catch {
        // continue
      }
    }
  }

  // Fallback: nearest township centroid within 40km
  let best: TownshipRecord | null = null;
  let minD = Infinity;
  for (const t of townships) {
    const d = haversineKm(lat, lng, t.lat, t.lng);
    if (d < minD) {
      minD = d;
      best = t;
    }
  }
  return minD <= 40 ? best : null;
}

// ============================================================================
// 1-Click Taiwan Address Geocoder (Nominatim + Landmark + 368-Township Fallback)
// ============================================================================

const LANDMARK_ALIASES: Array<{ keywords: string[]; landmarkId: string }> = [
  { keywords: ['彰師大', '進德校區', '彰化師大'], landmarkId: 'ncue-jinde' },
  { keywords: ['寶山校區', '彰師寶山'], landmarkId: 'ncue-baoshan' },
  { keywords: ['彰化車站', '彰化火車站'], landmarkId: 'changhua-station' },
  { keywords: ['中科', '中部科學園區'], landmarkId: 'ctsp-taichung' },
  { keywords: ['中興大學', '興大'], landmarkId: 'nchu' },
  { keywords: ['逢甲', '逢甲大學', '逢甲夜市'], landmarkId: 'fcu' },
  { keywords: ['東海大學', '東海商圈'], landmarkId: 'thu' },
  { keywords: ['彰濱', '彰濱工業區'], landmarkId: 'changbin-park' },
  { keywords: ['台大', '臺大', '臺灣大學', '台灣大學', '公館'], landmarkId: 'ntu' },
  { keywords: ['政大', '政治大學'], landmarkId: 'nccu' },
  { keywords: ['內科', '內湖科學園區', '內湖科技園區'], landmarkId: 'neihu-tech' },
  { keywords: ['中央大學', '中大'], landmarkId: 'ncu' },
  { keywords: ['竹科', '新竹科學園區', '新竹科園'], landmarkId: 'hsp-hsinchu' },
  { keywords: ['清大', '清華大學', '交大', '陽明交大'], landmarkId: 'nthu-nycu' },
  { keywords: ['南科', '南部科學園區', '台南園區', '臺南園區'], landmarkId: 'stsp-tainan' },
  { keywords: ['成大', '成功大學'], landmarkId: 'ncku' },
  { keywords: ['中山大學', '西子灣'], landmarkId: 'nsysu' },
  { keywords: ['楠梓產業園區', '楠梓園區', '台積電高雄', '臺積電高雄'], landmarkId: 'nanzih-tech' },
];

const PRECISION_LABELS: Record<
  TaiwanGeocodePrecision,
  TaiwanGeocodeResult['precisionLabel']
> = {
  exact: '精準門牌',
  street: '路段定位',
  landmark: '地標定位',
  township: '鄉鎮中心',
};

function normalizeQueryText(q: string): string {
  return q.trim().replace(/\s+/g, '').replace(/台/g, '臺');
}

function buildShortLabel(query: string, township: TownshipRecord): string {
  const cleaned = query.trim().replace(/\s+/g, '');
  if (!cleaned) return township.fullName;
  const withoutCounty = cleaned
    .replace(township.county, '')
    .replace(township.county.replace(/臺/g, '台'), '');
  const candidate = withoutCounty.length >= 2 ? withoutCounty : cleaned;
  return candidate.length > 20 ? `${candidate.slice(0, 20)}…` : candidate;
}

interface NominatimHit {
  lat: string;
  lon: string;
  display_name: string;
  type?: string;
  class?: string;
  addresstype?: string;
  address?: Record<string, string>;
}

async function queryNominatim(q: string, timeoutMs = 6000): Promise<NominatimHit | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url =
      'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=tw&accept-language=zh-TW&q=' +
      encodeURIComponent(q);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const items = (await res.json()) as NominatimHit[];
    if (!Array.isArray(items) || items.length === 0) return null;

    // Pick first hit inside Taiwan bounding box
    for (const item of items) {
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lon);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= 21.5 &&
        lat <= 26.5 &&
        lng >= 118.0 &&
        lng <= 122.5
      ) {
        return item;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function matchTownshipByText(
  normalizedQuery: string,
  townships: TownshipRecord[]
): TownshipRecord | null {
  if (!normalizedQuery || townships.length === 0) return null;

  // 1. Match fullName (e.g., 彰化縣彰化市, 臺中市西屯區)
  let bestFull: TownshipRecord | null = null;
  for (const t of townships) {
    if (normalizedQuery.includes(t.fullName)) {
      if (!bestFull || t.fullName.length > bestFull.fullName.length) {
        bestFull = t;
      }
    }
  }
  if (bestFull) return bestFull;

  // 2. Match county name first (supports short e.g. 彰化 + 彰化市 or 臺中 + 西屯)
  const matchedCounty = townships.find((t) =>
    normalizedQuery.includes(t.county)
  )?.county;

  if (matchedCounty) {
    const inCounty = townships.filter((t) => t.county === matchedCounty);
    const exactTown = inCounty.find((t) => normalizedQuery.includes(t.town));
    if (exactTown) return exactTown;
    const stemTown = inCounty.find((t) => {
      const stem = t.town.replace(/[市區鎮鄉]$/, '');
      return stem.length >= 2 && normalizedQuery.includes(stem);
    });
    if (stemTown) return stemTown;
    // Default to most populous township (county seat) in that county
    return [...inCounty].sort((a, b) => b.population - a.population)[0] ?? null;
  }

  // 3. Match township name directly (e.g., 彰化市自由街490號 -> 彰化市; 西屯區逢甲路 -> 西屯區)
  const townMatches = townships.filter((t) => normalizedQuery.includes(t.town));
  if (townMatches.length > 0) {
    return [...townMatches].sort((a, b) => b.population - a.population)[0];
  }

  // 4. Match 2+ char stem (e.g., 員林, 竹北, 左營, 逢甲)
  const stemMatches = townships.filter((t) => {
    const stem = t.town.replace(/[市區鎮鄉]$/, '');
    return stem.length >= 2 && normalizedQuery.includes(stem);
  });
  if (stemMatches.length > 0) {
    return [...stemMatches].sort((a, b) => b.population - a.population)[0];
  }

  // 5. Match county stem (e.g. 彰化, 臺北, 高雄, 新竹)
  const countyStemMatches = townships.filter((t) => {
    const cStem = t.county.replace(/[縣市]$/, '');
    return cStem.length >= 2 && normalizedQuery.includes(cStem);
  });
  if (countyStemMatches.length > 0) {
    return [...countyStemMatches].sort((a, b) => b.population - a.population)[0];
  }

  return null;
}

function matchCuratedLandmark(normalizedQuery: string) {
  for (const entry of LANDMARK_ALIASES) {
    for (const kw of entry.keywords) {
      if (normalizedQuery.includes(normalizeQueryText(kw))) {
        const lm = TAIWAN_LANDMARKS.find((l) => l.id === entry.landmarkId);
        if (lm) return lm;
      }
    }
  }
  return (
    TAIWAN_LANDMARKS.find(
      (l) =>
        normalizedQuery.includes(normalizeQueryText(l.name)) ||
        normalizeQueryText(l.name).includes(normalizedQuery)
    ) ?? null
  );
}

/**
 * Geocodes ANY Taiwan address, street, landmark, or township name into coordinates +
 * exact Taiwan 368 TownshipRecord with 3-tier fallback:
 * 1) OpenStreetMap Nominatim (full query -> automatic street-level retry without house number)
 * 2) Curated Taiwan universities / science parks / transit hubs (`TAIWAN_LANDMARKS`)
 * 3) Direct 368-township name / county-seat centroid matching
 */
export async function geocodeTaiwanAddress(
  query: string,
  townships: TownshipRecord[],
  townsGeoJson: GeoJSON.FeatureCollection | null
): Promise<TaiwanGeocodeResult | null> {
  const raw = query.trim();
  if (!raw || townships.length === 0) return null;

  const normalized = normalizeQueryText(raw);
  const hasHouseNumber = /\d+\s*號/.test(normalized);
  const hasStreetToken = /[路街道段巷弄號]/.test(normalized);

  // If user typed a pure landmark shortcut without a street address (e.g. "竹科", "彰師大"), check curated landmarks first
  if (!hasStreetToken) {
    const directLandmark = matchCuratedLandmark(normalized);
    if (directLandmark) {
      const tw =
        findTownshipAtPoint(
          directLandmark.lat,
          directLandmark.lng,
          townships,
          townsGeoJson
        ) ??
        matchTownshipByText(
          normalizeQueryText(`${directLandmark.county}${directLandmark.township}`),
          townships
        ) ??
        townships[0];
      return {
        query: raw,
        normalizedAddress: `${tw.fullName}（${directLandmark.name}）`,
        displayName: directLandmark.name,
        shortLabel: directLandmark.name.replace(/（.*）/, ''),
        lat: directLandmark.lat,
        lng: directLandmark.lng,
        township: tw,
        precision: 'landmark',
        precisionLabel: PRECISION_LABELS.landmark,
        source: 'landmark',
      };
    }
  }

  // Tier 1: Nominatim full query
  let hit = await queryNominatim(raw, 6000);
  let usedStreetRetry = false;

  // Retry without house number / floor if full query missed
  if (!hit && (hasHouseNumber || /\d+\s*樓/.test(normalized))) {
    const streetOnly = raw
      .replace(/\d+(?:之\d+)?(?:-\d+)?\s*號.*$/, '')
      .replace(/\d+\s*[樓Ff].*$/, '')
      .trim();
    if (streetOnly.length >= 3 && streetOnly !== raw) {
      hit = await queryNominatim(streetOnly, 6000);
      usedStreetRetry = Boolean(hit);
    }
  }

  // Also try normalized '臺' -> '台' variant if needed
  if (!hit && raw.includes('臺')) {
    hit = await queryNominatim(raw.replace(/臺/g, '台'), 5000);
  }

  if (hit) {
    const lat = parseFloat(hit.lat);
    const lng = parseFloat(hit.lon);
    const resolvedTownship =
      findTownshipAtPoint(lat, lng, townships, townsGeoJson) ??
      matchTownshipByText(normalized, townships) ??
      matchTownshipByText(normalizeQueryText(hit.display_name), townships) ??
      townships[0];

    let precision: TaiwanGeocodePrecision = 'street';
    if (
      !usedStreetRetry &&
      (hasHouseNumber ||
        hit.addresstype === 'house' ||
        hit.type === 'house' ||
        hit.class === 'building')
    ) {
      precision = 'exact';
    } else if (
      hit.addresstype === 'city' ||
      hit.addresstype === 'town' ||
      hit.addresstype === 'county' ||
      hit.addresstype === 'suburb' ||
      hit.type === 'administrative'
    ) {
      precision = 'township';
    } else if (
      hit.class === 'amenity' ||
      hit.class === 'railway' ||
      hit.class === 'tourism'
    ) {
      precision = 'landmark';
    }

    return {
      query: raw,
      normalizedAddress: normalized,
      displayName: hit.display_name,
      shortLabel: buildShortLabel(raw, resolvedTownship),
      lat,
      lng,
      township: resolvedTownship,
      precision,
      precisionLabel: PRECISION_LABELS[precision],
      source: 'nominatim',
    };
  }

  // Tier 2: Curated landmark match (even when street token was present, e.g. "逢甲路" -> 逢甲大學)
  const fallbackLandmark = matchCuratedLandmark(normalized);
  if (fallbackLandmark) {
    const tw =
      findTownshipAtPoint(
        fallbackLandmark.lat,
        fallbackLandmark.lng,
        townships,
        townsGeoJson
      ) ??
      matchTownshipByText(
        normalizeQueryText(`${fallbackLandmark.county}${fallbackLandmark.township}`),
        townships
      ) ??
      townships[0];
    return {
      query: raw,
      normalizedAddress: normalized,
      displayName: `${tw.fullName}（鄰近 ${fallbackLandmark.name}）`,
      shortLabel: buildShortLabel(raw, tw),
      lat: fallbackLandmark.lat,
      lng: fallbackLandmark.lng,
      township: tw,
      precision: 'landmark',
      precisionLabel: PRECISION_LABELS.landmark,
      source: 'landmark',
    };
  }

  // Tier 3: Taiwan 368-township text & centroid fallback
  const fallbackTownship = matchTownshipByText(normalized, townships);
  if (fallbackTownship) {
    return {
      query: raw,
      normalizedAddress: normalized,
      displayName: `${fallbackTownship.fullName}（行政區中心）`,
      shortLabel: buildShortLabel(raw, fallbackTownship),
      lat: fallbackTownship.lat,
      lng: fallbackTownship.lng,
      township: fallbackTownship,
      precision: 'township',
      precisionLabel: PRECISION_LABELS.township,
      source: 'township_fallback',
    };
  }

  return null;
}
