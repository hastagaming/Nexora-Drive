import type { VehicleSpec } from "./VehicleDatabase";
import { sampleSlope } from "../world/Terrain";
import type { Slope } from "../world/Terrain";
import { clamp, wrapAngle } from "../utils/MathUtils";

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DriveInput {
  throttle: number;
  brake: number;
  /** Positive = steer left. */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}

export interface Tuning {
  power: number;
  top: number;
  grip: number;
  brake: number;
  nitro: number;
}

export interface VehicleState {
  x: number;
  z: number;
  /** Heading in radians. Forward = (sin yaw, cos yaw); left = (cos yaw, -sin yaw). */
  yaw: number;
  prevX: number;
  prevZ: number;
  prevYaw: number;
  velX: number;
  velZ: number;
  yawRate: number;
  forwardSpeed: number;
  lateralSpeed: number;
  speed: number;
  slipAngle: number;
  steerInput: number;
  steerAngle: number;
  accelLong: number;
  accelLat: number;
  throttle: number;
  braking: boolean;
  drifting: boolean;
  /** -1 = reverse, 0 = neutral, 1..6 */
  gear: number;
  rpm01: number;
  nitro: number;
  nitroActive: boolean;
  nitroLocked: boolean;
  impactSerial: number;
  lastImpact: number;
}

/** Abstraction layer: swap the implementation (e.g. Rapier) without touching the rest of the game. */
export interface VehiclePhysics {
  readonly state: VehicleState;
  reset(x: number, z: number, yaw: number): void;
  step(dt: number, input: DriveInput, colliders: readonly BoxCollider[]): void;
}

const GEAR_LIMITS = [0.13, 0.27, 0.42, 0.58, 0.78, 1.0] as const;
const NITRO_DRAIN = 28;
const NITRO_RECHARGE = 9;
const NITRO_RECHARGE_DELAY = 1.4;
const NITRO_UNLOCK_FRACTION = 0.25;
const COLLISION_RESTITUTION = 0.28;
const HILL_GRAVITY = 9.8;
const SLOPE: Slope = { forward: 0, left: 0 };


/** Gentle slopes are ignored, so parked cars do not creep downhill. */
function slopePull(value: number): number {
  const dead = 0.08;

  if (value > dead) return value - dead;
  if (value < -dead) return value + dead;

  return 0;
}

function createState(spec: VehicleSpec): VehicleState {
  return {
    x: 0,
    z: 0,
    yaw: 0,
    prevX: 0,
    prevZ: 0,
    prevYaw: 0,
    velX: 0,
    velZ: 0,
    yawRate: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    speed: 0,
    slipAngle: 0,
    steerInput: 0,
    steerAngle: 0,
    accelLong: 0,
    accelLat: 0,
    throttle: 0,
    braking: false,
    drifting: false,
    gear: 0,
    rpm01: 0.18,
    nitro: spec.nitroCapacity,
    nitroActive: false,
    nitroLocked: false,
    impactSerial: 0,
    lastImpact: 0,
  };
}

function decelerate(value: number, amount: number): number {
  if (Math.abs(value) <= amount) return 0;
  return value - Math.sign(value) * amount;
}

/**
 * Arcade rigid-body vehicle model working in world space.
 * Velocity is kept as a world vector; heading rotates independently, so lateral slip (drift)
 * emerges naturally from the lateral-grip term instead of being faked.
 */
export class ArcadeVehiclePhysics implements VehiclePhysics {
  readonly state: VehicleState;

  private gripCurrent: number;
  private nitroIdle = 0;
  private lastForwardSpeed = 0;
  private readonly circleOffsets: readonly number[];

  private readonly base: VehicleSpec;

  constructor(private readonly spec: VehicleSpec) {
    this.base = spec;
    this.spec = { ...spec };
    this.state = createState(spec);
    this.gripCurrent = spec.grip;
    const reach = spec.body.length * 0.3;
    this.circleOffsets = [reach, 0, -reach];
  }

  /** Garage upgrades are applied to a private copy of the spec, so other vehicles of the same model stay stock. */
  applyTuning(t: Tuning): void {
    const b = this.base;
    const s = this.spec;
    s.acceleration = b.acceleration * t.power;
    s.maxSpeed = b.maxSpeed * t.top;
    s.grip = b.grip * t.grip;
    s.brakeDecel = b.brakeDecel * t.brake;
    s.nitroPower = b.nitroPower * t.nitro;
  }

  reset(x: number, z: number, yaw: number): void {
    const s = this.state;
    s.x = x;
    s.z = z;
    s.yaw = yaw;
    s.prevX = x;
    s.prevZ = z;
    s.prevYaw = yaw;
    s.velX = 0;
    s.velZ = 0;
    s.yawRate = 0;
    s.forwardSpeed = 0;
    s.lateralSpeed = 0;
    s.speed = 0;
    s.slipAngle = 0;
    s.steerInput = 0;
    s.steerAngle = 0;
    s.accelLong = 0;
    s.accelLat = 0;
    s.braking = false;
    s.drifting = false;
    s.nitroActive = false;
    this.lastForwardSpeed = 0;
    this.gripCurrent = this.spec.grip;
  }

  step(dt: number, input: DriveInput, colliders: readonly BoxCollider[]): void {
    const s = this.state;
    const sp = this.spec;

    s.prevX = s.x;
    s.prevZ = s.z;
    s.prevYaw = s.yaw;

    // ---- Nitro ----
    const wantsNitro = input.nitro && !s.nitroLocked && s.nitro > 0 && s.forwardSpeed > -1;
    if (wantsNitro) {
      s.nitro = Math.max(0, s.nitro - NITRO_DRAIN * dt);
      this.nitroIdle = 0;
      if (s.nitro <= 0) s.nitroLocked = true;
    } else {
      this.nitroIdle += dt;
      if (this.nitroIdle >= NITRO_RECHARGE_DELAY) {
        s.nitro = Math.min(sp.nitroCapacity, s.nitro + NITRO_RECHARGE * dt);
      }
      if (s.nitroLocked && s.nitro >= sp.nitroCapacity * NITRO_UNLOCK_FRACTION) {
        s.nitroLocked = false;
      }
    }
    s.nitroActive = wantsNitro && s.nitro > 0;

    const throttle = s.nitroActive ? 1 : clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const handbrake = input.handbrake;
    s.throttle = throttle;

    // ---- Steering ----
    const targetSteer = clamp(input.steer, -1, 1);
    const steerRate = targetSteer === 0 ? 9 : 6;
    s.steerInput += clamp(targetSteer - s.steerInput, -steerRate * dt, steerRate * dt);

    let fx = Math.sin(s.yaw);
    let fz = Math.cos(s.yaw);
    let lx = Math.cos(s.yaw);
    let lz = -Math.sin(s.yaw);
    let vF = s.velX * fx + s.velZ * fz;
    let vL = s.velX * lx + s.velZ * lz;

    const ratioSteer = Math.abs(vF) / sp.steerFalloffSpeed;
    const steerFactor = 1 / (1 + ratioSteer * ratioSteer);
    s.steerAngle = s.steerInput * sp.maxSteerAngle * steerFactor;

    let targetYawRate = (vF / sp.body.wheelbase) * Math.tan(s.steerAngle);
    if (handbrake && Math.abs(vF) > 6) targetYawRate *= 1.4;
    targetYawRate = clamp(targetYawRate, -3.4, 3.4);
    const responsiveness = clamp(10 * Math.sqrt(1250 / sp.mass), 6, 14);
    s.yawRate += (targetYawRate - s.yawRate) * (1 - Math.exp(-responsiveness * dt));
    s.yaw = wrapAngle(s.yaw + s.yawRate * dt);

    fx = Math.sin(s.yaw);
    fz = Math.cos(s.yaw);
    lx = Math.cos(s.yaw);
    lz = -Math.sin(s.yaw);
    vF = s.velX * fx + s.velZ * fz;
    vL = s.velX * lx + s.velZ * lz;

    // ---- Longitudinal forces ----
    const vmax = sp.maxSpeed * (s.nitroActive ? 1.2 : 1);
    let accel = 0;
    if (throttle > 0) {
      if (vF >= 0) {
        const ratio = Math.min(vF / vmax, 1.2);
        accel += sp.acceleration * (s.nitroActive ? sp.nitroPower : 1) * throttle * Math.max(0, 1 - ratio * ratio);
      } else {
        accel += sp.brakeDecel * throttle;
      }
    }
    if (brake > 0) {
      if (vF > 0.5) {
        accel -= sp.brakeDecel * brake;
      } else {
        const reverseRatio = clamp(-vF / sp.maxReverseSpeed, 0, 1);
        accel -= sp.acceleration * 0.5 * brake * (1 - reverseRatio * reverseRatio);
      }
    }
    vF += accel * dt;

    // ---- Hills: gravity pulls the car down the slope ----
    sampleSlope(s.x, s.z, s.yaw, SLOPE);

    vF -= HILL_GRAVITY * slopePull(SLOPE.forward) * dt;
    vL -= HILL_GRAVITY * slopePull(SLOPE.left) * dt * 0.5;

    if (throttle < 0.01) {
      vF = decelerate(vF, (1.2 + 0.0008 * vF * vF) * dt);
    } else {
      vF = decelerate(vF, 0.3 * dt);
    }
    if (handbrake && Math.abs(vF) > 0.3) {
      vF = decelerate(vF, 9 * dt);
    }

    // ---- Lateral grip, weight transfer approximation and drift ----
    let grip = sp.grip * (1 - Math.min(Math.abs(s.accelLong) / 60, 0.2));
    if (Math.abs(vF) > 12 && throttle > 0.6 && Math.abs(s.steerInput) > 0.6) grip *= 0.82;
    if (handbrake && Math.abs(vF) > 6) grip *= 0.16;
    this.gripCurrent += (grip - this.gripCurrent) * (1 - Math.exp(-14 * dt));
    vL *= Math.exp(-this.gripCurrent * dt);

    // ---- Integrate ----
    s.velX = fx * vF + lx * vL;
    s.velZ = fz * vF + lz * vL;
    s.x += s.velX * dt;
    s.z += s.velZ * dt;

    this.resolveCollisions(colliders);

    // ---- Derived outputs ----
    vF = s.velX * fx + s.velZ * fz;
    vL = s.velX * lx + s.velZ * lz;
    s.forwardSpeed = vF;
    s.lateralSpeed = vL;
    s.speed = Math.hypot(s.velX, s.velZ);
    s.slipAngle = Math.atan2(Math.abs(vL), Math.max(Math.abs(vF), 0.001));
    s.drifting = s.speed > 8 && s.slipAngle > 0.26;
    s.braking = (brake > 0.1 && vF > 0.5) || (handbrake && s.speed > 1);

    const rawLong = clamp((vF - this.lastForwardSpeed) / dt, -45, 45);
    this.lastForwardSpeed = vF;
    const smoothing = 1 - Math.exp(-9 * dt);
    s.accelLong += (rawLong - s.accelLong) * smoothing;
    s.accelLat += (s.yawRate * vF - s.accelLat) * smoothing;

    this.updateGearbox(dt, throttle);
  }

  private updateGearbox(dt: number, throttle: number): void {
    const s = this.state;
    const vmax = this.spec.maxSpeed;
    let gear: number;
    let rpmTarget: number;

    if (s.forwardSpeed < -0.5) {
      gear = -1;
      rpmTarget = 0.25 + Math.min(1, -s.forwardSpeed / this.spec.maxReverseSpeed) * 0.5;
    } else {
      const v = Math.max(0, s.forwardSpeed);
      let lower = 0;
      let upper = vmax;
      gear = 6;
      for (let i = 0; i < GEAR_LIMITS.length; i++) {
        const limit = GEAR_LIMITS[i] * vmax;
        if (v <= limit || i === GEAR_LIMITS.length - 1) {
          gear = i + 1;
          upper = limit;
          break;
        }
        lower = limit;
      }
      const fraction = clamp((v - lower) / Math.max(upper - lower, 0.001), 0, 1);
      const base = gear === 1 ? 0.2 : 0.45;
      rpmTarget = base + (1 - base) * fraction;
      if (v < 3) rpmTarget = Math.max(rpmTarget, 0.18 + throttle * 0.45);
      if (v < 0.4 && throttle < 0.05) gear = 0;
    }

    s.gear = gear;
    s.rpm01 += (clamp(rpmTarget, 0, 1) - s.rpm01) * (1 - Math.exp(-14 * dt));
  }

  /** Three circles along the vehicle axis against axis-aligned boxes. */
  private resolveCollisions(colliders: readonly BoxCollider[]): void {
    const s = this.state;
    const radius = this.spec.body.width * 0.5;
    const reach = this.spec.body.length * 0.5 + 1;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const lx = Math.cos(s.yaw);
    const lz = -Math.sin(s.yaw);

    for (const c of colliders) {
      if (s.x < c.minX - reach || s.x > c.maxX + reach || s.z < c.minZ - reach || s.z > c.maxZ + reach) {
        continue;
      }
      for (let i = 0; i < this.circleOffsets.length; i++) {
        const offset = this.circleOffsets[i];
        const cx = s.x + fx * offset;
        const cz = s.z + fz * offset;
        const px = clamp(cx, c.minX, c.maxX);
        const pz = clamp(cz, c.minZ, c.maxZ);
        let nx = cx - px;
        let nz = cz - pz;
        const d2 = nx * nx + nz * nz;
        if (d2 >= radius * radius) continue;

        let penetration: number;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx /= d;
          nz /= d;
          penetration = radius - d;
        } else {
          const toMinX = cx - c.minX;
          const toMaxX = c.maxX - cx;
          const toMinZ = cz - c.minZ;
          const toMaxZ = c.maxZ - cz;
          const nearest = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
          if (nearest === toMinX) {
            nx = -1;
            nz = 0;
          } else if (nearest === toMaxX) {
            nx = 1;
            nz = 0;
          } else if (nearest === toMinZ) {
            nx = 0;
            nz = -1;
          } else {
            nx = 0;
            nz = 1;
          }
          penetration = nearest + radius;
        }

        s.x += nx * penetration;
        s.z += nz * penetration;

        const vn = s.velX * nx + s.velZ * nz;
        if (vn < 0) {
          const impulse = -(1 + COLLISION_RESTITUTION) * vn;
          s.velX += nx * impulse;
          s.velZ += nz * impulse;
          s.velX *= 0.994;
          s.velZ *= 0.994;
          const normalLeft = nx * lx + nz * lz;
          s.yawRate = clamp(s.yawRate + offset * normalLeft * -vn * 0.05, -4, 4);
          if (-vn > 1.5) {
            s.impactSerial += 1;
            s.lastImpact = -vn;
          }
        }
      }
    }
  }
}