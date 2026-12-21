export const DEFAULT_SEED = 20261216;

const SEED_KEY = "nexora-seed";
const BOOT_KEY = "nexora-boot";

export type BootIntent = "menu" | "lobby" | "load";

export function readSeed(): number {
  try {
    const value = Number(window.localStorage.getItem(SEED_KEY));
    if (Number.isFinite(value) && value > 0) return Math.floor(value);
  } catch {
    // storage unavailable
  }
  return DEFAULT_SEED;
}

export function writeSeed(seed: number): void {
  try {
    window.localStorage.setItem(SEED_KEY, String(Math.floor(seed)));
  } catch {
    // storage unavailable
  }
}

export function setBootIntent(intent: BootIntent): void {
  try {
    window.sessionStorage.setItem(BOOT_KEY, intent);
  } catch {
    // storage unavailable
  }
}

export function takeBootIntent(): BootIntent {
  try {
    const value = window.sessionStorage.getItem(BOOT_KEY);
    window.sessionStorage.removeItem(BOOT_KEY);
    if (value === "lobby" || value === "load") return value;
  } catch {
    // storage unavailable
  }
  return "menu";
}

const JOIN_KEY = "nexora-join";

export interface PendingJoin {
  code: string;
  name: string;
}

export function setPendingJoin(join: PendingJoin): void {
  try {
    window.sessionStorage.setItem(JOIN_KEY, JSON.stringify(join));
  } catch {
    // storage unavailable
  }
}

export function takePendingJoin(): PendingJoin | null {
  try {
    const raw = window.sessionStorage.getItem(JOIN_KEY);
    window.sessionStorage.removeItem(JOIN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const p = parsed as Record<string, unknown>;
      if (typeof p.code === "string" && typeof p.name === "string") return { code: p.code, name: p.name };
    }
  } catch {
    // ignore
  }
  return null;
}