import type { Scene } from "three";
import { Vehicle } from "../vehicle/Vehicle";
import { TRAFFIC_VEHICLES } from "../vehicle/VehicleDatabase";
import type { BoxCollider, DriveInput } from "../vehicle/VehiclePhysics";
import { HIGHWAYS, HIGHWAY_STEP, pointAt } from "../world/Highways";
import type { Highway, PathPoint } from "../world/Highways";
import type { DriverContext } from "./LaneDriver";
import { entityId } from "./ObstacleField";
import { clamp, wrapAngle } from "../utils/MathUtils";

interface HwCar {
  vehicle: Vehicle;
  id: number;
  hw: Highway;
  dir: 1 | -1;
  idx: number;
  lane: number;
  cruise: number;
  active: boolean;
  ended: boolean;
  stuck: number;
}

const LOOK_BASE = 16;

/** Civilian traffic on the winding highways. Cars far from the player are hidden and not simulated. */
export class HighwayTraffic {
  readonly vehicles: Vehicle[] = [];

  private readonly cars: HwCar[] = [];
  private readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  private readonly p: PathPoint = { x: 0, z: 0, tx: 0, tz: 0 };
  private readonly q: PathPoint = { x: 0, z: 0, tx: 0, tz: 0 };
  private cursor = 0;

  constructor(
    private readonly scene: Scene,
    private readonly rng: () => number,
  ) {}

  populate(count: number, px: number, pz: number): void {
    for (let i = 0; i < count; i++) {
      const spec = TRAFFIC_VEHICLES[Math.floor(this.rng() * TRAFFIC_VEHICLES.length)];
      const vehicle = new Vehicle(spec, 0, 0, 0);
      vehicle.group.visible = false;
      this.scene.add(vehicle.group);
      const car: HwCar = {
        vehicle,
        id: entityId(vehicle),
        hw: HIGHWAYS[0],
        dir: 1,
        idx: 0,
        lane: 2.9,
        cruise: 24,
        active: false,
        ended: false,
        stuck: 0,
      };
      this.cars.push(car);
      this.place(car, px, pz, 150, 480);
    }
  }

  step(dt: number, ctx: DriverContext, colliders: readonly BoxCollider[]): void {
    for (const car of this.cars) {
      if (!car.active) continue;
      this.drive(car, dt, ctx);
      car.vehicle.step(dt, this.input, colliders);
    }
  }

  updateVisuals(alpha: number, dt: number): void {
    for (const car of this.cars) {
      if (car.active) car.vehicle.updateVisual(alpha, dt);
    }
  }

  recycleTick(px: number, pz: number): void {
    if (this.cars.length === 0) return;
    this.cursor = (this.cursor + 1) % this.cars.length;
    const car = this.cars[this.cursor];
    const s = car.vehicle.physics.state;
    const dist = Math.hypot(s.x - px, s.z - pz);
    if (!car.active) {
      this.place(car, px, pz, 220, 480);
      return;
    }
    if (dist > 520 || car.stuck > 8 || (car.ended && dist > 110)) this.place(car, px, pz, 220, 480);
  }

  /** Removes a car from AI control (carjacking). */
  release(vehicle: Vehicle): boolean {
    const index = this.cars.findIndex((c) => c.vehicle === vehicle);
    if (index < 0) return false;
    this.cars.splice(index, 1);
    const listIndex = this.vehicles.indexOf(vehicle);
    if (listIndex >= 0) this.vehicles.splice(listIndex, 1);
    if (this.cursor >= this.cars.length) this.cursor = 0;
    return true;
  }

  private occupied(h: Highway, idx: number, self: HwCar): boolean {
    for (const c of this.cars) {
      if (c !== self && c.active && c.hw === h && Math.abs(c.idx - idx) < 5) return true;
    }
    return false;
  }

  private place(car: HwCar, px: number, pz: number, minD: number, maxD: number): boolean {
    const options: Array<{ h: Highway; i: number }> = [];
    for (const h of HIGHWAYS) {
      for (let i = 8; i < h.count - 8; i += 5) {
        const dx = h.xs[i] - px;
        const dz = h.zs[i] - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD && d2 <= maxD * maxD) options.push({ h, i });
      }
    }
    for (let attempt = 0; attempt < 8 && options.length > 0; attempt++) {
      const pick = options[Math.floor(this.rng() * options.length)];
      if (this.occupied(pick.h, pick.i, car)) continue;
      this.activate(car, pick.h, pick.i);
      return true;
    }
    this.deactivate(car);
    return false;
  }

  private activate(car: HwCar, h: Highway, idx: number): void {
    car.hw = h;
    car.idx = idx;
    car.dir = this.rng() < 0.5 ? 1 : -1;
    car.lane = this.rng() < 0.5 ? 2.9 : 8.2;
    car.cruise = 22 + this.rng() * 8;
    car.ended = false;
    car.stuck = 0;

    pointAt(h, idx, this.p);
    const tx = this.p.tx * car.dir;
    const tz = this.p.tz * car.dir;
    const x = this.p.x + tz * car.lane;
    const z = this.p.z - tx * car.lane;
    car.vehicle.physics.reset(x, z, Math.atan2(tx, tz));
    const st = car.vehicle.physics.state;
    st.velX = tx * car.cruise * 0.8;
    st.velZ = tz * car.cruise * 0.8;
    car.vehicle.updateVisual(1, 0);
    car.vehicle.group.visible = true;
    car.active = true;
    if (!this.vehicles.includes(car.vehicle)) this.vehicles.push(car.vehicle);
  }

  private deactivate(car: HwCar): void {
    car.active = false;
    car.vehicle.group.visible = false;
    const i = this.vehicles.indexOf(car.vehicle);
    if (i >= 0) this.vehicles.splice(i, 1);
  }

  private drive(car: HwCar, dt: number, ctx: DriverContext): void {
    const st = car.vehicle.physics.state;
    const h = car.hw;
    const speed = st.forwardSpeed;

    const lo = Math.max(0, car.idx - (car.dir > 0 ? 4 : 28));
    const hi = Math.min(h.count - 1, car.idx + (car.dir > 0 ? 28 : 4));
    let best = car.idx;
    let bestD = Infinity;
    for (let i = lo; i <= hi; i++) {
      const dx = h.xs[i] - st.x;
      const dz = h.zs[i] - st.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    car.idx = best;
    car.ended = car.dir > 0 ? best >= h.count - 3 : best <= 2;

    const lookIdx = Math.round((LOOK_BASE + Math.max(0, speed) * 0.9) / HIGHWAY_STEP);
    pointAt(h, clamp(car.idx + car.dir * lookIdx, 0, h.count - 1), this.p);
    const tdx = this.p.tx * car.dir;
    const tdz = this.p.tz * car.dir;
    let tx = this.p.x + tdz * car.lane;
    let tz = this.p.z - tdx * car.lane;
    if (car.ended) {
      tx = st.x + Math.sin(st.yaw) * 50;
      tz = st.z + Math.cos(st.yaw) * 50;
    }

    const err = wrapAngle(Math.atan2(tx - st.x, tz - st.z) - st.yaw);
    this.input.steer = clamp(err * 1.8, -1, 1);

    pointAt(h, clamp(car.idx + car.dir * 2, 0, h.count - 1), this.p);
    pointAt(h, clamp(car.idx + car.dir * 10, 0, h.count - 1), this.q);
    const turn = Math.abs(wrapAngle(Math.atan2(this.q.tx, this.q.tz) - Math.atan2(this.p.tx, this.p.tz)));
    const kappa = turn / (8 * HIGHWAY_STEP);
    let vLimit = car.ended ? 9 : car.cruise;
    if (kappa > 1e-4) vLimit = Math.min(vLimit, Math.max(9, Math.sqrt(6 / kappa)));

    const range = 24 + Math.max(0, speed) * 2.2;
    const ahead = ctx.field.distanceAhead(st.x, st.z, Math.sin(st.yaw), Math.cos(st.yaw), range, 1.6, car.id);
    if (ahead < range) vLimit = Math.min(vLimit, ahead < 5 ? 0 : Math.sqrt(2 * 6 * (ahead - 5)));

    const vErr = vLimit - speed;
    this.input.throttle = vErr > 0 ? clamp(vErr * 0.5, 0, 1) : 0;
    this.input.brake = vErr < -0.4 && speed > 0.6 ? clamp(-vErr * 0.4, 0.2, 1) : 0;
    this.input.handbrake = vLimit < 0.3 && Math.abs(speed) < 1.5;
    this.input.nitro = false;

    if (vLimit > 3 && Math.abs(speed) < 0.5) car.stuck += dt;
    else car.stuck = 0;
  }
}