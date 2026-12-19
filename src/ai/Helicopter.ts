import * as THREE from "three";
import { clamp, dampAngle } from "../utils/MathUtils";

export class Helicopter {
  readonly group = new THREE.Group();
  x: number;
  z: number;
  y = 32;
  yaw = 0;

  private vx = 0;
  private vz = 0;
  private readonly rotor = new THREE.Group();
  private readonly tailRotor = new THREE.Group();
  private readonly beam: THREE.Mesh;
  private readonly aim = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    x: number,
    z: number,
    private readonly seed: number,
  ) {
    this.x = x;
    this.z = z;
    this.group.rotation.order = "YXZ";

    const body = new THREE.MeshStandardMaterial({ color: 0x141c2b, metalness: 0.5, roughness: 0.35 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x7fd6ff,
      metalness: 0.8,
      roughness: 0.05,
      transparent: true,
      opacity: 0.6,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.6 });

    const fuselage = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), body);
    fuselage.scale.set(1.5, 1.4, 3.6);
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), glass);
    cockpit.scale.set(1.25, 1.0, 1.7);
    cockpit.position.set(0, 0.35, 2.3);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 6.5, 8).rotateX(Math.PI / 2), body);
    boom.position.set(0, 0.3, -5.5);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 1.4), body);
    fin.position.set(0, 1.2, -8.4);
    this.group.add(fuselage, cockpit, boom, fin);

    for (const side of [-1, 1]) {
      const skid = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 5), dark);
      skid.position.set(side * 1.3, -1.6, 0);
      this.group.add(skid);
      for (const z of [-1.2, 1.2]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), dark);
        strut.position.set(side * 1.2, -1.0, z);
        this.group.add(strut);
      }
    }

    this.rotor.position.set(0, 1.9, 0);
    for (const angle of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(12, 0.06, 0.5), dark);
      blade.rotation.y = angle;
      this.rotor.add(blade);
    }
    this.group.add(this.rotor);

    this.tailRotor.position.set(0.45, 1.3, -8.4);
    this.tailRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.4, 0.3), dark));
    this.group.add(this.tailRotor);

    const beamGeometry = new THREE.ConeGeometry(6, 1, 24, 1, true);
    beamGeometry.rotateX(-Math.PI / 2);
    beamGeometry.translate(0, 0, 0.5);
    this.beam = new THREE.Mesh(
      beamGeometry,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.9, 0.95, 1),
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    scene.add(this.beam);

    this.group.traverse((o) => {
      o.castShadow = true;
    });
    this.group.position.set(x, this.y, z);
    scene.add(this.group);
  }

  update(dt: number, tx: number, tz: number, tvx: number, tvz: number, time: number, night: number): void {
    const angle = time * 0.45 + this.seed;
    const dx = tx + tvx * 0.8 + Math.cos(angle) * 42;
    const dz = tz + tvz * 0.8 + Math.sin(angle) * 42;
    this.vx += ((dx - this.x) * 1.6 - this.vx * 1.4) * dt;
    this.vz += ((dz - this.z) * 1.6 - this.vz * 1.4) * dt;
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 52) {
      this.vx *= 52 / speed;
      this.vz *= 52 / speed;
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y = 30 + Math.sin(time * 0.8 + this.seed) * 2;

    this.yaw = dampAngle(this.yaw, Math.atan2(tx - this.x, tz - this.z), 3, dt);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = clamp(speed * 0.006, 0, 0.2);
    this.rotor.rotation.y += dt * 45;
    this.tailRotor.rotation.x += dt * 60;

    this.beam.visible = night > 0.2;
    if (this.beam.visible) {
      this.beam.position.set(this.x, this.y - 1, this.z);
      this.aim.set(tx, 0, tz);
      this.beam.lookAt(this.aim);
      this.beam.scale.set(1, 1, Math.hypot(tx - this.x, this.y - 1, tz - this.z));
    }
  }

  dispose(): void {
    this.scene.remove(this.group, this.beam);
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
    this.beam.geometry.dispose();
    (this.beam.material as THREE.Material).dispose();
  }
}