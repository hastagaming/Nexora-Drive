import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { createRng } from "../utils/MathUtils";
import { HIGHWAYS, HIGHWAY_STEP, HIGHWAY_WIDTH, pointAt } from "./Highways";
import type { Highway, PathPoint } from "./Highways";
import { LANDMARKS } from "./Landmarks";
import { LAND_RECTS } from "./MapData";
import { TOWNS, TOWN_HALF } from "./Towns";
import type { TownDef, TownTheme } from "./Towns";

type Kind = "house" | "shop" | "apartment" | "warehouse" | "office";
const KINDS: readonly Kind[] = ["house", "shop", "apartment", "warehouse", "office"];

interface KindSpec {
  w: [number, number];
  d: [number, number];
  h: [number, number];
  cw: number;
  ch: number;
  colors: readonly string[];
  winW: number;
  winH: number;
  lit: number;
}

const SPECS: Readonly<Record<Kind, KindSpec>> = {
  house: { w: [12, 17], d: [10, 14], h: [5, 7], cw: 4, ch: 3, colors: ["#f0e6d2", "#e5d3b8", "#cfd8dc", "#e8c9a0", "#d9b8a8", "#c5d0b5"], winW: 0.42, winH: 0.42, lit: 0.5 },
  shop: { w: [18, 26], d: [16, 22], h: [6, 9], cw: 3.6, ch: 3.6, colors: ["#e0c9a6", "#c9d6df", "#d9b4a8", "#b8c7a8"], winW: 0.6, winH: 0.5, lit: 0.6 },
  apartment: { w: [20, 26], d: [20, 26], h: [12, 26], cw: 3.4, ch: 3.1, colors: ["#d6c7b0", "#c9a98b", "#b9c0c7", "#dcd2c2", "#c08f7a", "#a7b5a0"], winW: 0.5, winH: 0.5, lit: 0.55 },
  warehouse: { w: [28, 36], d: [22, 28], h: [9, 12], cw: 6, ch: 6, colors: ["#8d939b", "#a7adb3", "#7f8a95", "#b4a98c"], winW: 0.3, winH: 0.2, lit: 0.3 },
  office: { w: [20, 28], d: [20, 26], h: [28, 44], cw: 2.8, ch: 3.8, colors: ["#b9b2a5", "#a8a39a", "#8d98a3", "#9aa4a0"], winW: 0.72, winH: 0.6, lit: 0.5 },
};

const WEIGHTS: Readonly<Record<TownTheme, ReadonlyArray<readonly [Kind, number]>>> = {
  mining: [["warehouse", 0.45], ["house", 0.25], ["shop", 0.15], ["apartment", 0.15]],
  suburb: [["house", 0.65], ["shop", 0.15], ["apartment", 0.2]],
  alpine: [["house", 0.7], ["shop", 0.2], ["apartment", 0.1]],
  beach: [["house", 0.35], ["shop", 0.3], ["apartment", 0.35]],
  desert: [["warehouse", 0.3], ["house", 0.4], ["shop", 0.2], ["apartment", 0.1]],
  airport: [["warehouse", 0.35], ["office", 0.2], ["shop", 0.15], ["apartment", 0.3]],
  farm: [["house", 0.5], ["warehouse", 0.35], ["shop", 0.15]],
};

const TREE: Readonly<Record<TownTheme, "oak" | "pine" | "palm" | "none">> = {
  mining: "pine",
  suburb: "oak",
  alpine: "pine",
  beach: "palm",
  desert: "none",
  airport: "oak",
  farm: "oak",
};

interface Spot {
  x: number;
  z: number;
  s: number;
}

interface Inst {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color?: THREE.Color;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const hex = (list: readonly string[]): THREE.Color[] => list.map((h) => new THREE.Color(h));
const LEAF = hex(["#2f6b3a", "#3f7f45", "#4f9150", "#2b5d44", "#5a9b4a"]);
const PINE = hex(["#244d36", "#2c5e3f", "#1f4430"]);
const PALM = hex(["#3f9b4a", "#4aa856", "#35893f"]);
const ROCK = hex(["#59616b", "#6b6358", "#4a4f57"]);

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  return { canvas, ctx };
}

function finish(canvas: HTMLCanvasElement, repeat: boolean, anisotropy = 8): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  return texture;
}

function grassTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = createRng(808);
  ctx.fillStyle = "#4a7f45";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(rng() * 256, rng() * 256, 3, 3);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = "rgba(60,110,50,0.18)";
    ctx.fillRect(rng() * 256, rng() * 256, 30 + rng() * 40, 20 + rng() * 30);
  }
  return finish(canvas, true);
}

function highwayTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const { canvas, ctx } = makeCanvas(W, H);
  const rng = createRng(555);
  const total = HIGHWAY_WIDTH + 6;
  const px = W / total;
  const py = H / 24;
  ctx.fillStyle = "#6b5f48";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#23262b";
  ctx.fillRect(3 * px, 0, HIGHWAY_WIDTH * px, H);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(3 * px + rng() * HIGHWAY_WIDTH * px, rng() * H, 2, 2);
  }
  ctx.fillStyle = "#d8dde3";
  ctx.fillRect((3 + 0.6) * px, 0, 0.25 * px, H);
  ctx.fillRect((3 + HIGHWAY_WIDTH - 0.85) * px, 0, 0.25 * px, H);
  const mid = total / 2;
  ctx.fillStyle = "#e3b23c";
  ctx.fillRect((mid - 0.4) * px, 0, 0.18 * px, H);
  ctx.fillRect((mid + 0.22) * px, 0, 0.18 * px, H);
  ctx.fillStyle = "#d8dde3";
  for (const off of [-5.5, 5.5]) {
    for (let y = 0; y < 24; y += 12) ctx.fillRect((mid + off - 0.12) * px, y * py, 0.24 * px, 6 * py);
  }
  const texture = finish(canvas, false);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function townTexture(): THREE.CanvasTexture {
  const S = 1600;
  const ppm = 4;
  const c = S / 2;
  const { canvas, ctx } = makeCanvas(S, S);
  const rng = createRng(909);
  const lines = [-100, 0, 100];
  ctx.fillStyle = "#6a7078";
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = "#8d939b";
  for (const r of lines) {
    ctx.fillRect(c + (r - 9.5) * ppm, 0, 19 * ppm, S);
    ctx.fillRect(0, c + (r - 9.5) * ppm, S, 19 * ppm);
  }
  ctx.fillStyle = "#23262b";
  for (const r of lines) {
    ctx.fillRect(c + (r - 7) * ppm, 0, 14 * ppm, S);
    ctx.fillRect(0, c + (r - 7) * ppm, S, 14 * ppm);
  }
  for (let i = 0; i < 20000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(rng() * S, rng() * S, 2, 2);
  }
  ctx.fillStyle = "#e3b23c";
  for (const r of lines) {
    for (let p = 0; p < S; p += 5 * ppm) {
      let skip = false;
      for (const q of lines) {
        if (Math.abs(p + 2.5 * ppm - (c + q * ppm)) < 8 * ppm) skip = true;
      }
      if (skip) continue;
      ctx.fillRect(c + r * ppm - 0.15 * ppm, p, 0.3 * ppm, 2.5 * ppm);
      ctx.fillRect(p, c + r * ppm - 0.15 * ppm, 2.5 * ppm, 0.3 * ppm);
    }
  }
  return finish(canvas, false);
}

function windowTextures(spec: KindSpec, seed: number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const S = 128;
  const a = makeCanvas(S, S);
  const e = makeCanvas(S, S);
  const rng = createRng(seed);
  a.ctx.fillStyle = "#e9e6df";
  a.ctx.fillRect(0, 0, S, S);
  e.ctx.fillStyle = "#000000";
  e.ctx.fillRect(0, 0, S, S);
  const cell = S / 2;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const ww = cell * spec.winW;
      const wh = cell * spec.winH;
      const x = c * cell + (cell - ww) / 2;
      const y = r * cell + (cell - wh) / 2 + cell * 0.05;
      const lit = rng() < spec.lit;
      a.ctx.fillStyle = lit ? "#31485c" : "#1b2733";
      a.ctx.fillRect(x, y, ww, wh);
      if (lit) {
        e.ctx.fillStyle = "#ffd98a";
        e.ctx.fillRect(x + 1, y + 1, ww - 2, wh - 2);
      }
    }
  }
  return { map: finish(a.canvas, true, 4), emissive: finish(e.canvas, true, 4) };
}

function signTexture(name: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 256);
  ctx.fillStyle = "#145a32";
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 1004, 236);
  ctx.fillStyle = "#e8f5e9";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 46px Arial, sans-serif";
  ctx.fillText("WELCOME TO", 512, 74);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 104px 'Arial Black', Arial, sans-serif";
  ctx.fillText(name, 512, 168);
  return finish(canvas, false, 4);
}

function runwayTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(2048, 128);
  ctx.fillStyle = "#2a2d32";
  ctx.fillRect(0, 0, 2048, 128);
  ctx.fillStyle = "#e8e8e8";
  ctx.fillRect(0, 6, 2048, 3);
  ctx.fillRect(0, 119, 2048, 3);
  for (let x = 160; x < 1888; x += 96) ctx.fillRect(x, 60, 56, 8);
  for (let k = 0; k < 8; k++) {
    ctx.fillRect(40, 16 + k * 13, 80, 6);
    ctx.fillRect(1928, 16 + k * 13, 80, 6);
  }
  return finish(canvas, false);
}

function boxGeometry(
  w: number,
  h: number,
  d: number,
  color: THREE.Color,
  tileW: number,
  tileH: number,
  flat: boolean,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  const colors = new Float32Array(24 * 3);
  for (let f = 0; f < 6; f++) {
    const width = f < 2 ? d : w;
    const shade = f === 2 ? 0.75 : f === 3 ? 0.5 : 1;
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      if (flat || f === 2 || f === 3) uv.setXY(i, 0.02, 0.02);
      else uv.setXY(i, (uv.getX(i) * width) / tileW, (uv.getY(i) * h) / tileH);
      colors[i * 3] = color.r * shade;
      colors[i * 3 + 1] = color.g * shade;
      colors[i * 3 + 2] = color.b * shade;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Land, sea walls, six winding highways, six towns and their scenery. */
export class WorldExpansion {
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly lampGlow = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  private readonly pending: Record<Kind, THREE.BufferGeometry[]> = {
    house: [],
    shop: [],
    apartment: [],
    warehouse: [],
    office: [],
  };
  private readonly oaks: Spot[] = [];
  private readonly pines: Spot[] = [];
  private readonly palms: Spot[] = [];
  private readonly lamps: Spot[] = [];
  private readonly rocks: Spot[] = [];
  private readonly derricks: Spot[] = [];
  private readonly tanks: Spot[] = [];
  private readonly p: PathPoint = { x: 0, z: 0, tx: 0, tz: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: BoxCollider[],
    private readonly rng: () => number,
  ) {
    this.buildLand();
    this.buildShallows();
    const road = highwayTexture();
    for (const h of HIGHWAYS) {
      this.buildHighway(h, road);
      this.roadsideTrees(h);
    }
    const town = townTexture();
    for (const t of TOWNS) this.buildTown(t, town);
    this.finish();
  }

  update(_dt: number, night: number): void {
    for (const m of this.materials) m.emissiveIntensity = night * 1.8;
    this.lampGlow.color.setRGB(1, 0.82, 0.5).multiplyScalar(0.25 + night * 4.5);
  }

  // ------------------------------------------------------------------ land and boundaries

  private buildLand(): void {
    const grass = grassTexture();
    const side = new THREE.MeshStandardMaterial({ color: 0x59616b, roughness: 0.95 });
    for (const r of LAND_RECTS) {
      const w = r.maxX - r.minX;
      const d = r.maxZ - r.minZ;
      const tex = grass.clone();
      tex.repeat.set(w / 24, d / 24);
      tex.needsUpdate = true;
      const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 8, d), [side, side, top, side, side, side]);
      mesh.position.set((r.minX + r.maxX) / 2, -4.04, (r.minZ + r.maxZ) / 2);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  /** Pale shallow water around every coast so the open sea reads as an ocean. */
  private buildShallows(): void {
    const material = new THREE.MeshStandardMaterial({
      color: 0x3fb8c9,
      roughness: 0.2,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const rects = [
      ...LAND_RECTS,
      { minX: 900, maxX: 1500, minZ: -300, maxZ: 300 },
    ];
    for (const r of rects) {
      const pad = 90;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(r.maxX - r.minX + pad * 2, r.maxZ - r.minZ + pad * 2),
        material,
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set((r.minX + r.maxX) / 2, -2.5, (r.minZ + r.maxZ) / 2);
      this.scene.add(mesh);
    }
  }

  private buildSeaWalls(): void {
    const walls: Array<[number, number, number, number]> = [
      [-3000, -2994, -2600, 2800],
      [-3000, 500, -2600, -2594],
      [-3000, 3000, 2794, 2800],
      [494, 500, -2600, -502],
      [2994, 3000, 360, 2800],
      [500, 3000, 360, 366],
    ];
    const material = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.8 });
    for (const [x0, x1, z0, z1] of walls) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 1.4, z1 - z0), material);
      mesh.position.set((x0 + x1) / 2, 0.7, (z0 + z1) / 2);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
    }
  }

  private onLand(x: number, z: number): boolean {
    for (const r of LAND_RECTS) {
      if (x > r.minX + 8 && x < r.maxX - 8 && z > r.minZ + 8 && z < r.maxZ - 8) return true;
    }
    return false;
  }

  private nearTown(x: number, z: number, radius: number): boolean {
    for (const t of TOWNS) {
      if (Math.hypot(x - t.cx, z - t.cz) < radius) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ highways

  private buildHighway(h: Highway, texture: THREE.Texture): void {
    const half = HIGHWAY_WIDTH / 2 + 3;
    const y = 0.03 + HIGHWAYS.indexOf(h) * 0.004;
    const n = h.count;
    const pos = new Float32Array(n * 2 * 3);
    const nor = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    const idx = new Uint32Array((n - 1) * 6);

    for (let i = 0; i < n; i++) {
      pointAt(h, i, this.p);
      const lx = this.p.tz * half;
      const lz = -this.p.tx * half;
      const o = i * 6;
      pos[o] = this.p.x + lx;
      pos[o + 1] = y;
      pos[o + 2] = this.p.z + lz;
      pos[o + 3] = this.p.x - lx;
      pos[o + 4] = y;
      pos[o + 5] = this.p.z - lz;
      nor[o + 1] = 1;
      nor[o + 4] = 1;
      const v = (i * HIGHWAY_STEP) / 24;
      uv[i * 4] = 0;
      uv[i * 4 + 1] = v;
      uv[i * 4 + 2] = 1;
      uv[i * 4 + 3] = v;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.set([a, b, c, b, d, c], i * 6);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private roadsideTrees(h: Highway): void {
    const len = (h.count - 1) * HIGHWAY_STEP;
    let s = 140;
    while (s < len - 140) {
      s += 28 + this.rng() * 26;
      const i = Math.min(h.count - 1, Math.round(s / HIGHWAY_STEP));
      pointAt(h, i, this.p);
      const side = this.rng() < 0.5 ? -1 : 1;
      const off = 17 + this.rng() * 26;
      const x = this.p.x + this.p.tz * side * off;
      const z = this.p.z - this.p.tx * side * off;
      if (!this.onLand(x, z) || this.nearTown(x, z, 270) || Math.hypot(x - h.xs[0], z - h.zs[0]) < 90) continue;
      const size = 0.9 + this.rng() * 0.7;
      if (this.rng() < 0.55) this.oaks.push({ x, z, s: size });
      else this.pines.push({ x, z, s: size });
      if (off < 25) this.colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 });
    }
  }

  // ------------------------------------------------------------------ towns

  private range(r: readonly [number, number]): number {
    return r[0] + this.rng() * (r[1] - r[0]);
  }

  private pickKind(weights: ReadonlyArray<readonly [Kind, number]>): Kind {
    let total = 0;
    for (const [, w] of weights) total += w;
    let roll = this.rng() * total;
    for (const [kind, w] of weights) {
      roll -= w;
      if (roll <= 0) return kind;
    }
    return weights[weights.length - 1][0];
  }

  private tree(theme: TownTheme, x: number, z: number): void {
    const style = TREE[theme];
    if (style === "none") return;
    const s = 0.9 + this.rng() * 0.5;
    if (style === "oak") this.oaks.push({ x, z, s });
    else if (style === "pine") this.pines.push({ x, z, s });
    else this.palms.push({ x, z, s });
    this.colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 });
  }

  private addBuilding(kind: Kind, x: number, z: number, w: number, d: number, h: number): void {
    const spec = SPECS[kind];
    const color = new THREE.Color(spec.colors[Math.floor(this.rng() * spec.colors.length)]);
    const body = boxGeometry(w, h, d, color, spec.cw * 2, spec.ch * 2, false);
    body.translate(x, 0, z);
    const roof = boxGeometry(w + 0.6, 0.5, d + 0.6, new THREE.Color(0x3b3f45), 1, 1, true);
    roof.translate(x, h, z);
    this.pending[kind].push(body, roof);
    this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  private onEntryRoad(town: TownDef, x: number, z: number): boolean {
    const dx = x - town.cx;
    const dz = z - town.cz;
    const along = dx * -town.entryDx + dz * -town.entryDz;
    const across = Math.abs(dx * town.entryDz - dz * town.entryDx);
    return along > 0 && across < 28;
  }

  private buildTown(town: TownDef, texture: THREE.Texture): void {
    const { cx, cz } = town;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(TOWN_HALF * 2, TOWN_HALF * 2),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92 }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(cx, 0.012, cz);
    plane.receiveShadow = true;
    this.scene.add(plane);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(town.groundRadius, 48),
      new THREE.MeshStandardMaterial({ color: town.ground, roughness: 1 }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(cx, 0.006, cz);
    disc.receiveShadow = true;
    this.scene.add(disc);

    const reserved = LANDMARKS.filter((l) => !l.city && Math.abs(l.x - town.cx) < 210 && Math.abs(l.z - town.cz) < 210);
    const blocked = (x: number, z: number, half: number): boolean =>
      reserved.some((l) => Math.abs(x - l.x) < l.w / 2 + half + 3 && Math.abs(z - l.z) < l.d / 2 + half + 3);

    const weights = WEIGHTS[town.theme];
    const centers = [-150, -50, 50, 150];
    for (const bx of centers) {
      for (const bz of centers) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const x = cx + bx + sx * 21 + (this.rng() - 0.5) * 4;
            const z = cz + bz + sz * 21 + (this.rng() - 0.5) * 4;
            if (blocked(x, z, 17)) continue;
            if (this.rng() < 0.22) {
              this.tree(town.theme, x, z);
              continue;
            }
            const kind = this.pickKind(weights);
            const spec = SPECS[kind];
            this.addBuilding(kind, x, z, Math.min(34, this.range(spec.w)), Math.min(34, this.range(spec.d)), this.range(spec.h));
          }
        }
      }
    }

    for (const ix of [-100, 0, 100]) {
      for (const iz of [-100, 0, 100]) {
        for (const k of [-1, 1]) {
          const x = cx + ix + k * 10;
          const z = cz + iz + k * 10;
          if (!blocked(x, z, 1)) this.lamps.push({ x, z, s: 1 });
        }
      }
    }

    if (town.theme === "beach") {
      for (let a = -190; a <= 190; a += 22) {
        for (const k of [-1, 1]) {
          for (const [x, z] of [
            [cx + k * 12, cz + a],
            [cx + a, cz + k * 12],
          ] as const) {
            if (!blocked(x, z, 1)) this.tree(town.theme, x, z);
          }
        }
      }
    }

    this.buildExtras(town);
    this.buildGantry(town);
  }

  private buildExtras(town: TownDef): void {
    const { cx, cz } = town;
    if (town.theme === "mining") {
      for (let i = 0; i < 10; i++) {
        const a = this.rng() * Math.PI * 2;
        const r = 250 + this.rng() * 90;
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (this.onEntryRoad(town, x, z)) continue;
        const s = 5 + this.rng() * 7;
        this.rocks.push({ x, z, s });
        this.colliders.push({ minX: x - s * 0.8, maxX: x + s * 0.8, minZ: z - s * 0.8, maxZ: z + s * 0.8 });
      }
    } else if (town.theme === "desert") {
      for (let i = 0; i < 8; i++) {
        const a = this.rng() * Math.PI * 2;
        const r = 240 + this.rng() * 100;
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (this.onEntryRoad(town, x, z)) continue;
        this.derricks.push({ x, z, s: 0.8 + this.rng() * 0.5 });
        this.colliders.push({ minX: x - 1.8, maxX: x + 1.8, minZ: z - 1.8, maxZ: z + 1.8 });
      }
      for (let i = 0; i < 4; i++) {
        const x = cx - 260 + i * 22;
        const z = cz + 230;
        if (this.onEntryRoad(town, x, z)) continue;
        this.tanks.push({ x, z, s: 1 });
        this.colliders.push({ minX: x - 8, maxX: x + 8, minZ: z - 8, maxZ: z + 8 });
      }
    } else if (town.theme === "airport") {
      const runway = new THREE.Mesh(
        new THREE.PlaneGeometry(520, 40),
        new THREE.MeshStandardMaterial({ map: runwayTexture(), roughness: 0.9 }),
      );
      runway.rotation.x = -Math.PI / 2;
      runway.position.set(cx + 560, 0.02, cz);
      runway.receiveShadow = true;
      this.scene.add(runway);
      this.addBuilding("warehouse", cx + 330, cz - 70, 40, 30, 11);
      this.addBuilding("warehouse", cx + 400, cz - 70, 40, 30, 11);
    }
  }

  private buildGantry(town: TownDef): void {
    const ex = town.cx - town.entryDx * TOWN_HALF;
    const ez = town.cz - town.entryDz * TOWN_HALF;
    const gx = ex + town.entryDx * 12;
    const gz = ez + town.entryDz * 12;
    const texture = signTexture(town.name);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 4.2),
      new THREE.MeshStandardMaterial({
        map: texture,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.6,
      }),
    );
    board.position.set(gx, 8.3, gz);
    board.rotation.y = Math.atan2(-town.entryDx, -town.entryDz);
    this.scene.add(board);

    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.6, metalness: 0.4 });
    for (const side of [-1, 1]) {
      const px = gx + town.entryDz * side * 12;
      const pz = gz - town.entryDx * side * 12;
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9, 0.7), poleMaterial);
      pole.position.set(px, 4.5, pz);
      pole.castShadow = true;
      this.scene.add(pole);
      this.colliders.push({ minX: px - 0.5, maxX: px + 0.5, minZ: pz - 0.5, maxZ: pz + 0.5 });
    }
  }

  // ------------------------------------------------------------------ instancing

  private addInstances(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    items: readonly Inst[],
    castShadow: boolean,
  ): void {
    if (items.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    items.forEach((it, i) => {
      p.set(it.x, it.y, it.z);
      s.set(it.sx, it.sy, it.sz);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      if (it.color) mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private pick(list: readonly THREE.Color[]): THREE.Color {
    return list[Math.floor(this.rng() * list.length)];
  }

  private finish(): void {
    KINDS.forEach((kind, k) => {
      const geometries = this.pending[kind];
      if (geometries.length === 0) return;
      const merged = mergeGeometries(geometries, false);
      geometries.forEach((g) => g.dispose());
      if (!merged) return;
      const tex = windowTextures(SPECS[kind], 4100 + k);
      const material = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissiveMap: tex.emissive,
        emissive: 0xffffff,
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: 0.85,
      });
      this.materials.push(material);
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    });

    const plain = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const trunk = new THREE.CylinderGeometry(0.35, 0.55, 1, 6);
    trunk.translate(0, 0.5, 0);
    const palmTrunk = new THREE.CylinderGeometry(0.22, 0.38, 1, 6);
    palmTrunk.translate(0, 0.5, 0);
    const trunkColor = new THREE.Color("#5b4636");

    this.addInstances(trunk, plain, this.oaks.map((o) => ({ x: o.x, y: 0, z: o.z, sx: o.s, sy: 3.4 * o.s, sz: o.s, color: trunkColor })), false);
    this.addInstances(
      new THREE.IcosahedronGeometry(0.5, 1),
      plain,
      this.oaks.map((o) => ({ x: o.x, y: 2.6 * o.s + 1, z: o.z, sx: 4 * o.s, sy: 4.2 * o.s, sz: 4 * o.s, color: this.pick(LEAF) })),
      true,
    );
    this.addInstances(trunk, plain, this.pines.map((o) => ({ x: o.x, y: 0, z: o.z, sx: 0.8 * o.s, sy: 2 * o.s, sz: 0.8 * o.s, color: trunkColor })), false);
    this.addInstances(
      new THREE.ConeGeometry(0.5, 1, 8),
      plain,
      this.pines.map((o) => ({ x: o.x, y: 5 * o.s, z: o.z, sx: 4.2 * o.s, sy: 8 * o.s, sz: 4.2 * o.s, color: this.pick(PINE) })),
      true,
    );
    this.addInstances(palmTrunk, plain, this.palms.map((o) => ({ x: o.x, y: 0, z: o.z, sx: o.s, sy: 7 * o.s, sz: o.s, color: trunkColor })), false);
    this.addInstances(
      new THREE.SphereGeometry(0.5, 8, 5),
      plain,
      this.palms.map((o) => ({ x: o.x, y: 7.2 * o.s, z: o.z, sx: 6 * o.s, sy: 1.6 * o.s, sz: 6 * o.s, color: this.pick(PALM) })),
      true,
    );

    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.6, metalness: 0.4 });
    const pole = new THREE.BoxGeometry(0.22, 8, 0.22);
    pole.translate(0, 4, 0);
    this.addInstances(pole, steel, this.lamps.map((l) => ({ x: l.x, y: 0, z: l.z, sx: 1, sy: 1, sz: 1 })), false);
    this.addInstances(new THREE.BoxGeometry(0.9, 0.22, 0.9), this.lampGlow, this.lamps.map((l) => ({ x: l.x, y: 8, z: l.z, sx: 1, sy: 1, sz: 1 })), false);

    this.addInstances(
      new THREE.DodecahedronGeometry(1, 0),
      plain,
      this.rocks.map((r) => ({ x: r.x, y: r.s * 0.35, z: r.z, sx: r.s, sy: r.s * 0.7, sz: r.s, color: this.pick(ROCK) })),
      true,
    );
    this.addInstances(
      new THREE.ConeGeometry(2.4, 1, 4),
      steel,
      this.derricks.map((d) => ({ x: d.x, y: 10 * d.s, z: d.z, sx: d.s, sy: 20 * d.s, sz: d.s })),
      true,
    );
    this.addInstances(
      new THREE.CylinderGeometry(1, 1, 1, 16),
      new THREE.MeshStandardMaterial({ color: 0xb9c0c7, roughness: 0.5, metalness: 0.5 }),
      this.tanks.map((t) => ({ x: t.x, y: 5, z: t.z, sx: 8, sy: 10, sz: 8 })),
      true,
    );
  }
}