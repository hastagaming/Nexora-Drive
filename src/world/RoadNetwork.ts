export const NODE_COUNT = 5;
export const NODE_SPACING = 200;
export const NODE_ORIGIN = -400;
export const ROAD_HALF_WIDTH = 12;
export const LANE_OFFSET = 6;
export const SIDEWALK_OFFSET = 14.2;
export const SIGNAL_CYCLE = 54;

export type Axis = "x" | "z";
export type SignalState = "green" | "yellow" | "red";

export function nodeCoord(index: number): number {
  return NODE_ORIGIN + index * NODE_SPACING;
}

export function nodeInBounds(index: number): boolean {
  return index >= 0 && index < NODE_COUNT;
}

export function nodeIndexNear(coord: number): number {
  const index = Math.round((coord - NODE_ORIGIN) / NODE_SPACING);
  return Math.max(0, Math.min(NODE_COUNT - 1, index));
}

/**
 * Synchronised signal cycle shared by every intersection.
 * X axis: green 0-22s, yellow 22-25s. Z axis: green 27-49s, yellow 49-52s. Everything else is red.
 */
export function signalStateAt(axis: Axis, time: number): SignalState {
  const t = ((time % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  const local = t - (axis === "x" ? 0 : 27);
  if (local < 0) return "red";
  if (local < 22) return "green";
  if (local < 25) return "yellow";
  return "red";
}

export function greenTimeLeft(axis: Axis, time: number): number {
  const t = ((time % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  const local = t - (axis === "x" ? 0 : 27);
  if (local >= 0 && local < 22) return 22 - local;
  return 0;
}