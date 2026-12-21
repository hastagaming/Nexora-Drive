import * as THREE from "three";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { CITY_GATES, GATE_HALF } from "./MapData";
import { readSeed } from "../config/GameConfig";
import { isReservedLot } from "./Landmarks";
import { clamp, createRng } from "../utils/MathUtils";
import { NODE_COUNT, NODE_SPACING, ROAD_HALF_WIDTH, nodeCoord } from "./RoadNetwork";

const HOURS_PER_SECOND = 1 / 15;

/** Shared night factor (0 = day, 1 = night). Read by building shaders and the sky. */
export const NIGHT_UNIFORM = { value: 0 };

export interface SpawnPoint {
  x: number;
  z: number;
  yaw: number;
}

const hexes = (list: string[]): THREE.Color[] => list.map((h) => new THREE.Color(h));
const GLASS_COLORS = hexes(["#5b7a99", "#6c8aa6", "#4b6a88", "#7f98ae", "#3f5b78"]);
const OFFICE_COLORS = hexes(["#b9b2a5", "#a8a39a", "#c7c0b0", "#8d98a3", "#9aa4a0"]);
const APARTMENT_COLORS = hexes(["#d6c7b0", "#c9a98b", "#b9c0c7", "#dcd2c2", "#c08f7a", "#a7b5a0"]);
const HOUSE_COLORS = hexes(["#f0e6d2", "#e5d3b8", "#cfd8dc", "#e8c9a0", "#d9b8a8", "#c5d0b5"]);
const WAREHOUSE_COLORS = hexes(["#8d939b", "#a7adb3", "#7f8a95", "#b4a98c"]);
const SHOP_COLORS = hexes(["#e0c9a6", "#c9d6df", "#d9b4a8", "#b8c7a8"]);
const ROOF_COLORS = hexes(["#8b3a2e", "#6d4a3a", "#4a4f57", "#7a2f2f", "#3f5a45"]);
const PROP_COLORS = hexes(["#7b828a", "#9aa1a8", "#6a7078"]);
const AWNING_COLORS = hexes(["#c0392b", "#2e86c1", "#27ae60", "#f39c12", "#8e44ad"]);
const CONTAINER_COLORS = hexes(["#c0392b", "#2e86c1", "#f39c12", "#27ae60", "#7f8c8d", "#8e44ad", "#d35400"]);
const TRUNK_COLORS = hexes(["#5b4636", "#6b5440", "#4f3c2d"]);
const LEAF_COLORS = hexes(["#2f6b3a", "#3f7f45", "#4f9150", "#2b5d44", "#5a9b4a"]);
const SILO_COLORS = hexes(["#c9ced4", "#b8bec5", "#d8dde2"]);

interface BuildingStyle {
  key: string;
  cellW: number;
  cellH: number;
  mx: number;
  my: number;
  pattern: number;
  lit: number;
  ground: number;
  rough: number;
  metal: number;
}

const STYLES: Readonly<Record<string, BuildingStyle>> = {
  glass: { key: "glass", cellW: 2.0, cellH: 3.8, mx: 0.05, my: 0.2, pattern: 1, lit: 0.45, ground: 0, rough: 0.35, metal: 0.45 },
  office: { key: "office", cellW: 2.8, cellH: 3.8, mx: 0.14, my: 0.22, pattern: 0, lit: 0.5, ground: 4.2, rough: 0.8, metal: 0.1 },
  apartment: { key: "apartment", cellW: 3.4, cellH: 3.1, mx: 0.22, my: 0.24, pattern: 0, lit: 0.55, ground: 3.4, rough: 0.85, metal: 0.05 },
  house: { key: "house", cellW: 4.2, cellH: 3.0, mx: 0.3, my: 0.22, pattern: 0, lit: 0.5, ground: 0.5, rough: 0.9, metal: 0.02 },
  shop: { key: "shop", cellW: 3.6, cellH: 3.6, mx: 0.2, my: 0.25, pattern: 3, lit: 0.6, ground: 0, rough: 0.8, metal: 0.05 },
  warehouse: { key: "warehouse", cellW: 6, cellH: 12, mx: 0.1, my: 0.1, pattern: 2, lit: 0.3, ground: 0, rough: 0.6, metal: 0.35 },
  container: { key: "container", cellW: 1, cellH: 1, mx: 0, my: 0, pattern: 4, lit: 0, ground: 0, rough: 0.55, metal: 0.4 },
};

const g = (n: number): string => n.toFixed(4);

function patternGlsl(s: BuildingStyle): string {
  const mx = g(s.mx);
  const my = g(s.my);
  switch (s.pattern) {
    case 1:
      return `winMask = step(${my}, f.y) * step(f.y, 1.0 - ${my}) * step(${mx}, f.x) * step(f.x, 1.0 - ${mx});`;
    case 2:
      return `diffuseColor.rgb *= 0.84 + 0.16 * step(0.5, fract(along * 1.6));
        winMask = step(0.78, f.y) * step(f.y, 0.9) * step(0.1, f.x) * step(f.x, 0.9) * step(6.0, vWPos.y);`;
    case 3:
      return `float gridM = step(${mx}, f.x) * step(f.x, 1.0 - ${mx}) * step(${my}, f.y) * step(f.y, 1.0 - ${my});
        float shopM = step(0.08, f.x) * step(f.x, 0.92) * step(0.4, vWPos.y) * step(vWPos.y, 3.4);
        winMask = vWPos.y < 3.8 ? shopM : gridM;`;
    case 4:
      return `diffuseColor.rgb *= 0.78 + 0.22 * step(0.5, fract(along * 3.5));`;
    default:
      return `winMask = step(${mx}, f.x) * step(f.x, 1.0 - ${mx}) * step(${my}, f.y) * step(f.y, 1.0 - ${my});`;
  }
}

function makeBuildingMaterial(style: BuildingStyle): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: style.rough, metalness: style.metal });
  material.customProgramCacheKey = () => `nexora-building-${style.key}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = NIGHT_UNIFORM;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wp4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
        #endif
        vWPos = (modelMatrix * wp4).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uNight;\nvarying vec3 vWPos;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float winMask = 0.0;
        float winLit = 0.0;
        vec3 wn = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        if (abs(wn.y) < 0.5) {
          float along = abs(wn.x) > 0.5 ? vWPos.z : vWPos.x;
          vec2 cell = vec2(along / ${g(style.cellW)}, vWPos.y / ${g(style.cellH)});
          vec2 f = fract(cell);
          ${patternGlsl(style)}
          winMask *= step(${g(style.ground)}, vWPos.y);
          winLit = step(${g(1 - style.lit)}, fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453));
          vec3 glassCol = vec3(0.05, 0.085, 0.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, winMask * 0.92);
        }
        diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 14.0, vWPos.y));`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.1, winMask);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.75, winMask);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * winMask * winLit * uNight * 2.2;`,
      );
  };
  return material;
}

interface Instance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  color: THREE.Color;
}

class Pool {
  readonly items: Instance[] = [];

  constructor(
    private readonly palette: readonly THREE.Color[],
    private readonly rng: () => number,
  ) {}

  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, color?: THREE.Color): void {
    this.items.push({
      x,
      y,
      z,
      sx,
      sy,
      sz,
      ry,
      color: color ?? this.palette[Math.floor(this.rng() * this.palette.length)],
    });
  }

  build(geometry: THREE.BufferGeometry, material: THREE.Material, shadows: boolean): THREE.InstancedMesh | null {
    if (this.items.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, this.items.length);
    const dummy = new THREE.Object3D();
    this.items.forEach((item, i) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(0, item.ry, 0);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function createRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const ppm = size / NODE_SPACING;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");

  const mid = size / 2;
  const half = ROAD_HALF_WIDTH * ppm;
  const curb = 2.5 * ppm;
  const rng = createRng(1337);

  ctx.fillStyle = "#6a7078";
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "rgba(0,0,0,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let p = 0; p <= size; p += 2 * ppm) {
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
  }
  ctx.stroke();

  ctx.fillStyle = "#8d939b";
  ctx.fillRect(0, mid - half - curb, size, curb);
  ctx.fillRect(0, mid + half, size, curb);
  ctx.fillRect(mid - half - curb, 0, curb, size);
  ctx.fillRect(mid + half, 0, curb, size);

  ctx.fillStyle = "#23262b";
  ctx.fillRect(0, mid - half, size, half * 2);
  ctx.fillRect(mid - half, 0, half * 2, size);

  for (let i = 0; i < 14000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(rng() * size, rng() * size, 2, 2);
  }
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = "rgba(0,0,0,0.07)";
    if (rng() > 0.5) ctx.fillRect(rng() * size, mid - half + rng() * half * 2, 30 + rng() * 60, 6 + rng() * 14);
    else ctx.fillRect(mid - half + rng() * half * 2, rng() * size, 6 + rng() * 14, 30 + rng() * 60);
  }
  ctx.strokeStyle = "rgba(0,0,0,0.3)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 160; i++) {
    const horizontal = rng() > 0.5;
    const sx = horizontal ? rng() * size : mid - half + rng() * half * 2;
    const sy = horizontal ? mid - half + rng() * half * 2 : rng() * size;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (rng() - 0.5) * 36, sy + (rng() - 0.5) * 36);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(0,0,0,0.1)";
  const track = 0.5 * ppm;
  for (const lane of [-6, 6]) {
    for (const off of [-0.9, 0.9]) {
      const c = lane * ppm + off * ppm;
      ctx.fillRect(0, mid + c - track / 2, mid - half, track);
      ctx.fillRect(mid + half, mid + c - track / 2, size - mid - half, track);
      ctx.fillRect(mid + c - track / 2, 0, track, mid - half);
      ctx.fillRect(mid + c - track / 2, mid + half, track, size - mid - half);
    }
  }

  const dashOn = 2.5 * ppm;
  const period = 5 * ppm;
  const lineW = 0.3 * ppm;
  ctx.fillStyle = "#e3b23c";
  for (let p = 0; p < size; p += period) {
    if (p + dashOn > mid - half && p < mid + half) continue;
    ctx.fillRect(p, mid - lineW / 2, dashOn, lineW);
    ctx.fillRect(mid - lineW / 2, p, lineW, dashOn);
  }

  ctx.fillStyle = "#d8dde3";
  const edgeW = 0.25 * ppm;
  const edgeInset = 1.0 * ppm;
  const stop = half + 6 * ppm;
  for (const [from, to] of [
    [0, mid - stop],
    [mid + stop, size],
  ] as const) {
    ctx.fillRect(from, mid - half + edgeInset, to - from, edgeW);
    ctx.fillRect(from, mid + half - edgeInset - edgeW, to - from, edgeW);
    ctx.fillRect(mid - half + edgeInset, from, edgeW, to - from);
    ctx.fillRect(mid + half - edgeInset - edgeW, from, edgeW, to - from);
  }

  const barLen = 3 * ppm;
  const barW = 0.6 * ppm;
  const barStep = 1.2 * ppm;
  for (const start of [mid - half - 4.5 * ppm, mid + half + 1.5 * ppm]) {
    for (let c = mid - half + 1.2 * ppm; c < mid + half - 1.2 * ppm; c += barStep) {
      ctx.fillRect(start, c, barLen, barW);
      ctx.fillRect(c, start, barW, barLen);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(anisotropy, 8);
  texture.repeat.set(5, 5);
  return texture;
}

function createNoiseTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  const image = ctx.createImageData(size, size);
  const rng = createRng(77);
  for (let i = 0; i < size * size; i++) {
    const v = 100 + Math.floor(rng() * 155);
    image.data[i * 4] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(125, 125);
  return texture;
}

function createParkTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  const rng = createRng(4242);
  ctx.fillStyle = "#3d7a3f";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 7000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
    ctx.fillRect(rng() * size, rng() * size, 2, 3);
  }
  ctx.fillStyle = "#b9ad94";
  ctx.fillRect(size / 2 - 14, 0, 28, size);
  ctx.fillRect(0, size / 2 - 14, size, 28);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

interface SkyState {
  top: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  sunI: number;
  hemiI: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  env: number;
}

const mkState = (
  top: number,
  horizon: number,
  sun: number,
  sunI: number,
  hemiI: number,
  hemiSky: number,
  hemiGround: number,
  env: number,
): SkyState => ({
  top: new THREE.Color(top),
  horizon: new THREE.Color(horizon),
  sun: new THREE.Color(sun),
  sunI,
  hemiI,
  hemiSky: new THREE.Color(hemiSky),
  hemiGround: new THREE.Color(hemiGround),
  env,
});

const SKY_NIGHT = mkState(0x04070f, 0x0b1426, 0x8fa8ff, 0.3, 0.14, 0x2a3a66, 0x0a0d14, 0.1);
const SKY_DAWN = mkState(0x32406e, 0xf0a878, 0xffb27a, 1.4, 0.35, 0x9fb4e0, 0x4a3f3a, 0.3);
const SKY_DAY = mkState(0x2f6fcf, 0xbcd3ea, 0xfff1dc, 2.6, 0.55, 0xcfe3ff, 0x59606a, 0.45);
const SKY_DUSK = mkState(0x2b3169, 0xff8f5a, 0xff9966, 1.5, 0.3, 0x8a8fd0, 0x403038, 0.28);
const SKY_KEYS: ReadonlyArray<{ h: number; s: SkyState }> = [
  { h: 0, s: SKY_NIGHT },
  { h: 5, s: SKY_NIGHT },
  { h: 6.2, s: SKY_DAWN },
  { h: 8, s: SKY_DAY },
  { h: 16.5, s: SKY_DAY },
  { h: 18, s: SKY_DUSK },
  { h: 19.8, s: SKY_NIGHT },
  { h: 24, s: SKY_NIGHT },
];
const MOON_COLOR = new THREE.Color(0x8fa8ff);

type Zone = "downtown" | "industrial" | "residential" | "park" | "mixed";

function zoneOf(bx: number, bz: number): Zone {
  if (Math.abs(bx) === 100 && Math.abs(bz) === 100) return "downtown";
  if (bx === 300 && bz < 0) return "industrial";
  if (bx === -300) return "residential";
  if (bx === 100 && bz === 300) return "park";
  return "mixed";
}

export class World {
  readonly colliders: BoxCollider[] = [];
  readonly spawn: SpawnPoint = { x: 0, z: -90, yaw: 0 };
  nightFactor = 0;

  private hour = 9;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly fog: THREE.Fog;
  private readonly sky: THREE.Mesh;
  private readonly skyUniforms: SkyUniforms;
  private readonly moonLight: THREE.DirectionalLight;
  private readonly stars: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly moon: THREE.Mesh;
  private readonly lampGlow = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  private readonly poolMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc27a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private lampPools: THREE.InstancedMesh | null = null;
  private readonly sunDir = new THREE.Vector3(0, 1, 0.4).normalize();
  private readonly current = mkState(0x000000, 0x000000, 0xffffff, 0, 0, 0x000000, 0x000000, 0);
  private readonly rng = createRng((20240611 ^ readSeed()) >>> 0);

  constructor(
    private readonly scene: THREE.Scene,
    anisotropy: number,
  ) {
    this.fog = new THREE.Fog(0xbcd3ea, 160, 1300);
    scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x59606a, 0.55);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -90;
    cam.right = 90;
    cam.top = 90;
    cam.bottom = -90;
    cam.near = 1;
    cam.far = 340;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);

    this.moonLight = new THREE.DirectionalLight(0x8fa8ff, 0);
    scene.add(this.moonLight, this.moonLight.target);

    const sky = this.buildSky();
    this.sky = sky.mesh;
    this.skyUniforms = sky.uniforms;
    const stars = this.buildStars();
    this.stars = stars.points;
    this.starMaterial = stars.material;
    this.moon = this.buildMoon();

    this.buildGround(anisotropy);
    this.buildCity();
    this.buildLamps();
    this.applySky();
  }

  get clockText(): string {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  skipHours(hours: number): void {
    this.hour = (this.hour + hours) % 24;
  }

  setShadowQuality(size: number): void {
    this.sun.shadow.mapSize.set(size, size);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
  }

  update(dt: number, focus: THREE.Vector3, cameraPosition: THREE.Vector3): void {
    this.hour = (this.hour + dt * HOURS_PER_SECOND) % 24;
    this.applySky();
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 130);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.moonLight.position.copy(focus).addScaledVector(this.sunDir, -130);
    this.moonLight.target.position.copy(focus);
    this.moonLight.target.updateMatrixWorld();
    this.sky.position.copy(cameraPosition);
    this.stars.position.copy(cameraPosition);
    this.moon.position.copy(cameraPosition).addScaledVector(this.sunDir, -1400);
  }

  // ------------------------------------------------------------------ sky

  private sampleSky(): void {
    let i = 0;
    while (i < SKY_KEYS.length - 2 && this.hour >= SKY_KEYS[i + 1].h) i++;
    const a = SKY_KEYS[i];
    const b = SKY_KEYS[i + 1];
    const t = clamp((this.hour - a.h) / (b.h - a.h), 0, 1);
    const s = this.current;
    s.top.lerpColors(a.s.top, b.s.top, t);
    s.horizon.lerpColors(a.s.horizon, b.s.horizon, t);
    s.sun.lerpColors(a.s.sun, b.s.sun, t);
    s.hemiSky.lerpColors(a.s.hemiSky, b.s.hemiSky, t);
    s.hemiGround.lerpColors(a.s.hemiGround, b.s.hemiGround, t);
    s.sunI = a.s.sunI + (b.s.sunI - a.s.sunI) * t;
    s.hemiI = a.s.hemiI + (b.s.hemiI - a.s.hemiI) * t;
    s.env = a.s.env + (b.s.env - a.s.env) * t;
  }

  private applySky(): void {
    this.sampleSky();
    const s = this.current;
    const angle = ((this.hour - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(angle) * 0.85, Math.sin(angle), 0.4).normalize();
    const elevation = this.sunDir.y;
    const night = 1 - THREE.MathUtils.smoothstep(elevation, -0.12, 0.12);
    this.nightFactor = night;
    NIGHT_UNIFORM.value = night;

    this.skyUniforms.topColor.value.copy(s.top);
    this.skyUniforms.horizonColor.value.copy(s.horizon);
    this.skyUniforms.sunDir.value.copy(this.sunDir);
    this.fog.color.copy(s.horizon);
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiI;
    this.scene.environmentIntensity = s.env;
    this.sun.color.copy(s.sun);
    this.sun.intensity = s.sunI * THREE.MathUtils.smoothstep(elevation, -0.02, 0.18);
    this.moonLight.intensity = night * 0.35;
    this.starMaterial.opacity = night * 0.9;
    this.moon.visible = night > 0.05;

    this.lampGlow.color.setRGB(1, 0.82, 0.5).multiplyScalar(0.25 + night * 4.5);
    this.poolMaterial.opacity = night * 0.32;
    if (this.lampPools) this.lampPools.visible = night > 0.03;
  }

  private buildSky(): { mesh: THREE.Mesh; uniforms: SkyUniforms } {
    const uniforms: SkyUniforms = {
      topColor: { value: new THREE.Color(0x2f6fcf) },
      horizonColor: { value: new THREE.Color(0xbcd3ea) },
      sunDir: { value: this.sunDir.clone() },
    };
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
          if (vDir.y < 0.0) col = horizonColor;
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          float visible = smoothstep(-0.05, 0.1, sunDir.y);
          col += vec3(1.0, 0.85, 0.6) * (pow(s, 512.0) * 6.0 + pow(s, 12.0) * 0.14) * visible;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 12), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    this.scene.add(mesh);
    return { mesh, uniforms };
  }

  private buildStars(): { points: THREE.Points; material: THREE.PointsMaterial } {
    const count = 1500;
    const positions = new Float32Array(count * 3);
    const rng = createRng(99);
    for (let i = 0; i < count; i++) {
      const theta = rng() * Math.PI * 2;
      const y = 0.04 + rng() * 0.96;
      const r = Math.sqrt(1 - y * y);
      positions[i * 3] = Math.cos(theta) * r * 1400;
      positions[i * 3 + 1] = y * 1400;
      positions[i * 3 + 2] = Math.sin(theta) * r * 1400;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.scene.add(points);
    return { points, material };
  }

  private buildMoon(): THREE.Mesh {
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(38, 20, 14),
      new THREE.MeshBasicMaterial({ color: MOON_COLOR.clone().multiplyScalar(3.2), fog: false }),
    );
    moon.frustumCulled = false;
    moon.visible = false;
    this.scene.add(moon);
    return moon;
  }

  // ------------------------------------------------------------------ ground and props

  private buildGround(anisotropy: number): void {
    const city = new THREE.Mesh(
      new THREE.PlaneGeometry(1000, 1000),
      new THREE.MeshStandardMaterial({ map: createRoadTexture(anisotropy), roughness: 0.92, metalness: 0 }),
    );
    city.rotation.x = -Math.PI / 2;
    city.receiveShadow = true;
    this.scene.add(city);

    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000),
      new THREE.MeshStandardMaterial({ color: 0x4b7a45, map: createNoiseTexture(), roughness: 1, metalness: 0 }),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -3.2;
    outer.receiveShadow = true;
    this.scene.add(outer);
  }

  private buildBoundary(): void {
    const inner = 494;
    const edge = 502;
    const height = 4;
    const material = new THREE.MeshStandardMaterial({ color: 0x8b9097, roughness: 0.85 });
    const sides: Array<{ gaps: readonly number[]; alongX: boolean; lo: number; hi: number }> = [
      { gaps: CITY_GATES.south, alongX: true, lo: inner, hi: edge },
      { gaps: CITY_GATES.north, alongX: true, lo: -edge, hi: -inner },
      { gaps: CITY_GATES.east, alongX: false, lo: inner, hi: edge },
      { gaps: CITY_GATES.west, alongX: false, lo: -edge, hi: -inner },
    ];
    for (const side of sides) {
      const sorted = [...side.gaps].sort((a, b) => a - b);
      const segments: Array<[number, number]> = [];
      let start = -edge;
      for (const g of sorted) {
        segments.push([start, g - GATE_HALF]);
        start = g + GATE_HALF;
      }
      segments.push([start, edge]);

      for (const [a, b] of segments) {
        if (b - a < 0.5) continue;
        const wall: BoxCollider = side.alongX
          ? { minX: a, maxX: b, minZ: side.lo, maxZ: side.hi }
          : { minX: side.lo, maxX: side.hi, minZ: a, maxZ: b };
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(wall.maxX - wall.minX, height, wall.maxZ - wall.minZ),
          material,
        );
        mesh.position.set((wall.minX + wall.maxX) / 2, height / 2, (wall.minZ + wall.maxZ) / 2);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.colliders.push(wall);
      }
    }
  }

  private buildCones(): void {
    const count = 14;
    const geometry = new THREE.ConeGeometry(0.22, 0.65, 10);
    geometry.translate(0, 0.325, 0);
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.6 }), count);
    mesh.castShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const x = 40 + i * 14;
      const z = i % 2 === 0 ? 3.5 : -3.5;
      dummy.position.set(x, 0, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      this.colliders.push({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.2, maxZ: z + 0.2 });
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);
  }

  private buildLamps(): void {
    const poleGeometry = new THREE.BoxGeometry(0.22, 8.6, 0.22);
    poleGeometry.translate(0, 4.3, 0);
    const headGeometry = new THREE.BoxGeometry(0.9, 0.22, 0.9);
    const poolGeometry = new THREE.CircleGeometry(8, 20);
    poolGeometry.rotateX(-Math.PI / 2);

    const spots: Array<[number, number, number, number]> = [];
    for (let line = 0; line < NODE_COUNT; line++) {
      const c = nodeCoord(line);
      for (let along = -480; along <= 480; along += 48) {
        let nearNode = false;
        for (let n = 0; n < NODE_COUNT; n++) {
          if (Math.abs(along - nodeCoord(n)) < 28) nearNode = true;
        }
        if (nearNode) continue;
        for (const side of [-1, 1]) {
          const off = side * 15.4;
          const inward = side * 1.3;
          spots.push([along, c + off, along, c + off - inward]);
          spots.push([c + off, along, c + off - inward, along]);
        }
      }
    }

    const poles = new THREE.InstancedMesh(
      poleGeometry,
      new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.6, metalness: 0.4 }),
      spots.length,
    );
    const heads = new THREE.InstancedMesh(headGeometry, this.lampGlow, spots.length);
    const pools = new THREE.InstancedMesh(poolGeometry, this.poolMaterial, spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach(([px, pz, hx, hz], i) => {
      dummy.position.set(px, 0, pz);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(hx, 8.6, hz);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
      dummy.position.set(hx, 0.07, hz);
      dummy.updateMatrix();
      pools.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    pools.renderOrder = 1;
    pools.visible = false;
    this.lampPools = pools;
    this.scene.add(poles, heads, pools);
  }

  // ------------------------------------------------------------------ city

  private buildCity(): void {
    const rng = this.rng;
    const scene = this.scene;

    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
    cylinder.translate(0, 0.5, 0);
    const trunkGeometry = new THREE.CylinderGeometry(0.4, 0.6, 1, 6);
    trunkGeometry.translate(0, 0.5, 0);
    const blob = new THREE.IcosahedronGeometry(0.5, 1);
    blob.translate(0, 0.5, 0);
    const cone = new THREE.ConeGeometry(0.5, 1, 8);
    cone.translate(0, 0.5, 0);
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-0.5, 0);
    gableShape.lineTo(0.5, 0);
    gableShape.lineTo(0, 1);
    gableShape.closePath();
    const gable = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
    gable.translate(0, 0, -0.5);

    const glass = new Pool(GLASS_COLORS, rng);
    const office = new Pool(OFFICE_COLORS, rng);
    const apartment = new Pool(APARTMENT_COLORS, rng);
    const house = new Pool(HOUSE_COLORS, rng);
    const shop = new Pool(SHOP_COLORS, rng);
    const warehouse = new Pool(WAREHOUSE_COLORS, rng);
    const container = new Pool(CONTAINER_COLORS, rng);
    const roofs = new Pool(ROOF_COLORS, rng);
    const props = new Pool(PROP_COLORS, rng);
    const awnings = new Pool(AWNING_COLORS, rng);
    const trunks = new Pool(TRUNK_COLORS, rng);
    const blobs = new Pool(LEAF_COLORS, rng);
    const cones = new Pool(LEAF_COLORS, rng);
    const silos = new Pool(SILO_COLORS, rng);
    const chimneys = new Pool(hexes(["#8a4b3a", "#7a4033", "#6e3b30"]), rng);
    const beacons = new Pool([new THREE.Color(1, 0.12, 0.1).multiplyScalar(4)], rng);

    const solid = (cx: number, cz: number, w: number, d: number): void => {
      this.colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
    };

    const tree = (x: number, z: number, s: number): void => {
      const h = (2.4 + rng() * 1.4) * s;
      trunks.add(x, 0, z, 0.5 * s, h, 0.5 * s);
      if (rng() < 0.55) {
        blobs.add(x, h * 0.75, z, 3.4 * s, 3.6 * s, 3.4 * s);
      } else {
        cones.add(x, h * 0.55, z, 3.2 * s, 3.4 * s, 3.2 * s);
        cones.add(x, h * 0.55 + 2.2 * s, z, 2.2 * s, 2.6 * s, 2.2 * s);
      }
      solid(x, z, 0.7 * s, 0.7 * s);
    };

    const lots = (bx: number, bz: number, cols: number, rows: number, gap: number) => {
      const half = 82;
      const sw = (half * 2) / cols;
      const sd = (half * 2) / rows;
      const out: Array<{ cx: number; cz: number; w: number; d: number }> = [];
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          out.push({ cx: bx - half + sw * (i + 0.5), cz: bz - half + sd * (j + 0.5), w: sw - gap, d: sd - gap });
        }
      }
      return out.filter((l) => !isReservedLot(l.cx, l.cz));
    };

    const roofProps = (x: number, z: number, fw: number, fd: number, h: number): void => {
      const n = 2 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        props.add(
          x + (rng() - 0.5) * (fw - 6),
          h,
          z + (rng() - 0.5) * (fd - 6),
          2.5 + rng() * 3,
          1.4 + rng() * 1.4,
          2.5 + rng() * 2.5,
        );
      }
      if (rng() < 0.4) silos.add(x + (rng() - 0.5) * (fw - 8), h, z + (rng() - 0.5) * (fd - 8), 3, 3.6, 3);
    };

    const glassTower = (cx: number, cz: number, w: number, d: number): void => {
      const podH = 8 + rng() * 8;
      const pw = w * (0.85 + rng() * 0.15);
      const pd = d * (0.85 + rng() * 0.15);
      office.add(cx, 0, cz, pw, podH, pd);
      const tw = pw * (0.62 + rng() * 0.18);
      const td = pd * (0.62 + rng() * 0.18);
      const th = 55 + rng() * 85;
      glass.add(cx, podH, cz, tw, th, td);
      let top = podH + th;
      if (rng() < 0.6) {
        const sh = 14 + rng() * 26;
        glass.add(cx, top, cz, tw * 0.62, sh, td * 0.62);
        top += sh;
      }
      if (rng() < 0.8) {
        const ah = 10 + rng() * 16;
        props.add(cx, top, cz, 0.7, ah, 0.7);
        beacons.add(cx, top + ah, cz, 1.2, 1.2, 1.2);
      }
      solid(cx, cz, pw, pd);
    };

    const officeSlab = (cx: number, cz: number, w: number, d: number): void => {
      const h = 26 + rng() * 40;
      const fw = w * (0.7 + rng() * 0.3);
      const fd = d * (0.7 + rng() * 0.3);
      const x = cx + (rng() - 0.5) * (w - fw) * 0.8;
      const z = cz + (rng() - 0.5) * (d - fd) * 0.8;
      office.add(x, 0, z, fw, h, fd);
      roofProps(x, z, fw, fd, h);
      solid(x, z, fw, fd);
    };

    const apartmentBlock = (cx: number, cz: number, w: number, d: number, minH: number, maxH: number): void => {
      const h = minH + rng() * (maxH - minH);
      const fw = w * (0.75 + rng() * 0.25);
      const fd = d * (0.75 + rng() * 0.25);
      const x = cx + (rng() - 0.5) * (w - fw) * 0.8;
      const z = cz + (rng() - 0.5) * (d - fd) * 0.8;
      apartment.add(x, 0, z, fw, h, fd);
      props.add(x + (rng() - 0.5) * (fw - 6), h, z + (rng() - 0.5) * (fd - 6), 3, 2.2, 3);
      solid(x, z, fw, fd);
    };

    const shopBuilding = (cx: number, cz: number, w: number, d: number, bx: number, bz: number): void => {
      const h = 6 + rng() * 6;
      const fw = w * (0.8 + rng() * 0.2);
      const fd = d * (0.8 + rng() * 0.2);
      shop.add(cx, 0, cz, fw, h, fd);
      const dx = cx - bx;
      const dz = cz - bz;
      if (Math.abs(dx) >= Math.abs(dz)) {
        const sign = dx >= 0 ? 1 : -1;
        awnings.add(cx + sign * (fw / 2 + 0.7), 3.3, cz, 1.6, 0.18, fd * 0.9);
      } else {
        const sign = dz >= 0 ? 1 : -1;
        awnings.add(cx, 3.3, cz + sign * (fd / 2 + 0.7), fw * 0.9, 0.18, 1.6);
      }
      solid(cx, cz, fw, fd);
    };

    const houseBuilding = (cx: number, cz: number, w: number, d: number): void => {
      const hw = Math.min(w, 11 + rng() * 7);
      const hd = Math.min(d, 10 + rng() * 6);
      const hh = 5.2 + rng() * 2.5;
      house.add(cx, 0, cz, hw, hh, hd);
      const roofH = 2.6 + rng() * 1.6;
      if (rng() < 0.5) roofs.add(cx, hh, cz, hd + 1, roofH, hw + 1, Math.PI / 2);
      else roofs.add(cx, hh, cz, hw + 1, roofH, hd + 1, 0);
      if (rng() < 0.6) chimneys.add(cx + hw * 0.25, hh + 0.5, cz, 0.9, roofH + 1.6, 0.9);
      if (hw / 2 + 3 < w / 2 && rng() < 0.7) tree(cx + (rng() < 0.5 ? -1 : 1) * (hw / 2 + 2.5), cz, 0.8 + rng() * 0.3);
      solid(cx, cz, hw, hd);
    };

    const warehouseBuilding = (cx: number, cz: number, w: number, d: number): void => {
      const fw = w * (0.8 + rng() * 0.2);
      const fd = d * (0.8 + rng() * 0.2);
      const h = 9 + rng() * 6;
      warehouse.add(cx, 0, cz, fw, h, fd);
      for (let i = 0; i < 3; i++) {
        props.add(cx + (rng() - 0.5) * (fw - 8), h, cz + (rng() - 0.5) * (fd - 8), 2.2, 1.6, 3.4);
      }
      solid(cx, cz, fw, fd);
    };

    const containerYard = (cx: number, cz: number, w: number, d: number): void => {
      const nx = Math.max(1, Math.floor(w / 8.5));
      const nz = Math.max(1, Math.floor(d / 6.5));
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          if (rng() < 0.18) continue;
          const x = cx + (i - (nx - 1) / 2) * 8.5;
          const z = cz + (j - (nz - 1) / 2) * 6.5;
          const stack = 1 + Math.floor(rng() * 3);
          for (let k = 0; k < stack; k++) container.add(x, k * 2.6, z, 6.1, 2.6, 2.44);
          solid(x, z, 6.1, 2.44);
        }
      }
    };

    const siloComplex = (cx: number, cz: number, w: number, d: number): void => {
      const fw = w * 0.62;
      const fd = d * 0.42;
      const fz = cz + d * 0.28;
      warehouse.add(cx, 0, fz, fw, 11, fd);
      solid(cx, fz, fw, fd);
      for (let i = 0; i < 3; i++) {
        const r = 4 + rng() * 1.6;
        const sx = cx - w * 0.28 + i * w * 0.28;
        const sz = cz - d * 0.22;
        silos.add(sx, 0, sz, r * 2, 18 + rng() * 12, r * 2);
        solid(sx, sz, r * 2, r * 2);
      }
      const chx = cx + w * 0.38;
      const chz = cz - d * 0.3;
      const chh = 42 + rng() * 12;
      chimneys.add(chx, 0, chz, 3.2, chh, 3.2);
      beacons.add(chx, chh, chz, 1.2, 1.2, 1.2);
      solid(chx, chz, 3.2, 3.2);
    };

    const garden = (cx: number, cz: number, w: number, d: number, n: number): void => {
      for (let i = 0; i < n; i++) tree(cx + (rng() - 0.5) * (w - 5), cz + (rng() - 0.5) * (d - 5), 0.8 + rng() * 0.5);
    };

    const plaza = (cx: number, cz: number, w: number, d: number): void => {
      garden(cx, cz, w, d, 5);
      shop.add(cx, 0, cz, 6, 4, 5);
      solid(cx, cz, 6, 5);
    };

    const buildPark = (bx: number, bz: number): void => {
      const lawn = new THREE.Mesh(
        new THREE.PlaneGeometry(170, 170),
        new THREE.MeshStandardMaterial({ map: createParkTexture(), roughness: 1 }),
      );
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.set(bx, 0.03, bz);
      lawn.receiveShadow = true;
      scene.add(lawn);

      const pondX = bx + 34;
      const pondZ = bz - 32;
      const pond = new THREE.Mesh(
        new THREE.CircleGeometry(18, 36),
        new THREE.MeshStandardMaterial({ color: 0x2a5f8f, roughness: 0.06, metalness: 0.3 }),
      );
      pond.rotation.x = -Math.PI / 2;
      pond.position.set(pondX, 0.07, pondZ);
      scene.add(pond);
      solid(pondX, pondZ, 30, 30);

      let placed = 0;
      for (let attempt = 0; attempt < 400 && placed < 46; attempt++) {
        const x = bx + (rng() - 0.5) * 160;
        const z = bz + (rng() - 0.5) * 160;
        if (Math.abs(x - bx) < 8 || Math.abs(z - bz) < 8) continue;
        if (Math.hypot(x - pondX, z - pondZ) < 24) continue;
        tree(x, z, 1 + rng() * 0.6);
        placed++;
      }
    };

    const streetTrees = (bx: number, bz: number): void => {
      const edge = 83.2;
      for (let along = -60; along <= 60; along += 30) {
        if (rng() < 0.85) tree(bx + along, bz + edge, 0.9 + rng() * 0.3);
        if (rng() < 0.85) tree(bx + along, bz - edge, 0.9 + rng() * 0.3);
        if (rng() < 0.85) tree(bx + edge, bz + along, 0.9 + rng() * 0.3);
        if (rng() < 0.85) tree(bx - edge, bz + along, 0.9 + rng() * 0.3);
      }
    };

    for (const bx of [-300, -100, 100, 300]) {
      for (const bz of [-300, -100, 100, 300]) {
        const zone: Zone = zoneOf(bx, bz);
        if (zone === "park") {
          buildPark(bx, bz);
        } else if (zone === "downtown") {
          for (const l of lots(bx, bz, 2, 2, 12)) {
            if (rng() < 0.7) glassTower(l.cx, l.cz, l.w, l.d);
            else officeSlab(l.cx, l.cz, l.w, l.d);
          }
        } else if (zone === "industrial") {
          for (const l of lots(bx, bz, 2, 2, 12)) {
            const r = rng();
            if (r < 0.45) warehouseBuilding(l.cx, l.cz, l.w, l.d);
            else if (r < 0.8) containerYard(l.cx, l.cz, l.w, l.d);
            else siloComplex(l.cx, l.cz, l.w, l.d);
          }
        } else if (zone === "residential") {
          for (const l of lots(bx, bz, 4, 4, 9)) {
            const r = rng();
            if (r < 0.55) houseBuilding(l.cx, l.cz, l.w, l.d);
            else if (r < 0.8) apartmentBlock(l.cx, l.cz, l.w, l.d, 11, 20);
            else garden(l.cx, l.cz, l.w, l.d, 4);
          }
        } else {
          for (const l of lots(bx, bz, 3, 3, 10)) {
            const r = rng();
            if (r < 0.28) officeSlab(l.cx, l.cz, l.w, l.d);
            else if (r < 0.58) apartmentBlock(l.cx, l.cz, l.w, l.d, 15, 34);
            else if (r < 0.85) shopBuilding(l.cx, l.cz, l.w, l.d, bx, bz);
            else plaza(l.cx, l.cz, l.w, l.d);
          }
        }
        streetTrees(bx, bz);
      }
    }

    const plain = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.75 });
    const beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const addMesh = (mesh: THREE.InstancedMesh | null): void => {
      if (mesh) scene.add(mesh);
    };

    addMesh(glass.build(box, makeBuildingMaterial(STYLES.glass), true));
    addMesh(office.build(box, makeBuildingMaterial(STYLES.office), true));
    addMesh(apartment.build(box, makeBuildingMaterial(STYLES.apartment), true));
    addMesh(house.build(box, makeBuildingMaterial(STYLES.house), true));
    addMesh(shop.build(box, makeBuildingMaterial(STYLES.shop), true));
    addMesh(warehouse.build(box, makeBuildingMaterial(STYLES.warehouse), true));
    addMesh(container.build(box, makeBuildingMaterial(STYLES.container), true));
    addMesh(roofs.build(gable, plain, true));
    addMesh(props.build(box, plain, false));
    addMesh(awnings.build(box, plain, false));
    addMesh(trunks.build(trunkGeometry, plain, false));
    addMesh(blobs.build(blob, plain, false));
    addMesh(cones.build(cone, plain, false));
    addMesh(silos.build(cylinder, metal, true));
    addMesh(chimneys.build(cylinder, plain, true));
    addMesh(beacons.build(box, beaconMaterial, false));
  }
}

type SkyUniforms = {
  topColor: { value: THREE.Color };
  horizonColor: { value: THREE.Color };
  sunDir: { value: THREE.Vector3 };
};