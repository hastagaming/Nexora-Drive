import * as THREE from "three";
import { Vehicle } from "../vehicle/Vehicle";
import { TRAFFIC_VEHICLES } from "../vehicle/VehicleDatabase";
import type { BoxCollider, DriveInput } from "../vehicle/VehiclePhysics";
import { LaneDriver, randomLanePlacement } from "./LaneDriver";
import type { DriverContext, LanePlacement } from "./LaneDriver";
import { entityId } from "./ObstacleField";

interface TrafficCar {
  vehicle: Vehicle;
  driver: LaneDriver;
  id: number;
}

export class TrafficManager {
  /** Every civilian vehicle, kept in sync with the internal list. */
  readonly vehicles: Vehicle[] = [];

  private readonly cars: TrafficCar[] = [];
  private readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  private cursor = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly rng: () => number,
  ) {}

  populate(count: number, playerX: number, playerZ: number): void {
    for (let i = 0; i < count; i++) {
      const placement = this.findPlacement(playerX, playerZ, 40);
      if (!placement) continue;
      const spec = TRAFFIC_VEHICLES[Math.floor(this.rng() * TRAFFIC_VEHICLES.length)];
      const vehicle = new Vehicle(spec, placement.x, placement.z, placement.yaw);
      this.scene.add(vehicle.group);
      const driver = new LaneDriver(this.rng);
      driver.init(placement);
      this.cars.push({ vehicle, driver, id: entityId(vehicle) });
      this.vehicles.push(vehicle);
    }
  }

  step(dt: number, ctx: DriverContext, colliders: readonly BoxCollider[]): void {
    for (const car of this.cars) {
      car.driver.compute(this.input, car.vehicle.physics.state, ctx, car.id, dt);
      car.vehicle.step(dt, this.input, colliders);
    }
  }

  updateVisuals(alpha: number, dt: number): void {
    for (const car of this.cars) car.vehicle.updateVisual(alpha, dt);
  }

  /** Checks one car per call and moves it back into play if it is far away or stuck. */
  recycleTick(playerX: number, playerZ: number): void {
    if (this.cars.length === 0) return;
    this.cursor = (this.cursor + 1) % this.cars.length;
    const car = this.cars[this.cursor];
    const s = car.vehicle.physics.state;
    const distance = Math.hypot(s.x - playerX, s.z - playerZ);
    if (distance > 330 || (car.driver.stuckTime > 10 && distance > 60)) {
      const placement = this.findPlacement(playerX, playerZ, 100);
      if (!placement) return;
      car.vehicle.physics.reset(placement.x, placement.z, placement.yaw);
      car.vehicle.updateVisual(1, 0);
      car.driver.init(placement);
    }
  }

  /** Removes a vehicle from AI control (used for carjacking). */
  release(vehicle: Vehicle): boolean {
    const index = this.cars.findIndex((car) => car.vehicle === vehicle);
    if (index < 0) return false;
    this.cars.splice(index, 1);
    const listIndex = this.vehicles.indexOf(vehicle);
    if (listIndex >= 0) this.vehicles.splice(listIndex, 1);
    if (this.cursor >= this.cars.length) this.cursor = 0;
    return true;
  }

  private findPlacement(playerX: number, playerZ: number, minPlayerDistance: number): LanePlacement | null {
    for (let attempt = 0; attempt < 40; attempt++) {
      const placement = randomLanePlacement(this.rng);
      if (Math.hypot(placement.x - playerX, placement.z - playerZ) < minPlayerDistance) continue;
      let free = true;
      for (const vehicle of this.vehicles) {
        const s = vehicle.physics.state;
        if (Math.hypot(placement.x - s.x, placement.z - s.z) < 20) {
          free = false;
          break;
        }
      }
      if (free) return placement;
    }
    return null;
  }
}