import type { LanePlacement } from "../ai/LaneDriver";

export interface Highway {
  id: string;
  name: string;
  step: number;
  count: number;
  length: number;
  xs: Float32Array;
  zs: Float32Array;
}

export interface PathPoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

interface Spec {
  id: string;
  name: string;
  gx: number;
  gz: number;
  gdx: number;
  gdz: number;
  ex: number;
  ez: number;
  edx: number;
  edz: number;
  amp: number;
  waves: number;
}

export const HIGHWAY_WIDTH = 22;
export const HIGHWAY_STEP = 6;

/** g = city gate and outbound direction, e = town entry and travel direction into the town. */
const SPECS: readonly Spec[] = [
  { id: "ironvale", name: "Ironvale Road", gx: 0, gz: -500, gdx: 0, gdz: -1, ex: 0, ez: -1700, edx: 0, edz: -1, amp: 110, waves: 4 },
  { id: "sunridge", name: "Sunridge Pass", gx: -500, gz: -200, gdx: -1, gdz: 0, ex: -1700, ez: -1300, edx: 0, edz: -1, amp: 100, waves: 5 },
  { id: "pinecrest", name: "Pinecrest Pass", gx: -500, gz: 200, gdx: -1, gdz: 0, ex: -2100, ez: 250, edx: -1, edz: 0, amp: 120, waves: 5 },
  { id: "palmbay", name: "Palmbay Coast Road", gx: -200, gz: 500, gdx: 0, gdz: 1, ex: -1500, ez: 1600, edx: 0, edz: 1, amp: 100, waves: 5 },
  { id: "redmesa", name: "Redmesa Highway", gx: 200, gz: 500, gdx: 0, gdz: 1, ex: 400, ez: 2100, edx: 0, edz: 1, amp: 110, waves: 5 },
  { id: "eastgate", name: "Eastgate Expressway", gx: 500, gz: 400, gdx: 1, gdz: 0, ex: 1900, ez: 1500, edx: 1, edz: 0, amp: 100, waves: 5 },
  { id: "cedarfalls", name: "Cedar Falls Road", gx: 400, gz: -500, gdx: 0, gdz: -1, ex: 1000, ez: -1800, edx: 0, edz: -1, amp: 100, waves: 4 },
  { id: "highland", name: "Highland Highway", gx: 500, gz: -400, gdx: 1, gdz: 0, ex: 1700, ez: -1200, edx: 1, edz: 0, amp: 100, waves: 4 },
  { id: "copperridge", name: "Copper Ridge Road", gx: 400, gz: 500, gdx: 0, gdz: 1, ex: 1200, ez: 1900, edx: 0, edz: 1, amp: 100, waves: 4 },
  { id: "sunsetbay", name: "Sunset Bay Road", gx: 0, gz: 500, gdx: 0, gdz: 1, ex: -600, ez: 2100, edx: 0, edz: 1, amp: 100, waves: 5 },
  { id: "dustwell", name: "Dustwell Trail", gx: -500, gz: 400, gdx: -1, gdz: 0, ex: -2000, ez: 1200, edx: -1, edz: 0, amp: 110, waves: 5 },
  { id: "lakeview", name: "Lakeview Pass", gx: -500, gz: 0, gdx: -1, gdz: 0, ex: -2100, ez: -700, edx: -1, edz: 0, amp: 100, waves: 5 },
  { id: "oakhurst", name: "Oakhurst Road", gx: -400, gz: -500, gdx: 0, gdz: -1, ex: -1000, ez: -1800, edx: 0, edz: -1, amp: 100, waves: 4 },
];

/** Hermite curve between gate and town with a sinusoidal sway, resampled at a constant spacing. */
function build(spec: Spec): Highway {
  const chord = Math.hypot(spec.ex - spec.gx, spec.ez - spec.gz);
  const k = chord * 1.15;
  const m0x = spec.gdx * k;
  const m0z = spec.gdz * k;
  const m1x = spec.edx * k;
  const m1z = spec.edz * k;
  const n = Math.max(40, Math.ceil(chord / 4));
  const rx: number[] = [];
  const rz: number[] = [];

  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    let x = h00 * spec.gx + h10 * m0x + h01 * spec.ex + h11 * m1x;
    let z = h00 * spec.gz + h10 * m0z + h01 * spec.ez + h11 * m1z;

    const d00 = 6 * t2 - 6 * t;
    const d10 = 3 * t2 - 4 * t + 1;
    const d01 = -6 * t2 + 6 * t;
    const d11 = 3 * t2 - 2 * t;
    let tx = d00 * spec.gx + d10 * m0x + d01 * spec.ex + d11 * m1x;
    let tz = d00 * spec.gz + d10 * m0z + d01 * spec.ez + d11 * m1z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;

    const sway = spec.amp * Math.pow(Math.sin(Math.PI * t), 1.5) * Math.sin(spec.waves * Math.PI * t);
    x += tz * sway;
    z -= tx * sway;
    rx.push(x);
    rz.push(z);
  }

  const cum: number[] = [0];
  for (let i = 1; i < rx.length; i++) cum.push(cum[i - 1] + Math.hypot(rx[i] - rx[i - 1], rz[i] - rz[i - 1]));
  const total = cum[cum.length - 1];
  const count = Math.floor(total / HIGHWAY_STEP) + 1;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = i * HIGHWAY_STEP;
    while (j < rx.length - 2 && cum[j + 1] < s) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const f = Math.min(1, Math.max(0, (s - cum[j]) / seg));
    xs[i] = rx[j] + (rx[j + 1] - rx[j]) * f;
    zs[i] = rz[j] + (rz[j + 1] - rz[j]) * f;
  }
  xs[count - 1] = rx[rx.length - 1];
  zs[count - 1] = rz[rz.length - 1];

  return { id: spec.id, name: spec.name, step: HIGHWAY_STEP, count, length: (count - 1) * HIGHWAY_STEP, xs, zs };
}

export const HIGHWAYS: readonly Highway[] = SPECS.map(build);

export function pointAt(h: Highway, index: number, out: PathPoint): void {
  const i = Math.max(0, Math.min(h.count - 1, index));
  const a = Math.max(0, i - 1);
  const b = Math.min(h.count - 1, i + 1);
  out.x = h.xs[i];
  out.z = h.zs[i];
  const tx = h.xs[b] - h.xs[a];
  const tz = h.zs[b] - h.zs[a];
  const l = Math.hypot(tx, tz) || 1;
  out.tx = tx / l;
  out.tz = tz / l;
}

const scratch: PathPoint = { x: 0, z: 0, tx: 0, tz: 0 };

/** Random spot on a highway lane around the player, used to spawn police far from the city. */
export function randomHighwayPlacement(
  rng: () => number,
  px: number,
  pz: number,
  minD: number,
  maxD: number,
): LanePlacement | null {
  const options: Array<{ h: Highway; i: number }> = [];
  for (const h of HIGHWAYS) {
    for (let i = 4; i < h.count - 4; i += 3) {
      const dx = h.xs[i] - px;
      const dz = h.zs[i] - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD && d2 <= maxD * maxD) options.push({ h, i });
    }
  }
  if (options.length === 0) return null;
  const pick = options[Math.floor(rng() * options.length)];
  pointAt(pick.h, pick.i, scratch);
  const dir = rng() < 0.5 ? 1 : -1;
  const tx = scratch.tx * dir;
  const tz = scratch.tz * dir;
  return {
    x: scratch.x + tz * 2.9,
    z: scratch.z - tx * 2.9,
    yaw: Math.atan2(tx, tz),
    ix: 2,
    iz: 2,
    dirX: Math.round(tx),
    dirZ: Math.round(tz),
  };
}