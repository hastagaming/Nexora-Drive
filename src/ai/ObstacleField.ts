const idMap = new WeakMap<object, number>();
let nextId = 10;

/** Stable numeric id for any object (vehicle, pedestrian, player). */
export function entityId(entity: object): number {
  let id = idMap.get(entity);
  if (id === undefined) {
    id = nextId++;
    idMap.set(entity, id);
  }
  return id;
}

/** Flat list of dynamic circles (vehicles, pedestrians) rebuilt every frame for AI queries. */
export class ObstacleField {
  private readonly capacity = 512;
  private readonly xs = new Float32Array(512);
  private readonly zs = new Float32Array(512);
  private readonly rs = new Float32Array(512);
  private readonly ids = new Int32Array(512);
  private count = 0;

  clear(): void {
    this.count = 0;
  }

  add(x: number, z: number, radius: number, id: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.xs[i] = x;
    this.zs[i] = z;
    this.rs[i] = radius;
    this.ids[i] = id;
  }

  /** Gap to the nearest obstacle inside a corridor ahead (Infinity when clear). */
  distanceAhead(
    x: number,
    z: number,
    fx: number,
    fz: number,
    range: number,
    halfWidth: number,
    ignoreA: number,
    ignoreB = -1,
  ): number {
    let best = Infinity;
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i];
      if (id === ignoreA || id === ignoreB) continue;
      const dx = this.xs[i] - x;
      const dz = this.zs[i] - z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > range + this.rs[i]) continue;
      const lateral = Math.abs(dx * fz - dz * fx);
      if (lateral > halfWidth + this.rs[i]) continue;
      const gap = along - this.rs[i];
      if (gap < best) best = gap;
    }
    return best;
  }
}