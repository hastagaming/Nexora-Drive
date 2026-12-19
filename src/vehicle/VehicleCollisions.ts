import type { Vehicle } from "./Vehicle";

const RESTITUTION = 0.35;

/**
 * Resolves a collision between two vehicles using three circles per vehicle.
 * Returns the strongest closing speed along the contact normal (0 when nothing touched).
 */
export function resolveVehicleCollision(a: Vehicle, b: Vehicle): number {
  const sa = a.physics.state;
  const sb = b.physics.state;
  const ba = a.spec.body;
  const bb = b.spec.body;

  const cx = sa.x - sb.x;
  const cz = sa.z - sb.z;
  const reach = (ba.length + bb.length) * 0.5 + 0.5;
  if (cx * cx + cz * cz > reach * reach) return 0;

  const radiusSum = ba.width * 0.5 + bb.width * 0.5;
  const afx = Math.sin(sa.yaw);
  const afz = Math.cos(sa.yaw);
  const bfx = Math.sin(sb.yaw);
  const bfz = Math.cos(sb.yaw);
  const invA = 1 / a.spec.mass;
  const invB = 1 / b.spec.mass;
  const invSum = invA + invB;

  let impact = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const ax = sa.x + afx * i * ba.length * 0.3;
      const az = sa.z + afz * i * ba.length * 0.3;
      const bx = sb.x + bfx * j * bb.length * 0.3;
      const bz = sb.z + bfz * j * bb.length * 0.3;
      let nx = ax - bx;
      let nz = az - bz;
      const d2 = nx * nx + nz * nz;
      if (d2 >= radiusSum * radiusSum) continue;

      let d = Math.sqrt(d2);
      if (d < 1e-4) {
        nx = 1;
        nz = 0;
        d = 0;
      } else {
        nx /= d;
        nz /= d;
      }
      const penetration = radiusSum - d;
      sa.x += (nx * penetration * invA) / invSum;
      sa.z += (nz * penetration * invA) / invSum;
      sb.x -= (nx * penetration * invB) / invSum;
      sb.z -= (nz * penetration * invB) / invSum;

      const closing = (sa.velX - sb.velX) * nx + (sa.velZ - sb.velZ) * nz;
      if (closing < 0) {
        const j2 = (-(1 + RESTITUTION) * closing) / invSum;
        sa.velX += nx * j2 * invA;
        sa.velZ += nz * j2 * invA;
        sb.velX -= nx * j2 * invB;
        sb.velZ -= nz * j2 * invB;
        if (-closing > impact) impact = -closing;
      }
    }
  }

  if (impact > 1.5) {
    sa.impactSerial += 1;
    sa.lastImpact = impact;
    sb.impactSerial += 1;
    sb.lastImpact = impact;
  }
  return impact;
}