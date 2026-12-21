import { NODE_COUNT, nodeCoord } from "./RoadNetwork";

export const CITY_HALF = 500;
export const BRIDGE_X1 = 494;
export const BRIDGE_X2 = 904;
export const ISLAND_CX = 1200;
export const ISLAND_HALF = 300;
export const ISLAND_X1 = ISLAND_CX - ISLAND_HALF;
export const ISLAND_X2 = ISLAND_CX + ISLAND_HALF;

export const MAP_MIN_X = -3060;
export const MAP_MAX_X = 3060;
export const MAP_MIN_Z = -2660;
export const MAP_MAX_Z = 2860;

export interface LandRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Land masses around the city. Everything else is open sea. */
export const LAND_RECTS: readonly LandRect[] = [
  { minX: -3000, maxX: 500, minZ: -2600, maxZ: 2800 },
  { minX: 500, maxX: 3000, minZ: 360, maxZ: 2800 },
  { minX: 500, maxX: 3000, minZ: -2600, maxZ: -360 },
];

/** Kept for compatibility. The city no longer has a wall, so these are unused. */
export const GATE_HALF = 15;
export const CITY_GATES = {
  north: [0],
  south: [-200, 200],
  east: [0, 400],
  west: [-200, 200],
} as const;

export interface RoadSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

function build(): RoadSegment[] {
  const list: RoadSegment[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const c = nodeCoord(i);
    list.push({ x1: c, z1: -CITY_HALF, x2: c, z2: CITY_HALF, width: 24 });
    list.push({ x1: -CITY_HALF, z1: c, x2: CITY_HALF, z2: c, width: 24 });
  }
  list.push({ x1: CITY_HALF, z1: 0, x2: ISLAND_X1, z2: 0, width: 24 });
  list.push({ x1: ISLAND_X1, z1: 0, x2: 1480, z2: 0, width: 24 });
  list.push({ x1: ISLAND_CX, z1: -280, x2: ISLAND_CX, z2: 280, width: 24 });
  return list;
}

export const ROAD_SEGMENTS: readonly RoadSegment[] = build();

export function isOnBridge(x: number, z: number): boolean {
  return x > 520 && x < ISLAND_X1 && Math.abs(z) < 14;
}

/** True when the point is on land (city, mainland, island or the bridge deck). */
export function isLand(x: number, z: number, margin = 0): boolean {
  if (Math.abs(x) <= CITY_HALF - margin && Math.abs(z) <= CITY_HALF - margin) return true;
  for (const r of LAND_RECTS) {
    if (x >= r.minX + margin && x <= r.maxX - margin && z >= r.minZ + margin && z <= r.maxZ - margin) return true;
  }
  if (x > ISLAND_X1 + margin && x < ISLAND_X2 - margin && Math.abs(z) < ISLAND_HALF - margin) return true;
  if (x > BRIDGE_X1 - 6 && x < BRIDGE_X2 + 6 && Math.abs(z) < 14 - margin) return true;
  return false;
}

function rectDistance(x: number, z: number, minX: number, maxX: number, minZ: number, maxZ: number): number {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  return Math.hypot(dx, dz);
}

export function distanceToLand(x: number, z: number): number {
  let best = Infinity;
  for (const r of LAND_RECTS) best = Math.min(best, rectDistance(x, z, r.minX, r.maxX, r.minZ, r.maxZ));
  return best;
}