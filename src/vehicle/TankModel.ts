import * as THREE from "three";

/** Procedural armoured police tank. The turret is a child named "turret" so the AI can aim it. */
export function buildTankModel(root: THREE.Group): void {
  const hull = new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.55, metalness: 0.5 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x2c343f, roughness: 0.5, metalness: 0.55 });
  const track = new THREE.MeshStandardMaterial({ color: 0x0f1114, roughness: 0.9 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };

  add(new THREE.BoxGeometry(2.7, 0.9, 6.2), hull, 0, 1.05, 0);
  const glacis = add(new THREE.BoxGeometry(2.7, 0.2, 1.8), armor, 0, 1.35, 3.0);
  glacis.rotation.x = 0.45;
  add(new THREE.BoxGeometry(2.4, 0.5, 1.2), armor, 0, 1.7, -2.4);
  add(new THREE.BoxGeometry(2.72, 0.12, 0.5), stripe, 0, 1.52, 0.6);

  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.85, 1.15, 6.9), track, side * 1.5, 0.78, 0);
    add(new THREE.BoxGeometry(0.95, 0.15, 7.1), armor, side * 1.5, 1.42, 0);
    for (let i = -3; i <= 3; i++) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.9, 12).rotateZ(Math.PI / 2), armor);
      wheel.position.set(side * 1.5, 0.55, i * 0.95);
      root.add(wheel);
    }
  }

  const turret = new THREE.Group();
  turret.name = "turret";
  turret.position.set(0, 1.95, -0.2);
  const turretBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 2.7), hull);
  turretBody.castShadow = true;
  turret.add(turretBody);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.3, 14), armor);
  cap.position.set(-0.3, 0.55, -0.3);
  turret.add(cap);
  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.5), armor);
  mantlet.position.set(0, 0, 1.45);
  turret.add(mantlet);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 4.2, 12).rotateX(Math.PI / 2), armor);
  barrel.position.set(0, 0, 3.4);
  barrel.castShadow = true;
  turret.add(barrel);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 12).rotateX(Math.PI / 2), hull);
  tip.position.set(0, 0, 5.4);
  turret.add(tip);
  root.add(turret);
}