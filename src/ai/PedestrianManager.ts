import type { HumanRenderer } from "../characters/HumanRenderer";
import { randomLook } from "../characters/HumanRenderer";
import { PANTS_COLORS, SHIRT_COLORS, SKIN_COLORS, pickColor } from "../characters/HumanRenderer";
import type { BodyColors, RagdollSystem } from "../characters/RagdollSystem";
import type { BloodSystem } from "../fx/BloodSystem";
import type { Vehicle } from "../vehicle/Vehicle";
import { NODE_COUNT, SIDEWALK_OFFSET, nodeCoord, nodeInBounds } from "../world/RoadNetwork";
import type { Axis } from "../world/RoadNetwork";
import type { TrafficSignals } from "../world/TrafficSignals";
import { entityId } from "./ObstacleField";

interface Corner {
  ix: number;
  iz: number;
  sx: number;
  sz: number;
}

interface Edge {
  to: Corner;
  crossing: boolean;
  axis: Axis;
}

export interface NpcPed {
  id: number;
  slot: number;
  colors: BodyColors;
  x: number;
  z: number;
  yaw: number;
  state: "walk" | "wait" | "ragdoll";
  at: Corner;
  prev: Corner | null;
  to: Corner;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  t: number;
  length: number;
  speed: number;
  phase: number;
  pending: Edge | null;
  waitTime: number;
  downTimer: number;
}

const VISIBLE_RANGE = 170;

function cornerX(c: Corner): number {
  return nodeCoord(c.ix) + c.sx * SIDEWALK_OFFSET;
}

function cornerZ(c: Corner): number {
  return nodeCoord(c.iz) + c.sz * SIDEWALK_OFFSET;
}

function sameCorner(a: Corner, b: Corner): boolean {
  return a.ix === b.ix && a.iz === b.iz && a.sx === b.sx && a.sz === b.sz;
}

export class PedestrianManager {
  readonly peds: NpcPed[] = [];
  private cursor = 0;

  constructor(
    private readonly humans: HumanRenderer,
    private readonly ragdolls: RagdollSystem,
    private readonly blood: BloodSystem,
    private readonly rng: () => number,
    private readonly startSlot: number,
  ) {}

  populate(count: number, px: number, pz: number): void {
    for (let i = 0; i < count; i++) {
      const origin: Corner = { ix: 0, iz: 0, sx: 1, sz: 1 };
      const colors: BodyColors = {
        shirt: pickColor(this.rng, SHIRT_COLORS),
        skin: pickColor(this.rng, SKIN_COLORS),
        pants: pickColor(this.rng, PANTS_COLORS),
      };
      const slot = this.startSlot + i;
      this.humans.setColors(slot, colors.shirt, colors.skin, colors.pants);
      this.humans.setLook(slot, randomLook(this.rng));
      const ped: NpcPed = {
        id: 0,
        slot,
        colors,
        x: 0,
        z: 0,
        yaw: 0,
        state: "walk",
        at: origin,
        prev: null,
        to: origin,
        fromX: 0,
        fromZ: 0,
        toX: 0,
        toZ: 0,
        t: 0,
        length: 1,
        speed: 1.7,
        phase: this.rng() * 6,
        pending: null,
        waitTime: 0,
        downTimer: 0,
      };
      ped.id = entityId(ped);
      this.respawn(ped, px, pz, 15, 160);
      this.peds.push(ped);
    }
  }

  step(dt: number, signals: TrafficSignals, px: number, pz: number): void {
    for (const ped of this.peds) {
      if (ped.state === "walk") this.stepWalk(ped, dt, signals);
      else if (ped.state === "wait") this.stepWait(ped, dt, signals);
      else this.stepDown(ped, dt, px, pz);

      if (ped.state === "ragdoll") continue;
      const dx = ped.x - px;
      const dz = ped.z - pz;
      if (dx * dx + dz * dz > VISIBLE_RANGE * VISIBLE_RANGE) {
        this.humans.hide(ped.slot);
      } else {
        this.humans.set(ped.slot, ped.x, 0, ped.z, ped.yaw, ped.phase, ped.state === "walk" ? 1 : 0);
      }
    }
  }

  recycleTick(px: number, pz: number): void {
    if (this.peds.length === 0) return;
    for (let k = 0; k < 2; k++) {
      this.cursor = (this.cursor + 1) % this.peds.length;
      const ped = this.peds[this.cursor];
      if (ped.state === "ragdoll") continue;
      if (Math.hypot(ped.x - px, ped.z - pz) > 230) this.respawn(ped, px, pz, 70, 200);
    }
  }

  checkVehicleHits(vehicles: readonly Vehicle[], onHit: (vehicle: Vehicle, x: number, z: number) => void): void {
    for (const ped of this.peds) {
      if (ped.state === "ragdoll") continue;
      for (const vehicle of vehicles) {
        const s = vehicle.physics.state;
        if (s.speed < 2) continue;
        const body = vehicle.spec.body;
        const dx = ped.x - s.x;
        const dz = ped.z - s.z;
        const reach = body.length * 0.5 + 0.6;
        if (dx * dx + dz * dz > reach * reach) continue;

        const fx = Math.sin(s.yaw);
        const fz = Math.cos(s.yaw);
        const hitRadius = body.width * 0.5 + 0.35;
        let hit = false;
        for (let k = -1; k <= 1; k++) {
          const cx = s.x + fx * k * body.length * 0.3 - ped.x;
          const cz = s.z + fz * k * body.length * 0.3 - ped.z;
          if (cx * cx + cz * cz < hitRadius * hitRadius) {
            hit = true;
            break;
          }
        }
        if (hit) {
          this.knock(ped, s.velX * 0.9, s.velZ * 0.9, 3 + s.speed * 0.15);
          onHit(vehicle, ped.x, ped.z);
          break;
        }
      }
    }
  }

  explosion(x: number, z: number, radius: number): void {
    for (const ped of this.peds) {
      if (ped.state === "ragdoll") continue;
      const dx = ped.x - x;
      const dz = ped.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const k = 1 / (d || 1);
      this.knock(ped, dx * k * 18, dz * k * 18, 8);
    }
  }

  private knock(ped: NpcPed, vx: number, vz: number, up: number): void {
    const handle = this.ragdolls.spawn(ped.x, 0, ped.z, vx, vz, up, ped.colors, false);
    ped.state = "ragdoll";
    ped.pending = null;
    ped.downTimer = handle >= 0 ? 13 : 4;
    this.humans.hide(ped.slot);
    this.blood.burst(ped.x, 1.0, ped.z, vx, vz, 10);
  }

  private stepWalk(ped: NpcPed, dt: number, signals: TrafficSignals): void {
    ped.t += (ped.speed * dt) / ped.length;
    ped.phase += dt * ped.speed * 3.4;
    if (ped.t >= 1) {
      ped.t = 1;
      ped.at = ped.to;
      this.place(ped);
      this.pickEdge(ped, signals, false);
    } else {
      this.place(ped);
    }
  }

  private stepWait(ped: NpcPed, dt: number, signals: TrafficSignals): void {
    ped.waitTime += dt;
    const edge = ped.pending;
    if (edge && this.crossAllowed(edge, ped, signals)) this.beginEdge(ped, edge);
    else if (ped.waitTime > 30) this.pickEdge(ped, signals, true);
  }

  private stepDown(ped: NpcPed, dt: number, px: number, pz: number): void {
    ped.downTimer -= dt;
    if (ped.downTimer <= 0) this.respawn(ped, px, pz, 40, 180);
  }

  private respawn(ped: NpcPed, px: number, pz: number, minD: number, maxD: number): void {
    let chosenCorner: Corner = { ix: 0, iz: 0, sx: 1, sz: 1 };
    let chosenEdge: Edge | null = null;
    let chosenT = 0;

    for (let attempt = 0; attempt < 80; attempt++) {
      const corner: Corner = {
        ix: Math.floor(this.rng() * NODE_COUNT),
        iz: Math.floor(this.rng() * NODE_COUNT),
        sx: this.rng() < 0.5 ? -1 : 1,
        sz: this.rng() < 0.5 ? -1 : 1,
      };
      const walking = this.edgesFrom(corner).filter((e) => !e.crossing);
      if (walking.length === 0) continue;
      const edge = walking[Math.floor(this.rng() * walking.length)];
      const t = this.rng() * 0.95;
      const x = cornerX(corner) + (cornerX(edge.to) - cornerX(corner)) * t;
      const z = cornerZ(corner) + (cornerZ(edge.to) - cornerZ(corner)) * t;
      chosenCorner = corner;
      chosenEdge = edge;
      chosenT = t;
      const d = Math.hypot(x - px, z - pz);
      if (d >= minD && d <= maxD) break;
    }
    if (!chosenEdge) {
      chosenEdge = this.edgesFrom(chosenCorner).filter((e) => !e.crossing)[0];
    }

    ped.at = chosenCorner;
    ped.prev = null;
    ped.speed = 1.6 + this.rng() * 0.4;
    this.beginEdge(ped, chosenEdge);
    ped.t = chosenT;
    ped.downTimer = 0;
    this.place(ped);
  }

  private pickEdge(ped: NpcPed, signals: TrafficSignals, noCrossing: boolean): void {
    let edges = this.edgesFrom(ped.at);
    if (noCrossing) {
      const walking = edges.filter((e) => !e.crossing);
      if (walking.length > 0) edges = walking;
    }
    const forward = edges.filter((e) => !(ped.prev && sameCorner(e.to, ped.prev)));
    const pool = forward.length > 0 ? forward : edges;

    let total = 0;
    for (const e of pool) total += e.crossing ? 0.8 : 1;
    let roll = this.rng() * total;
    let chosen = pool[pool.length - 1];
    for (const e of pool) {
      roll -= e.crossing ? 0.8 : 1;
      if (roll <= 0) {
        chosen = e;
        break;
      }
    }

    if (chosen.crossing && !this.crossAllowed(chosen, ped, signals)) {
      ped.state = "wait";
      ped.pending = chosen;
      ped.waitTime = 0;
    } else {
      this.beginEdge(ped, chosen);
    }
  }

  private crossAllowed(edge: Edge, ped: NpcPed, signals: TrafficSignals): boolean {
    if (signals.getState(edge.axis) !== "green") return false;
    return signals.timeLeft(edge.axis) >= (SIDEWALK_OFFSET * 2) / ped.speed - 4;
  }

  private beginEdge(ped: NpcPed, edge: Edge): void {
    ped.prev = ped.at;
    ped.to = edge.to;
    ped.fromX = cornerX(ped.at);
    ped.fromZ = cornerZ(ped.at);
    ped.toX = cornerX(edge.to);
    ped.toZ = cornerZ(edge.to);
    ped.length = Math.max(1, Math.hypot(ped.toX - ped.fromX, ped.toZ - ped.fromZ));
    ped.t = 0;
    ped.state = "walk";
    ped.pending = null;
  }

  private place(ped: NpcPed): void {
    ped.x = ped.fromX + (ped.toX - ped.fromX) * ped.t;
    ped.z = ped.fromZ + (ped.toZ - ped.fromZ) * ped.t;
    ped.yaw = Math.atan2(ped.toX - ped.fromX, ped.toZ - ped.fromZ);
  }

  private edgesFrom(c: Corner): Edge[] {
    const edges: Edge[] = [
      { to: { ix: c.ix, iz: c.iz, sx: -c.sx, sz: c.sz }, crossing: true, axis: "x" },
      { to: { ix: c.ix, iz: c.iz, sx: c.sx, sz: -c.sz }, crossing: true, axis: "z" },
    ];
    if (nodeInBounds(c.ix + c.sx)) {
      edges.push({ to: { ix: c.ix + c.sx, iz: c.iz, sx: -c.sx, sz: c.sz }, crossing: false, axis: "x" });
    }
    if (nodeInBounds(c.iz + c.sz)) {
      edges.push({ to: { ix: c.ix, iz: c.iz + c.sz, sx: c.sx, sz: -c.sz }, crossing: false, axis: "z" });
    }
    return edges;
  }
}