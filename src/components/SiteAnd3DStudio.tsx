import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import type * as GeoJSON from 'geojson';
import L from 'leaflet';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  Map as MapIcon,
  Box,
  Layers,
  Radar,
  Crosshair,
  Upload,
  RotateCcw,
  Eye,
  Compass,
  Grid,
  Scissors,
  Building2,
  GraduationCap,
  Factory,
  Train,
  Hospital,
  ShoppingBag,
  Trees,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Maximize2,
  Columns2,
  Info,
  MapPin,
  Search,
} from 'lucide-react';
import type {
  DataProvenance,
  PropertyCase,
  TaiwanGeocodePrecision,
  TaiwanGeocodeResult,
  TownshipRecord,
} from '../types';
import { TAIWAN_LANDMARKS } from '../data/presets';
import { findTownshipAtPoint, geocodeTaiwanAddress } from '../engines/gisParser';
import { haversineKm } from '../engines/regionalEngine';

export interface SiteAnd3DStudioProps {
  activeCase: PropertyCase | null;
  onUpdateCase: (patch: Partial<PropertyCase>) => void;
  onSelectAddressOrPoint?: (
    lat: number,
    lng: number,
    label: string,
    town: TownshipRecord
  ) => void;
  onCreateCaseFromLocation?: (payload: {
    lat: number;
    lng: number;
    address: string;
    label: string;
    township: TownshipRecord;
  }) => void;
  townships: TownshipRecord[];
  townsGeoJson: GeoJSON.FeatureCollection | null;
  provenance?: DataProvenance | null;
}

const DEFAULT_MAP_CENTER: [number, number] = [25.033, 121.565];

type BaseMapId = 'nlsc_emap' | 'nlsc_dark' | 'osm';
type LayoutMode = 'split' | 'map' | '3d';
type OverpassCategory =
  | 'transit'
  | 'university'
  | 'hospital'
  | 'convenience'
  | 'park'
  | 'industrial';

interface ScannedPoi {
  id: string;
  name: string;
  category: OverpassCategory;
  lat: number;
  lng: number;
  distKm: number;
}

interface ModelStats {
  name: string;
  format: 'demo' | 'stl' | 'glb' | 'gltf' | 'obj';
  width: number;
  depth: number;
  height: number;
  scaledHeight: number;
  meshCount: number;
  triangleCount: number;
  unitLabel: string;
}

const BASE_MAPS: Record<
  BaseMapId,
  { label: string; url: string; attribution: string; maxZoom: number; darkFilter?: boolean }
> = {
  nlsc_emap: {
    label: '國土測繪通用版',
    url: 'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
    attribution: '&copy; 內政部國土測繪中心 NLSC',
    maxZoom: 19,
  },
  nlsc_dark: {
    label: '深色底圖 (NLSC)',
    url: 'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
    attribution: '&copy; 內政部國土測繪中心 NLSC',
    maxZoom: 19,
    darkFilter: true,
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
};

const NLSC_OVERLAYS = {
  urban: {
    label: '都市計畫使用分區',
    shortLabel: '都計分區',
    url: 'https://wmts.nlsc.gov.tw/wmts/URBAN/default/GoogleMapsCompatible/{z}/{y}/{x}',
    zIndex: 210,
    color: 'text-amber-300',
  },
  landsect: {
    label: '地籍圖／段籍圖',
    shortLabel: '地籍段籍',
    url: 'https://wmts.nlsc.gov.tw/wmts/LANDSECT/default/GoogleMapsCompatible/{z}/{y}/{x}',
    zIndex: 220,
    color: 'text-cyan-300',
  },
  photo2: {
    label: '正射影像衛星圖',
    shortLabel: '正射衛星',
    url: 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}',
    zIndex: 200,
    color: 'text-emerald-300',
  },
} as const;

const POI_META: Record<
  OverpassCategory,
  { label: string; color: string; bgClass: string }
> = {
  transit: { label: '軌道／車站', color: '#38bdf8', bgClass: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  university: { label: '大專院校', color: '#a78bfa', bgClass: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
  hospital: { label: '醫院／醫療', color: '#fb7185', bgClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
  convenience: { label: '便利商店', color: '#34d399', bgClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  park: { label: '公園綠地', color: '#4ade80', bgClass: 'bg-green-500/20 text-green-300 border-green-500/30' },
  industrial: { label: '產業／園區', color: '#fbbf24', bgClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
};

const DEMO_FLOOR_HEIGHT = 3.1;
const DEMO_FLOORS = 5;

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

function attachClipPlaneToObject(
  root: THREE.Object3D,
  clipPlane: THREE.Plane,
  addEdges = false,
  edgeOpacity = 0.25
): { meshCount: number; triangleCount: number; edgeLines: THREE.LineSegments[] } {
  let meshCount = 0;
  let triangleCount = 0;
  const edgeLines: THREE.LineSegments[] = [];

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshes.push(obj);
    } else if (obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        m.clippingPlanes = [clipPlane];
      });
    }
  });

  for (const mesh of meshes) {
    meshCount += 1;
    const geom = mesh.geometry;
    if (geom) {
      if (geom.index) {
        triangleCount += Math.round(geom.index.count / 3);
      } else if (geom.attributes.position) {
        triangleCount += Math.round(geom.attributes.position.count / 3);
      }
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      m.clippingPlanes = [clipPlane];
      m.clipShadows = true;
      m.side = THREE.DoubleSide;
      m.needsUpdate = true;
    });

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (addEdges && geom) {
      const edgesGeo = new THREE.EdgesGeometry(geom, 24);
      const edgesMat = new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: edgeOpacity,
        clippingPlanes: [clipPlane],
      });
      const line = new THREE.LineSegments(edgesGeo, edgesMat);
      line.userData.isEdgeOverlay = true;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  return { meshCount, triangleCount, edgeLines };
}

/**
 * Builds the procedural "標準 5F 透天隔套示意模型（預設範例）" architectural 3D building
 * showcasing front courtyard parking, 1F-5F partitioned studio rooms, bathrooms,
 * central staircase core, exterior glazing, balconies, and rooftop water tank.
 */
function buildProcedural5FBuilding(clipPlane: THREE.Plane): {
  group: THREE.Group;
  stats: ModelStats;
} {
  const group = new THREE.Group();
  group.name = 'Standard5FTownhouseDemo';

  const makeMat = (
    color: number,
    opts?: {
      roughness?: number;
      metalness?: number;
      transparent?: boolean;
      opacity?: number;
      emissive?: number;
      emissiveIntensity?: number;
    }
  ) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: opts?.roughness ?? 0.65,
      metalness: opts?.metalness ?? 0.08,
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
      emissive: opts?.emissive ?? 0x000000,
      emissiveIntensity: opts?.emissiveIntensity ?? 0,
      side: THREE.DoubleSide,
      clippingPlanes: [clipPlane],
      clipShadows: true,
    });

  const matConcrete = makeMat(0x475569, { roughness: 0.85 });
  const matRoad = makeMat(0x1e293b, { roughness: 0.9 });
  const matCourtyard = makeMat(0x64748b, { roughness: 0.8 });
  const matExtWall = makeMat(0xe7dfd3, { roughness: 0.62 });
  const matAccentWall = makeMat(0x94a3b8, { roughness: 0.55 });
  const matSlab = makeMat(0xcbd5e1, { roughness: 0.72 });
  const matPartition = makeMat(0xf5efe6, { roughness: 0.6 });
  const matBathTile = makeMat(0x38bdf8, { roughness: 0.35, metalness: 0.1 });
  const matWoodFloor = makeMat(0xc89b6c, { roughness: 0.58 });
  const matBed = makeMat(0x10b981, { roughness: 0.7 });
  const matPillow = makeMat(0xf8fafc, { roughness: 0.8 });
  const matDesk = makeMat(0x78350f, { roughness: 0.55 });
  const matGlass = makeMat(0x38bdf8, {
    roughness: 0.15,
    metalness: 0.25,
    transparent: true,
    opacity: 0.35,
  });
  const matStair = makeMat(0xfbbf24, { roughness: 0.55 });
  const matMetal = makeMat(0x334155, { roughness: 0.35, metalness: 0.7 });
  const matCar = makeMat(0x22d3ee, { roughness: 0.3, metalness: 0.5 });

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    parent: THREE.Object3D = group
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Building footprint: Width 5.8m (X: -2.9..2.9), Depth 13.6m (Z: -6.8..6.8)
  // Front road + courtyard parking on +Z side (Z: +4.2..+9.5)
  const W = 5.8;
  const D = 12.6;
  const wallT = 0.2;
  const slabT = 0.22;

  // Ground lot & front road
  addBox(9.2, 0.16, 19.5, 0, -0.08, 1.4, matConcrete);
  addBox(9.2, 0.18, 2.8, 0, -0.07, 9.8, matRoad);
  // Courtyard parking slab (front +Z: 6.3 to 8.4)
  addBox(W + 0.4, 0.12, 3.6, 0, 0.06, 6.6, matCourtyard);
  // Low courtyard side walls
  addBox(0.18, 1.1, 3.6, -W / 2 - 0.1, 0.55, 6.6, matAccentWall);
  addBox(0.18, 1.1, 3.6, W / 2 + 0.1, 0.55, 6.6, matAccentWall);

  // Stylized parked car in front courtyard
  const carGroup = new THREE.Group();
  addBox(1.75, 0.6, 3.3, -1.2, 0.48, 6.6, matCar, carGroup);
  addBox(1.5, 0.48, 1.75, -1.2, 0.96, 6.45, matGlass, carGroup);
  group.add(carGroup);

  const addStudioFurnishings = (
    cx: number,
    floorY: number,
    cz: number,
    w: number,
    d: number,
    flipX = false
  ) => {
    // Wood floor inlay
    addBox(w - 0.18, 0.04, d - 0.18, cx, floorY + 0.02, cz, matWoodFloor);
    // Bathroom corner wet-zone (cyan tile box + low partition)
    const bathW = 1.25;
    const bathD = 1.55;
    const bx = flipX ? cx - w / 2 + bathW / 2 + 0.12 : cx + w / 2 - bathW / 2 - 0.12;
    const bz = cz - d / 2 + bathD / 2 + 0.12;
    addBox(bathW, 0.06, bathD, bx, floorY + 0.03, bz, matBathTile);
    addBox(bathW, 2.35, 0.1, bx, floorY + 1.18, bz + bathD / 2, matPartition);
    addBox(0.1, 2.35, bathD, flipX ? bx + bathW / 2 : bx - bathW / 2, floorY + 1.18, bz, matPartition);

    // Bed + pillow
    const bedX = flipX ? cx + w / 2 - 0.95 : cx - w / 2 + 0.95;
    const bedZ = cz + d / 2 - 1.15;
    addBox(1.45, 0.36, 1.85, bedX, floorY + 0.18, bedZ, matBed);
    addBox(1.1, 0.14, 0.36, bedX, floorY + 0.42, bedZ + 0.66, matPillow);

    // Desk
    const deskX = flipX ? cx - w / 2 + 0.55 : cx + w / 2 - 0.55;
    addBox(0.6, 0.72, 1.15, deskX, floorY + 0.36, cz + d / 2 - 0.85, matDesk);
  };

  for (let f = 0; f < DEMO_FLOORS; f++) {
    const baseY = f * DEMO_FLOOR_HEIGHT;
    const floorTopY = baseY + slabT;
    const wallH = DEMO_FLOOR_HEIGHT - slabT;
    const wallCenterY = floorTopY + wallH / 2;
    const isFifth = f === 4;
    const floorDepth = isFifth ? D - 2.6 : D; // 5F setback with front terrace
    const floorCenterZ = isFifth ? -1.3 : 0;

    // Structural floor slab
    addBox(W, slabT, floorDepth, 0, baseY + slabT / 2, floorCenterZ, matSlab);

    // Left & Right exterior walls
    addBox(wallT, wallH, floorDepth, -W / 2 + wallT / 2, wallCenterY, floorCenterZ, matExtWall);
    addBox(wallT, wallH, floorDepth, W / 2 - wallT / 2, wallCenterY, floorCenterZ, matExtWall);

    // Rear wall (-Z) with window band
    const rearZ = floorCenterZ - floorDepth / 2 + wallT / 2;
    addBox(W, 0.95, wallT, 0, floorTopY + 0.475, rearZ, matExtWall);
    addBox(W, 0.55, wallT, 0, floorTopY + wallH - 0.275, rearZ, matExtWall);
    addBox(W - 0.9, wallH - 1.5, 0.08, 0, floorTopY + 0.95 + (wallH - 1.5) / 2, rearZ, matGlass);

    // Front facade (+Z)
    const frontZ = floorCenterZ + floorDepth / 2 - wallT / 2;
    if (f === 0) {
      // 1F entrance rolling door & foyer glass
      addBox(2.2, wallH, wallT, -W / 2 + 1.1, wallCenterY, frontZ, matExtWall);
      addBox(3.2, wallH - 0.4, 0.1, 1.0, wallCenterY - 0.2, frontZ, matGlass);
    } else {
      // Upper floor front balcony + floor-to-ceiling window
      addBox(W, 0.85, wallT, 0, floorTopY + 0.425, frontZ, matExtWall);
      addBox(W - 0.8, wallH - 1.35, 0.08, 0, floorTopY + 0.85 + (wallH - 1.35) / 2, frontZ, matGlass);
      addBox(W, 0.5, wallT, 0, floorTopY + wallH - 0.25, frontZ, matAccentWall);
      // Cantilevered balcony slab + railing
      const balZ = frontZ + 0.65;
      addBox(W, 0.16, 1.15, 0, baseY + 0.14, balZ, matAccentWall);
      addBox(W, 0.95, 0.08, 0, floorTopY + 0.48, balZ + 0.52, matGlass);
      addBox(W, 0.08, 0.1, 0, floorTopY + 0.98, balZ + 0.52, matMetal);
    }

    // 5F front terrace railing
    if (isFifth) {
      addBox(W, 0.16, 2.6, 0, baseY + 0.14, D / 2 - 1.3, matCourtyard);
      addBox(W, 1.0, 0.08, 0, floorTopY + 0.5, D / 2 - 0.08, matGlass);
      addBox(W, 0.08, 0.1, 0, floorTopY + 1.02, D / 2 - 0.08, matMetal);
    }

    // Central Staircase Core (right side center: X +1.1..+2.7, Z -1.2..+1.2)
    addBox(0.14, wallH, 2.5, 1.05, wallCenterY, 0, matPartition);
    const steps = 10;
    for (let s = 0; s < steps; s++) {
      const sy = floorTopY + (s + 0.5) * (DEMO_FLOOR_HEIGHT / steps);
      const sz = -1.0 + (s / (steps - 1)) * 2.0;
      addBox(1.45, 0.14, 0.24, 1.88, sy, sz, matStair);
    }

    // Corridor partition wall along left side of stairs
    addBox(0.12, wallH, 4.4, -0.35, wallCenterY, 0, matPartition);

    // Interior studio partitions per floor:
    // Rear studio (Z: -6.2 to -1.5, full width split into 2 or 1 large suite)
    addBox(W - 0.4, wallH, 0.12, 0, wallCenterY, -1.55, matPartition);
    if (f >= 1 && f <= 3) {
      // 2F–4F: 2 suites in rear + 1 large front suite = 3 suites/floor (or 2 large suites on 1F & 5F)
      addBox(0.12, wallH, 4.45, 0, wallCenterY, -3.85, matPartition);
      addStudioFurnishings(-1.42, floorTopY, -3.85, 2.55, 4.2, false);
      addStudioFurnishings(1.42, floorTopY, -3.85, 2.55, 4.2, true);

      // Front suite (Z: +1.55 to +6.0)
      addBox(W - 0.4, wallH, 0.12, 0, wallCenterY, 1.55, matPartition);
      addStudioFurnishings(-0.5, floorTopY, 3.8, 4.3, 4.2, false);
    } else if (f === 0) {
      // 1F: Rear studio suite + front lobby / moto parking
      addStudioFurnishings(-0.4, floorTopY, -3.85, 4.5, 4.2, false);
    } else {
      // 5F: Rear suite + compact suite beside stairs
      addStudioFurnishings(-0.4, floorTopY, -3.85, 4.5, 4.2, false);
    }
  }

  // Roof slab + parapet + stairwell penthouse + stainless water tank
  const roofY = DEMO_FLOORS * DEMO_FLOOR_HEIGHT;
  const roofDepth = D - 2.6;
  const roofCenterZ = -1.3;
  addBox(W, 0.24, roofDepth, 0, roofY + 0.12, roofCenterZ, matSlab);
  // Parapet walls
  addBox(W, 0.9, 0.18, 0, roofY + 0.6, roofCenterZ - roofDepth / 2 + 0.09, matExtWall);
  addBox(W, 0.9, 0.18, 0, roofY + 0.6, roofCenterZ + roofDepth / 2 - 0.09, matExtWall);
  addBox(0.18, 0.9, roofDepth, -W / 2 + 0.09, roofY + 0.6, roofCenterZ, matExtWall);
  addBox(0.18, 0.9, roofDepth, W / 2 - 0.09, roofY + 0.6, roofCenterZ, matExtWall);

  // Stairwell penthouse
  addBox(2.2, 2.2, 2.8, 1.6, roofY + 1.3, 0, matAccentWall);

  // Cylindrical stainless water tank
  const tankGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.55, 20);
  const tankMesh = new THREE.Mesh(
    tankGeo,
    makeMat(0xcbd5e1, { roughness: 0.25, metalness: 0.78 })
  );
  tankMesh.position.set(-1.3, roofY + 1.15, -3.4);
  tankMesh.castShadow = true;
  group.add(tankMesh);

  const { meshCount, triangleCount } = attachClipPlaneToObject(group, clipPlane, true, 0.22);
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  box.getSize(size);

  return {
    group,
    stats: {
      name: '標準 5F 透天隔套示意模型（預設範例）',
      format: 'demo',
      width: Number(W.toFixed(1)),
      depth: Number(D.toFixed(1)),
      height: Number(size.y.toFixed(1)),
      scaledHeight: size.y,
      meshCount,
      triangleCount,
      unitLabel: '公尺 (m)',
    },
  };
}

export const SiteAnd3DStudio: React.FC<SiteAnd3DStudioProps> = ({
  activeCase,
  onUpdateCase,
  onSelectAddressOrPoint,
  onCreateCaseFromLocation,
  townships,
  townsGeoJson,
  provenance,
}) => {
  // Preview exploration pin when no PropertyCase is active yet
  const [previewPin, setPreviewPin] = useState<{
    lat: number;
    lng: number;
    label: string;
    town: TownshipRecord | null;
  } | null>(null);

  const effectiveLat = activeCase?.lat ?? previewPin?.lat ?? DEFAULT_MAP_CENTER[0];
  const effectiveLng = activeCase?.lng ?? previewPin?.lng ?? DEFAULT_MAP_CENTER[1];
  const effectiveCounty = activeCase?.county ?? previewPin?.town?.county ?? '臺北市';
  const effectiveTownshipName = activeCase?.township ?? previewPin?.town?.town ?? '信義區';
  const effectiveTownId = activeCase?.townId ?? previewPin?.town?.townId;
  // Layout mode
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('split');

  // --- GIS Map States ---
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayersRef = useRef<Record<string, L.TileLayer>>({});
  const siteGroupRef = useRef<L.LayerGroup | null>(null);
  const landmarksGroupRef = useRef<L.LayerGroup | null>(null);
  const poiGroupRef = useRef<L.LayerGroup | null>(null);
  const clickCallbackRef = useRef<(lat: number, lng: number) => void>(() => {});

  const [baseMap, setBaseMap] = useState<BaseMapId>('nlsc_emap');
  const [overlays, setOverlays] = useState({
    urban: false,
    landsect: false,
    photo2: false,
  });
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.65);
  const [showRings, setShowRings] = useState<boolean>(true);
  const [clickPickEnabled, setClickPickEnabled] = useState<boolean>(true);
  const [lastPickedInfo, setLastPickedInfo] = useState<string | null>(null);

  // Inline Taiwan Address Geocoding Search Bar
  const [addressQuery, setAddressQuery] = useState<string>('');
  const [isGeocoding, setIsGeocoding] = useState<boolean>(false);
  const [geocodeResult, setGeocodeResult] = useState<TaiwanGeocodeResult | null>(null);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const pendingFlyZoomRef = useRef<number | null>(null);

  // Overpass POI Scanner
  const [scanRadiusKm, setScanRadiusKm] = useState<1 | 2>(1);
  const [isScanningPoi, setIsScanningPoi] = useState<boolean>(false);
  const [poiError, setPoiError] = useState<string | null>(null);
  const [scannedPois, setScannedPois] = useState<ScannedPoi[]>([]);

  // --- 3D Viewer States ---
  const threeContainerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, -1, 0), 22));
  const modelRootRef = useRef<THREE.Group | null>(null);
  const sliceIndicatorRef = useRef<THREE.LineLoop | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [clipPct, setClipPct] = useState<number>(100);
  const [showWireframe, setShowWireframe] = useState<boolean>(true);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isLoadingModel, setIsLoadingModel] = useState<boolean>(false);
  const [modelStats, setModelStats] = useState<ModelStats>({
    name: '標準 5F 透天隔套示意模型（預設範例）',
    format: 'demo',
    width: 5.8,
    depth: 12.6,
    height: 17.8,
    scaledHeight: 17.8,
    meshCount: 0,
    triangleCount: 0,
    unitLabel: '公尺 (m)',
  });

  // Compute nearest curated Taiwan universities & parks immediately (no network required)
  const nearestLandmarks = useMemo(() => {
    return TAIWAN_LANDMARKS.map((lm) => ({
      ...lm,
      distKm: haversineKm(effectiveLat, effectiveLng, lm.lat, lm.lng),
    }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 6);
  }, [effectiveLat, effectiveLng]);

  // Active township record
  const activeTownship = useMemo(() => {
    if (effectiveTownId) {
      const byId = townships.find((t) => t.townId === effectiveTownId);
      if (byId) return byId;
    }
    return (
      townships.find(
        (t) =>
          t.county === effectiveCounty &&
          t.town === effectiveTownshipName
      ) ?? null
    );
  }, [townships, effectiveTownId, effectiveCounty, effectiveTownshipName]);

  // Update map click handler ref so Leaflet listener never uses stale state
  clickCallbackRef.current = (lat: number, lng: number) => {
    if (!clickPickEnabled) return;
    const roundedLat = Number(lat.toFixed(5));
    const roundedLng = Number(lng.toFixed(5));
    const matched = findTownshipAtPoint(roundedLat, roundedLng, townships, townsGeoJson);
    if (matched) {
      if (activeCase) {
        onUpdateCase({
          lat: roundedLat,
          lng: roundedLng,
          county: matched.county,
          township: matched.town,
          townId: matched.townId,
        });
      } else {
        setPreviewPin({
          lat: roundedLat,
          lng: roundedLng,
          label: `${matched.fullName} 地圖選點`,
          town: matched,
        });
        onSelectAddressOrPoint?.(roundedLat, roundedLng, matched.fullName, matched);
        onCreateCaseFromLocation?.({
          lat: roundedLat,
          lng: roundedLng,
          address: matched.fullName,
          label: `${matched.town}自選基地`,
          township: matched,
        });
      }
      setLastPickedInfo(
        `已鎖定 ${matched.fullName}（${roundedLat}, ${roundedLng}）｜實價中位數 ${matched.saleUnitPriceMedian.toFixed(1)} 萬/坪`
      );
    } else {
      if (activeCase) {
        onUpdateCase({
          lat: roundedLat,
          lng: roundedLng,
        });
      } else {
        setPreviewPin({
          lat: roundedLat,
          lng: roundedLng,
          label: `自選座標 (${roundedLat}, ${roundedLng})`,
          town: null,
        });
      }
      setLastPickedInfo(`已更新座標（${roundedLat}, ${roundedLng}）`);
    }
  };

  // ============================================================================
  // Leaflet Map Initialization & StrictMode-safe Cleanup
  // ============================================================================
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [effectiveLat, effectiveLng],
      zoom: activeCase ? 15 : 12,
      zoomControl: true,
      preferCanvas: true,
    });
    mapRef.current = map;

    const siteGroup = L.layerGroup().addTo(map);
    const landmarksGroup = L.layerGroup().addTo(map);
    const poiGroup = L.layerGroup().addTo(map);
    siteGroupRef.current = siteGroup;
    landmarksGroupRef.current = landmarksGroup;
    poiGroupRef.current = poiGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      clickCallbackRef.current(e.latlng.lat, e.latlng.lng);
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      map.off();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      overlayLayersRef.current = {};
      siteGroupRef.current = null;
      landmarksGroupRef.current = null;
      poiGroupRef.current = null;
    };
    // Intentionally initialize Leaflet once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-invalidate map size when layout mode switches
  useEffect(() => {
    if (layoutMode !== '3d' && mapRef.current) {
      const timer = window.setTimeout(() => {
        mapRef.current?.invalidateSize();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [layoutMode]);

  // Base map layer switching
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
    }
    const cfg = BASE_MAPS[baseMap];
    const tileLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      zIndex: 1,
    });
    tileLayer.addTo(map);
    const tileContainer = tileLayer.getContainer();
    if (tileContainer) {
      tileContainer.style.filter = cfg.darkFilter
        ? 'invert(1) hue-rotate(180deg) brightness(0.84) contrast(1.06) saturate(0.65)'
        : '';
    }
    tileLayer.bringToBack();
    baseLayerRef.current = tileLayer;
  }, [baseMap]);

  // NLSC WMTS Overlays toggling & opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    (Object.keys(NLSC_OVERLAYS) as Array<keyof typeof NLSC_OVERLAYS>).forEach((key) => {
      const enabled = overlays[key];
      const existing = overlayLayersRef.current[key];
      const cfg = NLSC_OVERLAYS[key];

      if (enabled && !existing) {
        const layer = L.tileLayer(cfg.url, {
          attribution: '&copy; 內政部國土測繪中心 NLSC',
          maxZoom: 19,
          opacity: overlayOpacity,
          zIndex: cfg.zIndex,
        });
        layer.addTo(map);
        overlayLayersRef.current[key] = layer;
      } else if (!enabled && existing) {
        map.removeLayer(existing);
        delete overlayLayersRef.current[key];
      } else if (enabled && existing) {
        existing.setOpacity(overlayOpacity);
      }
    });
  }, [overlays, overlayOpacity]);

  // Update active property marker, distance rings, and map view
  useEffect(() => {
    const map = mapRef.current;
    const siteGroup = siteGroupRef.current;
    if (!map || !siteGroup) return;

    siteGroup.clearLayers();

    if (showRings) {
      const rings: Array<{ radius: number; color: string; label: string }> = [
        { radius: 500, color: '#10b981', label: '500m 步行圈' },
        { radius: 1000, color: '#06b6d4', label: '1km 生活圈' },
        { radius: 3000, color: '#f59e0b', label: '3km 通勤圈' },
      ];
      rings.forEach((r) => {
        L.circle([effectiveLat, effectiveLng], {
          radius: r.radius,
          color: r.color,
          weight: 1.5,
          dashArray: '6 5',
          fillColor: r.color,
          fillOpacity: 0.04,
          interactive: false,
        }).addTo(siteGroup);
      });
    }

    const pinIcon = L.divIcon({
      className: 'custom-site-pin',
      html: `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;width:28px;height:28px;border-radius:9999px;background:rgba(16,185,129,0.28);border:1.5px solid #34d399;"></span>
        <span style="position:relative;width:12px;height:12px;border-radius:9999px;background:#10b981;border:2px solid #ffffff;box-shadow:0 0 12px rgba(16,185,129,0.9);"></span>
      </div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    const marker = L.marker([effectiveLat, effectiveLng], { icon: pinIcon });
    if (activeCase) {
      marker.bindPopup(
        `<div style="min-width:200px;color:#0f172a;font-size:12px;line-height:1.5;">
          <div style="font-weight:700;font-size:13px;margin-bottom:4px;">${activeCase.name}</div>
          <div style="color:#475569;">${activeCase.county}${activeCase.township} · ${activeCase.address}</div>
          <div style="margin-top:6px;display:flex;justify-content:space-between;border-top:1px solid #e2e8f0;padding-top:4px;">
            <span>開價 <b>${activeCase.askingPriceWan.toLocaleString()} 萬</b></span>
            <span>${activeCase.totalPing} 坪</span>
          </div>
          <div style="font-size:11px;color:#64748b;margin-top:2px;">座標：${activeCase.lat.toFixed(5)}, ${activeCase.lng.toFixed(5)}</div>
        </div>`
      );
    } else {
      marker.bindPopup(
        `<div style="min-width:190px;color:#0f172a;font-size:12px;line-height:1.5;">
          <div style="font-weight:700;font-size:13px;margin-bottom:4px;">${previewPin?.label ?? '臺灣探索中心（臺北市）'}</div>
          <div style="color:#475569;">${effectiveCounty}${effectiveTownshipName}</div>
          <div style="font-size:11px;color:#64748b;margin-top:4px;">座標：${effectiveLat.toFixed(5)}, ${effectiveLng.toFixed(5)}</div>
        </div>`
      );
    }
    marker.addTo(siteGroup);

    const targetZoom = pendingFlyZoomRef.current;
    if (targetZoom !== null) {
      pendingFlyZoomRef.current = null;
      map.flyTo([effectiveLat, effectiveLng], targetZoom, {
        animate: true,
        duration: 0.85,
      });
    } else {
      map.panTo([effectiveLat, effectiveLng], { animate: true, duration: 0.5 });
    }
  }, [
    effectiveLat,
    effectiveLng,
    effectiveCounty,
    effectiveTownshipName,
    activeCase,
    previewPin?.label,
    showRings,
  ]);

  // Render curated nearby Taiwan landmarks (universities / parks)
  useEffect(() => {
    const group = landmarksGroupRef.current;
    if (!group) return;
    group.clearLayers();

    nearestLandmarks.forEach((lm) => {
      if (lm.distKm > 35) return;
      const color =
        lm.category === 'university'
          ? '#a78bfa'
          : lm.category === 'science_park'
          ? '#f59e0b'
          : lm.category === 'industrial_park'
          ? '#fb923c'
          : '#38bdf8';

      const icon = L.divIcon({
        className: 'landmark-dot',
        html: `<div style="width:11px;height:11px;border-radius:9999px;background:${color};border:2px solid #0f172a;box-shadow:0 0 8px ${color};"></div>`,
        iconSize: [11, 11],
        iconAnchor: [5, 5],
      });

      L.marker([lm.lat, lm.lng], { icon })
        .bindTooltip(
          `${lm.name}（距離 ${lm.distKm.toFixed(1)} km｜約 ${(lm.populationCount / 1000).toFixed(1)}k 人）`,
          { direction: 'top', offset: [0, -6] }
        )
        .addTo(group);
    });
  }, [nearestLandmarks]);

  // Render live Overpass scanned POIs
  useEffect(() => {
    const group = poiGroupRef.current;
    if (!group) return;
    group.clearLayers();

    scannedPois.forEach((poi) => {
      const meta = POI_META[poi.category];
      L.circleMarker([poi.lat, poi.lng], {
        radius: 5,
        color: '#0f172a',
        weight: 1,
        fillColor: meta.color,
        fillOpacity: 0.9,
      })
        .bindTooltip(
          `[${meta.label}] ${poi.name} (${(poi.distKm * 1000).toFixed(0)}m)`,
          { direction: 'top' }
        )
        .addTo(group);
    });
  }, [scannedPois]);

  // Inline Taiwan Address Geocoding Search Handler
  const handleAddressSearch = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const trimmed = addressQuery.trim();
      if (!trimmed) return;

      setIsGeocoding(true);
      setGeocodeError(null);
      try {
        const res = await geocodeTaiwanAddress(trimmed, townships, townsGeoJson);
        if (!res) {
          setGeocodeError(
            '找不到對應的臺灣地址或地標，請嘗試加上縣市或鄉鎮區名稱（例如：台北市大安區和平東路）。'
          );
          return;
        }

        const flyZoom =
          res.precision === 'exact'
            ? 17
            : res.precision === 'street'
            ? 16
            : res.precision === 'landmark'
            ? 15
            : 13;
        pendingFlyZoomRef.current = flyZoom;

        const roundedLat = Number(res.lat.toFixed(6));
        const roundedLng = Number(res.lng.toFixed(6));
        if (activeCase) {
          onUpdateCase({
            address: res.normalizedAddress,
            lat: roundedLat,
            lng: roundedLng,
            county: res.township.county,
            township: res.township.town,
            townId: res.township.townId,
          });
        } else {
          setPreviewPin({
            lat: roundedLat,
            lng: roundedLng,
            label: res.shortLabel,
            town: res.township,
          });
          onSelectAddressOrPoint?.(
            roundedLat,
            roundedLng,
            res.normalizedAddress || res.shortLabel,
            res.township
          );
          onCreateCaseFromLocation?.({
            lat: roundedLat,
            lng: roundedLng,
            address: res.normalizedAddress || trimmed,
            label: res.shortLabel,
            township: res.township,
          });
        }

        setGeocodeResult(res);
        setLastPickedInfo(null);
      } catch {
        setGeocodeError('地址定位服務暫時無回應，請稍後再試或直接於地圖點選基地位置。');
      } finally {
        setIsGeocoding(false);
      }
    },
    [
      addressQuery,
      townships,
      townsGeoJson,
      activeCase,
      onUpdateCase,
      onSelectAddressOrPoint,
      onCreateCaseFromLocation,
    ]
  );

  // Live OpenStreetMap Overpass API Scanner
  const handleScanOverpass = useCallback(async () => {
    setIsScanningPoi(true);
    setPoiError(null);
    const radiusM = scanRadiusKm * 1000;
    const lat = effectiveLat;
    const lng = effectiveLng;

    const query = `[out:json][timeout:12];
(
  node["railway"~"station|halt|subway_entrance"](around:${radiusM},${lat},${lng});
  node["public_transport"="station"](around:${radiusM},${lat},${lng});
  node["amenity"~"university|college"](around:${radiusM},${lat},${lng});
  way["amenity"~"university|college"](around:${radiusM},${lat},${lng});
  node["amenity"="hospital"](around:${radiusM},${lat},${lng});
  way["amenity"="hospital"](around:${radiusM},${lat},${lng});
  node["shop"="convenience"](around:${radiusM},${lat},${lng});
  node["leisure"="park"](around:${radiusM},${lat},${lng});
  way["leisure"="park"](around:${radiusM},${lat},${lng});
  way["landuse"="industrial"](around:${radiusM},${lat},${lng});
);
out center 180;`;

    const endpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
    ];

    let data: {
      elements?: Array<{
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    } | null = null;

    for (const url of endpoints) {
      try {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 13000);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);
        if (res.ok) {
          data = await res.json();
          break;
        }
      } catch {
        // try fallback endpoint
      }
    }

    if (!data || !Array.isArray(data.elements)) {
      setPoiError('Overpass 公開節點目前繁忙或連線逾時，請稍後再試（下方仍即時顯示全臺內建大學與園區距離）。');
      setIsScanningPoi(false);
      return;
    }

    const parsed: ScannedPoi[] = [];
    const seen = new Set<string>();

    for (const el of data.elements) {
      const pLat = el.lat ?? el.center?.lat;
      const pLng = el.lon ?? el.center?.lon;
      if (pLat == null || pLng == null) continue;
      const tags = el.tags ?? {};
      let category: OverpassCategory | null = null;
      if (tags.railway || tags.public_transport === 'station') category = 'transit';
      else if (tags.amenity === 'university' || tags.amenity === 'college') category = 'university';
      else if (tags.amenity === 'hospital') category = 'hospital';
      else if (tags.shop === 'convenience') category = 'convenience';
      else if (tags.leisure === 'park') category = 'park';
      else if (tags.landuse === 'industrial') category = 'industrial';
      if (!category) continue;

      const name = tags['name:zh'] || tags.name || tags.brand || POI_META[category].label;
      const dedupKey = `${category}-${name}-${pLat.toFixed(3)}-${pLng.toFixed(3)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      parsed.push({
        id: `${el.id}-${category}`,
        name,
        category,
        lat: pLat,
        lng: pLng,
        distKm: haversineKm(lat, lng, pLat, pLng),
      });
    }

    parsed.sort((a, b) => a.distKm - b.distKm);
    setScannedPois(parsed);
    setIsScanningPoi(false);
  }, [effectiveLat, effectiveLng, scanRadiusKm]);

  const poiCategoryCounts = useMemo(() => {
    const counts: Record<OverpassCategory, number> = {
      transit: 0,
      university: 0,
      hospital: 0,
      convenience: 0,
      park: 0,
      industrial: 0,
    };
    scannedPois.forEach((p) => {
      counts[p.category] += 1;
    });
    return counts;
  }, [scannedPois]);

  // ============================================================================
  // Three.js 3D Scene Initialization & StrictMode-safe Cleanup
  // ============================================================================
  const setCameraPreset = useCallback(
    (preset: 'iso' | 'top' | 'front' | 'reset', targetHeight?: number) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const h = targetHeight ?? modelStats.scaledHeight;
      const midY = Math.max(2, h * 0.45);
      controls.target.set(0, midY, 0);

      if (preset === 'iso' || preset === 'reset') {
        camera.position.set(16, Math.max(12, h * 0.85), 18);
      } else if (preset === 'top') {
        camera.position.set(0.01, Math.max(22, h * 1.65), 0.01);
      } else if (preset === 'front') {
        camera.position.set(0, midY + 1, 22);
      }
      camera.lookAt(controls.target);
      controls.update();
    },
    [modelStats.scaledHeight]
  );

  const loadDemoBuildingIntoScene = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (modelRootRef.current) {
      scene.remove(modelRootRef.current);
      disposeObject3D(modelRootRef.current);
      modelRootRef.current = null;
    }

    const { group, stats } = buildProcedural5FBuilding(clipPlaneRef.current);
    scene.add(group);
    modelRootRef.current = group;
    setModelStats(stats);
    setClipPct(100);
    setUploadError(null);
    clipPlaneRef.current.constant = stats.scaledHeight + 0.5;
    setCameraPreset('iso', stats.scaledHeight);
  }, [setCameraPreset]);

  useEffect(() => {
    const container = threeContainerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('瀏覽器目前無法初始化 WebGL 3D 渲染環境，請確認硬體加速已啟用。');
      return;
    }

    setWebglError(null);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.FogExp2(0x0b1220, 0.012);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 640) / Math.max(1, container.clientHeight || 480),
      0.1,
      400
    );
    camera.position.set(16, 15, 18);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 4;
    controls.maxDistance = 80;
    controls.target.set(0, 7.5, 0);
    controls.update();
    controlsRef.current = controls;

    // Architectural studio lighting
    const hemiLight = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
    keyLight.position.set(18, 28, 20);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 90;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    // Subtle ground architectural grid
    const grid = new THREE.GridHelper(32, 32, 0x1e293b, 0x172033);
    grid.position.y = -0.17;
    scene.add(grid);

    // Glowing cyan horizontal slice indicator frame
    const framePts = [
      new THREE.Vector3(-7.5, 0, -9.5),
      new THREE.Vector3(7.5, 0, -9.5),
      new THREE.Vector3(7.5, 0, 9.5),
      new THREE.Vector3(-7.5, 0, 9.5),
    ];
    const frameGeo = new THREE.BufferGeometry().setFromPoints(framePts);
    const frameMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
    });
    const sliceLoop = new THREE.LineLoop(frameGeo, frameMat);
    sliceLoop.visible = false;
    scene.add(sliceLoop);
    sliceIndicatorRef.current = sliceLoop;

    // Load default procedural 5F demo building
    const { group, stats } = buildProcedural5FBuilding(clipPlaneRef.current);
    scene.add(group);
    modelRootRef.current = group;
    setModelStats(stats);
    clipPlaneRef.current.constant = stats.scaledHeight + 0.5;

    let animId = 0;
    const animate = () => {
      animId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    return () => {
      window.cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      modelRootRef.current = null;
      sliceIndicatorRef.current = null;
    };
  }, []);

  // Update horizontal floor clipping plane when slider changes
  useEffect(() => {
    const maxH = Math.max(1, modelStats.scaledHeight);
    const cutY = clipPct >= 99.5 ? maxH + 2 : Math.max(0.35, (clipPct / 100) * maxH);
    clipPlaneRef.current.constant = cutY;

    if (sliceIndicatorRef.current) {
      sliceIndicatorRef.current.visible = clipPct < 99.5;
      sliceIndicatorRef.current.position.y = cutY;
    }
  }, [clipPct, modelStats.scaledHeight]);

  // Toggle wireframe edge visibility
  useEffect(() => {
    const root = modelRootRef.current;
    if (!root) return;
    root.traverse((obj) => {
      if (obj.userData?.isEdgeOverlay) {
        obj.visible = showWireframe;
      }
    });
  }, [showWireframe, modelStats.name]);

  // Handle .STL / .GLB / .GLTF / .OBJ 3D Model File Upload
  const handleModelFile = useCallback(
    async (file: File) => {
      const scene = sceneRef.current;
      if (!scene) return;

      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!['stl', 'glb', 'gltf', 'obj'].includes(ext)) {
        setUploadError('不支援的檔案格式。請上傳 .STL（SketchUp Web 免費版）、.OBJ（Sweet Home 3D）或 .GLB / .GLTF 檔案。');
        return;
      }

      setIsLoadingModel(true);
      setUploadError(null);

      try {
        let loadedObject: THREE.Object3D;

        if (ext === 'stl') {
          const buffer = await file.arrayBuffer();
          const loader = new STLLoader();
          const geometry = loader.parse(buffer);
          if (!geometry.attributes.normal) {
            geometry.computeVertexNormals();
          }
          const mat = new THREE.MeshStandardMaterial({
            color: 0xebe3d5,
            roughness: 0.62,
            metalness: 0.08,
            side: THREE.DoubleSide,
            clippingPlanes: [clipPlaneRef.current],
            clipShadows: true,
          });
          const mesh = new THREE.Mesh(geometry, mat);
          // SketchUp STL is often Z-up; detect if bounding box Z >> Y or keep standard orientation
          geometry.computeBoundingBox();
          const bb = geometry.boundingBox;
          if (bb) {
            const sz = new THREE.Vector3();
            bb.getSize(sz);
            if (sz.z > sz.y * 1.4 && sz.z > 0) {
              mesh.rotation.x = -Math.PI / 2;
            }
          }
          const wrap = new THREE.Group();
          wrap.add(mesh);
          loadedObject = wrap;
        } else if (ext === 'obj') {
          const text = await file.text();
          const loader = new OBJLoader();
          const objGroup = loader.parse(text);
          const defaultMat = new THREE.MeshStandardMaterial({
            color: 0xe6ddd0,
            roughness: 0.64,
            metalness: 0.08,
            side: THREE.DoubleSide,
            clippingPlanes: [clipPlaneRef.current],
            clipShadows: true,
          });
          objGroup.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              if (!child.material || (Array.isArray(child.material) && child.material.length === 0)) {
                child.material = defaultMat.clone();
              }
            }
          });
          loadedObject = objGroup;
        } else {
          // .glb / .gltf
          const buffer = await file.arrayBuffer();
          const loader = new GLTFLoader();
          loadedObject = await new Promise<THREE.Group>((resolve, reject) => {
            loader.parse(
              buffer,
              '',
              (gltf) => resolve(gltf.scene),
              (err) => reject(err)
            );
          });
        }

        // Compute raw bounding box before scaling
        loadedObject.updateMatrixWorld(true);
        const rawBox = new THREE.Box3().setFromObject(loadedObject);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);

        // Normalize into a wrapper group sitting cleanly at Y=0
        const normalizedGroup = new THREE.Group();
        const scale = 16 / maxDim;
        loadedObject.scale.multiplyScalar(scale);
        loadedObject.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(loadedObject);
        const scaledCenter = new THREE.Vector3();
        const scaledSize = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        scaledBox.getSize(scaledSize);

        loadedObject.position.x -= scaledCenter.x;
        loadedObject.position.z -= scaledCenter.z;
        loadedObject.position.y -= scaledBox.min.y;
        normalizedGroup.add(loadedObject);

        const { meshCount, triangleCount } = attachClipPlaneToObject(
          normalizedGroup,
          clipPlaneRef.current,
          ext === 'stl' || ext === 'obj',
          0.26
        );

        // Toggle edges to match current wireframe state
        normalizedGroup.traverse((obj) => {
          if (obj.userData?.isEdgeOverlay) {
            obj.visible = showWireframe;
          }
        });

        // Swap out previous model cleanly
        if (modelRootRef.current) {
          scene.remove(modelRootRef.current);
          disposeObject3D(modelRootRef.current);
        }
        scene.add(normalizedGroup);
        modelRootRef.current = normalizedGroup;

        const nextScaledH = Math.max(2, scaledSize.y);
        setModelStats({
          name: file.name,
          format: ext as ModelStats['format'],
          width: Number(rawSize.x.toFixed(2)),
          depth: Number(rawSize.z.toFixed(2)),
          height: Number(rawSize.y.toFixed(2)),
          scaledHeight: nextScaledH,
          meshCount,
          triangleCount,
          unitLabel: '模型原單位',
        });
        setClipPct(100);
        clipPlaneRef.current.constant = nextScaledH + 2;
        setCameraPreset('iso', nextScaledH);
      } catch (err) {
        setUploadError(
          `解析 3D 模型失敗：${err instanceof Error ? err.message : '檔案可能損毀或格式不符'}`
        );
      } finally {
        setIsLoadingModel(false);
      }
    },
    [setCameraPreset, showWireframe]
  );

  // Compute approximate current floor indicator for the horizontal slice slider
  const activeClipFloorLabel = useMemo(() => {
    if (clipPct >= 99.5) return '全棟完整外觀';
    const cutY = (clipPct / 100) * modelStats.scaledHeight;
    if (modelStats.format === 'demo') {
      const floorNum = Math.min(DEMO_FLOORS, Math.max(1, Math.ceil(cutY / DEMO_FLOOR_HEIGHT)));
      return `水平剖面高度 ${cutY.toFixed(1)}m（檢視 ${floorNum}F 隔套格局）`;
    }
    return `水平剖面高度 ${clipPct.toFixed(0)}%`;
  }, [clipPct, modelStats.format, modelStats.scaledHeight]);

  return (
    <div className="space-y-4">
      {/* Header Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
            <Compass className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">
              基地空間地圖與 3D 隔套格局檢視器
            </h2>
            <p className="text-xs text-slate-400">
              內政部 NLSC 免費圖資（都計分區／地籍／正射）＋ OpenStreetMap 生活機能掃描 ＋ Three.js 逐層剖面檢視
            </p>
          </div>
        </div>

        {/* Workspace Layout Mode Switcher */}
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
          {(
            [
              { id: 'split', label: '雙欄並排', icon: Columns2 },
              { id: 'map', label: '全幅地圖', icon: MapIcon },
              { id: '3d', label: '全幅 3D', icon: Box },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = layoutMode === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setLayoutMode(tab.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div
        className={`grid gap-4 ${
          layoutMode === 'split' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {/* ============================================================
            PANEL A: INTERACTIVE TAIWAN GIS MAP (LEAFLET + NLSC + OVERPASS)
           ============================================================ */}
        <div
          className={`flex flex-col rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden ${
            layoutMode === '3d' ? 'hidden' : ''
          }`}
        >
          {/* Map Top Controls */}
          <div className="border-b border-slate-800 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-slate-100">
                  臺灣基地 GIS 圖台
                </span>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-cyan-300 font-mono">
                  {effectiveCounty}
                  {effectiveTownshipName} · {effectiveLat.toFixed(4)}, {effectiveLng.toFixed(4)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setClickPickEnabled((v) => !v)}
                  className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                    clickPickEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                  }`}
                  title="點擊地圖任一處自動更新基地座標並反查全臺 368 鄉鎮市區"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {clickPickEnabled ? '點擊選點：開啟' : '點擊選點：鎖定'}
                </button>
                <button
                  onClick={() => setShowRings((v) => !v)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    showRings
                      ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                  }`}
                >
                  距離圈
                </button>
              </div>
            </div>

            {!activeCase && (
              <div className="flex items-center gap-2 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200">
                <Info className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                <span>
                  尚未建立分析物件：您可直接於下方輸入全臺任一地址或點擊地圖任一處，系統將自動定位並建立投資分析檔案。
                </span>
              </div>
            )}

            {/* Inline Taiwan Address Geocoding Search Bar */}
            <form onSubmit={handleAddressSearch} className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={addressQuery}
                  onChange={(e) => setAddressQuery(e.target.value)}
                  placeholder="地址定位搜尋（如：台北市大安區和平東路、台中市西屯區逢甲路、高雄市左營區博愛路）"
                  className="w-full rounded-lg border border-slate-700/90 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isGeocoding || !addressQuery.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white transition shrink-0"
              >
                {isGeocoding ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    定位中
                  </>
                ) : (
                  <>
                    <MapPin className="h-3.5 w-3.5" />
                    地址定位
                  </>
                )}
              </button>
            </form>

            {geocodeError && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  {geocodeError}
                </span>
                <button
                  onClick={() => setGeocodeError(null)}
                  className="text-rose-300 hover:text-rose-100 shrink-0"
                >
                  關閉
                </button>
              </div>
            )}

            {geocodeResult && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-slate-200">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      (
                        {
                          exact: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
                          street: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200',
                          landmark: 'border-violet-400/50 bg-violet-500/20 text-violet-200',
                          township: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
                        } as Record<TaiwanGeocodePrecision, string>
                      )[geocodeResult.precision]
                    }`}
                  >
                    {geocodeResult.precisionLabel}
                  </span>
                  <span className="font-semibold text-white truncate">
                    {geocodeResult.township.fullName}
                  </span>
                  <span className="text-slate-400 font-mono">
                    ({geocodeResult.lat.toFixed(5)}, {geocodeResult.lng.toFixed(5)})
                  </span>
                  <span className="text-cyan-300">
                    均價 {geocodeResult.township.saleUnitPriceMedian.toFixed(1)} 萬/坪 · 套房{' '}
                    {geocodeResult.township.rentStudioMedian.toLocaleString()} 元
                  </span>
                </div>
                <button
                  onClick={() => setGeocodeResult(null)}
                  className="text-cyan-400 hover:text-cyan-200 shrink-0"
                >
                  關閉
                </button>
              </div>
            )}

            {/* Base Map + NLSC Free WMTS Overlay Toggles */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                {(Object.keys(BASE_MAPS) as BaseMapId[]).map((id) => (
                  <button
                    key={id}
                    onClick={() => setBaseMap(id)}
                    className={`rounded-md px-2 py-1 text-[11px] transition ${
                      baseMap === id
                        ? 'bg-slate-800 text-slate-100 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {BASE_MAPS[id].label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-slate-500" />
                {(Object.keys(NLSC_OVERLAYS) as Array<keyof typeof NLSC_OVERLAYS>).map((key) => {
                  const active = overlays[key];
                  return (
                    <button
                      key={key}
                      onClick={() =>
                        setOverlays((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                        active
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {NLSC_OVERLAYS[key].shortLabel}
                    </button>
                  );
                })}
              </div>

              {(overlays.urban || overlays.landsect || overlays.photo2) && (
                <div className="flex items-center gap-1.5 ml-auto text-[11px] text-slate-400">
                  <span>圖層透明度</span>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="w-20 accent-amber-400"
                  />
                  <span className="font-mono text-slate-200 w-8">
                    {Math.round(overlayOpacity * 100)}%
                  </span>
                </div>
              )}
            </div>

            {lastPickedInfo && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  {lastPickedInfo}
                </span>
                <button
                  onClick={() => setLastPickedInfo(null)}
                  className="text-emerald-400 hover:text-emerald-200"
                >
                  關閉
                </button>
              </div>
            )}
          </div>

          {/* Leaflet Map Container */}
          <div className="relative h-[440px] w-full bg-slate-950">
            <div ref={mapContainerRef} className="h-full w-full z-0" />

            {/* Distance Ring Legend Overlay */}
            {showRings && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-sm">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" /> 500m
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-cyan-400" /> 1km
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" /> 3km
                </span>
              </div>
            )}

            {/* Quick Hint Pill */}
            <div className="pointer-events-none absolute top-3 right-3 z-[400] rounded-lg border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-sm">
              {clickPickEnabled
                ? '點擊全臺任一處可即時定位並判定鄉鎮行情'
                : '點位已鎖定，拖曳瀏覽圖資'}
            </div>
          </div>

          {/* Nearby Demand Anchors + Live Overpass POI Scanner */}
          <div className="border-t border-slate-800 p-3.5 space-y-3 bg-slate-950/40">
            {/* Instant Curated Landmarks */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 text-violet-400" />
                  最近主要租屋客源錨點（大專院校／科學與工業園區）
                </h3>
                {activeTownship && (
                  <span className="text-[11px] text-slate-400">
                    本區實價均價{' '}
                    <strong className="text-emerald-400 font-mono">
                      {activeTownship.saleUnitPriceMedian.toFixed(1)}
                    </strong>{' '}
                    萬/坪 · 套房租金{' '}
                    <strong className="text-cyan-400 font-mono">
                      {activeTownship.rentStudioMedian.toLocaleString()}
                    </strong>{' '}
                    元
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {nearestLandmarks.slice(0, 4).map((lm) => (
                  <div
                    key={lm.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {lm.category === 'university' ? (
                        <GraduationCap className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                      ) : lm.category === 'transit' ? (
                        <Train className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      ) : (
                        <Factory className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      )}
                      <div className="truncate">
                        <div className="text-slate-200 font-medium truncate">{lm.name}</div>
                        <div className="text-[10px] text-slate-500">
                          約 {(lm.populationCount / 1000).toFixed(1)}k 師生／從業
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-cyan-300 shrink-0 ml-2">
                      {lm.distKm.toFixed(1)} km
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Live OpenStreetMap Overpass API Scanner */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Radar className="h-3.5 w-3.5 text-emerald-400" />
                  OSM 即時生活機能掃描（Overpass API）
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
                    {([1, 2] as const).map((km) => (
                      <button
                        key={km}
                        onClick={() => setScanRadiusKm(km)}
                        className={`rounded px-2 py-0.5 transition ${
                          scanRadiusKm === km
                            ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {km} km
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={handleScanOverpass}
                    disabled={isScanningPoi}
                    className="flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3 py-1 text-xs font-semibold text-white transition"
                  >
                    {isScanningPoi ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        掃描中…
                      </>
                    ) : (
                      <>
                        <Radar className="h-3.5 w-3.5" />
                        掃描周邊 POI
                      </>
                    )}
                  </button>
                </div>
              </div>

              {poiError && (
                <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{poiError}</span>
                </div>
              )}

              {scannedPois.length > 0 ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {(Object.keys(POI_META) as OverpassCategory[]).map((cat) => (
                      <div
                        key={cat}
                        className={`rounded-md border px-2 py-1 text-center ${POI_META[cat].bgClass}`}
                      >
                        <div className="text-[10px] opacity-90">{POI_META[cat].label}</div>
                        <div className="text-sm font-bold font-mono">
                          {poiCategoryCounts[cat]}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-0.5">
                    {scannedPois.slice(0, 14).map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: POI_META[p.category].color }}
                        />
                        {p.name}
                        <span className="font-mono text-slate-500">
                          {Math.round(p.distKm * 1000)}m
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-4 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <Train className="h-3 w-3" /> 軌道車站
                  </span>
                  <span className="flex items-center gap-1">
                    <Hospital className="h-3 w-3" /> 醫療院所
                  </span>
                  <span className="flex items-center gap-1">
                    <ShoppingBag className="h-3 w-3" /> 便利超商
                  </span>
                  <span className="flex items-center gap-1">
                    <Trees className="h-3 w-3" /> 公園綠地
                  </span>
                  <span className="ml-auto">點擊「掃描周邊 POI」即時標記於地圖</span>
                </div>
              )}
            </div>

            {/* Transparent GIS & Spatial Data Source Attribution */}
            <div className="rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-[10px] leading-relaxed text-slate-400 space-y-1">
              <div className="font-semibold text-slate-300 flex items-center justify-between gap-1">
                <span className="flex items-center gap-1">
                  <Info className="h-3 w-3 text-cyan-400" />
                  圖資、地址定位與生活機能資料來源
                </span>
                {provenance?.updatedAt && (
                  <span className="font-mono text-slate-500">
                    資料更新：{provenance.updatedAt.slice(0, 10)}
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-300">底圖與套疊圖層：</span>
                內政部國土測繪中心（NLSC）公開 WMTS（EMAP 通用版電子地圖、URBAN 都市計畫分區、LANDSECT 地籍段籍、PHOTO2 正射影像）與 OpenStreetMap。
              </div>
              <div>
                <span className="text-slate-300">地址與空間查詢：</span>
                OSM Nominatim 臺灣地理編碼、Overpass API 即時 POI 掃描、NLSC 368 鄉鎮界 Turf.js 點入多邊形反查；大專院校與園區規模參考教育部與經濟部／國科會公開統計。
              </div>
              {provenance && provenance.items.length > 0 && (
                <div className="pt-1 border-t border-slate-800/80 flex flex-wrap gap-x-3 gap-y-0.5 text-slate-500">
                  {provenance.items
                    .filter((item) =>
                      ['boundaries', 'realEstate', 'liveMaps'].includes(item.key)
                    )
                    .map((item) => (
                      <span key={item.key}>
                        <strong className="text-slate-300">{item.label}：</strong>
                        {item.agency}（{item.period} · {item.coverage}）
                      </span>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ============================================================
            PANEL B: THREE.JS 3D BUILDING & INTERIOR PARTITION VIEWER
           ============================================================ */}
        <div
          className={`flex flex-col rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden ${
            layoutMode === 'map' ? 'hidden' : ''
          }`}
        >
          {/* 3D Top Toolbar */}
          <div className="border-b border-slate-800 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-cyan-400" />
                <span className="text-sm font-semibold text-slate-100">
                  3D 建築與隔套剖面檢視器
                </span>
                <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[11px] text-cyan-300">
                  {modelStats.name}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".stl,.glb,.gltf,.obj"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleModelFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-white transition"
                >
                  <Upload className="h-3.5 w-3.5" />
                  匯入 3D 模型
                </button>
                {modelStats.format !== 'demo' && (
                  <button
                    onClick={loadDemoBuildingIntoScene}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-slate-200 transition"
                  >
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    還原預設 5F
                  </button>
                )}
              </div>
            </div>

            {/* Preset Camera Buttons + Wireframe Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'iso', label: '等角透視', icon: Eye },
                    { id: 'top', label: '俯視平面圖', icon: Maximize2 },
                    { id: 'front', label: '正面立面', icon: Building2 },
                    { id: 'reset', label: '重置視角', icon: RotateCcw },
                  ] as const
                ).map((btn) => {
                  const Icon = btn.icon;
                  return (
                    <button
                      key={btn.id}
                      onClick={() => setCameraPreset(btn.id)}
                      className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-300 transition"
                    >
                      <Icon className="h-3 w-3 text-cyan-400" />
                      {btn.label}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => setShowWireframe((v) => !v)}
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  showWireframe
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}
              >
                <Grid className="h-3 w-3" />
                建築線框：{showWireframe ? '開' : '關'}
              </button>
            </div>
          </div>

          {/* 3D Viewport with Drag-and-Drop Overlay */}
          <div
            className={`relative h-[440px] w-full bg-[#0b1220] select-none transition ${
              isDragOver ? 'ring-2 ring-inset ring-cyan-400' : ''
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleModelFile(file);
            }}
          >
            <div ref={threeContainerRef} className="h-full w-full" />

            {webglError && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-center">
                <div className="max-w-sm space-y-2 text-amber-300 text-xs">
                  <AlertCircle className="h-8 w-8 mx-auto" />
                  <p>{webglError}</p>
                </div>
              </div>
            )}

            {isLoadingModel && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm z-20">
                <div className="flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-slate-900 px-4 py-2.5 text-xs text-cyan-200">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  正在解析 3D 模型幾何與材質…
                </div>
              </div>
            )}

            {isDragOver && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-cyan-950/60 backdrop-blur-xs z-20">
                <div className="rounded-xl border-2 border-dashed border-cyan-400 bg-slate-900/90 px-6 py-4 text-center">
                  <Upload className="h-7 w-7 text-cyan-400 mx-auto mb-1.5" />
                  <div className="text-sm font-bold text-cyan-200">
                    放開滑鼠匯入 3D 建築模型
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    支援 .STL / .OBJ / .GLB / .GLTF
                  </div>
                </div>
              </div>
            )}

            {/* Top-left Model Bounding Box HUD */}
            <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur-sm space-y-0.5">
              <div className="font-semibold text-cyan-300">
                尺寸：{modelStats.width} × {modelStats.depth} × {modelStats.height}{' '}
                <span className="text-slate-500 font-normal">{modelStats.unitLabel}</span>
              </div>
              <div className="text-[10px] text-slate-400 font-mono">
                網格 {modelStats.meshCount} · 三角面 {modelStats.triangleCount.toLocaleString()}
              </div>
            </div>

            {/* Bottom-right OrbitControls Guide */}
            <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1 text-[10px] text-slate-400 backdrop-blur-sm">
              左鍵旋轉 · 右鍵平移 · 滾輪縮放 · 可直接拖曳 .STL/.OBJ/.GLB 檔案
            </div>
          </div>

          {/* Horizontal Floor Clipping Slider + SketchUp Free Workflow Tip */}
          <div className="border-t border-slate-800 p-3.5 space-y-3 bg-slate-950/40">
            {/* Horizontal Floor Clipping Plane Slider */}
            <div className="rounded-lg border border-cyan-500/25 bg-slate-900/90 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                  <Scissors className="h-3.5 w-3.5" />
                  水平樓層剖面滑桿（Horizontal Clipping Plane）
                </div>
                <span className="text-[11px] font-mono text-emerald-300">
                  {activeClipFloorLabel}
                </span>
              </div>

              <input
                type="range"
                min={8}
                max={100}
                step={1}
                value={clipPct}
                onChange={(e) => setClipPct(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />

              {/* Quick Floor Slice Preset Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap gap-1">
                  {[
                    { label: '全棟', pct: 100 },
                    { label: '5F 剖面', pct: 81 },
                    { label: '4F 剖面', pct: 64 },
                    { label: '3F 剖面', pct: 47 },
                    { label: '2F 剖面', pct: 30 },
                    { label: '1F 剖面', pct: 13 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      onClick={() => setClipPct(btn.pct)}
                      className={`rounded border px-2 py-0.5 text-[11px] transition ${
                        Math.abs(clipPct - btn.pct) <= 2
                          ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 font-semibold'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
                {modelStats.format === 'demo' && (
                  <span className="text-[11px] text-slate-400">
                    示意：前院車位 ＋ 1F～5F 共 10 間套房與中央梯廳
                  </span>
                )}
              </div>
            </div>

            {uploadError && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            {/* SketchUp Web Free & Sweet Home 3D Workflow Tip Card */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 flex items-start gap-2.5">
              <Info className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed text-slate-300 space-y-1">
                <div className="font-semibold text-amber-200">
                  免費看房 3D 建模匯入工作流（SketchUp Web 免費版 ／ Sweet Home 3D）
                </div>
                <p className="text-slate-400">
                  1. <strong className="text-slate-200">SketchUp Web 免費版</strong>：繪製隔套平面並拉高牆面後，點選「下載 →{' '}
                  <code className="text-cyan-300">.STL</code>」直接拖曳至上方視窗，系統將自動套用暖色建築光影與銳利稜線，並可拉動剖面滑桿逐層檢視。<br />
                  2. <strong className="text-slate-200">彩色材質與家具配置</strong>：可使用免費開源的{' '}
                  <strong className="text-slate-200">Sweet Home 3D</strong> 匯出{' '}
                  <code className="text-cyan-300">.OBJ</code> 或轉成{' '}
                  <code className="text-emerald-300">.GLB</code> 拖曳匯入，保留完整 PBR 材質貼圖。
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SiteAnd3DStudio;
