import * as THREE from "three";

const DROPS = 128;
const DECALS = 80;

export class BloodSystem {
  enabled = true;

  private readonly drops: THREE.InstancedMesh;
  private readonly decals: THREE.InstancedMesh;
  private readonly dx = new Float32Array(DROPS);
  private readonly dy = new Float32Array(DROPS);
  private readonly dz = new Float32Array(DROPS);
  private readonly vx = new Float32Array(DROPS);
  private readonly vy = new Float32Array(DROPS);
  private readonly vz = new Float32Array(DROPS);
  private readonly dropLife = new Float32Array(DROPS);
  private readonly decalX = new Float32Array(DECALS);
  private readonly decalZ = new Float32Array(DECALS);
  private readonly decalR = new Float32Array(DECALS);
  private readonly decalAge = new Float32Array(DECALS).fill(999);
  private dropCursor = 0;
  private decalCursor = 0;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    this.drops = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 6, 5),
      new THREE.MeshStandardMaterial({ color: 0x8a0f12, roughness: 0.25 }),
      DROPS,
    );
    const decalGeometry = new THREE.CircleGeometry(1, 12);
    decalGeometry.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(
      decalGeometry,
      new THREE.MeshStandardMaterial({
        color: 0x5a0709,
        roughness: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      DECALS,
    );
    for (const mesh of [this.drops, this.decals]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
    }
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < DROPS; i++) this.drops.setMatrixAt(i, this.dummy.matrix);
    for (let i = 0; i < DECALS; i++) this.decals.setMatrixAt(i, this.dummy.matrix);
  }

  burst(x: number, y: number, z: number, dirX: number, dirZ: number, amount: number): void {
    if (!this.enabled) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    for (let i = 0; i < amount; i++) {
      const k = this.dropCursor;
      this.dropCursor = (this.dropCursor + 1) % DROPS;
      const speed = 2 + Math.random() * 5;
      this.dx[k] = x;
      this.dy[k] = y;
      this.dz[k] = z;
      this.vx[k] = nx * speed + (Math.random() - 0.5) * 3;
      this.vy[k] = 2 + Math.random() * 4;
      this.vz[k] = nz * speed + (Math.random() - 0.5) * 3;
      this.dropLife[k] = 1.6;
    }
    this.addDecal(x + nx * 0.4, z + nz * 0.4, 0.5 + Math.random() * 0.4);
  }

  update(dt: number): void {
    const d = this.dummy;
    for (let i = 0; i < DROPS; i++) {
      if (this.dropLife[i] <= 0) continue;
      this.dropLife[i] -= dt;
      this.vy[i] -= 18 * dt;
      this.dx[i] += this.vx[i] * dt;
      this.dy[i] += this.vy[i] * dt;
      this.dz[i] += this.vz[i] * dt;
      if (this.dy[i] <= 0.04 || this.dropLife[i] <= 0) {
        if (this.dy[i] <= 0.06 && Math.random() < 0.7) this.addDecal(this.dx[i], this.dz[i], 0.12 + Math.random() * 0.28);
        this.dropLife[i] = 0;
        d.scale.set(0, 0, 0);
      } else {
        const s = 0.07 + (i % 3) * 0.02;
        d.scale.set(s, s, s);
      }
      d.position.set(this.dx[i], this.dy[i], this.dz[i]);
      d.updateMatrix();
      this.drops.setMatrixAt(i, d.matrix);
    }
    this.drops.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < DECALS; i++) {
      this.decalAge[i] += dt;
      const age = this.decalAge[i];
      const grow = Math.min(1, age * 6);
      const fade = Math.max(0, Math.min(1, (45 - age) / 8));
      const s = this.decalR[i] * grow * fade;
      d.position.set(this.decalX[i], 0.045, this.decalZ[i]);
      d.scale.set(s, 1, s);
      d.updateMatrix();
      this.decals.setMatrixAt(i, d.matrix);
    }
    this.decals.instanceMatrix.needsUpdate = true;
  }

  private addDecal(x: number, z: number, radius: number): void {
    const k = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % DECALS;
    this.decalX[k] = x;
    this.decalZ[k] = z;
    this.decalR[k] = radius;
    this.decalAge[k] = 0;
  }
}