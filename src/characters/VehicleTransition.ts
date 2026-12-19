import * as THREE from "three";
import type { Vehicle } from "../vehicle/Vehicle";
import { wrapAngle } from "../utils/MathUtils";
import type { HumanRenderer } from "./HumanRenderer";

const DOORS = new WeakMap<Vehicle, DoorRig>();

function smooth(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Driver door (right side), hinged at the front edge. It is added to the vehicle the first time it is needed. */
class DoorRig {
  private readonly pivot = new THREE.Group();

  constructor(vehicle: Vehicle) {
    const b = vehicle.spec.body;
    const belt = b.groundClearance + b.beltHeight;
    const zc = ((b.cabinFrontX + b.cabinRearX) / 2) * b.length;
    const len = (b.cabinFrontX - b.cabinRearX) * b.length * 0.85;
    const bottom = b.groundClearance + 0.18;
    const top = belt + b.cabinHeight * 0.7;
    const h = top - bottom;

    const paint = new THREE.MeshStandardMaterial({ color: vehicle.paintHex, metalness: 0.55, roughness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x0b1620,
      metalness: 0.7,
      roughness: 0.06,
      transparent: true,
      opacity: 0.45,
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, len), paint);
    panel.position.z = -len / 2;
    panel.castShadow = true;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.056, h * 0.38, len * 0.78), glass);
    pane.position.set(0, h * 0.28, -len / 2);
    this.pivot.add(panel, pane);
    this.pivot.position.set(-(b.width * 0.44 + 0.03), (bottom + top) / 2, zc + len / 2);
    vehicle.group.add(this.pivot);
  }

  setOpen(amount: number): void {
    this.pivot.rotation.y = amount * 1.15;
  }
}

function doorLocal(vehicle: Vehicle): { lx: number; lz: number } {
  const b = vehicle.spec.body;
  return { lx: -(b.width / 2 + 0.8), lz: ((b.cabinFrontX + b.cabinRearX) / 2) * b.length };
}

function toWorld(vehicle: Vehicle, lx: number, lz: number, out: { x: number; z: number }): void {
  const s = vehicle.physics.state;
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  out.x = s.x + lx * c + lz * n;
  out.z = s.z - lx * n + lz * c;
}

/** Point on the ground beside the driver door. */
export function doorOutside(vehicle: Vehicle, out: { x: number; z: number }): void {
  const d = doorLocal(vehicle);
  toWorld(vehicle, d.lx, d.lz, out);
}

/** Animated enter / exit: door opens, the character walks to the door, sits down, door closes. */
export class VehicleTransition {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;

  private time = 0;
  private phase = 0;
  private amp = 0;
  private seat = 0;
  private readonly total: number;
  private readonly walk: number;
  private readonly door: DoorRig | null;
  private readonly seatLX: number;
  private readonly seatLZ: number;
  private readonly seatY: number;
  private readonly startX: number;
  private readonly startZ: number;
  private readonly startYaw: number;
  private readonly out = { x: 0, z: 0 };
  private readonly seatPos = { x: 0, z: 0 };

  constructor(
    readonly vehicle: Vehicle,
    readonly isEnter: boolean,
    fromX: number,
    fromZ: number,
    fromYaw: number,
  ) {
    const b = vehicle.spec.body;
    this.seatLX = vehicle.cockpitAnchor.position.x;
    this.seatLZ = vehicle.cockpitAnchor.position.z - 0.05;
    this.seatY = b.groundClearance + b.beltHeight * 0.5 - 0.9;
    this.startX = fromX;
    this.startZ = fromZ;
    this.startYaw = fromYaw;

    if (!vehicle.spec.kind) {
      let rig = DOORS.get(vehicle);
      if (!rig) {
        rig = new DoorRig(vehicle);
        DOORS.set(vehicle, rig);
      }
      this.door = rig;
    } else {
      this.door = null;
    }

    doorOutside(vehicle, this.out);
    this.walk = isEnter
      ? Math.min(1.6, Math.max(0.15, Math.hypot(this.out.x - fromX, this.out.z - fromZ) / 3.2))
      : 0;
    this.total = isEnter ? this.walk + 0.85 : 1.15;
    this.update(0);
  }

  update(dt: number): boolean {
    this.time += dt;
    const t = this.time;
    const vyaw = this.vehicle.physics.state.yaw;
    const d = doorLocal(this.vehicle);
    toWorld(this.vehicle, d.lx, d.lz, this.out);
    toWorld(this.vehicle, this.seatLX, this.seatLZ, this.seatPos);
    const o = this.out;
    const p = this.seatPos;
    let door = 0;

    if (this.isEnter) {
      const w = this.walk;
      if (t < w) {
        const u = t / w;
        this.x = this.startX + (o.x - this.startX) * u;
        this.z = this.startZ + (o.z - this.startZ) * u;
        this.y = 0;
        this.seat = 0;
        this.amp = 1;
        const dist = Math.hypot(o.x - this.startX, o.z - this.startZ);
        this.yaw = dist > 0.05 ? Math.atan2(o.x - this.startX, o.z - this.startZ) : this.startYaw;
        door = smooth(w - 0.35, w, t);
      } else if (t < w + 0.55) {
        const u = smooth(w, w + 0.55, t);
        this.x = o.x + (p.x - o.x) * u;
        this.z = o.z + (p.z - o.z) * u;
        this.y = this.seatY * u;
        this.seat = u;
        this.amp = (1 - u) * 0.8;
        const walkYaw = Math.atan2(o.x - this.startX, o.z - this.startZ);
        this.yaw = walkYaw + wrapAngle(vyaw - walkYaw) * u;
        door = 1;
      } else {
        this.x = p.x;
        this.z = p.z;
        this.y = this.seatY;
        this.seat = 1;
        this.amp = 0;
        this.yaw = vyaw;
        door = 1 - smooth(w + 0.55, w + 0.85, t);
      }
    } else if (t < 0.3) {
      this.x = p.x;
      this.z = p.z;
      this.y = this.seatY;
      this.seat = 1;
      this.amp = 0;
      this.yaw = vyaw;
      door = smooth(0, 0.3, t);
    } else if (t < 0.85) {
      const u = smooth(0.3, 0.85, t);
      this.x = p.x + (o.x - p.x) * u;
      this.z = p.z + (o.z - p.z) * u;
      this.y = this.seatY * (1 - u);
      this.seat = 1 - u;
      this.amp = u * 0.9;
      this.yaw = vyaw - (Math.PI / 2) * u;
      door = 1;
    } else {
      this.x = o.x;
      this.z = o.z;
      this.y = 0;
      this.seat = 0;
      this.amp = 0;
      this.yaw = vyaw - Math.PI / 2;
      door = 1 - smooth(0.85, 1.15, t);
    }

    this.phase += dt * 6;
    if (this.door) this.door.setOpen(door);
    if (t >= this.total) {
      if (this.door) this.door.setOpen(0);
      return true;
    }
    return false;
  }

  draw(humans: HumanRenderer, slot: number): void {
    humans.set(slot, this.x, this.y, this.z, this.yaw, this.phase, this.amp, 0, this.seat);
  }
}