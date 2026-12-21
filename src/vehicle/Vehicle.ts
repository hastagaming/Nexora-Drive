import * as THREE from "three";
import type { VehicleSpec } from "./VehicleDatabase";
import type { BoxCollider, DriveInput, Tuning, VehiclePhysics } from "./VehiclePhysics";
import { buildTankModel } from "./TankModel";
import { ArcadeVehiclePhysics } from "./VehiclePhysics";
import { clamp, wrapAngle } from "../utils/MathUtils";
import { sampleSlope, terrainHeight } from "../world/Terrain";
import type { Slope } from "../world/Terrain";

interface WheelRig {
  pivot: THREE.Group;
  spin: THREE.Group;
  front: boolean;
}

type Point = [number, number];
const SLOPE: Slope = { forward: 0, left: 0 };

const DRIVER_SHIRTS = [0xd94f4f, 0x3a7bd5, 0x3fa66b, 0xe8c547, 0x8e5bd9, 0xf2f2f2, 0xe07b39];
const DRIVER_SKINS = [0xe0b48f, 0xc68c5f, 0x8d5a3b, 0xf1cfae];

function extrudeProfile(points: Point[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const depth = Math.max(0.01, width - bevel * 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

export class Vehicle {
  readonly group = new THREE.Group();
  readonly cockpitAnchor = new THREE.Object3D();
  readonly physics: VehiclePhysics;

  private readonly body = new THREE.Group();
  private readonly driver = new THREE.Group();
  private readonly wheels: WheelRig[] = [];
  private readonly flames: THREE.Group[] = [];
  private readonly steeringWheel = new THREE.Group();
  private readonly paints: THREE.MeshPhysicalMaterial[] = [];
  paintHex = 0;
  private readonly tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x550000,
    emissive: 0xff1a1a,
    emissiveIntensity: 0.7,
    roughness: 0.4,
  });
  private readonly lamp = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff2c8,
    emissiveIntensity: 1.5,
    roughness: 0.3,
  });

  private pitch = 0;
  private pitchVel = 0;
  private roll = 0;
  private rollVel = 0;
  private heave = 0;
  private heaveVel = 0;
  private wheelSpin = 0;
  private seenImpact = 0;
  private nightLevel = 0;
  private tailValue = -1;
  private groundTiltX = 0;
  private groundTiltZ = 0;

  constructor(
    readonly spec: VehicleSpec,
    x: number,
    z: number,
    yaw: number,
  ) {
    this.physics = new ArcadeVehiclePhysics(spec);
    this.physics.reset(x, z, yaw);
    this.group.add(this.body);
    this.paintHex = spec.color;
    if (spec.kind === "tank") buildTankModel(this.body);
    else if (spec.kind === "motorbike" || spec.kind === "bicycle") this.buildBike();
    else this.build();
    this.driver.visible = spec.role !== "player";
    this.updateVisual(1, 0);
  }

  step(dt: number, input: DriveInput, colliders: readonly BoxCollider[]): void {
    this.physics.step(dt, input, colliders);
  }

  setNight(level: number): void {
    if (Math.abs(level - this.nightLevel) < 0.01) return;
    this.nightLevel = level;
    this.lamp.emissiveIntensity = 1.5 + level * 6;
  }

  setDriverVisible(visible: boolean): void {
    if (this.driver.visible !== visible) this.driver.visible = visible;
  }

  updateVisual(alpha: number, dt: number): void {
    const s = this.physics.state;
    const x = s.prevX + (s.x - s.prevX) * alpha;
    const z = s.prevZ + (s.z - s.prevZ) * alpha;
    const yaw = s.prevYaw + wrapAngle(s.yaw - s.prevYaw) * alpha;
    const ground = terrainHeight(x, z);

    sampleSlope(x, z, yaw, SLOPE);

    const tiltX = -Math.atan(SLOPE.forward);
    const tiltZ = Math.atan(SLOPE.left);
    const blend = dt > 0 ? 1 - Math.exp(-14 * dt) : 1;

    this.groundTiltX += (tiltX - this.groundTiltX) * blend;
    this.groundTiltZ += (tiltZ - this.groundTiltZ) * blend;

    this.group.position.set(x, ground, z);
    this.group.rotation.order = "YXZ";
    this.group.rotation.set(this.groundTiltX, yaw, this.groundTiltZ);

    if (dt > 0) {
      const sdt = Math.min(dt, 0.033);
      const k = 140;
      const c = 15;
      const targetPitch = clamp(-s.accelLong * 0.0042, -0.07, 0.07);
      const lean = this.spec.kind === "motorbike" || this.spec.kind === "bicycle" ? 5 : 1;
      const targetRoll = clamp(s.accelLat * 0.0032 * lean, -0.09 * lean, 0.09 * lean);

      if (s.impactSerial !== this.seenImpact) {
        this.seenImpact = s.impactSerial;
        this.heaveVel += clamp(s.lastImpact * 0.012, 0, 0.5);
      }

      this.pitchVel += (k * (targetPitch - this.pitch) - c * this.pitchVel) * sdt;
      this.pitch += this.pitchVel * sdt;
      this.rollVel += (k * (targetRoll - this.roll) - c * this.rollVel) * sdt;
      this.roll += this.rollVel * sdt;
      this.heaveVel += (k * (0 - this.heave) - c * this.heaveVel) * sdt;
      this.heave += this.heaveVel * sdt;

      this.wheelSpin = (this.wheelSpin + (s.forwardSpeed / this.spec.body.wheelRadius) * dt) % (Math.PI * 2);
    }

    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;
    this.body.position.y = clamp(this.heave, -0.05, 0.08);

    for (const wheel of this.wheels) {
      wheel.spin.rotation.x = this.wheelSpin;
      if (wheel.front) wheel.pivot.rotation.y = s.steerAngle;
    }
    this.steeringWheel.rotation.z = -s.steerInput * 2.4;

    for (const flame of this.flames) {
      flame.visible = s.nitroActive;
      if (s.nitroActive) flame.scale.z = 0.7 + Math.random() * 0.6;
    }

    const tail = s.braking ? 3.5 : 0.7 + this.nightLevel * 1.8;
    if (tail !== this.tailValue) {
      this.tailValue = tail;
      this.tailMaterial.emissiveIntensity = tail;
    }
  }

  setPaint(hex: number): void {
    this.paintHex = hex;
    for (const m of this.paints) m.color.setHex(hex);
  }

  applyTuning(t: Tuning): void {
    (this.physics as ArcadeVehiclePhysics).applyTuning(t);
  }

  private buildBike(): void {
    const b = this.spec.body;
    const motor = this.spec.kind === "motorbike";
    const r = b.wheelRadius;
    const half = b.wheelbase / 2;
    const ww = motor ? 0.17 : 0.07;

    const paint = new THREE.MeshPhysicalMaterial({
      color: this.spec.color,
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    this.paints.push(paint);
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.3, roughness: 0.6 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.95, roughness: 0.2 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.92 });
    const shirt = new THREE.MeshStandardMaterial({
      color: DRIVER_SHIRTS[Math.floor(Math.random() * DRIVER_SHIRTS.length)],
      roughness: 0.85,
    });
    const skin = new THREE.MeshStandardMaterial({
      color: DRIVER_SKINS[Math.floor(Math.random() * DRIVER_SKINS.length)],
      roughness: 0.8,
    });
    const helmet = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3, metalness: 0.2 });
    const jeans = new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.9 });

    const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = this.body,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const tube = (
      a: THREE.Vector3,
      c: THREE.Vector3,
      radius: number,
      material: THREE.Material,
      parent: THREE.Object3D = this.body,
    ): void => {
      const dir = c.clone().sub(a);
      const length = dir.length();
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), material);
      mesh.position.copy(a).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = true;
      parent.add(mesh);
    };

    const forkLen = motor ? 0.82 : 0.7;
    const makeWheel = (z: number, front: boolean): void => {
      const pivot = new THREE.Group();
      pivot.position.set(0, r, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      if (motor) {
        spin.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, ww, 20).rotateZ(Math.PI / 2), tire));
        spin.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, ww * 1.05, 12).rotateZ(Math.PI / 2), chrome));
      } else {
        spin.add(new THREE.Mesh(new THREE.TorusGeometry(r - 0.02, 0.025, 6, 28).rotateY(Math.PI / 2), tire));
      }
      for (let i = 0; i < 3; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, r * 1.9, 0.012), chrome);
        spoke.rotation.x = (i * Math.PI) / 3;
        spin.add(spoke);
      }
      spin.traverse((o) => {
        o.castShadow = true;
      });
      if (front) {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.06, forkLen, 0.06), chrome);
        fork.position.set(0, forkLen * 0.4776, -forkLen * 0.1478);
        fork.rotation.x = -0.3;
        pivot.add(fork);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(motor ? 0.66 : 0.56, 0.04, 0.04), dark);
        bar.position.set(0, forkLen * 0.955, -forkLen * 0.2955);
        pivot.add(bar);
      }
      this.body.add(pivot);
      this.wheels.push({ pivot, spin, front });
    };
    makeWheel(half, true);
    makeWheel(-half, false);

    const seatY = motor ? r + 0.5 : 1.0;
    const seatZ = motor ? -0.32 : -0.26;
    if (motor) {
      add(new THREE.BoxGeometry(0.36, 0.3, 0.72), paint, 0, r + 0.5, 0.18);
      add(new THREE.BoxGeometry(0.3, 0.1, 0.62), dark, 0, seatY - 0.02, seatZ);
      add(new THREE.BoxGeometry(0.3, 0.3, 0.44), dark, 0, r + 0.08, 0.02);
      add(new THREE.BoxGeometry(0.34, 0.12, 0.5), paint, 0, r + 0.3, -0.72);
      const fairing = add(new THREE.BoxGeometry(0.42, 0.34, 0.3), paint, 0, r + 0.55, half - 0.12);
      fairing.rotation.x = 0.4;
      tube(v(0.2, 0.3, 0.1), v(0.22, 0.38, -half - 0.1), 0.05, chrome);
      for (const side of [-1, 1]) tube(v(side * 0.1, r, -half), v(side * 0.1, r + 0.08, -0.1), 0.03, dark);
      add(new THREE.BoxGeometry(0.22, 0.14, 0.08), this.lamp, 0, r + 0.62, half + 0.05);
      add(new THREE.BoxGeometry(0.22, 0.07, 0.05), this.tailMaterial, 0, r + 0.36, -half - 0.42);
    } else {
      const bb = v(0, 0.3, -0.05);
      const st = v(0, 0.98, -0.27);
      const ht = v(0, 0.98, 0.36);
      const hb = v(0, 0.75, 0.4);
      const rear = v(0, r, -half);
      tube(rear, bb, 0.018, paint);
      tube(rear, st, 0.016, paint);
      tube(bb, st, 0.02, paint);
      tube(bb, hb, 0.022, paint);
      tube(st, ht, 0.02, paint);
      tube(hb, ht, 0.024, paint);
      add(new THREE.BoxGeometry(0.1, 0.04, 0.24), dark, 0, 1.0, -0.3);
      tube(v(-0.1, 0.22, -0.05), v(0.1, 0.38, -0.05), 0.015, dark);
      add(new THREE.BoxGeometry(0.06, 0.05, 0.1), this.tailMaterial, 0, 0.9, -0.5);
    }

    const rider = this.driver;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.2), shirt);
    torso.position.set(0, seatY + 0.35, seatZ + 0.14);
    torso.rotation.x = motor ? 0.75 : 0.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skin);
    head.position.set(0, seatY + 0.78, seatZ + 0.36);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), helmet);
    cap.position.set(0, seatY + 0.8, seatZ + 0.35);
    rider.add(torso, head, cap);

    const barY = r + forkLen * 0.955;
    const barZ = half - forkLen * 0.2955;
    const footY = motor ? 0.28 : 0.24;
    for (const side of [-1, 1]) {
      tube(v(side * 0.2, seatY + 0.55, seatZ + 0.31), v(side * 0.27, barY, barZ), 0.045, shirt, rider);
      const hip = v(side * 0.12, seatY, seatZ);
      const foot = v(side * 0.2, footY, -0.05);
      const knee = v(side * 0.22, (seatY + footY) / 2 + 0.12, (seatZ - 0.05) / 2 + 0.2);
      tube(hip, knee, 0.07, jeans, rider);
      tube(knee, foot, 0.055, jeans, rider);
    }
    this.body.add(rider);

    this.cockpitAnchor.position.set(0, seatY + 0.8, seatZ + 0.4);
    this.body.add(this.cockpitAnchor);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const material = object.material as THREE.Material | THREE.Material[];
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material.dispose();
      }
    });
    this.tailMaterial.dispose();
    this.lamp.dispose();
  }

  private addMesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    parent.add(mesh);
    return mesh;
  }

  private build(): void {
    const b = this.spec.body;
    const L = b.length;
    const W = b.width;
    const gc = b.groundClearance;
    const belt = gc + b.beltHeight;
    const roof = belt + b.cabinHeight;
    const r = b.wheelRadius;
    const ww = b.wheelWidth;

    const paint = new THREE.MeshPhysicalMaterial({
      color: this.spec.color,
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const paintDouble = paint.clone();
    paintDouble.side = THREE.DoubleSide;
    this.paints.push(paint, paintDouble);
    const glass = new THREE.MeshStandardMaterial({
      color: 0x0b1620,
      metalness: 0.7,
      roughness: 0.06,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.2, roughness: 0.7 });
    const interior = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.9 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.95, roughness: 0.2 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.92 });

    const bodyWidth = W * 0.88;
    const cabinWidth = W * 0.8;

    const lowerPoints: Point[] = [
      [-L / 2, gc],
      [L / 2, gc],
      [L / 2, gc + b.beltHeight * b.noseK],
      [b.hoodEndX * L, belt],
      [b.deckStartX * L, belt],
      [-L / 2, gc + b.beltHeight * b.tailK],
    ];
    this.addMesh(this.body, extrudeProfile(lowerPoints, bodyWidth, 0.04), paint, 0, 0, 0);

    const cabinPoints: Point[] = [
      [b.cabinFrontX * L, belt],
      [b.roofFrontX * L, roof],
      [b.roofRearX * L, roof],
      [b.cabinRearX * L, belt],
    ];
    this.addMesh(this.body, extrudeProfile(cabinPoints, cabinWidth, 0), glass, 0, 0, 0, false);

    const roofLength = (b.roofFrontX - b.roofRearX) * L + 0.12;
    this.addMesh(
      this.body,
      new THREE.BoxGeometry(cabinWidth, 0.05, roofLength),
      paintDouble,
      0,
      roof,
      ((b.roofFrontX + b.roofRearX) / 2) * L,
    );

    const cabinLength = (b.cabinFrontX - b.cabinRearX) * L;
    this.addMesh(
      this.body,
      new THREE.BoxGeometry(W * 0.74, 0.03, cabinLength),
      interior,
      0,
      belt + 0.025,
      ((b.cabinFrontX + b.cabinRearX) / 2) * L,
      false,
    );
    const dashZ = b.cabinFrontX * L - 0.2;
    this.addMesh(this.body, new THREE.BoxGeometry(W * 0.76, 0.14, 0.38), interior, 0, belt + 0.1, dashZ, false);

    const driverX = -W * 0.2;
    this.steeringWheel.position.set(driverX, belt + 0.22, dashZ - 0.28);
    this.steeringWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 22), dark));
    this.steeringWheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.03), dark));
    const spokeDown = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.03), dark);
    spokeDown.position.y = -0.08;
    this.steeringWheel.add(spokeDown);
    this.body.add(this.steeringWheel);

    const eyeY = gc + b.beltHeight + b.cabinHeight * 0.62;
    const eyeZ = b.roofFrontX * L - 0.2;
    this.cockpitAnchor.position.set(driverX, eyeY, eyeZ);
    this.body.add(this.cockpitAnchor);

    // Driver figure, visible through the glass.
    const shirt = new THREE.MeshStandardMaterial({
      color: DRIVER_SHIRTS[Math.floor(Math.random() * DRIVER_SHIRTS.length)],
      roughness: 0.85,
    });
    const skin = new THREE.MeshStandardMaterial({
      color: DRIVER_SKINS[Math.floor(Math.random() * DRIVER_SKINS.length)],
      roughness: 0.8,
    });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.24), shirt);
    torso.position.set(driverX, eyeY - 0.27, eyeZ - 0.1);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), skin);
    head.position.set(driverX, eyeY - 0.02, eyeZ - 0.02);
    const armGeometry = new THREE.BoxGeometry(0.1, 0.1, 0.42);
    for (const side of [1, -1]) {
      const arm = new THREE.Mesh(armGeometry, shirt);
      arm.position.set(driverX + side * 0.19, eyeY - 0.32, eyeZ + 0.12);
      this.driver.add(arm);
    }
    this.driver.add(torso, head);
    this.body.add(this.driver);

    const headGeo = new THREE.BoxGeometry(0.28, 0.1, 0.06);
    const tailGeo = new THREE.BoxGeometry(0.36, 0.09, 0.05);
    const noseY = gc + b.beltHeight * b.noseK - 0.07;
    const tailY = gc + b.beltHeight * b.tailK - 0.08;
    for (const side of [1, -1]) {
      this.addMesh(this.body, headGeo, this.lamp, side * W * 0.3, noseY, L / 2 + 0.02, false);
      this.addMesh(this.body, tailGeo, this.tailMaterial, side * W * 0.3, tailY, -L / 2 - 0.02, false);
      this.addMesh(
        this.body,
        new THREE.BoxGeometry(0.12, 0.07, 0.1),
        paint,
        side * (cabinWidth / 2 + 0.06),
        belt + 0.12,
        b.cabinFrontX * L - 0.15,
      );
    }

    this.addMesh(this.body, new THREE.BoxGeometry(bodyWidth, 0.04, 0.28), dark, 0, gc + 0.02, L / 2 - 0.06);
    this.addMesh(this.body, new THREE.BoxGeometry(bodyWidth * 0.9, 0.05, 0.22), dark, 0, gc + 0.03, -L / 2 + 0.08);

    if (b.spoiler === "wing") {
      const baseY = gc + b.beltHeight * b.tailK;
      for (const side of [1, -1]) {
        this.addMesh(this.body, new THREE.BoxGeometry(0.05, 0.24, 0.12), dark, side * W * 0.28, baseY + 0.11, -L / 2 + 0.35);
      }
      this.addMesh(this.body, new THREE.BoxGeometry(W * 0.86, 0.04, 0.34), dark, 0, baseY + 0.24, -L / 2 + 0.3);
    } else if (b.spoiler === "lip") {
      const baseY = gc + b.beltHeight * b.tailK;
      this.addMesh(this.body, new THREE.BoxGeometry(bodyWidth * 0.9, 0.03, 0.22), paint, 0, baseY + 0.02, -L / 2 + 0.12);
    }

    const exhaustGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.16, 10).rotateX(Math.PI / 2);
    const flameLength = 1.1;
    const flameGeo = new THREE.ConeGeometry(0.09, flameLength, 10, 1, true).rotateX(-Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x66b8ff).multiplyScalar(2),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const side of [1, -1]) {
      this.addMesh(this.body, exhaustGeo, chrome, side * W * 0.22, gc + 0.1, -L / 2, false);
      const flame = new THREE.Group();
      flame.position.set(side * W * 0.22, gc + 0.1, -L / 2 - 0.08);
      const flameMesh = new THREE.Mesh(flameGeo, flameMat);
      flameMesh.position.z = -flameLength / 2;
      flame.add(flameMesh);
      flame.visible = false;
      this.body.add(flame);
      this.flames.push(flame);
    }

    const tireGeo = new THREE.CylinderGeometry(r, r, ww, 22).rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(r * 0.64, r * 0.64, ww * 1.02, 14).rotateZ(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(ww * 0.12, r * 1.15, r * 0.11);
    const flareGeo = new THREE.BoxGeometry(1, 0.14, 2 * r + 0.3);

    for (const sideSign of [1, -1]) {
      for (const front of [true, false]) {
        const wx = sideSign * (W / 2 - ww / 2);
        const wz = (front ? 1 : -1) * (b.wheelbase / 2);

        const pivot = new THREE.Group();
        pivot.position.set(wx, r, wz);
        const spin = new THREE.Group();
        pivot.add(spin);

        spin.add(new THREE.Mesh(tireGeo, tire));
        spin.add(new THREE.Mesh(rimGeo, chrome));
        for (let i = 0; i < 5; i++) {
          const spokeMesh = new THREE.Mesh(spokeGeo, dark);
          spokeMesh.position.x = sideSign * ww * 0.52;
          spokeMesh.rotation.x = (i * Math.PI * 2) / 5;
          spin.add(spokeMesh);
        }
        spin.traverse((child) => {
          child.castShadow = true;
        });

        this.group.add(pivot);
        this.wheels.push({ pivot, spin, front });

        const outerX = W / 2 + 0.01;
        const innerX = bodyWidth / 2 - 0.05;
        const flare = this.addMesh(
          this.group,
          flareGeo,
          paint,
          sideSign * ((outerX + innerX) / 2),
          2 * r + 0.05,
          wz,
        );
        flare.scale.x = outerX - innerX;
      }
    }
  }
}