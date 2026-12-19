import * as THREE from "three";
import type { Vehicle } from "../vehicle/Vehicle";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { NODE_COUNT, nodeCoord } from "../world/RoadNetwork";

type Kind = "cone" | "barrel" | "bin" | "barrier";

interface Def {
  radius: number;
  halfHeight: number;
  mass: number;
  launch: number;
  lift: number;
  lying: boolean;
  color: number;
}

const DEFS: Readonly<Record<Kind, Def>> = {
  cone: { radius: 0.22, halfHeight: 0.325, mass: 1.5, launch: 1.4, lift: 1.0, lying: true, color: 0xff6a00 },
  barrel: { radius: 0.3, halfHeight: 0.45, mass: 25, launch: 0.95, lift: 0.7, lying: true, color: 0xd9822b },
  bin: { radius: 0.32, halfHeight: 0.425, mass: 12, launch: 1.05, lift: 0.8, lying: true, color: 0x3f6b4f },
  barrier: { radius: 0.9, halfHeight: 0.425, mass: 120, launch: 0.4, lift: 0.2, lying: false, color: 0xb8bcc2 },
};
const KINDS: readonly Kind[] = ["cone", "barrel", "bin", "barrier"];

interface Prop {
  kind: Kind;
  slot: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  q: THREE.Quaternion;
  awake: boolean;
  dirty: boolean;
  cooldown: number;
}

interface Plan {
  kind: Kind;
  x: number;
  z: number;
  yaw: number;
}

function geometryFor(kind: Kind): THREE.BufferGeometry {
  switch (kind) {
    case "cone":
      return new THREE.ConeGeometry(0.22, 0.65, 10);
    case "barrel":
      return new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12);
    case "bin":
      return new THREE.CylinderGeometry(0.32, 0.28, 0.85, 10);
    default:
      return new THREE.BoxGeometry(2.0, 0.85, 0.5);
  }
}

/** Dynamic street props. Vehicles launch them in their direction of travel; they tumble, bounce and settle. */
export class PropSystem {
  private readonly meshes = new Map<Kind, THREE.InstancedMesh>();
  private readonly props: Prop[] = [];
  private readonly plan: Plan[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly dq = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private static readonly Y = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly rng: () => number,
  ) {}

  populate(colliders: readonly BoxCollider[]): void {
    const free = (x: number, z: number): boolean => {
      for (const c of colliders) {
        if (x > c.minX - 1.4 && x < c.maxX + 1.4 && z > c.minZ - 1.4 && z < c.maxZ + 1.4) return false;
      }
      return Math.abs(x) < 480 || (x > 505 && x < 910);
    };
    const add = (kind: Kind, x: number, z: number, yaw = 0): void => {
      if (free(x, z)) this.plan.push({ kind, x, z, yaw });
    };

    for (let i = 0; i < 14; i++) add("cone", 40 + i * 14, i % 2 === 0 ? 3.5 : -3.5);

    for (let k = 0; k < 10; k++) {
      const ix = Math.floor(this.rng() * NODE_COUNT);
      const iz = Math.floor(this.rng() * NODE_COUNT);
      for (let j = 0; j < 3; j++) add("cone", nodeCoord(ix) + 3 + j * 1.3, nodeCoord(iz) - 18);
    }

    for (let i = 1; i < NODE_COUNT; i++) {
      for (let a = -150; a <= 150; a += 25) {
        add("barrel", 200 + a * 0.8 + 100, nodeCoord(i) + (this.rng() < 0.5 ? 15.8 : -15.8) + (this.rng() - 0.5));
      }
    }

    for (let i = 0; i < NODE_COUNT; i++) {
      for (let a = -440; a <= 440; a += 70) {
        const c = nodeCoord(i);
        if (this.rng() < 0.4) add("bin", c + (this.rng() < 0.5 ? 15.6 : -15.6), a + this.rng() * 20);
        if (this.rng() < 0.4) add("bin", a + this.rng() * 20, c + (this.rng() < 0.5 ? 15.6 : -15.6));
      }
    }

    for (const x of [535, 545, 905, 915]) {
      add("barrier", x, 11.5, 0);
      add("barrier", x, -11.5, 0);
    }

    for (const kind of KINDS) {
      const items = this.plan.filter((p) => p.kind === kind);
      if (items.length === 0) continue;
      const def = DEFS[kind];
      const mesh = new THREE.InstancedMesh(
        geometryFor(kind),
        new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.7 }),
        items.length,
      );
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      this.meshes.set(kind, mesh);

      items.forEach((item, slot) => {
        const prop: Prop = {
          kind,
          slot,
          x: item.x,
          y: def.halfHeight,
          z: item.z,
          vx: 0,
          vy: 0,
          vz: 0,
          wx: 0,
          wy: 0,
          wz: 0,
          q: new THREE.Quaternion().setFromAxisAngle(PropSystem.Y, item.yaw),
          awake: false,
          dirty: true,
          cooldown: 0,
        };
        this.props.push(prop);
      });
    }
    this.commit();
  }

  step(
    dt: number,
    vehicles: readonly Vehicle[],
    colliders: readonly BoxCollider[],
    onHit: (strength: number) => void,
  ): void {
    for (const v of vehicles) this.hitBy(v, onHit);
    for (const p of this.props) {
      if (p.cooldown > 0) p.cooldown -= dt;
      if (p.awake) this.integrate(p, dt, colliders);
    }
  }

  commit(): void {
    for (const p of this.props) {
      if (!p.dirty) continue;
      const mesh = this.meshes.get(p.kind);
      if (!mesh) continue;
      this.pos.set(p.x, p.y, p.z);
      this.matrix.compose(this.pos, p.q, this.one);
      mesh.setMatrixAt(p.slot, this.matrix);
      mesh.instanceMatrix.needsUpdate = true;
      if (!p.awake) p.dirty = false;
    }
  }

  private hitBy(vehicle: Vehicle, onHit: (strength: number) => void): void {
    const s = vehicle.physics.state;
    if (s.speed < 0.6) return;
    const body = vehicle.spec.body;
    const reach = body.length * 0.5 + 1.6;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);

    for (const p of this.props) {
      if (p.cooldown > 0 || Math.abs(p.x - s.x) > reach || Math.abs(p.z - s.z) > reach || p.y > 1.8) continue;
      const def = DEFS[p.kind];
      const minD = def.radius + body.width * 0.5;
      for (let k = -1; k <= 1; k++) {
        const cx = s.x + fx * k * body.length * 0.3;
        const cz = s.z + fz * k * body.length * 0.3;
        const dx = p.x - cx;
        const dz = p.z - cz;
        const dist = Math.hypot(dx, dz);
        if (dist >= minD) continue;

        const nx = dist > 1e-3 ? dx / dist : fx;
        const nz = dist > 1e-3 ? dz / dist : fz;
        const fast = s.speed;
        p.vx = s.velX * (1 + 0.25 * def.launch) + nx * (2 + 3 * def.launch);
        p.vz = s.velZ * (1 + 0.25 * def.launch) + nz * (2 + 3 * def.launch);
        p.vy = (2.5 + fast * 0.22) * def.lift;
        const spin = fast * 0.9 * def.launch;
        p.wx = (this.rng() - 0.5) * spin;
        p.wy = (this.rng() - 0.5) * spin;
        p.wz = (this.rng() - 0.5) * spin;
        p.awake = true;
        p.dirty = true;
        p.cooldown = 0.25;

        const ratio = def.mass / (vehicle.spec.mass + def.mass);
        s.velX *= 1 - ratio;
        s.velZ *= 1 - ratio;
        onHit(Math.min(1, fast / 25) * Math.min(1, def.mass / 20 + 0.25));
        break;
      }
    }
  }

  private integrate(p: Prop, dt: number, colliders: readonly BoxCollider[]): void {
    const def = DEFS[p.kind];
    p.vy -= 20 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    const w = Math.hypot(p.wx, p.wy, p.wz);
    if (w > 1e-4) {
      this.axis.set(p.wx / w, p.wy / w, p.wz / w);
      this.dq.setFromAxisAngle(this.axis, w * dt);
      p.q.premultiply(this.dq).normalize();
    }

    this.up.set(0, 1, 0).applyQuaternion(p.q);
    const cosT = THREE.MathUtils.clamp(this.up.y, -1, 1);
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    const reach = Math.abs(cosT) * def.halfHeight + sinT * def.radius;
    let grounded = false;

    if (p.y <= reach) {
      grounded = true;
      p.y = reach;
      if (p.vy < 0) p.vy = Math.abs(p.vy) > 1.6 ? -p.vy * 0.32 : 0;
      const f = Math.exp(-2.8 * dt);
      p.vx *= f;
      p.vz *= f;
      const g = Math.exp(-3.2 * dt);
      p.wx *= g;
      p.wy *= g;
      p.wz *= g;

      const tilt = Math.acos(Math.abs(cosT) * Math.sign(cosT || 1));
      const target = def.lying && tilt >= 1.0 ? Math.PI / 2 : 0;
      if (sinT > 0.02) {
        this.axis.copy(this.up).cross(PropSystem.Y).normalize();
        const k = (tilt - target) * 9 * dt;
        p.wx += this.axis.x * k;
        p.wy += this.axis.y * k;
        p.wz += this.axis.z * k;
      }
    }

    for (const c of colliders) {
      if (p.x < c.minX - 1 || p.x > c.maxX + 1 || p.z < c.minZ - 1 || p.z > c.maxZ + 1 || p.y > 3) continue;
      const qx = Math.max(c.minX, Math.min(c.maxX, p.x));
      const qz = Math.max(c.minZ, Math.min(c.maxZ, p.z));
      let nx = p.x - qx;
      let nz = p.z - qz;
      const d2 = nx * nx + nz * nz;
      if (d2 >= def.radius * def.radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx /= d;
        nz /= d;
        p.x += nx * (def.radius - d);
        p.z += nz * (def.radius - d);
      } else {
        const l = p.x - c.minX;
        const r = c.maxX - p.x;
        const dn = p.z - c.minZ;
        const u = c.maxZ - p.z;
        const m = Math.min(l, r, dn, u);
        nx = m === l ? -1 : m === r ? 1 : 0;
        nz = m === dn ? -1 : m === u ? 1 : 0;
        p.x += nx * (m + def.radius);
        p.z += nz * (m + def.radius);
      }
      const vn = p.vx * nx + p.vz * nz;
      if (vn < 0) {
        p.vx -= 1.4 * vn * nx;
        p.vz -= 1.4 * vn * nz;
      }
    }

    p.dirty = true;
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    this.euler.setFromQuaternion(p.q, "YXZ");
    if (grounded && speed < 0.2 && w < 0.25) {
      p.awake = false;
      p.vx = p.vy = p.vz = 0;
      p.wx = p.wy = p.wz = 0;
    }
  }
}