import * as THREE from "three";
import type { Vehicle } from "./Vehicle";
import type { BoxCollider } from "./VehiclePhysics";
import { clamp, damp, dampAngle } from "../utils/MathUtils";
import { terrainHeight } from "../world/Terrain";

export type CameraMode = "third" | "first" | "free";

export interface FlyInput {
  throttle: number;
  brake: number;
  steer: number;
  nitro: boolean;
}

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = "third";

  private distance = 7.5;
  private readonly minDistance = 2.5;
  private readonly maxDistance = 34;
  private chaseYaw = 0;
  private distOffset = 0;
  private fov = 62;
  private offsetReady = false;
  private seenImpact = 0;
  private shake = 0;
  private userYaw = 0;
  private userPitch = 0;
  private lookIdle = 0;
  private dragging = false;
  private freeYaw = 0;
  private freePitch = 0;
  private zoomFov = 0;

  private readonly freePos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly desiredOffset = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly lookQuat = new THREE.Quaternion();
  private readonly lookEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private static readonly FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.fov, aspect, 0.1, 4000);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    if (mode === "free") {
      this.camera.getWorldDirection(this.dir);
      this.freeYaw = Math.atan2(this.dir.x, this.dir.z);
      this.freePitch = Math.asin(clamp(this.dir.y, -1, 1));
      this.freePos.copy(this.camera.position);
    }
    this.mode = mode;
    this.userYaw = 0;
    this.userPitch = 0;
    this.offsetReady = false;
  }

  /** Positive = zoom in. Works in third person (distance), first person and free camera (FOV). */
  zoom(amount: number): void {
    if (this.mode === "third") this.adjustDistance(-amount * 0.02);
    else this.zoomFov = clamp(this.zoomFov - amount * 0.06, -40, 30);
  }

  adjustDistance(delta: number): void {
    this.distance = clamp(this.distance + delta, this.minDistance, this.maxDistance);
  }

  setDragging(dragging: boolean): void {
    this.dragging = dragging;
    if (dragging) this.lookIdle = 0;
  }

  addLook(dx: number, dy: number): void {
    this.lookIdle = 0;
    if (this.mode === "free") {
      this.freeYaw -= dx * 0.004;
      this.freePitch = clamp(this.freePitch - dy * 0.004, -1.5, 1.5);
    } else if (this.mode === "first") {
      this.userYaw = clamp(this.userYaw - dx * 0.005, -2.4, 2.4);
      this.userPitch = clamp(this.userPitch - dy * 0.004, -0.9, 0.9);
    } else {
      this.userYaw -= dx * 0.005;
      this.userPitch = clamp(this.userPitch + dy * 0.004, -0.2, 1.1);
    }
  }

  snapTo(vehicle: Vehicle): void {
    this.chaseYaw = vehicle.group.rotation.y;
    this.offsetReady = false;
    this.distOffset = 0;
    this.userYaw = 0;
    this.userPitch = 0;
  }

  update(vehicle: Vehicle, dt: number, colliders: readonly BoxCollider[]): void {
    const s = vehicle.physics.state;
    if (s.impactSerial !== this.seenImpact) {
      this.seenImpact = s.impactSerial;
      this.shake = Math.min(1, s.lastImpact / 25);
    }
    this.shake = damp(this.shake, 0, 6, dt);

    this.lookIdle += dt;
    if (!this.dragging && this.lookIdle > 2.5 && this.mode !== "free") {
      this.userYaw = damp(this.userYaw, 0, 2.5, dt);
      this.userPitch = damp(this.userPitch, 0, 2.5, dt);
    }

    if (this.mode === "first") this.updateFirst(vehicle, dt);
    else this.updateThird(vehicle, dt, colliders);
  }

  updateFree(dt: number, input: FlyInput): void {
    const speed = input.nitro ? 90 : 28;
    const cosP = Math.cos(this.freePitch);
    const fx = Math.sin(this.freeYaw) * cosP;
    const fy = Math.sin(this.freePitch);
    const fz = Math.cos(this.freeYaw) * cosP;
    const lx = Math.cos(this.freeYaw);
    const lz = -Math.sin(this.freeYaw);
    const move = input.throttle - input.brake;

    this.freePos.x += (fx * move + lx * input.steer) * speed * dt;
    this.freePos.y += fy * move * speed * dt;
    this.freePos.z += (fz * move + lz * input.steer) * speed * dt;
    const freeFloor = terrainHeight(this.freePos.x, this.freePos.z) + 0.7;

    this.freePos.x = clamp(this.freePos.x, -3100, 3100);
    this.freePos.z = clamp(this.freePos.z, -2700, 2900);
    this.freePos.y = clamp(this.freePos.y, freeFloor, 600);

    this.camera.position.copy(this.freePos);
    this.lookTarget.set(this.freePos.x + fx, this.freePos.y + fy, this.freePos.z + fz);
    this.camera.lookAt(this.lookTarget);
    this.setFov(70 + this.zoomFov, dt);
  }

  private setFov(target: number, dt: number): void {
    this.fov = damp(this.fov, target, 5, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateFirst(vehicle: Vehicle, dt: number): void {
    const s = vehicle.physics.state;
    const speed01 = clamp(s.speed / vehicle.spec.maxSpeed, 0, 1.3);

    vehicle.cockpitAnchor.getWorldPosition(this.focus);
    vehicle.cockpitAnchor.getWorldQuaternion(this.tmpQuat);
    this.camera.position.copy(this.focus);
    this.camera.quaternion.copy(this.tmpQuat).multiply(CameraController.FLIP);

    if (this.userYaw !== 0 || this.userPitch !== 0) {
      this.lookEuler.set(this.userPitch, this.userYaw, 0, "YXZ");
      this.lookQuat.setFromEuler(this.lookEuler);
      this.camera.quaternion.multiply(this.lookQuat);
    }

    const jitter = this.shake * 0.04 + (s.nitroActive ? 0.004 : 0);
    if (jitter > 0) {
      this.camera.position.x += (Math.random() - 0.5) * jitter;
      this.camera.position.y += (Math.random() - 0.5) * jitter;
    }
    this.setFov(78 + speed01 * 10 + (s.nitroActive ? 6 : 0) + this.zoomFov, dt);
  }

  private updateThird(vehicle: Vehicle, dt: number, colliders: readonly BoxCollider[]): void {
    const s = vehicle.physics.state;
    const pos = vehicle.group.position;
    const yaw = vehicle.group.rotation.y;
    const speed01 = clamp(s.speed / vehicle.spec.maxSpeed, 0, 1.3);

    let targetYaw = yaw;
    if (s.forwardSpeed > 3) {
      const slip = Math.atan2(s.lateralSpeed, s.forwardSpeed);
      targetYaw = yaw + clamp(slip * 0.45, -0.5, 0.5);
    }
    this.chaseYaw = dampAngle(this.chaseYaw, targetYaw, 7, dt);

    const distTarget = clamp(s.accelLong * 0.04, -0.6, 1.0) + (s.nitroActive ? 1.4 : 0) + speed01 * 1.2;
    this.distOffset = damp(this.distOffset, distTarget, 4, dt);
    const dist = this.distance + this.distOffset;

    const baseElevation = Math.atan2(0.9 + dist * 0.12, dist);
    const elevation = clamp(baseElevation + this.userPitch, 0.04, 1.35);
    const horizontal = dist * Math.cos(elevation);
    const height = 1.1 + dist * Math.sin(elevation);
    const cy = this.chaseYaw + this.userYaw;

    this.desiredOffset.set(-Math.sin(cy) * horizontal, height, -Math.cos(cy) * horizontal);
    if (!this.offsetReady || dt <= 0) {
      this.offset.copy(this.desiredOffset);
      this.offsetReady = true;
    } else {
      this.offset.lerp(this.desiredOffset, 1 - Math.exp(-10 * dt));
    }

    this.focus.set(pos.x, pos.y + 1.1, pos.z);
    this.target.set(pos.x + this.offset.x, pos.y + this.offset.y, pos.z + this.offset.z);

    let hitT = 1;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const px = this.focus.x + (this.target.x - this.focus.x) * t;
      const pz = this.focus.z + (this.target.z - this.focus.z) * t;
      if (this.insideAny(px, pz, 0.9, colliders)) {
        hitT = Math.max(0.12, (i - 1) / 10 - 0.05);
        break;
      }
    }
    this.camera.position.set(
      this.focus.x + (this.target.x - this.focus.x) * hitT,
      this.focus.y + (this.target.y - this.focus.y) * hitT,
      this.focus.z + (this.target.z - this.focus.z) * hitT,
    );

    const floor = terrainHeight(this.camera.position.x, this.camera.position.z) + 0.6;

    if (this.camera.position.y < floor) this.camera.position.y = floor;

    const jitter = this.shake * 0.5 + (s.nitroActive ? 0.03 : 0);
    if (jitter > 0) {
      this.camera.position.x += (Math.random() - 0.5) * jitter;
      this.camera.position.y += (Math.random() - 0.5) * jitter;
    }

    const orbit = clamp(Math.abs(this.userYaw) * 1.2 + Math.abs(this.userPitch) * 0.6, 0, 1);
    const ahead = 5 * (1 - orbit);
    this.lookTarget.set(
      pos.x + Math.sin(this.chaseYaw) * ahead,
      pos.y + 1.2,
      pos.z + Math.cos(this.chaseYaw) * ahead,
    );
    this.camera.lookAt(this.lookTarget);

    this.setFov(60 + speed01 * 16 + (s.nitroActive ? 8 : 0), dt);
  }

  private insideAny(x: number, z: number, margin: number, colliders: readonly BoxCollider[]): boolean {
    for (const c of colliders) {
      if (x > c.minX - margin && x < c.maxX + margin && z > c.minZ - margin && z < c.maxZ + margin) return true;
    }
    return false;
  }
}