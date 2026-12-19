import type { DriveInput, VehicleState } from "../vehicle/VehiclePhysics";
import type { ObstacleField } from "./ObstacleField";
import type { TrafficSignals } from "../world/TrafficSignals";
import { LANE_OFFSET, NODE_COUNT, NODE_SPACING, nodeCoord, nodeInBounds } from "../world/RoadNetwork";
import { clamp, wrapAngle } from "../utils/MathUtils";

export interface DriverContext {
  field: ObstacleField;
  signals: TrafficSignals;
}

export interface LanePlacement {
  x: number;
  z: number;
  yaw: number;
  ix: number;
  iz: number;
  dirX: number;
  dirZ: number;
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Random spot on a lane (left-hand traffic) heading toward the next intersection. */
export function randomLanePlacement(rng: () => number): LanePlacement {
  const dir = DIRS[Math.floor(rng() * DIRS.length)];
  const dx = dir[0];
  const dz = dir[1];
  const line = Math.floor(rng() * NODE_COUNT);
  const segment = Math.floor(rng() * (NODE_COUNT - 1));
  const sign = dx + dz;
  const prevIndex = sign > 0 ? segment : segment + 1;
  const targetIndex = sign > 0 ? segment + 1 : segment;
  const along = (0.12 + rng() * 0.7) * NODE_SPACING;
  const lineCoord = nodeCoord(line);
  const prevCoord = nodeCoord(prevIndex);
  const leftX = dz;
  const leftZ = -dx;

  let x: number;
  let z: number;
  let ix: number;
  let iz: number;
  if (dz !== 0) {
    x = lineCoord + leftX * LANE_OFFSET;
    z = prevCoord + dz * along;
    ix = line;
    iz = targetIndex;
  } else {
    x = prevCoord + dx * along;
    z = lineCoord + leftZ * LANE_OFFSET;
    ix = targetIndex;
    iz = line;
  }
  return { x, z, yaw: Math.atan2(dx, dz), ix, iz, dirX: dx, dirZ: dz };
}

interface TurnOption {
  ox: number;
  oz: number;
  weight: number;
  kind: "s" | "l" | "r";
}

/** Follows lanes between intersections, turns randomly, obeys signals and avoids obstacles. */
export class LaneDriver {
  stuckTime = 0;
  readonly cruise: number;

  private ix = 0;
  private iz = 0;
  private dirX = 0;
  private dirZ = 1;
  private outX = 0;
  private outZ = 1;
  private turning = false;
  private wpCount = 0;
  private wpIndex = 0;
  private readonly wpx = [0, 0];
  private readonly wpz = [0, 0];
  private readonly wpKind = [0, 1];
  private readonly wpReach = [10, 9];

  constructor(private readonly rng: () => number) {
    this.cruise = 11 + rng() * 4;
  }

  init(placement: LanePlacement): void {
    this.ix = placement.ix;
    this.iz = placement.iz;
    this.dirX = placement.dirX;
    this.dirZ = placement.dirZ;
    this.stuckTime = 0;
    this.plan();
  }

  compute(out: DriveInput, st: VehicleState, ctx: DriverContext, selfId: number, dt: number): void {
    const speed = st.forwardSpeed;

    if (this.wpIndex < this.wpCount) {
      const dist = Math.hypot(this.wpx[this.wpIndex] - st.x, this.wpz[this.wpIndex] - st.z);
      if (dist < this.wpReach[this.wpIndex]) {
        this.wpIndex++;
        if (this.wpIndex >= this.wpCount) this.moveNode();
      }
    }

    const i = this.wpIndex;
    let tx = this.wpx[i];
    let tz = this.wpz[i];
    if (this.wpKind[i] === 0) {
      const along = (st.x - tx) * this.dirX + (st.z - tz) * this.dirZ;
      const look = 8 + Math.max(0, speed) * 0.8;
      const s = Math.min(0, along + look);
      tx += this.dirX * s;
      tz += this.dirZ * s;
    }

    const desired = Math.atan2(tx - st.x, tz - st.z);
    const err = wrapAngle(desired - st.yaw);
    out.steer = clamp(err * 1.8, -1, 1);

    const nodeX = nodeCoord(this.ix);
    const nodeZ = nodeCoord(this.iz);
    const dAlong = (nodeX - st.x) * this.dirX + (nodeZ - st.z) * this.dirZ;

    let vLimit = this.cruise;
    if (this.turning && (this.wpIndex === 1 || dAlong < 45)) vLimit = Math.min(vLimit, 6.5);
    if (Math.abs(err) > 0.9) vLimit = Math.min(vLimit, 5);

    if (this.wpIndex === 0 && dAlong > 20.5) {
      const axis = this.dirX !== 0 ? "x" : "z";
      const state = ctx.signals.getState(axis);
      if (state === "red" || (state === "yellow" && dAlong > 30)) {
        vLimit = Math.min(vLimit, Math.sqrt(Math.max(0, 2 * 3.2 * (dAlong - 21))));
      }
    }

    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    const range = 10 + Math.max(0, speed) * 1.8;
    const ahead = ctx.field.distanceAhead(st.x, st.z, fx, fz, range, 1.5, selfId);
    if (ahead < range) {
      vLimit = Math.min(vLimit, ahead < 4.5 ? 0 : Math.sqrt(2 * 5 * (ahead - 4.5)));
    }

    const vErr = vLimit - speed;
    out.throttle = vErr > 0 ? clamp(vErr * 0.5, 0, 1) : 0;
    out.brake = vErr < -0.4 && speed > 0.6 ? clamp(-vErr * 0.4, 0.2, 1) : 0;
    out.handbrake = vLimit < 0.3 && Math.abs(speed) < 1.5;
    out.nitro = false;

    if (vLimit > 2 && Math.abs(speed) < 0.4) this.stuckTime += dt;
    else this.stuckTime = 0;
  }

  private moveNode(): void {
    this.ix += this.outX;
    this.iz += this.outZ;
    this.dirX = this.outX;
    this.dirZ = this.outZ;
    this.plan();
  }

  private plan(): void {
    const tx = nodeCoord(this.ix);
    const tz = nodeCoord(this.iz);
    const d1x = this.dirX;
    const d1z = this.dirZ;
    const l1x = d1z;
    const l1z = -d1x;

    const all: TurnOption[] = [
      { ox: d1x, oz: d1z, weight: 0.6, kind: "s" },
      { ox: l1x, oz: l1z, weight: 0.2, kind: "l" },
      { ox: -l1x, oz: -l1z, weight: 0.2, kind: "r" },
    ];
    const valid = all.filter((o) => nodeInBounds(this.ix + o.ox) && nodeInBounds(this.iz + o.oz));

    let chosen: TurnOption;
    if (valid.length === 0) {
      chosen = { ox: -d1x, oz: -d1z, weight: 1, kind: "s" };
      this.outX = chosen.ox;
      this.outZ = chosen.oz;
      this.turning = true;
      this.wpCount = 2;
      this.wpIndex = 0;
      this.wpx[0] = tx + l1x * LANE_OFFSET;
      this.wpz[0] = tz + l1z * LANE_OFFSET;
      this.wpKind[0] = 0;
      this.wpReach[0] = 8;
      this.wpx[1] = tx - l1x * LANE_OFFSET - d1x * 14;
      this.wpz[1] = tz - l1z * LANE_OFFSET - d1z * 14;
      this.wpKind[1] = 1;
      this.wpReach[1] = 9;
      return;
    }

    let total = 0;
    for (const o of valid) total += o.weight;
    let roll = this.rng() * total;
    chosen = valid[valid.length - 1];
    for (const o of valid) {
      roll -= o.weight;
      if (roll <= 0) {
        chosen = o;
        break;
      }
    }

    this.outX = chosen.ox;
    this.outZ = chosen.oz;
    this.wpIndex = 0;

    if (chosen.kind === "s") {
      this.turning = false;
      this.wpCount = 1;
      this.wpx[0] = tx + l1x * LANE_OFFSET;
      this.wpz[0] = tz + l1z * LANE_OFFSET;
      this.wpKind[0] = 0;
      this.wpReach[0] = 10;
      return;
    }

    const turnSign = chosen.kind === "l" ? -1 : 1;
    this.turning = true;
    this.wpCount = 2;
    this.wpx[0] = tx + l1x * LANE_OFFSET + d1x * 6 * turnSign;
    this.wpz[0] = tz + l1z * LANE_OFFSET + d1z * 6 * turnSign;
    this.wpKind[0] = 0;
    this.wpReach[0] = 4.5;

    const leftOutX = chosen.oz;
    const leftOutZ = -chosen.ox;
    this.wpx[1] = tx + leftOutX * LANE_OFFSET + chosen.ox * 14;
    this.wpz[1] = tz + leftOutZ * LANE_OFFSET + chosen.oz * 14;
    this.wpKind[1] = 1;
    this.wpReach[1] = 9;
  }
}