import * as THREE from "three";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { NODE_COUNT, SIDEWALK_OFFSET, greenTimeLeft, nodeCoord, signalStateAt } from "./RoadNetwork";
import type { Axis, SignalState } from "./RoadNetwork";

const COLORS: Readonly<Record<SignalState, THREE.Color>> = {
  green: new THREE.Color(0x2cff7a),
  yellow: new THREE.Color(0xffc933),
  red: new THREE.Color(0xff3347),
};

export class TrafficSignals {
  time = 5;

  private lastX: SignalState | null = null;
  private lastZ: SignalState | null = null;
  private readonly heads: THREE.InstancedMesh;
  private readonly headAxes: Axis[] = [];

  constructor(scene: THREE.Scene, colliders: BoxCollider[]) {
    const count = NODE_COUNT * NODE_COUNT * 4;

    const poleGeometry = new THREE.BoxGeometry(0.25, 6, 0.25);
    poleGeometry.translate(0, 3, 0);
    const poles = new THREE.InstancedMesh(
      poleGeometry,
      new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7 }),
      count,
    );
    poles.castShadow = true;

    this.heads = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 1.3, 0.55),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      count,
    );

    const dummy = new THREE.Object3D();
    let index = 0;
    for (let ix = 0; ix < NODE_COUNT; ix++) {
      for (let iz = 0; iz < NODE_COUNT; iz++) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const x = nodeCoord(ix) + sx * SIDEWALK_OFFSET;
            const z = nodeCoord(iz) + sz * SIDEWALK_OFFSET;

            dummy.position.set(x, 0, z);
            dummy.updateMatrix();
            poles.setMatrixAt(index, dummy.matrix);

            dummy.position.set(x, 6.3, z);
            dummy.updateMatrix();
            this.heads.setMatrixAt(index, dummy.matrix);

            this.headAxes.push(sx * sz > 0 ? "z" : "x");
            this.heads.setColorAt(index, COLORS.red);
            colliders.push({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.2, maxZ: z + 0.2 });
            index++;
          }
        }
      }
    }
    poles.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    scene.add(poles, this.heads);
    this.refreshColors();
  }

  update(dt: number): void {
    this.time += dt;
    const stateX = signalStateAt("x", this.time);
    const stateZ = signalStateAt("z", this.time);
    if (stateX !== this.lastX || stateZ !== this.lastZ) {
      this.refreshColors();
    }
  }

  getState(axis: Axis): SignalState {
    return signalStateAt(axis, this.time);
  }

  timeLeft(axis: Axis): number {
    return greenTimeLeft(axis, this.time);
  }

  private refreshColors(): void {
    const stateX = signalStateAt("x", this.time);
    const stateZ = signalStateAt("z", this.time);
    for (let i = 0; i < this.headAxes.length; i++) {
      const state = this.headAxes[i] === "x" ? stateX : stateZ;
      this.heads.setColorAt(i, COLORS[state]);
    }
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
    this.lastX = stateX;
    this.lastZ = stateZ;
  }
}