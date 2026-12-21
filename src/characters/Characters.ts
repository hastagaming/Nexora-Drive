import * as THREE from "three";
import type { Vehicle } from "../vehicle/Vehicle";
import type { BodyColors } from "./RagdollSystem";
import type { HumanLook } from "./HumanRenderer";
import { TOWNS } from "../world/Towns";
import { ISLAND_CX, ISLAND_HALF } from "../world/MapData";

export type CharacterMode = "driving" | "onfoot";

export interface CharacterDef {
  id: string;
  name: string;
  role: string;
  color: string;
  colors: BodyColors;
  vehicleId: string;
  startX: number;
  startZ: number;
  startYaw: number;
  startMode: CharacterMode;
  startMoney: number;
  look: HumanLook;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: "raka",
    name: "Raka Aditya",
    role: "Street racer",
    color: "#2b6fff",
    colors: { shirt: 0x2b6fff, skin: 0xe0b48f, pants: 0x23262b },
    look: { height: 1.02, width: 1.0, hair: 0x1b1410, hairStyle: 0, outfit: 0 },
    vehicleId: "nexora-s1",
    startX: 0,
    startZ: -90,
    startYaw: 0,
    startMode: "driving",
    startMoney: 500,
  },
  {
    id: "sinta",
    name: "Sinta Maharani",
    role: "Smuggler",
    color: "#e84393",
    colors: { shirt: 0xc9588a, skin: 0xc68c5f, pants: 0x1f2f4a },
    look: { height: 0.95, width: 0.93, hair: 0x120d0a, hairStyle: 2, outfit: 2 },
    vehicleId: "nexora-drifter",
    startX: -1500,
    startZ: 1860,
    startYaw: 0,
    startMode: "driving",
    startMoney: 1200,
  },
  {
    id: "dimas",
    name: "Dimas Prakoso",
    role: "Cargo pilot",
    color: "#27ae60",
    colors: { shirt: 0x3fa66b, skin: 0x8d5a3b, pants: 0x4a4f57 },
    look: { height: 1.08, width: 1.1, hair: 0x2a1d14, hairStyle: 3, outfit: 1 },
    vehicleId: "nexora-ridge",
    startX: 2100,
    startZ: 1560,
    startYaw: 0,
    startMode: "driving",
    startMoney: 3000,
  },
];

export interface CharacterState {
  def: CharacterDef;
  money: number;
  health: number;
  mode: CharacterMode;
  x: number;
  z: number;
  yaw: number;
  vehicle: Vehicle;
}

function titleCase(text: string): string {
  return text
    .toLowerCase()
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function locationName(x: number, z: number): string {
  if (Math.abs(x) < 520 && Math.abs(z) < 520) return "Nexora City";
  if (Math.abs(x - ISLAND_CX) < ISLAND_HALF + 40 && Math.abs(z) < ISLAND_HALF + 40) return "Harbor Island";
  if (x > 500 && x < 900 && Math.abs(z) < 40) return "Harbor Bridge";
  let best = "";
  let bestD = 380;
  for (const t of TOWNS) {
    const d = Math.hypot(x - t.cx, z - t.cz);
    if (d < bestD) {
      bestD = d;
      best = t.name;
    }
  }
  return best ? titleCase(best) : "Open road";
}

function smooth(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
}

/** Camera flight used when switching characters: up into the sky, across the map, down onto the new one. */
export class SwitchFlight {
  private running = false;
  private t = 0;
  private travel = 1;
  private height = 160;
  private swapped = false;
  private onSwap: () => void = () => undefined;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly startCam = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  start(fromX: number, fromZ: number, toX: number, toZ: number, onSwap: () => void): void {
    this.from.set(fromX, 0, fromZ);
    this.to.set(toX, 0, toZ);
    this.startCam.copy(this.camera.position);
    const distance = Math.hypot(toX - fromX, toZ - fromZ);
    this.travel = Math.min(2.4, Math.max(0.7, 0.6 + distance / 1800));
    this.height = 140 + Math.min(280, distance * 0.12);
    this.onSwap = onSwap;
    this.t = 0;
    this.swapped = false;
    this.running = true;
  }

  /** Returns true when the flight has finished. */
  update(dt: number): boolean {
    if (!this.running) return true;
    this.t += dt;
    const rise = 0.8;
    const down = 0.9;
    const total = rise + this.travel + down;
    const h = this.height;
    const back = h * 0.35;

    let px: number;
    let py: number;
    let pz: number;
    let lx: number;
    let lz: number;
    let ly = 0;

    if (this.t < rise) {
      const u = smooth(this.t / rise);
      px = this.startCam.x + (this.from.x - this.startCam.x) * u;
      py = this.startCam.y + (h - this.startCam.y) * u;
      pz = this.startCam.z + (this.from.z + back - this.startCam.z) * u;
      lx = this.from.x;
      lz = this.from.z;
    } else if (this.t < rise + this.travel) {
      const u = smooth((this.t - rise) / this.travel);
      const x = this.from.x + (this.to.x - this.from.x) * u;
      const z = this.from.z + (this.to.z - this.from.z) * u;
      px = x;
      py = h;
      pz = z + back;
      lx = x;
      lz = z;
    } else {
      if (!this.swapped) {
        this.swapped = true;
        this.onSwap();
      }
      const u = smooth((this.t - rise - this.travel) / down);
      px = this.to.x;
      py = h + (5 - h) * u;
      pz = this.to.z + back + (-11 - back) * u;
      lx = this.to.x;
      lz = this.to.z;
      ly = u;
    }

    this.camera.position.set(px, py, pz);
    this.camera.lookAt(lx, ly, lz);
    if (this.t >= total) {
      this.running = false;
      return true;
    }
    return false;
  }
}