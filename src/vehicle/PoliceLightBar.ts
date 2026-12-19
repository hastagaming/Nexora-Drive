import * as THREE from "three";
import type { Vehicle } from "./Vehicle";

export class LightBar {
  private readonly red = new THREE.MeshStandardMaterial({
    color: 0x330000,
    emissive: 0xff1010,
    emissiveIntensity: 0,
  });
  private readonly blue = new THREE.MeshStandardMaterial({
    color: 0x001133,
    emissive: 0x2a5cff,
    emissiveIntensity: 0,
  });

  constructor(vehicle: Vehicle) {
    const b = vehicle.spec.body;
    const roofY = b.groundClearance + b.beltHeight + b.cabinHeight + 0.09;
    const z = ((b.roofFrontX + b.roofRearX) / 2) * b.length;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.06, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.6 }),
    );
    base.position.set(0, roofY - 0.03, z);
    const redMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.22), this.red);
    redMesh.position.set(0.26, roofY + 0.04, z);
    const blueMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.22), this.blue);
    blueMesh.position.set(-0.26, roofY + 0.04, z);
    vehicle.group.add(base, redMesh, blueMesh);
  }

  update(timeSec: number, active: boolean): void {
    if (!active) {
      this.red.emissiveIntensity = 0;
      this.blue.emissiveIntensity = 0;
      return;
    }
    const phase = Math.floor(timeSec * 8) % 8;
    this.red.emissiveIntensity = phase === 0 || phase === 2 ? 4 : 0.1;
    this.blue.emissiveIntensity = phase === 4 || phase === 6 ? 4 : 0.1;
  }
}