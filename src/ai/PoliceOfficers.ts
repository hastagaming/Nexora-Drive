import type { HumanRenderer } from "../characters/HumanRenderer";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import type { Tracers } from "../fx/Weapons";
import { dampAngle } from "../utils/MathUtils";

interface Officer {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  phase: number;
  shootTimer: number;
}

export interface ChaseTarget {
  x: number;
  z: number;
  onFoot: boolean;
  speed: number;
}

/** Police on foot: they get out of their cars, run after the player and arrest or shoot. */
export class PoliceOfficers {
  private readonly officers: Officer[] = [];

  constructor(
    private readonly humans: HumanRenderer,
    private readonly start: number,
    private readonly capacity: number,
    private readonly tracers: Tracers,
    private readonly rng: () => number,
  ) {
    const skins = [0xe0b48f, 0xc68c5f, 0x8d5a3b, 0xf1cfae];
    for (let i = 0; i < capacity; i++) {
      humans.setColors(start + i, 0x1b2a4a, skins[i % skins.length], 0x16213a);
      humans.setLook(start + i, { height: 1 + (i % 3) * 0.04, width: 1.02, hair: 0x15110d, hairStyle: 3, outfit: 2 });
      humans.hide(start + i);
      this.officers.push({ active: false, x: 0, z: 0, yaw: 0, phase: 0, shootTimer: 1 });
    }
  }

  get count(): number {
    let n = 0;
    for (const o of this.officers) if (o.active) n++;
    return n;
  }

  spawn(x: number, z: number): boolean {
    const slot = this.officers.findIndex((o) => !o.active);
    if (slot < 0) return false;
    const o = this.officers[slot];
    o.active = true;
    o.x = x;
    o.z = z;
    o.yaw = 0;
    o.phase = this.rng() * 6;
    o.shootTimer = 1 + this.rng();
    return true;
  }

  clear(): void {
    this.officers.forEach((o, i) => {
      o.active = false;
      this.humans.hide(this.start + i);
    });
  }

  /** Returns true when an officer is close enough to arrest the player. */
  update(
    dt: number,
    target: ChaseTarget,
    stars: number,
    colliders: readonly BoxCollider[],
    onDamage: (amount: number) => void,
  ): boolean {
    let touching = false;
    this.officers.forEach((o, i) => {
      if (!o.active) return;
      const dx = target.x - o.x;
      const dz = target.z - o.z;
      const dist = Math.hypot(dx, dz);
      if (stars === 0 || dist > 160) {
        o.active = false;
        this.humans.hide(this.start + i);
        return;
      }

      let moving = 0;
      if (dist > 1.2) {
        o.yaw = dampAngle(o.yaw, Math.atan2(dx, dz), 10, dt);
        o.x += (dx / dist) * 5.4 * dt;
        o.z += (dz / dist) * 5.4 * dt;
        moving = 1;
      }
      for (let j = 0; j < this.officers.length; j++) {
        if (j === i || !this.officers[j].active) continue;
        const ex = o.x - this.officers[j].x;
        const ez = o.z - this.officers[j].z;
        const ed = Math.hypot(ex, ez);
        if (ed > 0.001 && ed < 0.9) {
          o.x += (ex / ed) * (0.9 - ed) * 0.5;
          o.z += (ez / ed) * (0.9 - ed) * 0.5;
        }
      }
      for (const c of colliders) {
        if (o.x < c.minX - 1 || o.x > c.maxX + 1 || o.z < c.minZ - 1 || o.z > c.maxZ + 1) continue;
        const px = Math.max(c.minX, Math.min(c.maxX, o.x));
        const pz = Math.max(c.minZ, Math.min(c.maxZ, o.z));
        const cx = o.x - px;
        const cz = o.z - pz;
        const d2 = cx * cx + cz * cz;
        if (d2 < 0.1225 && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          o.x += (cx / d) * (0.35 - d);
          o.z += (cz / d) * (0.35 - d);
        }
      }

      o.phase += dt * 9.6 * moving;
      this.humans.set(this.start + i, o.x, 0, o.z, o.yaw, o.phase, moving, moving);

      if (dist < 1.7) touching = true;
      if (stars >= 3 && dist < 24 && dist > 3) {
        o.shootTimer -= dt;
        if (o.shootTimer <= 0) {
          o.shootTimer = 1.1 + this.rng();
          this.tracers.fire(o.x, 1.3, o.z, target.x + (this.rng() - 0.5) * 1.5, 1.1, target.z + (this.rng() - 0.5) * 1.5);
          if (this.rng() < 0.3) onDamage(5);
        }
      }
    });
    return touching;
  }
}