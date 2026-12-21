import * as THREE from "three";
import { HumanRenderer } from "../characters/HumanRenderer";
import { terrainHeight } from "./Terrain";


/** 0.0000000001 % written as a probability (1 in a trillion per session). */
export const BIGFOOT_CHANCE = 1e-12;

type Phase = "away" | "watching" | "fleeing";


function rollBigfoot(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);

    if (params.get("bigfoot") === "1") return true;
  } catch {
    // no URL available
  }

  return Math.random() < BIGFOOT_CHANCE;
}


export class Bigfoot {
  readonly enabled: boolean;

  private readonly humans: HumanRenderer | null;
  private phase: Phase = "away";
  private x = 0;
  private z = 0;
  private yaw = 0;
  private phaseTime = 0;
  private cooldown = 4;
  private walk = 0;
  private seen = false;


  constructor(
    scene: THREE.Scene,
    private readonly onSight: () => void,
  ) {
    this.enabled = rollBigfoot();

    if (!this.enabled) {
      this.humans = null;
      return;
    }

    const humans = new HumanRenderer(scene, 1);

    humans.setColors(0, 0x35261a, 0x2f2218, 0x35261a);

    humans.setLook(0, {
      height: 1.95,
      width: 1.5,
      hair: 0x241a10,
      hairStyle: 0,
      outfit: 1,
    });

    humans.hide(0);
    humans.commit();

    this.humans = humans;
  }


  update(dt: number, px: number, pz: number): void {
    const humans = this.humans;

    if (!humans) return;

    this.phaseTime += dt;

    if (this.phase === "away") {
      this.cooldown -= dt;

      if (this.cooldown <= 0) {
        if (this.pickSpot(px, pz)) {
          this.phase = "watching";
          this.phaseTime = 0;
          this.seen = false;
        } else {
          this.cooldown = 5;
        }
      }
    } else {
      this.updateActive(dt, px, pz);
    }

    this.draw(humans);
  }


  private updateActive(dt: number, px: number, pz: number): void {
    const dx = this.x - px;
    const dz = this.z - pz;
    const dist = Math.hypot(dx, dz);

    if (this.phase === "watching") {
      this.yaw = Math.atan2(-dx, -dz);

      if (!this.seen && dist < 260) {
        this.seen = true;
        this.onSight();
      }

      if (dist < 75) {
        this.phase = "fleeing";
        this.phaseTime = 0;
      } else if (dist > 650 || this.phaseTime > 240) {
        this.phase = "away";
        this.cooldown = 20;
      }

      return;
    }

    const away = dist > 0.001 ? dist : 1;
    const dirX = dx / away;
    const dirZ = dz / away;

    this.x += dirX * 8 * dt;
    this.z += dirZ * 8 * dt;
    this.yaw = Math.atan2(dirX, dirZ);
    this.walk += dt * 8;

    if (this.phaseTime > 7) {
      this.phase = "away";
      this.cooldown = 90;
    }
  }


  private pickSpot(px: number, pz: number): boolean {
    for (let attempt = 0; attempt < 80; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 190 + Math.random() * 230;
      const x = px + Math.sin(angle) * dist;
      const z = pz + Math.cos(angle) * dist;

      if (terrainHeight(x, z) > 6) {
        this.x = x;
        this.z = z;
        return true;
      }
    }

    return false;
  }


  private draw(humans: HumanRenderer): void {
    if (this.phase === "away") {
      humans.hide(0);
      humans.commit();
      return;
    }

    const fleeing = this.phase === "fleeing";
    const y = terrainHeight(this.x, this.z);

    humans.set(
      0,
      this.x,
      y,
      this.z,
      this.yaw,
      fleeing ? this.walk : this.phaseTime * 1.2,
      fleeing ? 1 : 0.03,
      fleeing ? 1 : 0,
    );

    humans.commit();
  }
}