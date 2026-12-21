import * as THREE from "three";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { clamp, damp, dampAngle } from "../utils/MathUtils";
import { terrainHeight } from "../world/Terrain";


/**
 * Orbit camera for walking. By default it does NOT swing behind the player:
 * you rotate it by dragging. Press T to turn auto-follow on.
 */
export class OnFootCamera {
  autoFollow = false;

  private yaw = 0;
  private pitch = 0;
  private idle = 0;
  private ready = false;
  private dragging = false;
  private distance = 4.2;
  private fov = 62;
  private readonly look = new THREE.Vector3();


  /** Pass a yaw to keep the current view instead of snapping behind. */
  reset(yaw?: number): void {
    this.pitch = 0;

    if (yaw === undefined) {
      this.ready = false;
      return;
    }

    this.yaw = yaw;
    this.ready = true;
  }


  setDragging(dragging: boolean): void {
    this.dragging = dragging;

    if (dragging) this.idle = 0;
  }


  addLook(dx: number, dy: number): void {
    this.idle = 0;
    this.yaw -= dx * 0.005;
    this.pitch = clamp(this.pitch + dy * 0.004, -0.3, 1.1);
  }


  adjustDistance(delta: number): void {
    this.distance = clamp(this.distance + delta * 1.6, 1.8, 24);
  }


  update(
    camera: THREE.PerspectiveCamera,
    px: number,
    pz: number,
    playerYaw: number,
    dt: number,
    colliders: readonly BoxCollider[],
    speed: number,
    baseY = 0,
  ): void {
    if (!this.ready) {
      this.yaw = playerYaw;
      this.ready = true;
    }

    this.idle += dt;

    const follow = this.autoFollow && !this.dragging;

    if (follow && speed > 0.4 && this.idle > 0.15) {
      this.yaw = dampAngle(this.yaw, playerYaw, 5 + speed * 1.4, dt);
      this.pitch = damp(this.pitch, 0, 1.5, dt);
    }

    const elevation = clamp(0.3 + this.pitch, 0.05, 1.3);
    const horizontal = this.distance * Math.cos(elevation);
    const height = 1.4 + this.distance * Math.sin(elevation);
    const targetX = px - Math.sin(this.yaw) * horizontal;
    const targetZ = pz - Math.cos(this.yaw) * horizontal;

    let hitT = 1;

    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const sx = px + (targetX - px) * t;
      const sz = pz + (targetZ - pz) * t;
      let blocked = false;

      for (const c of colliders) {
        const inside =
          sx > c.minX - 0.5 &&
          sx < c.maxX + 0.5 &&
          sz > c.minZ - 0.5 &&
          sz < c.maxZ + 0.5;

        if (inside) {
          blocked = true;
          break;
        }
      }

      if (blocked) {
        hitT = Math.max(0.2, (i - 1) / 8 - 0.05);
        break;
      }
    }

    camera.position.set(
      px + (targetX - px) * hitT,
      baseY + 1.4 + (height - 1.4) * hitT,
      pz + (targetZ - pz) * hitT,
    );

    const floor = terrainHeight(camera.position.x, camera.position.z) + 0.5;

    if (camera.position.y < floor) camera.position.y = floor;

    this.look.set(px, baseY + 1.3, pz);
    camera.lookAt(this.look);

    this.fov = damp(this.fov, 62 + Math.min(6, speed * 0.9), 6, dt);

    if (Math.abs(camera.fov - this.fov) > 0.02) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }
}