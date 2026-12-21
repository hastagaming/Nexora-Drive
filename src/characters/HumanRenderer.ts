import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const SHIRT_COLORS: readonly number[] = [0xd64545, 0x3b82f6, 0x22a06b, 0xf2b705, 0x9b59b6, 0xe67e22, 0x16a085, 0xecf0f1, 0x2c3e50, 0xe84393];
export const PANTS_COLORS: readonly number[] = [0x23262b, 0x2f4a6b, 0x4a3a2a, 0x555a63, 0x1f2f4a, 0x6b5a3a];
export const SKIN_COLORS: readonly number[] = [0xe0b48f, 0xc68c5f, 0x8d5a3b, 0xf1cfae, 0x6b4430, 0xd9a27a, 0xb97a57, 0xf5d6c3];
export const HAIR_COLORS: readonly number[] = [0x15110d, 0x2a1d14, 0x4a2f1b, 0x7a5230, 0xc9a24b, 0xb5b5b5, 0x7a2c20];

export interface HumanLook {
  height: number;
  width: number;
  hair: number;
  /** 0 short, 1 bald, 2 long, 3 cap */
  hairStyle: 0 | 1 | 2 | 3;
  /** 0 jeans+tee, 1 shorts+tee, 2 jeans+long sleeves, 3 skirt+tee, 4 shorts+long sleeves */
  outfit: 0 | 1 | 2 | 3 | 4;
}

export const DEFAULT_LOOK: HumanLook = { height: 1, width: 1, hair: 0x2a1d14, hairStyle: 0, outfit: 0 };

export function pickColor(rng: () => number, list: readonly number[]): number {
  return list[Math.floor(rng() * list.length)];
}

export function randomLook(rng: () => number): HumanLook {
  const female = rng() < 0.45;
  const roll = rng();
  const hairStyle: HumanLook["hairStyle"] = female ? (roll < 0.78 ? 2 : 0) : roll < 0.12 ? 1 : roll < 0.28 ? 3 : 0;
  const outfits: ReadonlyArray<HumanLook["outfit"]> = female ? [0, 3, 3, 1, 2, 4] : [0, 0, 1, 2, 4, 1];
  return {
    height: (female ? 0.9 : 0.96) + rng() * 0.18,
    width: (female ? 0.86 : 0.94) + rng() * 0.26,
    hair: pickColor(rng, HAIR_COLORS),
    hairStyle,
    outfit: outfits[Math.floor(rng() * outfits.length)],
  };
}

function tagged(geometry: THREE.BufferGeometry, part: number, tint: number, color = 0xffffff): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = g.getAttribute("position").count;
  const parts = new Float32Array(count).fill(part);
  const tints = new Float32Array(count).fill(tint);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("aPart", new THREE.BufferAttribute(parts, 1));
  g.setAttribute("aTint", new THREE.BufferAttribute(tints, 1));
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute("uv");
  return g;
}

function buildHumanGeometry(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];

  const torso = new THREE.CapsuleGeometry(0.17, 0.34, 4, 10);
  torso.scale(1.05, 1, 0.68);
  torso.translate(0, 1.2, 0);
  list.push(tagged(torso, 10, 1));

  const neck = new THREE.CylinderGeometry(0.05, 0.055, 0.09, 8);
  neck.translate(0, 1.5, 0);
  list.push(tagged(neck, 10, 2));

  const head = new THREE.SphereGeometry(0.115, 14, 12);
  head.translate(0, 1.62, 0);
  list.push(tagged(head, 10, 2));

  const hairCap = new THREE.SphereGeometry(0.124, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairCap.translate(0, 1.64, -0.005);
  list.push(tagged(hairCap, 11, 4));

  const longHair = new THREE.CapsuleGeometry(0.11, 0.3, 4, 10);
  longHair.scale(1.08, 1, 0.62);
  longHair.translate(0, 1.58, -0.085);
  list.push(tagged(longHair, 12, 4));

  const dome = new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  dome.translate(0, 1.66, 0);
  list.push(tagged(dome, 13, 1));
  const brim = new THREE.BoxGeometry(0.2, 0.018, 0.13);
  brim.translate(0, 1.715, 0.13);
  list.push(tagged(brim, 13, 1));

  const skirt = new THREE.CylinderGeometry(0.17, 0.3, 0.42, 14, 1, true);
  skirt.translate(0, 0.74, 0);
  list.push(tagged(skirt, 15, 3));

  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? 0.095 : -0.095;
    const thigh = new THREE.CapsuleGeometry(0.075, 0.28, 4, 8);
    thigh.translate(sx, 0.68, 0);
    list.push(tagged(thigh, 1 + side, 3));

    const shin = new THREE.CapsuleGeometry(0.062, 0.3, 4, 8);
    shin.translate(sx, 0.27, 0);
    list.push(tagged(shin, 3 + side, 5));

    const boot = new THREE.BoxGeometry(0.11, 0.07, 0.23);
    boot.translate(sx, 0.04, 0.04);
    list.push(tagged(boot, 3 + side, 0, 0x15161a));

    const upper = new THREE.CapsuleGeometry(0.05, 0.22, 4, 8);
    upper.translate(side === 0 ? 0.23 : -0.23, 1.28, 0);
    list.push(tagged(upper, 5 + side, 1));

    const fore = new THREE.CapsuleGeometry(0.045, 0.2, 4, 8);
    fore.translate(side === 0 ? 0.23 : -0.23, 1.02, 0);
    list.push(tagged(fore, 7 + side, 6));

    const hand = new THREE.SphereGeometry(0.05, 8, 6);
    hand.translate(side === 0 ? 0.23 : -0.23, 0.88, 0);
    list.push(tagged(hand, 7 + side, 2));
  }

  const merged = mergeGeometries(list, false);
  if (!merged) throw new Error("Failed to merge human geometry");
  return merged;
}

const VERTEX_HEAD = /* glsl */ `
attribute float aPart;
attribute float aTint;
attribute vec4 iAnim;
attribute vec3 iShirt;
attribute vec3 iSkin;
attribute vec3 iPants;
attribute vec3 iHair;
attribute vec4 iLook;

vec3 nxRot(vec3 p, vec3 c, float a) {
  float s = sin(a);
  float k = cos(a);
  float y = p.y - c.y;
  float z = p.z - c.z;
  return vec3(p.x, c.y + y * k - z * s, c.z + y * s + z * k);
}
`;

const COLOR_CODE = /* glsl */ `
#include <color_vertex>
float outfitC = iLook.w;
bool shortsC = (outfitC > 0.5 && outfitC < 1.5) || outfitC > 3.5;
bool sleevesC = (outfitC > 1.5 && outfitC < 2.5) || outfitC > 3.5;
int tintC = int(aTint + 0.5);
if (tintC == 1) { vColor = iShirt; }
else if (tintC == 2) { vColor = iSkin; }
else if (tintC == 3) { vColor = iPants; }
else if (tintC == 4) { vColor = iHair; }
else if (tintC == 5) { vColor = shortsC ? iSkin : iPants; }
else if (tintC == 6) { vColor = sleevesC ? iShirt : iSkin; }
`;

const BEGIN_CODE = /* glsl */ `
#include <begin_vertex>
float ph = iAnim.x;
float amp = iAnim.y;
float run = iAnim.z;
float seat = clamp(iAnim.w, 0.0, 1.0);
float swim = clamp(-iAnim.w, 0.0, 1.0);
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

legL = mix(legL, 0.35 * sin(ph * 2.0), swim);
legR = mix(legR, -0.35 * sin(ph * 2.0), swim);
flexL = mix(flexL, 0.25, swim);
flexR = mix(flexR, 0.25, swim);
armL = mix(armL, -2.6 - 0.9 * sL, swim);
armR = mix(armR, -2.6 + 0.9 * sL, swim);
elbow = mix(elbow, -0.25, swim);
lean = mix(lean, 0.0, swim);
bob = bob * (1.0 - swim);

vec3 p = transformed;
int part = int(aPart + 0.5);
float hairStyle = iLook.z;
float outfit = iLook.w;
bool showShort = hairStyle < 0.5 || (hairStyle > 1.5 && hairStyle < 2.5);
bool showLong = hairStyle > 1.5 && hairStyle < 2.5;
bool showCap = hairStyle > 2.5;
bool showSkirt = outfit > 2.5 && outfit < 3.5;
if ((part == 11 && !showShort) || (part == 12 && !showLong) || (part == 13 && !showCap) || (part == 15 && !showSkirt)) {
  p = vec3(0.0, 1.6, 0.0);
}

vec3 hipL = vec3(0.095, 0.92, 0.0);
vec3 hipR = vec3(-0.095, 0.92, 0.0);
vec3 kneeL = vec3(0.095, 0.5, 0.0);
vec3 kneeR = vec3(-0.095, 0.5, 0.0);
vec3 shL = vec3(0.23, 1.38, 0.0);
vec3 shR = vec3(-0.23, 1.38, 0.0);
vec3 elL = vec3(0.23, 1.14, 0.0);
vec3 elR = vec3(-0.23, 1.14, 0.0);
vec3 hipC = vec3(0.0, 0.92, 0.0);

if (part == 3) { p = nxRot(p, kneeL, flexL); }
if (part == 4) { p = nxRot(p, kneeR, flexR); }
if (part == 1 || part == 3) { p = nxRot(p, hipL, legL); }
if (part == 2 || part == 4) { p = nxRot(p, hipR, legR); }
if (part == 7) { p = nxRot(p, elL, elbow); }
if (part == 8) { p = nxRot(p, elR, elbow); }
if (part == 5 || part == 7) { p = nxRot(p, shL, armL); }
if (part == 6 || part == 8) { p = nxRot(p, shR, armR); }
if (part == 10 || part == 11 || part == 12 || part == 13 || (part >= 5 && part <= 8)) { p = nxRot(p, hipC, lean); }
p = nxRot(p, hipC, swim * 1.35);
p.y += bob;
p.x *= iLook.y;
p.z *= iLook.y;
p.y *= iLook.x;
transformed = p;
`;

function makeHumanMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `${VERTEX_HEAD}\nvoid main() {`)
      .replace("#include <color_vertex>", COLOR_CODE)
      .replace("#include <begin_vertex>", BEGIN_CODE);
  };
  return material;
}

export class HumanRenderer {
  private readonly mesh: THREE.InstancedMesh;
  private readonly anim: Float32Array;
  private readonly shirt: Float32Array;
  private readonly skin: Float32Array;
  private readonly pants: Float32Array;
  private readonly hair: Float32Array;
  private readonly look: Float32Array;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private dirty = true;

  constructor(scene: THREE.Scene, readonly capacity: number) {
    const geometry = buildHumanGeometry();
    this.anim = new Float32Array(capacity * 4);
    this.shirt = new Float32Array(capacity * 3);
    this.skin = new Float32Array(capacity * 3);
    this.pants = new Float32Array(capacity * 3);
    this.hair = new Float32Array(capacity * 3);
    this.look = new Float32Array(capacity * 4);

    const make = (array: Float32Array, size: number): THREE.InstancedBufferAttribute => {
      const attr = new THREE.InstancedBufferAttribute(array, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    };
    this.attrs = [make(this.anim, 4), make(this.shirt, 3), make(this.skin, 3), make(this.pants, 3), make(this.hair, 3), make(this.look, 4)];
    geometry.setAttribute("iAnim", this.attrs[0]);
    geometry.setAttribute("iShirt", this.attrs[1]);
    geometry.setAttribute("iSkin", this.attrs[2]);
    geometry.setAttribute("iPants", this.attrs[3]);
    geometry.setAttribute("iHair", this.attrs[4]);
    geometry.setAttribute("iLook", this.attrs[5]);

    this.mesh = new THREE.InstancedMesh(geometry, makeHumanMaterial(), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = capacity;
    scene.add(this.mesh);

    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < capacity; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.setColors(i, SHIRT_COLORS[i % SHIRT_COLORS.length], SKIN_COLORS[i % SKIN_COLORS.length], PANTS_COLORS[i % PANTS_COLORS.length]);
      this.setLook(i, DEFAULT_LOOK);
    }
  }

  setColors(i: number, shirt: number, skin: number, pants: number): void {
    this.writeColor(this.shirt, i, shirt);
    this.writeColor(this.skin, i, skin);
    this.writeColor(this.pants, i, pants);
    this.dirty = true;
  }

  setLook(i: number, look: HumanLook): void {
    this.writeColor(this.hair, i, look.hair);
    this.look[i * 4] = look.height;
    this.look[i * 4 + 1] = look.width;
    this.look[i * 4 + 2] = look.hairStyle;
    this.look[i * 4 + 3] = look.outfit;
    this.dirty = true;
  }

  /** seat in [0,1] = sitting, seat in [-1,0) = swimming. */
  set(i: number, x: number, y: number, z: number, yaw: number, phase: number, amp: number, run = 0, seat = 0): void {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.anim[i * 4] = phase;
    this.anim[i * 4 + 1] = amp;
    this.anim[i * 4 + 2] = run;
    this.anim[i * 4 + 3] = seat;
    this.dirty = true;
  }

  hide(i: number): void {
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.dirty = true;
  }

  commit(): void {
    if (!this.dirty) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const attr of this.attrs) attr.needsUpdate = true;
    this.dirty = false;
  }

  private writeColor(target: Float32Array, i: number, hex: number): void {
    this.color.setHex(hex);
    target[i * 3] = this.color.r;
    target[i * 3 + 1] = this.color.g;
    target[i * 3 + 2] = this.color.b;
  }
}