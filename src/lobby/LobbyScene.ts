import * as THREE from "three";
import { HumanRenderer } from "../characters/HumanRenderer";
import type { AvatarDef } from "../characters/Avatars";

function backdropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, "rgba(70,100,180,0.55)");
  g.addColorStop(1, "rgba(7,11,22,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class LobbyScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private readonly humans: HumanRenderer;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private readonly rim: THREE.PointLight;
  private yaw = 0.5;
  private time = 0;
  private dragIdle = 0;

  constructor() {
    this.scene.background = new THREE.Color(0x070b16);
    this.scene.fog = new THREE.Fog(0x070b16, 9, 24);

    this.scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x1a1a2a, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2.5, 4, 4);
    this.scene.add(key);
    this.rim = new THREE.PointLight(0x22d3ee, 30, 12, 2);
    this.rim.position.set(-2.4, 2.2, -2.6);
    this.scene.add(this.rim);
    const fill = new THREE.PointLight(0xa855f7, 14, 12, 2);
    fill.position.set(2.8, 1.2, -1.8);
    this.scene.add(fill);

    const floorGeometry = new THREE.CircleGeometry(2.4, 48);
    floorGeometry.rotateX(-Math.PI / 2);
    this.scene.add(new THREE.Mesh(floorGeometry, new THREE.MeshStandardMaterial({ color: 0x10151f, roughness: 0.35, metalness: 0.6 })));

    const ringGeometry = new THREE.RingGeometry(1.5, 1.62, 64);
    ringGeometry.rotateX(-Math.PI / 2);
    this.ringMaterial = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(ringGeometry, this.ringMaterial);
    ring.position.y = 0.01;
    this.scene.add(ring);

    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 8),
      new THREE.MeshBasicMaterial({ map: backdropTexture(), transparent: true, depthWrite: false }),
    );
    back.position.set(0, 2, -4);
    this.scene.add(back);

    this.humans = new HumanRenderer(this.scene, 1);
    this.camera.position.set(0, 1.25, 5.6);
    this.camera.lookAt(0, 0.95, 0);
  }

  setAvatar(def: AvatarDef): void {
    this.humans.setColors(0, def.colors.shirt, def.colors.skin, def.colors.pants);
    this.humans.setLook(0, def.look);
    const accent = new THREE.Color(def.color);
    this.ringMaterial.color.copy(accent).multiplyScalar(1.6);
    this.rim.color.copy(accent);
  }

  rotate(dx: number): void {
    this.yaw -= dx * 0.012;
    this.dragIdle = 2;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.position.z = aspect < 1 ? 8 : 5.6;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(0, 0.95, 0);
  }

  update(dt: number): void {
    this.time += dt;
    if (this.dragIdle > 0) this.dragIdle -= dt;
    else this.yaw += dt * 0.35;
    this.humans.set(0, 0, 0, 0, this.yaw, this.time * 1.5, 0.03);
    this.humans.commit();
  }
}