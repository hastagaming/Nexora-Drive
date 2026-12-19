import * as THREE from "three";

interface Tracer {
  active: boolean;
  sx: number;
  sy: number;
  sz: number;
  ex: number;
  ey: number;
  ez: number;
  t: number;
  dur: number;
}

const TRACER_POOL = 32;

export class Tracers {
  private readonly mesh: THREE.InstancedMesh;
  private readonly list: Tracer[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly target = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.07, 0.07, 1),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1, 0.85, 0.4).multiplyScalar(3),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
      TRACER_POOL,
    );
    this.mesh.frustumCulled = false;
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < TRACER_POOL; i++) {
      this.list.push({ active: false, sx: 0, sy: 0, sz: 0, ex: 0, ey: 0, ez: 0, t: 0, dur: 1 });
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    scene.add(this.mesh);
  }

  fire(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number): void {
    const free = this.list.find((t) => !t.active);
    if (!free) return;
    free.active = true;
    free.sx = sx;
    free.sy = sy;
    free.sz = sz;
    free.ex = ex;
    free.ey = ey;
    free.ez = ez;
    free.t = 0;
    free.dur = Math.max(0.05, Math.hypot(ex - sx, ey - sy, ez - sz) / 180);
  }

  update(dt: number): void {
    const d = this.dummy;
    this.list.forEach((t, i) => {
      if (!t.active) return;
      t.t += dt / t.dur;
      if (t.t >= 1.25) {
        t.active = false;
        d.scale.set(0, 0, 0);
        d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
        return;
      }
      const head = Math.min(1, t.t);
      const tail = Math.max(0, head - 0.2);
      const hx = t.sx + (t.ex - t.sx) * head;
      const hy = t.sy + (t.ey - t.sy) * head;
      const hz = t.sz + (t.ez - t.sz) * head;
      const tx = t.sx + (t.ex - t.sx) * tail;
      const ty = t.sy + (t.ey - t.sy) * tail;
      const tz = t.sz + (t.ez - t.sz) * tail;
      d.position.set((hx + tx) / 2, (hy + ty) / 2, (hz + tz) / 2);
      this.target.set(t.ex, t.ey, t.ez);
      d.lookAt(this.target);
      d.scale.set(1, 1, Math.max(0.2, Math.hypot(hx - tx, hy - ty, hz - tz)));
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface Blast {
  core: THREE.Mesh;
  smoke: THREE.Mesh;
  active: boolean;
  t: number;
  radius: number;
}

export class Explosions {
  private readonly pool: Blast[] = [];

  constructor(scene: THREE.Scene) {
    const sphere = new THREE.SphereGeometry(1, 14, 10);
    for (let i = 0; i < 4; i++) {
      const core = new THREE.Mesh(
        sphere,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(1, 0.55, 0.15).multiplyScalar(3),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const smoke = new THREE.Mesh(
        sphere,
        new THREE.MeshBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0, depthWrite: false }),
      );
      core.visible = false;
      smoke.visible = false;
      scene.add(core, smoke);
      this.pool.push({ core, smoke, active: false, t: 0, radius: 6 });
    }
  }

  spawn(x: number, y: number, z: number, radius: number): void {
    const blast = this.pool.find((b) => !b.active) ?? this.pool[0];
    blast.active = true;
    blast.t = 0;
    blast.radius = radius;
    blast.core.position.set(x, y, z);
    blast.smoke.position.set(x, y + radius * 0.3, z);
    blast.core.visible = true;
    blast.smoke.visible = true;
  }

  update(dt: number): void {
    for (const blast of this.pool) {
      if (!blast.active) continue;
      blast.t += dt;
      const flash = blast.t / 0.7;
      const smoke = blast.t / 2.4;
      if (smoke >= 1) {
        blast.active = false;
        blast.core.visible = false;
        blast.smoke.visible = false;
        continue;
      }
      const coreMaterial = blast.core.material as THREE.MeshBasicMaterial;
      const smokeMaterial = blast.smoke.material as THREE.MeshBasicMaterial;
      blast.core.visible = flash < 1;
      blast.core.scale.setScalar(0.5 + Math.min(1, flash) * blast.radius);
      coreMaterial.opacity = Math.max(0, 1 - flash);
      blast.smoke.scale.setScalar(1 + smoke * blast.radius * 1.2);
      smokeMaterial.opacity = Math.max(0, 0.55 * (1 - smoke));
    }
  }
}