import * as THREE from "three";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { createRng } from "../utils/MathUtils";
import { LANDMARKS } from "./Landmarks";
import { BRIDGE_X1, BRIDGE_X2, ISLAND_CX, ISLAND_HALF, ISLAND_X1, ISLAND_X2 } from "./MapData";

function roadStripTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 333;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  const rng = createRng(555);
  const ppm = h / 26;
  ctx.fillStyle = "#23262b";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#8d939b";
  ctx.fillRect(0, 0, w, ppm);
  ctx.fillRect(0, h - ppm, w, ppm);
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(rng() * w, rng() * h, 2, 2);
  }
  ctx.fillStyle = "#d8dde3";
  ctx.fillRect(0, ppm * 2, w, 3);
  ctx.fillRect(0, h - ppm * 2 - 3, w, 3);
  ctx.fillStyle = "#e3b23c";
  for (let x = 0; x < w; x += 128) ctx.fillRect(x, h / 2 - 2, 64, 5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function noiseTexture(base: string, spread: number, seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  const rng = createRng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6000; i++) {
    const v = Math.floor(rng() * spread);
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${v / 255})`;
    ctx.fillRect(rng() * size, rng() * size, 3, 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class MapExpansion {
  private readonly waterBump: THREE.CanvasTexture;
  private readonly lampMaterial = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  private readonly lighthouseGlow = new THREE.MeshBasicMaterial({ color: 0xffe9a0 });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: BoxCollider[],
  ) {
    const rock = new THREE.MeshStandardMaterial({ color: 0x59616b, roughness: 0.95 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.85 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.45, metalness: 0.35 });
    const roadTexture = roadStripTexture();

    this.waterBump = noiseTexture("#808080", 70, 31);
    this.waterBump.repeat.set(160, 160);
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(12000, 12000),
      new THREE.MeshStandardMaterial({
        color: 0x14507a,
        roughness: 0.1,
        metalness: 0.2,
        bumpMap: this.waterBump,
        bumpScale: 1.4,
      }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(500, -2.6, 0);
    scene.add(sea);

    const cityBase = new THREE.Mesh(new THREE.BoxGeometry(1000, 8, 1000), rock);
    cityBase.position.set(0, -4.05, 0);
    scene.add(cityBase);

    const roadMesh = (length: number, x: number, z: number, y: number, rotationY: number): void => {
      const t = roadTexture.clone();
      t.repeat.set(length / 20, 1);
      t.needsUpdate = true;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(length, 26),
        new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = rotationY;
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      scene.add(mesh);
    };

    this.buildBridge(roadMesh, concrete, steel);
    this.buildIsland(roadMesh, rock);
    this.buildDecor(rock);
  }

  update(dt: number, night: number): void {
    this.waterBump.offset.x += dt * 0.004;
    this.waterBump.offset.y += dt * 0.0027;
    this.lampMaterial.color.setRGB(1, 0.82, 0.5).multiplyScalar(0.25 + night * 4.5);
    this.lighthouseGlow.color.setRGB(1, 0.9, 0.55).multiplyScalar(0.6 + night * 5);
  }

  private solid(minX: number, maxX: number, minZ: number, maxZ: number): void {
    this.colliders.push({ minX, maxX, minZ, maxZ });
  }

  private buildBridge(
    roadMesh: (length: number, x: number, z: number, y: number, rotationY: number) => void,
    concrete: THREE.Material,
    steel: THREE.Material,
  ): void {
    const scene = this.scene;
    const length = BRIDGE_X2 - BRIDGE_X1;
    const cx = (BRIDGE_X1 + BRIDGE_X2) / 2;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(length, 1.2, 26), concrete);
    deck.position.set(cx, -0.62, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    scene.add(deck);
    roadMesh(length, cx, 0, 0.02, 0);

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(length, 1.1, 0.5), concrete);
      rail.position.set(cx, 0.55, side * 12.9);
      rail.castShadow = true;
      scene.add(rail);
      this.solid(502, ISLAND_X1 + 4, side > 0 ? 12.6 : -13.6, side > 0 ? 13.6 : -12.6);
    }

    const pillarGeometry = new THREE.BoxGeometry(4, 11, 8);
    for (let x = 530; x <= 880; x += 50) {
      const pillar = new THREE.Mesh(pillarGeometry, concrete);
      pillar.position.set(x, -6.6, 0);
      scene.add(pillar);
    }

    const towerX = [640, 760];
    const legGeometry = new THREE.BoxGeometry(3, 78, 3);
    for (const tx of towerX) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(legGeometry, steel);
        leg.position.set(tx, 31, side * 14.5);
        leg.castShadow = true;
        scene.add(leg);
        this.solid(tx - 2, tx + 2, side * 14.5 - 2, side * 14.5 + 2);
      }
      for (const y of [44, 68]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 32), steel);
        beam.position.set(tx, y, 0);
        scene.add(beam);
      }
    }

    const cableMaterial = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.4, metalness: 0.5 });
    const hangerPositions: number[] = [];
    for (const side of [-1, 1]) {
      const z = side * 14.5;
      const curve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(500, 9, z),
          new THREE.Vector3(570, 38, z),
          new THREE.Vector3(640, 69, z),
          new THREE.Vector3(670, 34, z),
          new THREE.Vector3(700, 9, z),
          new THREE.Vector3(730, 34, z),
          new THREE.Vector3(760, 69, z),
          new THREE.Vector3(830, 38, z),
          new THREE.Vector3(904, 9, z),
        ],
        false,
        "centripetal",
      );
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 180, 0.45, 6, false), cableMaterial));
      const samples = curve.getPoints(400);
      for (let x = 520; x <= 890; x += 14) {
        if (Math.abs(x - 640) < 6 || Math.abs(x - 760) < 6) continue;
        let best = samples[0];
        for (const p of samples) {
          if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
        }
        hangerPositions.push(x, 1, z, x, best.y, z);
      }
    }
    const hangers = new THREE.BufferGeometry();
    hangers.setAttribute("position", new THREE.BufferAttribute(new Float32Array(hangerPositions), 3));
    scene.add(new THREE.LineSegments(hangers, new THREE.LineBasicMaterial({ color: 0x9aa3ac })));

    const poleGeometry = new THREE.BoxGeometry(0.2, 7, 0.2);
    poleGeometry.translate(0, 3.5, 0);
    const headGeometry = new THREE.BoxGeometry(0.8, 0.2, 0.8);
    const lamps: Array<[number, number]> = [];
    for (let x = 520; x <= 890; x += 40) {
      for (const side of [-1, 1]) lamps.push([x, side * 13]);
    }
    const poles = new THREE.InstancedMesh(poleGeometry, steel, lamps.length);
    const heads = new THREE.InstancedMesh(headGeometry, this.lampMaterial, lamps.length);
    const dummy = new THREE.Object3D();
    lamps.forEach(([x, z], i) => {
      dummy.position.set(x, 0, z);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 7, z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    scene.add(poles, heads);
  }

  private buildIsland(
    roadMesh: (length: number, x: number, z: number, y: number, rotationY: number) => void,
    rock: THREE.Material,
  ): void {
    const scene = this.scene;
    const baseBox = new THREE.Mesh(new THREE.BoxGeometry(ISLAND_HALF * 2, 8, ISLAND_HALF * 2), rock);
    baseBox.position.set(ISLAND_CX, -4.05, 0);
    scene.add(baseBox);

    const grass = noiseTexture("#4a7f45", 60, 808);
    grass.repeat.set(40, 40);
    const top = new THREE.Mesh(
      new THREE.PlaneGeometry(ISLAND_HALF * 2, ISLAND_HALF * 2),
      new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.set(ISLAND_CX, 0.005, 0);
    top.receiveShadow = true;
    scene.add(top);

    roadMesh(580, 1190, 0, 0.02, 0);
    roadMesh(268, ISLAND_CX, 146, 0.02, Math.PI / 2);
    roadMesh(268, ISLAND_CX, -146, 0.02, Math.PI / 2);

    const white = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.7 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.7 });
    const lx = 1450;
    const lz = -250;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(6, 7, 6, 16), white);
    foot.position.set(lx, 3, lz);
    scene.add(foot);
    for (let i = 0; i < 5; i++) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(3.6 - i * 0.18, 3.8 - i * 0.18, 6, 16),
        i % 2 === 0 ? red : white,
      );
      band.position.set(lx, 9 + i * 6, lz);
      band.castShadow = true;
      scene.add(band);
    }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 3, 14), this.lighthouseGlow);
    lamp.position.set(lx, 40.5, lz);
    scene.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 3.5, 14), red);
    cap.position.set(lx, 43.7, lz);
    scene.add(cap);
    this.solid(lx - 7, lx + 7, lz - 7, lz + 7);

    const hull = new THREE.MeshStandardMaterial({ color: 0x7a2323, roughness: 0.7 });
    const deckMaterial = new THREE.MeshStandardMaterial({ color: 0xb9b3a4, roughness: 0.8 });
    const containerColors = [0xc0392b, 0x2e86c1, 0xf39c12, 0x27ae60];
    const ship = (x: number, z: number): void => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(70, 8, 16), hull);
      body.position.set(x, 0, z);
      scene.add(body);
      const deckTop = new THREE.Mesh(new THREE.BoxGeometry(66, 0.4, 14), deckMaterial);
      deckTop.position.set(x, 4.2, z);
      scene.add(deckTop);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(8, 9, 12), white);
      cabin.position.set(x - 26, 8.7, z);
      scene.add(cabin);
      for (let i = 0; i < 8; i++) {
        const c = new THREE.Mesh(
          new THREE.BoxGeometry(6, 2.6, 2.44),
          new THREE.MeshStandardMaterial({ color: containerColors[i % containerColors.length], roughness: 0.6 }),
        );
        c.position.set(x - 14 + i * 7, 5.7, z + (i % 2 === 0 ? -3 : 3));
        scene.add(c);
      }
    };
    ship(720, -260);
    ship(1020, 390);
  }

  private buildDecor(rock: THREE.Material): void {
    const scene = this.scene;
    const rng = createRng(1717);
    const trunkGeometry = new THREE.CylinderGeometry(0.35, 0.55, 1, 6);
    trunkGeometry.translate(0, 0.5, 0);
    const blobGeometry = new THREE.IcosahedronGeometry(0.5, 1);
    blobGeometry.translate(0, 0.5, 0);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x6b5440, roughness: 1 });
    const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x3f8a45, roughness: 0.9 });

    const spots: Array<[number, number, number]> = [];
    for (let attempt = 0; attempt < 600 && spots.length < 80; attempt++) {
      const x = ISLAND_X1 + 20 + rng() * (ISLAND_HALF * 2 - 40);
      const z = -ISLAND_HALF + 20 + rng() * (ISLAND_HALF * 2 - 40);
      if (Math.abs(z) < 22 || Math.abs(x - ISLAND_CX) < 22) continue;
      let blocked = false;
      for (const l of LANDMARKS) {
        if (l.city) continue;
        if (Math.abs(x - l.x) < l.w / 2 + 14 && Math.abs(z - l.z) < l.d / 2 + 14) blocked = true;
      }
      if (Math.hypot(x - 1450, z + 250) < 20) blocked = true;
      if (!blocked) spots.push([x, z, 0.9 + rng() * 0.7]);
    }
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, spots.length);
    const crowns = new THREE.InstancedMesh(blobGeometry, leafMaterial, spots.length);
    trunks.castShadow = true;
    crowns.castShadow = true;
    const dummy = new THREE.Object3D();
    spots.forEach(([x, z, s], i) => {
      dummy.position.set(x, 0, z);
      dummy.scale.set(s, 3.4 * s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 2.6 * s, z);
      dummy.scale.set(4 * s, 4.2 * s, 4 * s);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
      this.solid(x - 0.5, x + 0.5, z - 0.5, z + 0.5);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    scene.add(trunks, crowns);

    const boulders = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rock, 20);
    boulders.castShadow = true;
    for (let i = 0; i < 20; i++) {
      const edge = rng() * 4;
      const along = (rng() - 0.5) * 520;
      const x = edge < 1 ? ISLAND_X1 + 6 : edge < 2 ? ISLAND_X2 - 6 : ISLAND_CX + along;
      const z = edge < 2 ? along : edge < 3 ? ISLAND_HALF - 6 : -ISLAND_HALF + 6;
      if (x < ISLAND_X1 + 10 && Math.abs(z) < 20) {
        dummy.position.set(-1000, -50, 0);
      } else {
        dummy.position.set(x, 0.6, z);
      }
      const s = 1.2 + rng() * 2;
      dummy.scale.set(s, s * 0.7, s);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.updateMatrix();
      boulders.setMatrixAt(i, dummy.matrix);
    }
    boulders.instanceMatrix.needsUpdate = true;
    scene.add(boulders);
  }
}