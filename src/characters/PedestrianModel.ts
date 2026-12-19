import * as THREE from "three";

interface SharedParts {
  torso: THREE.BoxGeometry;
  head: THREE.SphereGeometry;
  leg: THREE.BoxGeometry;
  arm: THREE.BoxGeometry;
}

let shared: SharedParts | null = null;
const materialCache = new Map<number, THREE.MeshStandardMaterial>();

function getShared(): SharedParts {
  if (!shared) {
    const leg = new THREE.BoxGeometry(0.17, 0.8, 0.18);
    leg.translate(0, -0.4, 0);
    const arm = new THREE.BoxGeometry(0.12, 0.55, 0.14);
    arm.translate(0, -0.27, 0);
    shared = {
      torso: new THREE.BoxGeometry(0.42, 0.6, 0.24),
      head: new THREE.SphereGeometry(0.14, 10, 8),
      leg,
      arm,
    };
  }
  return shared;
}

function getMaterial(color: number): THREE.MeshStandardMaterial {
  let material = materialCache.get(color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    materialCache.set(color, material);
  }
  return material;
}

const SHIRTS = [0xd94f4f, 0x3a7bd5, 0x3fa66b, 0xe8c547, 0x8e5bd9, 0xf2f2f2, 0xe07b39, 0x2b2f36];
const PANTS = [0x23262b, 0x3a4a63, 0x5a4a3a, 0x1f2f4a, 0x4a4f57];
const SKINS = [0xe0b48f, 0xc68c5f, 0x8d5a3b, 0xf1cfae, 0x6b4430];

export class PedestrianModel {
  readonly group = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();

  constructor(shirt: number, pants: number, skin: number) {
    const parts = getShared();
    this.group.rotation.order = "YXZ";

    const torso = new THREE.Mesh(parts.torso, getMaterial(shirt));
    torso.position.y = 1.1;
    const head = new THREE.Mesh(parts.head, getMaterial(skin));
    head.position.y = 1.55;

    this.legL.position.set(0.1, 0.8, 0);
    this.legL.add(new THREE.Mesh(parts.leg, getMaterial(pants)));
    this.legR.position.set(-0.1, 0.8, 0);
    this.legR.add(new THREE.Mesh(parts.leg, getMaterial(pants)));
    this.armL.position.set(0.28, 1.38, 0);
    this.armL.add(new THREE.Mesh(parts.arm, getMaterial(shirt)));
    this.armR.position.set(-0.28, 1.38, 0);
    this.armR.add(new THREE.Mesh(parts.arm, getMaterial(shirt)));

    this.group.add(torso, head, this.legL, this.legR, this.armL, this.armR);
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = true;
    });
  }

  setTransform(x: number, z: number, yaw: number): void {
    this.group.position.x = x;
    this.group.position.z = z;
    this.group.rotation.y = yaw;
  }

  animate(phase: number, amount: number): void {
    const swing = Math.sin(phase) * 0.75 * amount;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.armR.rotation.x = swing * 0.8;
  }

  /** 0 = standing, 1 = lying on the ground. */
  setDowned(progress: number): void {
    this.group.rotation.x = -progress * (Math.PI / 2);
    this.group.position.y = progress * 0.22;
  }
}

export function randomPedestrianModel(rng: () => number): PedestrianModel {
  const pick = (list: readonly number[]): number => list[Math.floor(rng() * list.length)];
  return new PedestrianModel(pick(SHIRTS), pick(PANTS), pick(SKINS));
}