import * as THREE from "three";
import { HumanRenderer } from "../characters/HumanRenderer";
import { avatarById } from "../characters/Avatars";
import { Vehicle } from "../vehicle/Vehicle";
import { VEHICLES } from "../vehicle/VehicleDatabase";
import type { MinimapMarker } from "../ui/Minimap";
import { wrapAngle } from "../utils/MathUtils";
import type { NetState, PresencePayload } from "./Net";
import { terrainHeight } from "../world/Terrain";

const MAX_REMOTE = 8;
const SWIM_Y = -3.55;

interface Remote {
  id: string;
  name: string;
  avatar: string;
  slot: number;
  seen: boolean;
  mode: 0 | 1 | 2;
  tx: number;
  tz: number;
  tyaw: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  nitro: boolean;
  swim: boolean;
  vehicleId: string;
  vehicle: Vehicle | null;
  tag: THREE.Sprite;
  phase: number;
}

function makeTag(name: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.fillStyle = "rgba(8,12,24,0.72)";
  ctx.fillRect(6, 8, 244, 48);
  ctx.font = "700 28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e6edf7";
  ctx.fillText(name, 128, 34, 232);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }));
  sprite.scale.set(3.2, 0.8, 1);
  sprite.visible = false;
  return sprite;
}

function disposeTag(sprite: THREE.Sprite): void {
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

export class RemotePlayers {
  private readonly humans: HumanRenderer;
  private readonly remotes = new Map<string, Remote>();
  private readonly freeSlots: number[] = [];

  constructor(private readonly scene: THREE.Scene) {
    this.humans = new HumanRenderer(scene, MAX_REMOTE);
    for (let i = 0; i < MAX_REMOTE; i++) {
      this.humans.hide(i);
      this.freeSlots.push(i);
    }
    this.humans.commit();
  }

  /** Reconciles the remote list with the room's presence list. */
  sync(players: readonly PresencePayload[], myId: string): void {
    const present = new Set<string>();
    for (const p of players) {
      if (p.id === myId) continue;
      present.add(p.id);
      const remote = this.ensure(p.id, p.name, p.avatar);
      if (!remote) continue;
      if (remote.name !== p.name) {
        remote.name = p.name;
        this.scene.remove(remote.tag);
        disposeTag(remote.tag);
        remote.tag = makeTag(p.name);
        this.scene.add(remote.tag);
      }
      if (remote.avatar !== p.avatar) {
        remote.avatar = p.avatar;
        this.applyAvatar(remote);
      }
    }
    for (const id of [...this.remotes.keys()]) {
      if (!present.has(id)) this.remove(id);
    }
  }

  applyState(state: NetState): void {
    const remote = this.ensure(state.id, "Player", "raka");
    if (!remote) return;
    remote.mode = state.m;
    remote.tx = state.x;
    remote.tz = state.z;
    remote.tyaw = state.yaw;
    remote.speed = state.sp;
    remote.steer = state.st;
    remote.nitro = state.n === 1;
    remote.swim = state.sw === 1;
    remote.vehicleId = state.v;
    if (!remote.seen) {
      remote.seen = true;
      remote.x = state.x;
      remote.z = state.z;
      remote.yaw = state.yaw;
    }
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-12 * dt);
    for (const r of this.remotes.values()) {
      if (!r.seen || r.mode === 2) {
        this.hideAll(r);
        continue;
      }

      if (Math.hypot(r.tx - r.x, r.tz - r.z) > 40) {
        r.x = r.tx;
        r.z = r.tz;
        r.yaw = r.tyaw;
      } else {
        r.x += (r.tx - r.x) * k;
        r.z += (r.tz - r.z) * k;
        r.yaw += wrapAngle(r.tyaw - r.yaw) * k;
      }

      const absSpeed = Math.abs(r.speed);
      if (r.mode === 0) {
        this.updateVehicle(r, dt);
        if (r.slot >= 0) this.humans.hide(r.slot);
        r.tag.position.set(r.x, 3.1, r.z);
      } else {
        if (r.vehicle) {
          r.vehicle.group.visible = true;
          r.vehicle.updateVisual(1, dt);
        }
        if (r.slot >= 0) {
          r.phase += dt * (r.swim ? 2.5 + absSpeed * 2.2 : 2 + absSpeed * 1.9);
          const amp = Math.min(1, absSpeed / (r.swim ? 1.6 : 4.2));
          const run = r.swim ? 0 : Math.min(1, Math.max(0, (absSpeed - 2.6) / 2.8));
          this.humans.set(r.slot, r.x, r.swim ? SWIM_Y : terrainHeight(r.x, r.z)0, r.z, r.yaw, r.phase, Math.max(r.swim ? 0.5 : 0, amp), run, r.swim ? -1 : 0);
        }
        r.tag.position.set(r.x, r.swim ? -0.8 : 2.5, r.z);
      }
      r.tag.visible = true;
    }
    this.humans.commit();
  }

  markers(): MinimapMarker[] {
    const list: MinimapMarker[] = [];
    for (const r of this.remotes.values()) {
      if (r.seen && r.mode !== 2) list.push({ x: r.x, z: r.z, color: "#38bdf8", size: 4 });
    }
    return list;
  }

  clear(): void {
    for (const id of [...this.remotes.keys()]) this.remove(id);
  }

  private ensure(id: string, name: string, avatar: string): Remote | null {
    const existing = this.remotes.get(id);
    if (existing) return existing;
    const slot = this.freeSlots.shift();
    if (slot === undefined) return null;
    const tag = makeTag(name);
    this.scene.add(tag);
    const remote: Remote = {
      id,
      name,
      avatar,
      slot,
      seen: false,
      mode: 2,
      tx: 0,
      tz: 0,
      tyaw: 0,
      x: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      steer: 0,
      nitro: false,
      swim: false,
      vehicleId: "",
      vehicle: null,
      tag,
      phase: 0,
    };
    this.remotes.set(id, remote);
    this.applyAvatar(remote);
    return remote;
  }

  private applyAvatar(r: Remote): void {
    if (r.slot < 0) return;
    const def = avatarById(r.avatar);
    this.humans.setColors(r.slot, def.colors.shirt, def.colors.skin, def.colors.pants);
    this.humans.setLook(r.slot, def.look);
  }

  private updateVehicle(r: Remote, dt: number): void {
    if (!r.vehicle || r.vehicle.spec.id !== r.vehicleId) {
      this.disposeVehicle(r);
      const spec = VEHICLES.find((v) => v.id === r.vehicleId);
      if (!spec) return;
      r.vehicle = new Vehicle(spec, r.x, r.z, r.yaw);
      r.vehicle.setDriverVisible(true);
      this.scene.add(r.vehicle.group);
    }
    const v = r.vehicle;
    const s = v.physics.state;
    s.prevX = r.x;
    s.x = r.x;
    s.prevZ = r.z;
    s.z = r.z;
    s.prevYaw = r.yaw;
    s.yaw = r.yaw;
    s.forwardSpeed = r.speed;
    s.speed = Math.abs(r.speed);
    s.velX = Math.sin(r.yaw) * r.speed;
    s.velZ = Math.cos(r.yaw) * r.speed;
    s.steerInput = r.steer;
    s.steerAngle = r.steer * 0.35;
    s.nitroActive = r.nitro;
    v.group.visible = true;
    v.updateVisual(1, dt);
  }

  private hideAll(r: Remote): void {
    if (r.slot >= 0) this.humans.hide(r.slot);
    if (r.vehicle) r.vehicle.group.visible = false;
    r.tag.visible = false;
  }

  private disposeVehicle(r: Remote): void {
    if (!r.vehicle) return;
    this.scene.remove(r.vehicle.group);
    r.vehicle.dispose();
    r.vehicle = null;
  }

  private remove(id: string): void {
    const r = this.remotes.get(id);
    if (!r) return;
    this.disposeVehicle(r);
    this.scene.remove(r.tag);
    disposeTag(r.tag);
    if (r.slot >= 0) {
      this.humans.hide(r.slot);
      this.freeSlots.push(r.slot);
    }
    this.remotes.delete(id);
    this.humans.commit();
  }
}