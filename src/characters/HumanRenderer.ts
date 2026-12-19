import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const SHIRT_COLORS: readonly number[] = [
  0xd94f4f, 0x3a7bd5, 0x3fa66b, 0xe8c547, 0x8e5bd9, 0xf2f2f2, 0xe07b39, 0x2b2f36, 0x7a8f3a, 0xc9588a,
];
export const SKIN_COLORS: readonly number[] = [0xe0b48f, 0xc68c5f, 0x8d5a3b, 0xf1cfae, 0x6b4430, 0xd9a27a];
export const PANTS_COLORS: readonly number[] = [0x23262b, 0x3a4a63, 0x5a4a3a, 0x1f2f4a, 0x4a4f57, 0x6b5b3a];

export function pickColor(rng: () => number, list: readonly number[]): number {
  return list[Math.floor(rng() * list.length)];
}

function tagged(geometry: THREE.BufferGeometry, part: number, tint: number, color: THREE.Color): THREE.BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(count).fill(part), 1));
  geometry.setAttribute("aTint", new THREE.BufferAttribute(new Float32Array(count).fill(tint), 1));
  return geometry;
}

/**
 * part: 1/2 thigh L/R, 3/4 shin L/R, 5/6 upper arm L/R, 7/8 forearm L/R, 10 torso and head.
 * tint: 0 fixed colour, 1 shirt, 2 skin, 3 pants.
 */
function buildHumanGeometry(): THREE.BufferGeometry {
  const white = new THREE.Color(1, 1, 1);
  const hair = new THREE.Color(0x2a1d14);
  const shoe = new THREE.Color(0x15161a);
  const parts: THREE.BufferGeometry[] = [];

  const torso = new THREE.CapsuleGeometry(0.16, 0.3, 4, 10);
  torso.scale(1.25, 1, 0.78);
  torso.translate(0, 1.2, 0);
  parts.push(tagged(torso, 10, 1, white));

  const neck = new THREE.CylinderGeometry(0.05, 0.055, 0.12, 8);
  neck.translate(0, 1.55, 0);
  parts.push(tagged(neck, 10, 2, white));

  const head = new THREE.SphereGeometry(0.115, 12, 10);
  head.scale(1, 1.12, 1);
  head.translate(0, 1.68, 0);
  parts.push(tagged(head, 10, 2, white));

  const hairCap = new THREE.SphereGeometry(0.122, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairCap.scale(1, 1.1, 1.05);
  hairCap.translate(0, 1.69, -0.005);
  parts.push(tagged(hairCap, 10, 0, hair));

  for (const side of [1, -1]) {
    const l = side > 0 ? 0 : 1;

    const thigh = new THREE.CapsuleGeometry(0.075, 0.3, 4, 8);
    thigh.translate(side * 0.095, 0.71, 0);
    parts.push(tagged(thigh, 1 + l, 3, white));

    const shin = new THREE.CapsuleGeometry(0.065, 0.32, 4, 8);
    shin.translate(side * 0.095, 0.28, 0);
    parts.push(tagged(shin, 3 + l, 3, white));

    const boot = new THREE.BoxGeometry(0.11, 0.07, 0.27);
    boot.translate(side * 0.095, 0.035, 0.06);
    parts.push(tagged(boot, 3 + l, 0, shoe));

    const upper = new THREE.CapsuleGeometry(0.048, 0.22, 4, 8);
    upper.translate(side * 0.235, 1.26, 0);
    parts.push(tagged(upper, 5 + l, 1, white));

    const fore = new THREE.CapsuleGeometry(0.042, 0.2, 4, 8);
    fore.translate(side * 0.235, 0.95, 0);
    parts.push(tagged(fore, 7 + l, 2, white));

    const hand = new THREE.SphereGeometry(0.05, 8, 6);
    hand.translate(side * 0.235, 0.89, 0);
    parts.push(tagged(hand, 7 + l, 2, white));
  }

  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error("Could not merge the human geometry.");
  return merged;
}

function makeHumanMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
  material.customProgramCacheKey = () => "nexora-human-v2";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aPart;
        attribute float aTint;
        attribute vec4 iAnim;
        attribute vec3 iShirt;
        attribute vec3 iSkin;
        attribute vec3 iPants;
        vec3 nxRot(vec3 p, vec3 c, float a) {
          float ca = cos(a);
          float sa = sin(a);
          float y = p.y - c.y;
          float z = p.z - c.z;
          return vec3(p.x, c.y + y * ca - z * sa, c.z + y * sa + z * ca);
        }`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float ph = iAnim.x;
        float amp = iAnim.y;
        float run = iAnim.z;
        float seat = iAnim.w;
        float stride = mix(0.5, 0.9, run) * amp;
        float sL = sin(ph);
        float legL = mix(-sL * stride, -1.45, seat);
        float legR = mix(sL * stride, -1.45, seat);
        float kneeK = 0.12 + (0.55 + 0.55 * run);
        float flexL = mix(amp * (0.12 + (kneeK - 0.12) * max(0.0, cos(ph))), 1.45, seat);
        float flexR = mix(amp * (0.12 + (kneeK - 0.12) * max(0.0, -cos(ph))), 1.45, seat);
        float armL = mix(sL * stride * 0.9, -0.9, seat);
        float armR = mix(-sL * stride * 0.9, -0.9, seat);
        float elbow = mix(-amp * (0.15 + 0.95 * run), -0.6, seat);
        float lean = mix(amp * mix(0.03, 0.26, run), 0.05, seat);
        float bob = amp * (0.02 + 0.03 * run) * abs(sin(ph)) * (1.0 - seat);

        vec3 hipL = vec3(0.095, 0.92, 0.0);
        vec3 hipR = vec3(-0.095, 0.92, 0.0);
        vec3 kneeL = vec3(0.095, 0.5, 0.0);
        vec3 kneeR = vec3(-0.095, 0.5, 0.0);
        vec3 shL = vec3(0.235, 1.42, 0.0);
        vec3 shR = vec3(-0.235, 1.42, 0.0);
        vec3 elL = vec3(0.235, 1.1, 0.0);
        vec3 elR = vec3(-0.235, 1.1, 0.0);
        vec3 hipC = vec3(0.0, 0.92, 0.0);

        vec3 p = transformed;
        int part = int(aPart + 0.5);
        if (part == 3) { p = nxRot(p, kneeL, flexL); p = nxRot(p, hipL, legL); }
        else if (part == 4) { p = nxRot(p, kneeR, flexR); p = nxRot(p, hipR, legR); }
        else if (part == 1) { p = nxRot(p, hipL, legL); }
        else if (part == 2) { p = nxRot(p, hipR, legR); }
        else if (part == 7) { p = nxRot(p, elL, elbow); p = nxRot(p, shL, armL); }
        else if (part == 8) { p = nxRot(p, elR, elbow); p = nxRot(p, shR, armR); }
        else if (part == 5) { p = nxRot(p, shL, armL); }
        else if (part == 6) { p = nxRot(p, shR, armR); }
        if (part == 10 || (part >= 5 && part <= 8)) { p = nxRot(p, hipC, lean); }
        p.y += bob;
        transformed = p;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        if (aTint > 2.5) { vColor = iPants; }
        else if (aTint > 1.5) { vColor = iSkin; }
        else if (aTint > 0.5) { vColor = iShirt; }`,
      );
  };
  return material;
}

/** Draws every human in the game with a single draw call. Limbs, knees and elbows animate on the GPU. */
export class HumanRenderer {
  readonly mesh: THREE.InstancedMesh;
  private readonly anim: THREE.InstancedBufferAttribute;
  private readonly shirt: THREE.InstancedBufferAttribute;
  private readonly skin: THREE.InstancedBufferAttribute;
  private readonly pants: THREE.InstancedBufferAttribute;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    readonly capacity: number,
  ) {
    const geometry = buildHumanGeometry();
    const attribute = (size: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.anim = attribute(4);
    this.shirt = attribute(3);
    this.skin = attribute(3);
    this.pants = attribute(3);
    geometry.setAttribute("iAnim", this.anim);
    geometry.setAttribute("iShirt", this.shirt);
    geometry.setAttribute("iSkin", this.skin);
    geometry.setAttribute("iPants", this.pants);

    this.mesh = new THREE.InstancedMesh(geometry, makeHumanMaterial(), capacity);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) this.hide(i);
    this.commit();
    scene.add(this.mesh);
  }

  /** run: 0 walk .. 1 sprint. seat: 0 standing .. 1 seated in a vehicle. */
  set(i: number, x: number, y: number, z: number, yaw: number, phase: number, amp: number, run = 0, seat = 0): void {
    const d = this.dummy;
    d.position.set(x, y, z);
    d.rotation.set(0, yaw, 0);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    this.mesh.setMatrixAt(i, d.matrix);
    const a = this.anim.array as Float32Array;
    a[i * 4] = phase;
    a[i * 4 + 1] = amp;
    a[i * 4 + 2] = run;
    a[i * 4 + 3] = seat;
  }

  hide(i: number): void {
    const d = this.dummy;
    d.position.set(0, -100, 0);
    d.rotation.set(0, 0, 0);
    d.scale.set(0, 0, 0);
    d.updateMatrix();
    this.mesh.setMatrixAt(i, d.matrix);
  }

  setColors(i: number, shirt: number, skin: number, pants: number): void {
    const write = (attribute: THREE.InstancedBufferAttribute, hex: number): void => {
      this.color.setHex(hex);
      const a = attribute.array as Float32Array;
      a[i * 3] = this.color.r;
      a[i * 3 + 1] = this.color.g;
      a[i * 3 + 2] = this.color.b;
      attribute.needsUpdate = true;
    };
    write(this.shirt, shirt);
    write(this.skin, skin);
    write(this.pants, pants);
  }

  commit(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.anim.needsUpdate = true;
  }
}