import * as THREE from "three";
import { randomHighwayPlacement } from "../world/Highways";
import { isLand } from "../world/MapData";
import { Vehicle } from "../vehicle/Vehicle";
import { POLICE_SPECS } from "../vehicle/VehicleDatabase";
import type { BoxCollider, DriveInput } from "../vehicle/VehiclePhysics";
import { LightBar } from "../vehicle/PoliceLightBar";
import { LaneDriver, randomLanePlacement } from "./LaneDriver";
import type { DriverContext, LanePlacement } from "./LaneDriver";
import { entityId } from "./ObstacleField";
import { Helicopter } from "./Helicopter";
import { PoliceOfficers } from "./PoliceOfficers";
import type { HumanRenderer } from "../characters/HumanRenderer";
import type { Explosions, Tracers } from "../fx/Weapons";
import { clamp, dampAngle, wrapAngle } from "../utils/MathUtils";

export interface PlayerInfo {
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  onFoot: boolean;
  bodyId: number;
}

export interface PoliceCallbacks {
  onMessage(text: string): void;
  onWantedChanged(stars: number): void;
  onBusted(): void;
  onDamage(amount: number, source: string): void;
  onExplosion(x: number, z: number, radius: number): void;
}

export interface PoliceOptions {
  patrols: number;
  maxGround: number;
  maxHeli: number;
}

export interface PoliceFx {
  tracers: Tracers;
  explosions: Explosions;
  humans: HumanRenderer;
  officerStart: number;
  officerCount: number;
}

export type UnitKind = "car" | "interceptor" | "swat" | "tank";

interface PoliceUnit {
  kind: UnitKind;
  vehicle: Vehicle;
  id: number;
  mode: "patrol" | "chase";
  lane: LaneDriver;
  bar: LightBar | null;
  turret: THREE.Object3D | null;
  reverseTimer: number;
  reverseSteer: number;
  stuckTimer: number;
  avoidSide: number;
  avoidTimer: number;
  deployed: number;
  fireTimer: number;
  leaving: boolean;
}

interface AirUnit {
  heli: Helicopter;
  fireTimer: number;
  burstLeft: number;
  shotTimer: number;
}

interface Shell {
  t: number;
  x: number;
  z: number;
}

interface Composition {
  car: number;
  interceptor: number;
  swat: number;
  tank: number;
  heli: number;
}

const STAR_THRESHOLDS = [1, 3, 6, 10, 15, 22] as const;
const COMPOSITION: readonly Composition[] = [
  { car: 0, interceptor: 0, swat: 0, tank: 0, heli: 0 },
  { car: 2, interceptor: 0, swat: 0, tank: 0, heli: 0 },
  { car: 3, interceptor: 0, swat: 0, tank: 0, heli: 0 },
  { car: 3, interceptor: 1, swat: 0, tank: 0, heli: 1 },
  { car: 3, interceptor: 2, swat: 1, tank: 0, heli: 1 },
  { car: 2, interceptor: 2, swat: 2, tank: 1, heli: 2 },
  { car: 1, interceptor: 2, swat: 2, tank: 2, heli: 3 },
];
const PRIORITY: readonly UnitKind[] = ["tank", "swat", "interceptor", "car"];
const OFFICER_CAPACITY: Readonly<Record<UnitKind, number>> = { car: 2, interceptor: 1, swat: 3, tank: 0 };
const AVOID_OFFSETS = [0.6, 1.1, 1.7, 2.3] as const;

export class PoliceManager {
  stars = 0;
  /** Ground police vehicles (used by collision and AI obstacle lists). */
  readonly vehicles: Vehicle[] = [];

  private heat = 0;
  private night = 0;
  private readonly units: PoliceUnit[] = [];
  private readonly air: AirUnit[] = [];
  private readonly shells: Shell[] = [];
  private readonly officers: PoliceOfficers;
  private readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  private readonly cooldowns = new Map<string, number>();
  private spawnCooldown = 0;
  private evadeTimer = 0;
  private bustedTimer = 0;
  private clock = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly rng: () => number,
    private readonly colliders: readonly BoxCollider[],
    private readonly callbacks: PoliceCallbacks,
    private readonly options: PoliceOptions,
    private readonly fx: PoliceFx,
  ) {
    this.officers = new PoliceOfficers(fx.humans, fx.officerStart, fx.officerCount, fx.tracers, rng);
  }

  get officerCount(): number {
    return this.officers.count;
  }

  setNight(level: number): void {
    this.night = level;
  }

  populatePatrols(playerX: number, playerZ: number): void {
    for (let i = 0; i < this.options.patrols; i++) {
      const placement = this.findPlacement(playerX, playerZ, 80, 400);
      if (placement) this.addGround("car", placement, "patrol");
    }
  }

  airPositions(): Array<{ x: number; z: number }> {
    return this.air.map((a) => ({ x: a.heli.x, z: a.heli.z }));
  }

  /** Registers a crime. Minor crimes only count when police are close enough to witness them. */
  report(reason: string, severity: number, needsWitness: boolean, px: number, pz: number): void {
    if (this.cooldowns.has(reason)) return;
    if (needsWitness && !this.hasWitness(px, pz)) return;
    this.cooldowns.set(reason, 6);
    this.heat += severity;
    let stars = 0;
    for (const threshold of STAR_THRESHOLDS) {
      if (this.heat >= threshold) stars++;
    }
    const changed = stars !== this.stars;
    this.stars = stars;
    this.evadeTimer = 0;
    this.callbacks.onMessage(`${reason}  ${"★".repeat(stars)}`);
    if (changed) this.callbacks.onWantedChanged(stars);
  }

  step(dt: number, ctx: DriverContext, player: PlayerInfo): void {
    this.clock += dt;
    for (const [key, value] of this.cooldowns) {
      const left = value - dt;
      if (left <= 0) this.cooldowns.delete(key);
      else this.cooldowns.set(key, left);
    }

    if (this.stars > 0) {
      for (const unit of this.units) {
        const s = unit.vehicle.physics.state;
        if (unit.mode === "patrol" && Math.hypot(s.x - player.x, s.z - player.z) < 260) unit.mode = "chase";
      }
    }
    if (!player.onFoot) {
      for (const unit of this.units) unit.deployed = 0;
    }

    this.manageSpawns(dt, player);

    for (const unit of this.units) {
      if (unit.mode === "patrol") unit.lane.compute(this.input, unit.vehicle.physics.state, ctx, unit.id, dt);
      else this.driveChase(unit, dt, ctx, player);
      unit.vehicle.step(dt, this.input, this.colliders);
    }

    this.updateAir(dt, player);
    this.updateShells(dt);

    if (player.onFoot && this.stars > 0) this.deployOfficers(player);
    const touching = this.officers.update(
      dt,
      { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed },
      this.stars,
      this.colliders,
      (amount) => this.callbacks.onDamage(amount, "police gunfire"),
    );

    this.recycleUnits(player);
    if (this.stars > 0) this.evaluatePursuit(dt, player, touching);
  }

  updateVisuals(alpha: number, dt: number, time: number): void {
    for (const unit of this.units) {
      unit.vehicle.updateVisual(alpha, dt);
      if (unit.bar) unit.bar.update(time, unit.mode === "chase");
    }
  }

  /** Removes every unit and clears the wanted level (used after being busted or dying). */
  reset(): void {
    for (let i = this.units.length - 1; i >= 0; i--) this.removeUnit(i);
    this.disposeAir();
    this.shells.length = 0;
    this.officers.clear();
    this.heat = 0;
    this.stars = 0;
    this.evadeTimer = 0;
    this.bustedTimer = 0;
    this.spawnCooldown = 4;
    this.callbacks.onWantedChanged(0);
  }

  // ------------------------------------------------------------------ spawning

  private manageSpawns(dt: number, player: PlayerInfo): void {
    this.spawnCooldown -= dt;
    if (this.spawnCooldown > 0) return;

    const counts: Record<UnitKind, number> = { car: 0, interceptor: 0, swat: 0, tank: 0 };
    let patrols = 0;
    for (const unit of this.units) {
      if (unit.mode === "chase" && !unit.leaving) counts[unit.kind]++;
      else if (unit.mode === "patrol") patrols++;
    }

    if (this.stars > 0) {
      const want: Composition = { ...COMPOSITION[Math.min(this.stars, COMPOSITION.length - 1)] };
      let total = want.car + want.interceptor + want.swat + want.tank;
      for (const kind of ["car", "interceptor", "swat", "tank"] as const) {
        while (total > this.options.maxGround && want[kind] > 0) {
          want[kind]--;
          total--;
        }
      }
      want.heli = Math.min(want.heli, this.options.maxHeli);

      for (const kind of PRIORITY) {
        if (counts[kind] < want[kind]) {
          const placement = this.findPlacement(player.x, player.z, 120, 240, true);
          if (placement) this.addGround(kind, placement, "chase");
          this.spawnCooldown = 2.2;
          return;
        }
      }
      if (this.air.length < want.heli) {
        this.spawnHeli(player);
        this.spawnCooldown = 3;
      }
      return;
    }

    if (patrols < this.options.patrols) {
      const placement = this.findPlacement(player.x, player.z, 150, 400);
      if (placement) this.addGround("car", placement, "patrol");
      this.spawnCooldown = 3;
    }
  }

  private spawnHeli(player: PlayerInfo): void {
    const angle = this.rng() * Math.PI * 2;
    const x = clamp(player.x + Math.cos(angle) * 260, -480, 1480);
    const z = clamp(player.z + Math.sin(angle) * 260, -480, 480);
    this.air.push({
      heli: new Helicopter(this.scene, x, z, this.rng() * 6),
      fireTimer: 2 + this.rng() * 2,
      burstLeft: 0,
      shotTimer: 0,
    });
    this.callbacks.onMessage("Police helicopter inbound");
  }

  private addGround(kind: UnitKind, placement: LanePlacement, mode: "patrol" | "chase"): void {
    const vehicle = new Vehicle(POLICE_SPECS[kind], placement.x, placement.z, placement.yaw);
    this.scene.add(vehicle.group);
    const lane = new LaneDriver(this.rng);
    lane.init(placement);
    const turret = kind === "tank" ? vehicle.group.getObjectByName("turret") : undefined;
    this.units.push({
      kind,
      vehicle,
      id: entityId(vehicle),
      mode,
      lane,
      bar: kind === "tank" ? null : new LightBar(vehicle),
      turret: turret ?? null,
      reverseTimer: 0,
      reverseSteer: 1,
      stuckTimer: 0,
      avoidSide: 1,
      avoidTimer: 0,
      deployed: 0,
      fireTimer: 2.5,
      leaving: false,
    });
    this.vehicles.push(vehicle);
  }

  private removeUnit(index: number): void {
    const unit = this.units[index];
    this.scene.remove(unit.vehicle.group);
    unit.vehicle.dispose();
    this.units.splice(index, 1);
    this.vehicles.splice(index, 1);
  }

  private disposeAir(): void {
    for (const a of this.air) a.heli.dispose();
    this.air.length = 0;
  }

  private findPlacement(
    px: number,
    pz: number,
    minDistance: number,
    maxDistance: number,
    allowHighway = false,
  ): LanePlacement | null {
    for (let attempt = 0; attempt < 40; attempt++) {
      const placement = randomLanePlacement(this.rng);
      const distance = Math.hypot(placement.x - px, placement.z - pz);
      if (distance < minDistance || distance > maxDistance) continue;
      let free = true;
      for (const unit of this.units) {
        const s = unit.vehicle.physics.state;
        if (Math.hypot(placement.x - s.x, placement.z - s.z) < 25) {
          free = false;
          break;
        }
      }
      if (free) return placement;
    }
    return allowHighway ? randomHighwayPlacement(this.rng, px, pz, minDistance, maxDistance) : null;
  }

  private recycleUnits(player: PlayerInfo): void {
    for (let i = this.units.length - 1; i >= 0; i--) {
      const unit = this.units[i];
      const s = unit.vehicle.physics.state;
      const distance = Math.hypot(s.x - player.x, s.z - player.z);
      if (!isLand(s.x, s.z)) {
        this.removeUnit(i);
        continue;
      }
      if (unit.mode === "chase" && this.stars === 0) {
        if (distance > 70) this.removeUnit(i);
        else unit.leaving = true;
      } else if (unit.mode === "patrol" && (distance > 340 || unit.lane.stuckTime > 10)) {
        const placement = this.findPlacement(player.x, player.z, 120, 400);
        if (placement) {
          unit.vehicle.physics.reset(placement.x, placement.z, placement.yaw);
          unit.vehicle.updateVisual(1, 0);
          unit.lane.init(placement);
        }
      }
    }
  }

  // ------------------------------------------------------------------ pursuit rules

  private hasWitness(px: number, pz: number): boolean {
    for (const unit of this.units) {
      const s = unit.vehicle.physics.state;
      if (Math.hypot(s.x - px, s.z - pz) < 120) return true;
    }
    for (const a of this.air) {
      if (Math.hypot(a.heli.x - px, a.heli.z - pz) < 160) return true;
    }
    return false;
  }

  private evaluatePursuit(dt: number, player: PlayerInfo, touching: boolean): void {
    let nearest = Infinity;
    let carCatch = false;
    for (const unit of this.units) {
      if (unit.mode !== "chase" || unit.leaving) continue;
      const s = unit.vehicle.physics.state;
      const d = Math.hypot(s.x - player.x, s.z - player.z);
      if (d < nearest) nearest = d;
      if (!player.onFoot && d < 9 && player.speed < 5 && unit.kind !== "tank") carCatch = true;
    }
    for (const a of this.air) {
      nearest = Math.min(nearest, Math.hypot(a.heli.x - player.x, a.heli.z - player.z));
    }
    if (this.officers.count > 0) nearest = Math.min(nearest, 30);

    if (nearest > 110) {
      this.evadeTimer += dt;
      if (this.evadeTimer >= 14) {
        this.clearWanted("You lost the police");
        return;
      }
    } else {
      this.evadeTimer = 0;
    }

    if (touching || carCatch) {
      this.bustedTimer += dt;
      if (this.bustedTimer >= 2.5) {
        this.bustedTimer = 0;
        this.callbacks.onBusted();
      }
    } else {
      this.bustedTimer = Math.max(0, this.bustedTimer - dt * 2);
    }
  }

  private clearWanted(message: string): void {
    this.heat = 0;
    this.stars = 0;
    this.evadeTimer = 0;
    this.bustedTimer = 0;
    this.disposeAir();
    this.shells.length = 0;
    this.officers.clear();
    this.callbacks.onWantedChanged(0);
    this.callbacks.onMessage(message);
  }

  private deployOfficers(player: PlayerInfo): void {
    for (const unit of this.units) {
      if (unit.mode !== "chase" || unit.leaving) continue;
      if (unit.deployed >= OFFICER_CAPACITY[unit.kind]) continue;
      const s = unit.vehicle.physics.state;
      if (Math.hypot(s.x - player.x, s.z - player.z) > 48 || s.speed > 9) continue;
      const side = unit.deployed % 2 === 0 ? 1 : -1;
      const ox = s.x + Math.cos(s.yaw) * side * 2.4;
      const oz = s.z - Math.sin(s.yaw) * side * 2.4;
      if (this.officers.spawn(ox, oz)) unit.deployed++;
      else break;
    }
  }

  // ------------------------------------------------------------------ air and tank fire

  private updateAir(dt: number, player: PlayerInfo): void {
    for (const a of this.air) {
      a.heli.update(dt, player.x, player.z, player.vx, player.vz, this.clock, this.night);
      if (this.stars < 4) continue;
      if (Math.hypot(a.heli.x - player.x, a.heli.z - player.z) > 120) continue;

      if (a.burstLeft > 0) {
        a.shotTimer -= dt;
        if (a.shotTimer <= 0) {
          a.shotTimer = 0.11;
          a.burstLeft--;
          const tx = player.x + (this.rng() - 0.5) * 3.5;
          const tz = player.z + (this.rng() - 0.5) * 3.5;
          this.fx.tracers.fire(a.heli.x, a.heli.y - 1, a.heli.z, tx, 0.8, tz);
          if (this.rng() < 0.2) this.callbacks.onDamage(player.onFoot ? 6 : 3, "helicopter gunfire");
        }
      } else {
        a.fireTimer -= dt;
        if (a.fireTimer <= 0) {
          a.fireTimer = 2.4 + this.rng() * 1.6;
          a.burstLeft = 4;
          a.shotTimer = 0;
        }
      }
    }
  }

  private updateShells(dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const shell = this.shells[i];
      shell.t -= dt;
      if (shell.t > 0) continue;
      this.fx.explosions.spawn(shell.x, 1.5, shell.z, 9);
      this.callbacks.onExplosion(shell.x, shell.z, 9);
      this.shells.splice(i, 1);
    }
  }

  private aimTank(unit: PoliceUnit, dt: number, player: PlayerInfo): void {
    const turret = unit.turret;
    if (!turret) return;
    const s = unit.vehicle.physics.state;
    const dx = player.x - s.x;
    const dz = player.z - s.z;
    const dist = Math.hypot(dx, dz);
    const local = wrapAngle(Math.atan2(dx, dz) - s.yaw);
    turret.rotation.y = dampAngle(turret.rotation.y, local, 2.4, dt);

    unit.fireTimer -= dt;
    const aligned = Math.abs(wrapAngle(local - turret.rotation.y)) < 0.12;
    if (this.stars >= 5 && !unit.leaving && aligned && dist > 18 && dist < 110 && unit.fireTimer <= 0) {
      unit.fireTimer = 3.6;
      const worldYaw = s.yaw + turret.rotation.y;
      const mx = s.x + Math.sin(worldYaw) * 5.6;
      const mz = s.z + Math.cos(worldYaw) * 5.6;
      const tx = player.x + player.vx * 0.5;
      const tz = player.z + player.vz * 0.5;
      this.fx.tracers.fire(mx, 2.2, mz, tx, 1, tz);
      this.shells.push({ t: 0.5, x: tx, z: tz });
    }
  }

  // ------------------------------------------------------------------ driving AI

  private isClear(x: number, z: number, yaw: number, distance: number, margin: number): boolean {
    const sx = Math.sin(yaw);
    const sz = Math.cos(yaw);
    for (let k = 1; k <= 3; k++) {
      const d = (distance * k) / 3;
      const px = x + sx * d;
      const pz = z + sz * d;
      if (!isLand(px, pz)) return false;
      for (const c of this.colliders) {
        if (px > c.minX - margin && px < c.maxX + margin && pz > c.minZ - margin && pz < c.maxZ + margin) return false;
      }
    }
    return true;
  }

  private driveChase(unit: PoliceUnit, dt: number, ctx: DriverContext, player: PlayerInfo): void {
    const st = unit.vehicle.physics.state;
    const body = unit.vehicle.spec.body;
    const input = this.input;
    input.nitro = false;
    input.handbrake = false;
    unit.avoidTimer = Math.max(0, unit.avoidTimer - dt);

    if (unit.kind === "tank") this.aimTank(unit, dt, player);

    if (unit.reverseTimer > 0) {
      unit.reverseTimer -= dt;
      input.throttle = 0;
      input.brake = 1;
      input.steer = unit.reverseSteer;
      return;
    }

    let tx: number;
    let tz: number;
    if (unit.leaving) {
      const ax = st.x - player.x;
      const az = st.z - player.z;
      const len = Math.hypot(ax, az) || 1;
      tx = st.x + (ax / len) * 300;
      tz = st.z + (az / len) * 300;
    } else {
      const lead = clamp(Math.hypot(player.x - st.x, player.z - st.z) / 30, 0, 1.2);
      tx = player.x + player.vx * lead * 0.5;
      tz = player.z + player.vz * lead * 0.5;
    }
    const dx = tx - st.x;
    const dz = tz - st.z;
    const dist = Math.hypot(dx, dz);
    const desired = Math.atan2(dx, dz);
    const margin = body.width * 0.5 + 0.4;

    let heading = desired;
    const probe = Math.min(12 + Math.max(0, st.forwardSpeed) * 0.8, Math.max(dist, 6));
    if (!this.isClear(st.x, st.z, desired, probe, margin)) {
      if (unit.avoidTimer <= 0) {
        unit.avoidSide = wrapAngle(desired - st.yaw) >= 0 ? 1 : -1;
        unit.avoidTimer = 1.2;
      }
      let found = false;
      for (let i = 0; i < AVOID_OFFSETS.length && !found; i++) {
        const offset = AVOID_OFFSETS[i];
        const first = desired + unit.avoidSide * offset;
        const second = desired - unit.avoidSide * offset;
        if (this.isClear(st.x, st.z, first, probe, margin)) {
          heading = first;
          found = true;
        } else if (this.isClear(st.x, st.z, second, probe, margin)) {
          heading = second;
          found = true;
        }
      }
      if (!found) {
        unit.reverseTimer = 1.2;
        unit.reverseSteer = unit.avoidSide;
        input.throttle = 0;
        input.brake = 1;
        input.steer = unit.reverseSteer;
        return;
      }
    }

    const err = wrapAngle(heading - st.yaw);
    input.steer = clamp(err * 2, -1, 1);

    let vTarget = unit.vehicle.spec.maxSpeed * (unit.leaving ? 0.5 : 0.92);
    if (Math.abs(err) > 0.7) vTarget = Math.min(vTarget, unit.kind === "tank" ? 8 : 14);
    if (!unit.leaving) {
      if (player.onFoot) vTarget = Math.min(vTarget, clamp((dist - 9) * 0.8, 0, vTarget));
      else if (player.speed < 5) vTarget = Math.min(vTarget, clamp((dist - 7) * 0.9, 0, vTarget));
      if (unit.kind === "tank") vTarget = Math.min(vTarget, clamp((dist - 22) * 0.6, 0, vTarget));
    }

    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    const ahead = ctx.field.distanceAhead(st.x, st.z, fx, fz, 18, Math.max(1.5, body.width * 0.5), unit.id, player.bodyId);
    if (ahead < 6) vTarget = 0;
    else if (ahead < 14) vTarget = Math.min(vTarget, 8);

    const vErr = vTarget - st.forwardSpeed;
    input.throttle = vErr > 0 ? clamp(vErr * 0.6, 0, 1) : 0;
    input.brake = vErr < -1 && st.forwardSpeed > 0.6 ? clamp(-vErr * 0.3, 0.2, 1) : 0;
    input.handbrake = vTarget < 0.3 && Math.abs(st.forwardSpeed) < 1.5;

    if (vTarget > 3 && Math.abs(st.forwardSpeed) < 1) unit.stuckTimer += dt;
    else unit.stuckTimer = 0;
    if (unit.stuckTimer > 1.5) {
      unit.stuckTimer = 0;
      unit.reverseTimer = 1.1;
      unit.reverseSteer = err >= 0 ? -1 : 1;
    }
  }
}