import * as THREE from "three";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { terrainHeight } from "../world/Terrain";

export interface BodyColors {
  shirt: number;
  skin: number;
  pants: number;
}

const HEAD = 0;
const NECK = 1;
const SHL = 2;
const SHR = 3;
const ELL = 4;
const ELR = 5;
const HNL = 6;
const HNR = 7;
const PEL = 8;
const HPL = 9;
const HPR = 10;
const KNL = 11;
const KNR = 12;
const FTL = 13;
const FTR = 14;
const POINT_COUNT = 15;
const STEP = 1 / 60;

const REST: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1.64, 0.02],
  [0, 1.45, 0],
  [0.2, 1.4, 0],
  [-0.2, 1.4, 0],
  [0.24, 1.12, 0.02],
  [-0.24, 1.12, 0.02],
  [0.26, 0.86, 0.03],
  [-0.26, 0.86, 0.03],
  [0, 0.98, 0],
  [0.1, 0.92, 0],
  [-0.1, 0.92, 0],
  [0.1, 0.5, 0.03],
  [-0.1, 0.5, 0.03],
  [0.1, 0.06, 0],
  [-0.1, 0.06, 0],
];

const STICKS: ReadonlyArray<readonly [number, number]> = [
  [HEAD, NECK],
  [NECK, SHL],
  [NECK, SHR],
  [SHL, SHR],
  [SHL, ELL],
  [ELL, HNL],
  [SHR, ELR],
  [ELR, HNR],
  [NECK, PEL],
  [SHL, PEL],
  [SHR, PEL],
  [PEL, HPL],
  [PEL, HPR],
  [HPL, HPR],
  [HPL, KNL],
  [KNL, FTL],
  [HPR, KNR],
  [KNR, FTR],
  [SHL, HPR],
  [SHR, HPL],
  [NECK, HPL],
  [NECK, HPR],
  [HEAD, SHL],
  [HEAD, SHR],
];

type Tint = "shirt" | "skin" | "pants";
interface Bone {
  a: number;
  b: number;
  radius: number;
  tint: Tint;
}

const BONES: readonly Bone[] = [
  { a: NECK, b: PEL, radius: 0.16, tint: "shirt" },
  { a: SHL, b: SHR, radius: 0.065, tint: "shirt" },
  { a: HEAD, b: NECK, radius: 0.05, tint: "skin" },
  { a: SHL, b: ELL, radius: 0.05, tint: "shirt" },
  { a: ELL, b: HNL, radius: 0.042, tint: "skin" },
  { a: SHR, b: ELR, radius: 0.05, tint: "shirt" },
  { a: ELR, b: HNR, radius: 0.042, tint: "skin" },
  { a: HPL, b: HPR, radius: 0.085, tint: "pants" },
  { a: HPL, b: KNL, radius: 0.08, tint: "pants" },
  { a: KNL, b: FTL, radius: 0.065, tint: "pants" },
  { a: HPR, b: KNR, radius: 0.08, tint: "pants" },
  { a: KNR, b: FTR, radius: 0.065, tint: "pants" },
];

interface Body {
  active: boolean;
  persistent: boolean;
  life: number;
  pos: Float32Array;
  prev: Float32Array;
  lens: Float32Array;
}

/** Verlet stick-figure ragdolls rendered with two instanced meshes. */
export class RagdollSystem {
  private readonly bodies: Body[] = [];
  private readonly cylinders: THREE.InstancedMesh;
  private readonly spheres: THREE.InstancedMesh;
  private readonly local: BoxCollider[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  private acc = 0;

  constructor(
    scene: THREE.Scene,
    readonly maxBodies: number,
  ) {
    for (let i = 0; i < maxBodies; i++) {
      this.bodies.push({
        active: false,
        persistent: false,
        life: 0,
        pos: new Float32Array(POINT_COUNT * 3),
        prev: new Float32Array(POINT_COUNT * 3),
        lens: new Float32Array(STICKS.length),
      });
    }
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    this.cylinders = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), material, maxBodies * BONES.length);
    this.spheres = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 10, 8), material, maxBodies);
    for (const mesh of [this.cylinders, this.spheres]) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
    }
    for (let i = 0; i < maxBodies; i++) {
      this.color.setHex(0xffffff);
      this.spheres.setColorAt(i, this.color);
      for (let k = 0; k < BONES.length; k++) this.cylinders.setColorAt(i * BONES.length + k, this.color);
      this.hideBody(i);
    }
    this.cylinders.instanceMatrix.needsUpdate = true;
    this.spheres.instanceMatrix.needsUpdate = true;
  }

  spawn(x: number, y: number, z: number, vx: number, vz: number, up: number, colors: BodyColors, persistent: boolean): number {
    let index = this.bodies.findIndex((b) => !b.active);
    if (index < 0) {
      let oldest = -1;
      let least = Infinity;
      this.bodies.forEach((b, i) => {
        if (!b.persistent && b.life < least) {
          least = b.life;
          oldest = i;
        }
      });
      index = oldest;
    }
    if (index < 0) return -1;

    const body = this.bodies[index];
    const yaw = Math.atan2(vx, vz);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const side = (Math.random() - 0.5) * 2;
    for (let i = 0; i < POINT_COUNT; i++) {
      const [rx, ry, rz] = REST[i];
      const wx = x + rx * cy + rz * sy;
      const wz = z - rx * sy + rz * cy;
      const wy = y + ry;
      const f = 0.55 + 0.6 * (ry / 1.64);
      const spin = side * (ry - 0.9) * STEP * 2.2;
      body.pos[i * 3] = wx;
      body.pos[i * 3 + 1] = wy;
      body.pos[i * 3 + 2] = wz;
      body.prev[i * 3] = wx - vx * STEP * f + cy * spin;
      body.prev[i * 3 + 1] = wy - up * STEP * (0.6 + 0.5 * (ry / 1.64));
      body.prev[i * 3 + 2] = wz - vz * STEP * f - sy * spin;
    }
    for (let s = 0; s < STICKS.length; s++) {
      const [a, b] = STICKS[s];
      body.lens[s] = Math.hypot(
        body.pos[a * 3] - body.pos[b * 3],
        body.pos[a * 3 + 1] - body.pos[b * 3 + 1],
        body.pos[a * 3 + 2] - body.pos[b * 3 + 2],
      );
    }
    body.active = true;
    body.persistent = persistent;
    body.life = 14;

    const tints: Record<Tint, number> = { shirt: colors.shirt, skin: colors.skin, pants: colors.pants };
    BONES.forEach((bone, k) => {
      this.color.setHex(tints[bone.tint]);
      this.cylinders.setColorAt(index * BONES.length + k, this.color);
    });
    this.color.setHex(colors.skin);
    this.spheres.setColorAt(index, this.color);
    if (this.cylinders.instanceColor) this.cylinders.instanceColor.needsUpdate = true;
    if (this.spheres.instanceColor) this.spheres.instanceColor.needsUpdate = true;
    return index;
  }

  pelvis(handle: number, out: THREE.Vector3): boolean {
    const body = this.bodies[handle];
    if (!body || !body.active) return false;
    out.set(body.pos[PEL * 3], body.pos[PEL * 3 + 1], body.pos[PEL * 3 + 2]);
    return true;
  }

  speedOf(handle: number): number {
    const body = this.bodies[handle];
    if (!body || !body.active) return 0;
    const o = PEL * 3;
    return Math.hypot(body.pos[o] - body.prev[o], body.pos[o + 1] - body.prev[o + 1], body.pos[o + 2] - body.prev[o + 2]) / STEP;
  }

  release(handle: number): void {
    const body = this.bodies[handle];
    if (!body) return;
    body.active = false;
    body.persistent = false;
    this.hideBody(handle);
    this.cylinders.instanceMatrix.needsUpdate = true;
    this.spheres.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, colliders: readonly BoxCollider[]): void {
    this.acc += Math.min(dt, 0.05);
    let steps = 0;
    while (this.acc >= STEP && steps < 3) {
      this.acc -= STEP;
      steps++;
      for (const body of this.bodies) {
        if (!body.active) continue;
        this.simulate(body, colliders);
        if (!body.persistent) {
          body.life -= STEP;
          if (body.life <= 0) body.active = false;
        }
      }
    }
    this.bodies.forEach((body, i) => {
      if (body.active) this.writeMatrices(body, i);
      else this.hideBody(i);
    });
    this.cylinders.instanceMatrix.needsUpdate = true;
    this.spheres.instanceMatrix.needsUpdate = true;
  }

  private simulate(body: Body, colliders: readonly BoxCollider[]): void {
    const pos = body.pos;
    const prev = body.prev;
    const gravity = 22 * STEP * STEP;
    for (let i = 0; i < POINT_COUNT; i++) {
      const o = i * 3;
      const vx = (pos[o] - prev[o]) * 0.992;
      const vy = (pos[o + 1] - prev[o + 1]) * 0.992;
      const vz = (pos[o + 2] - prev[o + 2]) * 0.992;
      prev[o] = pos[o];
      prev[o + 1] = pos[o + 1];
      prev[o + 2] = pos[o + 2];
      pos[o] += vx;
      pos[o + 1] += vy - gravity;
      pos[o + 2] += vz;
    }

    this.local.length = 0;
    const px = pos[PEL * 3];
    const pz = pos[PEL * 3 + 2];
    for (const c of colliders) {
      if (px > c.minX - 4 && px < c.maxX + 4 && pz > c.minZ - 4 && pz < c.maxZ + 4) this.local.push(c);
    }

    for (let iteration = 0; iteration < 6; iteration++) {
      for (let s = 0; s < STICKS.length; s++) {
        const a = STICKS[s][0] * 3;
        const b = STICKS[s][1] * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-5;
        const k = ((d - body.lens[s]) / d) * 0.5;
        pos[a] += dx * k;
        pos[a + 1] += dy * k;
        pos[a + 2] += dz * k;
        pos[b] -= dx * k;
        pos[b + 1] -= dy * k;
        pos[b + 2] -= dz * k;
      }
      for (let i = 0; i < POINT_COUNT; i++) {
        const o = i * 3;
        const floor = terrainHeight(pos[o], pos[o + 2]) + 0.06;
        if (pos[o + 1] < floor) pos[o + 1] = floor;
        for (const c of this.local) {
          if (pos[o] > c.minX - 0.08 && pos[o] < c.maxX + 0.08 && pos[o + 2] > c.minZ - 0.08 && pos[o + 2] < c.maxZ + 0.08) {
            const dl = pos[o] - c.minX;
            const dr = c.maxX - pos[o];
            const dd = pos[o + 2] - c.minZ;
            const du = c.maxZ - pos[o + 2];
            const m = Math.min(dl, dr, dd, du);
            if (m === dl) {
              pos[o] = c.minX - 0.08;
              prev[o] = pos[o];
            } else if (m === dr) {
              pos[o] = c.maxX + 0.08;
              prev[o] = pos[o];
            } else if (m === dd) {
              pos[o + 2] = c.minZ - 0.08;
              prev[o + 2] = pos[o + 2];
            } else {
              pos[o + 2] = c.maxZ + 0.08;
              prev[o + 2] = pos[o + 2];
            }
          }
        }
      }
    }

    for (let i = 0; i < POINT_COUNT; i++) {
      const o = i * 3;
      if (pos[o + 1] <= 0.08) {
        prev[o] = pos[o] - (pos[o] - prev[o]) * 0.88;
        prev[o + 2] = pos[o + 2] - (pos[o + 2] - prev[o + 2]) * 0.88;
      }
    }
  }

  private writeMatrices(body: Body, index: number): void {
    const pos = body.pos;
    BONES.forEach((bone, k) => {
      const a = bone.a * 3;
      const b = bone.b * 3;
      this.position.set((pos[a] + pos[b]) / 2, (pos[a + 1] + pos[b + 1]) / 2, (pos[a + 2] + pos[b + 2]) / 2);
      this.dir.set(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
      const length = Math.max(0.02, this.dir.length());
      this.dir.multiplyScalar(1 / length);
      this.quat.setFromUnitVectors(RagdollSystem.UP, this.dir);
      this.scale.set(bone.radius * 2, length, bone.radius * 2);
      this.matrix.compose(this.position, this.quat, this.scale);
      this.cylinders.setMatrixAt(index * BONES.length + k, this.matrix);
    });
    this.position.set(pos[HEAD * 3], pos[HEAD * 3 + 1] + 0.06, pos[HEAD * 3 + 2]);
    this.quat.identity();
    this.scale.set(0.23, 0.26, 0.23);
    this.matrix.compose(this.position, this.quat, this.scale);
    this.spheres.setMatrixAt(index, this.matrix);
  }

  private hideBody(index: number): void {
    this.position.set(0, -100, 0);
    this.quat.identity();
    this.scale.set(0, 0, 0);
    this.matrix.compose(this.position, this.quat, this.scale);
    for (let k = 0; k < BONES.length; k++) this.cylinders.setMatrixAt(index * BONES.length + k, this.matrix);
    this.spheres.setMatrixAt(index, this.matrix);
  }
}