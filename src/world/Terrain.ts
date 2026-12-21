import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { readSeed } from "../config/GameConfig";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { HIGHWAYS } from "./Highways";
import { CITY_HALF, LAND_RECTS } from "./MapData";
import { TOWNS } from "./Towns";


const CELL = 24;
const X0 = -3000;
const Z0 = -2600;
const NX = 250;
const NZ = 225;
const COLS = NX + 1;
const ROWS = NZ + 1;

const MAX_HEIGHT = 46;
const MAX_TREES = 1200;
const TREE_SPACING = 44;

let heights: Float32Array | null = null;
let mask: Float32Array | null = null;


export interface Slope {
  /** Rise per metre when moving forward. Positive = uphill ahead. */
  forward: number;
  /** Rise per metre towards the left. Positive = ground is higher on the left. */
  left: number;
}


// ------------------------------------------------------------------ maths

function smoothstep(a: number, b: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - a) / (b - a)));

  return t * t * (3 - 2 * t);
}


function hash(ix: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iz * 668265263 + salt * 2147483647) | 0;

  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;

  return (h >>> 0) / 4294967295;
}


function valueNoise(x: number, z: number, salt: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);

  const a = hash(ix, iz, salt);
  const b = hash(ix + 1, iz, salt);
  const c = hash(ix, iz + 1, salt);
  const d = hash(ix + 1, iz + 1, salt);

  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;

  return top + (bottom - top) * sz;
}


function hillShape(x: number, z: number, salt: number): number {
  const raw =
    0.62 * valueNoise(x / 620, z / 620, salt) +
    0.28 * valueNoise(x / 280 + 17, z / 280 + 31, salt + 1) +
    0.1 * valueNoise(x / 120 + 5, z / 120 + 9, salt + 2);

  const lifted = Math.max(0, raw - 0.42) / 0.58;

  return Math.pow(lifted, 1.15);
}


// ------------------------------------------------------------------ mask

/** 0 = must stay flat (coast, city, towns, roads). 1 = hills allowed. */
function landFade(x: number, z: number): number {
  let edge = -1;

  for (const r of LAND_RECTS) {
    const d = Math.min(x - r.minX, r.maxX - x, z - r.minZ, r.maxZ - z);

    if (d > edge) edge = d;
  }

  return smoothstep(60, 220, edge);
}


function cityFade(x: number, z: number): number {
  const d = Math.max(Math.abs(x) - CITY_HALF, Math.abs(z) - CITY_HALF, 0);

  return smoothstep(110, 340, d);
}


function townFade(x: number, z: number): number {
  let fade = 1;

  for (const town of TOWNS) {
    const d = Math.hypot(x - town.cx, z - town.cz);
    const f = smoothstep(town.groundRadius + 20, town.groundRadius + 260, d);

    if (f < fade) fade = f;
  }

  return fade;
}


function carveHighways(target: Float32Array): void {
  const near = 70;
  const far = 190;
  const reach = Math.ceil(far / CELL) + 1;

  for (const highway of HIGHWAYS) {
    for (let p = 0; p < highway.count; p += 2) {
      const px = highway.xs[p];
      const pz = highway.zs[p];
      const ci = Math.round((px - X0) / CELL);
      const cj = Math.round((pz - Z0) / CELL);

      for (let j = cj - reach; j <= cj + reach; j++) {
        if (j < 0 || j >= ROWS) continue;

        for (let i = ci - reach; i <= ci + reach; i++) {
          if (i < 0 || i >= COLS) continue;

          const d = Math.hypot(X0 + i * CELL - px, Z0 + j * CELL - pz);

          if (d >= far) continue;

          const f = smoothstep(near, far, d);
          const k = j * COLS + i;

          if (f < target[k]) target[k] = f;
        }
      }
    }
  }
}


function buildMask(): Float32Array {
  const out = new Float32Array(COLS * ROWS);

  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const x = X0 + i * CELL;
      const z = Z0 + j * CELL;

      out[j * COLS + i] = landFade(x, z) * cityFade(x, z) * townFade(x, z);
    }
  }

  carveHighways(out);

  return out;
}


function buildHeights(weights: Float32Array): Float32Array {
  const seed = readSeed();
  const salt = seed % 9973;
  const offsetX = (seed % 911) * 37;
  const offsetZ = (seed % 727) * 53;
  const out = new Float32Array(COLS * ROWS);

  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      const weight = weights[k];

      if (weight <= 0.001) continue;

      const x = X0 + i * CELL + offsetX;
      const z = Z0 + j * CELL + offsetZ;

      out[k] = weight * hillShape(x, z, salt) * MAX_HEIGHT;
    }
  }

  return out;
}


function initField(): void {
  if (heights) return;

  mask = buildMask();
  heights = buildHeights(mask);
}


function maskAt(x: number, z: number): number {
  const m = mask;

  if (!m) return 0;

  const i = Math.round((x - X0) / CELL);
  const j = Math.round((z - Z0) / CELL);

  if (i < 0 || j < 0 || i >= COLS || j >= ROWS) return 0;

  return m[j * COLS + i];
}


// ------------------------------------------------------------------ queries

/** Ground height at a world position. 0 outside the hills (and before the world exists). */
export function terrainHeight(x: number, z: number): number {
  const field = heights;

  if (!field) return 0;

  const gx = (x - X0) / CELL;
  const gz = (z - Z0) / CELL;

  if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) return 0;

  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const fx = gx - i;
  const fz = gz - j;
  const k = j * COLS + i;

  const a = field[k];
  const b = field[k + 1];
  const c = field[k + COLS];
  const d = field[k + COLS + 1];

  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;

  return top + (bottom - top) * fz;
}


export function sampleSlope(x: number, z: number, yaw: number, out: Slope): void {
  if (!heights) {
    out.forward = 0;
    out.left = 0;
    return;
  }

  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const lx = Math.cos(yaw);
  const lz = -Math.sin(yaw);
  const step = 1.5;

  const ahead = terrainHeight(x + fx * step, z + fz * step);
  const behind = terrainHeight(x - fx * step, z - fz * step);
  const toLeft = terrainHeight(x + lx * step, z + lz * step);
  const toRight = terrainHeight(x - lx * step, z - lz * step);

  out.forward = (ahead - behind) / (2 * step);
  out.left = (toLeft - toRight) / (2 * step);
}


// ------------------------------------------------------------------ meshes

function detailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");

  canvas.width = 128;
  canvas.height = 128;

  const ctx = canvas.getContext("2d");

  if (!ctx) throw new Error("2D canvas is not available");

  ctx.fillStyle = "#e6e6e6";
  ctx.fillRect(0, 0, 128, 128);

  for (let n = 0; n < 900; n++) {
    const shade = 200 + Math.floor(Math.random() * 55);

    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.55)`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);

  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;

  return texture;
}


function buildTerrainMesh(field: Float32Array, weights: Float32Array): THREE.Mesh {
  const total = COLS * ROWS;
  const positions = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const colors = new Float32Array(total * 3);

  const grass = new THREE.Color(0x4d7c38);
  const dry = new THREE.Color(0x7b8a43);
  const rock = new THREE.Color(0x77706a);
  const high = new THREE.Color(0xa7a39a);
  const tint = new THREE.Color();

  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      const x = X0 + i * CELL;
      const z = Z0 + j * CELL;
      const h = field[k];

      positions[k * 3] = x;
      positions[k * 3 + 1] = h;
      positions[k * 3 + 2] = z;

      uvs[k * 2] = x / 14;
      uvs[k * 2 + 1] = z / 14;

      const left = field[j * COLS + Math.max(0, i - 1)];
      const right = field[j * COLS + Math.min(NX, i + 1)];
      const down = field[Math.max(0, j - 1) * COLS + i];
      const up = field[Math.min(NZ, j + 1) * COLS + i];
      const steep = Math.hypot((right - left) / (2 * CELL), (up - down) / (2 * CELL));

      const patch = valueNoise(x / 90, z / 90, 31);

      tint.copy(grass).lerp(dry, patch * 0.8);
      tint.lerp(rock, smoothstep(0.28, 0.55, steep));
      tint.lerp(high, smoothstep(24, 38, h));

      colors[k * 3] = tint.r;
      colors[k * 3 + 1] = tint.g;
      colors[k * 3 + 2] = tint.b;
    }
  }

  const indices: number[] = [];

  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * COLS + i;
      const b = a + 1;
      const c = a + COLS;
      const d = c + 1;

      const used =
        weights[a] > 0.002 ||
        weights[b] > 0.002 ||
        weights[c] > 0.002 ||
        weights[d] > 0.002;

      if (!used) continue;

      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailTexture(),
    roughness: 1,
    metalness: 0,
  });

  const mesh = new THREE.Mesh(geometry, material);

  mesh.receiveShadow = true;

  return mesh;
}


// ------------------------------------------------------------------ trees

function tintGeometry(source: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color(hex);

  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute("uv");

  return geometry;
}


function pineGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.28, 0.4, 2.2, 6);
  const low = new THREE.ConeGeometry(2.4, 4.2, 8);
  const mid = new THREE.ConeGeometry(1.9, 3.8, 8);
  const top = new THREE.ConeGeometry(1.3, 3.2, 8);

  trunk.translate(0, 1.1, 0);
  low.translate(0, 4.2, 0);
  mid.translate(0, 6.2, 0);
  top.translate(0, 8.0, 0);

  const merged = mergeGeometries([
    tintGeometry(trunk, 0x5a3d26),
    tintGeometry(low, 0x2f6b3a),
    tintGeometry(mid, 0x2a5f35),
    tintGeometry(top, 0x26562f),
  ]);

  if (!merged) throw new Error("Failed to merge pine geometry");

  return merged;
}


function oakGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.35, 0.5, 2.6, 6);
  const crown = new THREE.IcosahedronGeometry(2.6, 0);
  const side = new THREE.IcosahedronGeometry(1.9, 0);

  trunk.translate(0, 1.3, 0);
  crown.scale(1, 0.85, 1);
  crown.translate(0, 4.3, 0);
  side.translate(1.3, 5.1, 0.5);

  const merged = mergeGeometries([
    tintGeometry(trunk, 0x5a3d26),
    tintGeometry(crown, 0x3f7a35),
    tintGeometry(side, 0x4a8a3c),
  ]);

  if (!merged) throw new Error("Failed to merge oak geometry");

  return merged;
}


interface Spot {
  x: number;
  z: number;
  h: number;
  scale: number;
  yaw: number;
  pine: boolean;
}


function placeTrees(
  scene: THREE.Scene,
  colliders: BoxCollider[],
  rng: () => number,
): void {
  const salt = readSeed() % 9973;
  const slope: Slope = { forward: 0, left: 0 };
  const spots: Spot[] = [];

  for (let z = Z0; z < Z0 + NZ * CELL; z += TREE_SPACING) {
    for (let x = X0; x < X0 + NX * CELL; x += TREE_SPACING) {
      const px = x + (rng() - 0.5) * TREE_SPACING * 0.8;
      const pz = z + (rng() - 0.5) * TREE_SPACING * 0.8;

      if (maskAt(px, pz) < 0.45) continue;

      const h = terrainHeight(px, pz);

      if (h < 1.2) continue;

      sampleSlope(px, pz, 0, slope);

      if (Math.hypot(slope.forward, slope.left) > 0.5) continue;

      const forest = valueNoise(px / 220, pz / 220, salt + 7);
      const density = smoothstep(0.38, 0.62, forest);
      const treeLine = 1 - smoothstep(30, 40, h);
      const chance = (0.12 + 0.88 * density) * treeLine;

      if (rng() > chance) continue;

      spots.push({
        x: px,
        z: pz,
        h,
        scale: 0.8 + rng() * 0.7,
        yaw: rng() * Math.PI * 2,
        pine: h > 14 || rng() < 0.45,
      });
    }
  }

  const keep = spots.length > MAX_TREES ? MAX_TREES / spots.length : 1;
  const chosen = spots.filter(() => rng() < keep);

  const pines = chosen.filter((s) => s.pine);
  const oaks = chosen.filter((s) => !s.pine);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    flatShading: true,
  });

  const dummy = new THREE.Object3D();

  const addGroup = (group: Spot[], geometry: THREE.BufferGeometry): void => {
    if (group.length === 0) return;

    const mesh = new THREE.InstancedMesh(geometry, material, group.length);

    group.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.h - 0.15, spot.z);
      dummy.rotation.set(0, spot.yaw, 0);
      dummy.scale.setScalar(spot.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);

      colliders.push({
        minX: spot.x - 0.6,
        maxX: spot.x + 0.6,
        minZ: spot.z - 0.6,
        maxZ: spot.z + 0.6,
      });
    });

    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };

  addGroup(pines, pineGeometry());
  addGroup(oaks, oakGeometry());
}


/** Rolling hills with forests, kept clear of the city, towns, highways and coast. */
export class Terrain {
  constructor(
    scene: THREE.Scene,
    colliders: BoxCollider[],
    rng: () => number,
  ) {
    initField();

    if (!heights || !mask) throw new Error("Terrain failed to initialise");

    scene.add(buildTerrainMesh(heights, mask));
    placeTrees(scene, colliders, rng);
  }
}