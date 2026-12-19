import type { Vehicle } from "../vehicle/Vehicle";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { dampAngle } from "../utils/MathUtils";
import type { HumanRenderer } from "./HumanRenderer";

const RADIUS = 0.35;

/** On-foot player. Movement is relative to the camera: W / stick up walks away from the camera. */
export class FootPlayer {
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  visible = false;
  private phase = 0;

  place(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speed = 0;
  }

  update(
    dt: number,
    moveX: number,
    moveY: number,
    run: boolean,
    camYaw: number,
    colliders: readonly BoxCollider[],
    vehicles: readonly Vehicle[],
  ): void {
    const mag = Math.min(1, Math.hypot(moveX, moveY));
    let target = 0;
    if (mag > 0.06) {
      const fx = Math.sin(camYaw);
      const fz = Math.cos(camYaw);
      const rx = -Math.cos(camYaw);
      const rz = Math.sin(camYaw);
      const dirX = fx * moveY + rx * moveX;
      const dirZ = fz * moveY + rz * moveX;
      this.yaw = dampAngle(this.yaw, Math.atan2(dirX, dirZ), 12, dt);
      target = (run ? 5.6 : 2.4) * mag;
    }
    this.speed += (target - this.speed) * (1 - Math.exp(-10 * dt));

    this.x += Math.sin(this.yaw) * this.speed * dt;
    this.z += Math.cos(this.yaw) * this.speed * dt;
    this.pushOutOfBoxes(colliders);
    this.pushOutOfVehicles(vehicles);
    this.x = Math.max(-3100, Math.min(3100, this.x));
    this.z = Math.max(-2700, Math.min(2900, this.z));

    const rate = this.speed < 3 ? this.speed * 2.4 : 7.2 + (this.speed - 3) * 1.0;
    this.phase += dt * rate;
  }

  draw(humans: HumanRenderer, slot: number): void {
    if (!this.visible) {
      humans.hide(slot);
      return;
    }
    const amp = Math.min(1, this.speed / 2.4);
    const run = Math.min(1, Math.max(0, (this.speed - 3) / 2.2));
    humans.set(slot, this.x, 0, this.z, this.yaw, this.phase, amp, run);
  }

  private pushOutOfBoxes(colliders: readonly BoxCollider[]): void {
    for (const c of colliders) {
      if (this.x < c.minX - 1 || this.x > c.maxX + 1 || this.z < c.minZ - 1 || this.z > c.maxZ + 1) continue;
      const px = Math.max(c.minX, Math.min(c.maxX, this.x));
      const pz = Math.max(c.minZ, Math.min(c.maxZ, this.z));
      let nx = this.x - px;
      let nz = this.z - pz;
      const d2 = nx * nx + nz * nz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx /= d;
        nz /= d;
        this.x += nx * (RADIUS - d);
        this.z += nz * (RADIUS - d);
      } else {
        const left = this.x - c.minX;
        const right = c.maxX - this.x;
        const down = this.z - c.minZ;
        const up = c.maxZ - this.z;
        const nearest = Math.min(left, right, down, up);
        if (nearest === left) this.x = c.minX - RADIUS;
        else if (nearest === right) this.x = c.maxX + RADIUS;
        else if (nearest === down) this.z = c.minZ - RADIUS;
        else this.z = c.maxZ + RADIUS;
      }
    }
  }

  private pushOutOfVehicles(vehicles: readonly Vehicle[]): void {
    for (const vehicle of vehicles) {
      const s = vehicle.physics.state;
      const body = vehicle.spec.body;
      const reach = body.length * 0.5 + 1;
      if (Math.abs(this.x - s.x) > reach || Math.abs(this.z - s.z) > reach) continue;
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const minD = body.width * 0.5 + RADIUS;
      for (let k = -1; k <= 1; k++) {
        const cx = s.x + fx * k * body.length * 0.3;
        const cz = s.z + fz * k * body.length * 0.3;
        const dx = this.x - cx;
        const dz = this.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        if (d < 1e-4) {
          this.x += minD;
        } else {
          this.x += (dx / d) * (minD - d);
          this.z += (dz / d) * (minD - d);
        }
      }
    }
  }
}