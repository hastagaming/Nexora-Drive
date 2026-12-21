export type CharMode = "driving" | "onfoot";


export interface CharacterSave {
  money: number;
  health: number;
  mode: CharMode;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  vyaw: number;
}


export interface SaveData {
  version: 1;
  money: number;
  completed: string[];
  bestTimes: Record<string, number>;
  settings: { quality: number; music: boolean };
  active: number;
  characters: CharacterSave[];
  name: string;
  coins: number;
  avatars: string[];
  avatar: string;
  started: boolean;
  seed: number;
}


const DB_NAME = "nexora-drive";
const STORE = "save";
const KEY = "main";

const FREE_AVATARS: readonly string[] = ["raka", "maya", "bima"];


export function defaultSave(): SaveData {
  return {
    version: 1,
    money: 0,
    completed: [],
    bestTimes: {},
    settings: { quality: -1, music: true },
    active: 0,
    characters: [],
    name: "",
    coins: 500,
    avatars: [...FREE_AVATARS],
    avatar: "raka",
    started: false,
    seed: 20261216,
  };
}


function parseCharacters(raw: unknown): CharacterSave[] {
  if (!Array.isArray(raw)) return [];

  const out: CharacterSave[] = [];
  const keys = ["money", "health", "x", "z", "yaw", "vx", "vz", "vyaw"] as const;

  for (const item of raw) {
    if (typeof item !== "object" || item === null) return [];

    const c = item as Record<string, unknown>;

    for (const key of keys) {
      const value = c[key];

      if (typeof value !== "number" || !Number.isFinite(value)) return [];
    }

    if (c.mode !== "driving" && c.mode !== "onfoot") return [];

    out.push({
      money: Math.max(0, Math.floor(c.money as number)),
      health: Math.min(100, Math.max(1, c.health as number)),
      mode: c.mode,
      x: c.x as number,
      z: c.z as number,
      yaw: c.yaw as number,
      vx: c.vx as number,
      vz: c.vz as number,
      vyaw: c.vyaw as number,
    });
  }

  return out;
}


function parseAvatars(raw: unknown): string[] {
  const list: string[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && !list.includes(item)) list.push(item);
    }
  }

  for (const id of FREE_AVATARS) {
    if (!list.includes(id)) list.push(id);
  }

  return list;
}


/** Returns null when the shape is unknown (the caller keeps a backup copy). */
export function validateSave(raw: unknown): SaveData | null {
  if (typeof raw !== "object" || raw === null) return null;

  const r = raw as Record<string, unknown>;

  if (r.version !== 1) return null;

  if (typeof r.money !== "number" || !Number.isFinite(r.money) || r.money < 0) {
    return null;
  }

  if (!Array.isArray(r.completed)) return null;
  if (!r.completed.every((x) => typeof x === "string")) return null;
  if (typeof r.bestTimes !== "object" || r.bestTimes === null) return null;

  const bestTimes: Record<string, number> = {};

  for (const [key, value] of Object.entries(r.bestTimes as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      bestTimes[key] = value;
    }
  }

  const base = defaultSave();
  const s = typeof r.settings === "object" && r.settings !== null
    ? (r.settings as Record<string, unknown>)
    : {};

  const quality = typeof s.quality === "number" && Number.isInteger(s.quality)
    ? s.quality
    : base.settings.quality;

  const music = typeof s.music === "boolean" ? s.music : base.settings.music;

  const active = typeof r.active === "number" && Number.isInteger(r.active)
    ? r.active
    : 0;

  const avatars = parseAvatars(r.avatars);

  const avatar = typeof r.avatar === "string" && avatars.includes(r.avatar)
    ? r.avatar
    : "raka";

  const coins = typeof r.coins === "number" && Number.isFinite(r.coins)
    ? Math.max(0, Math.floor(r.coins))
    : base.coins;

  const seed = typeof r.seed === "number" && Number.isFinite(r.seed) && r.seed > 0
    ? Math.floor(r.seed)
    : base.seed;

  return {
    version: 1,
    money: Math.floor(r.money),
    completed: [...(r.completed as string[])],
    bestTimes,
    settings: { quality, music },
    active,
    characters: parseCharacters(r.characters),
    name: typeof r.name === "string" ? r.name.slice(0, 16) : "",
    coins,
    avatars,
    avatar,
    started: r.started === true,
    seed,
  };
}


function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}


function dbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}


function dbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}


export class SaveManager {
  data: SaveData = defaultSave();

  private db: IDBDatabase | null = null;


  async load(): Promise<void> {
    try {
      const db = await openDb();

      this.db = db;

      const raw = await dbGet(db, KEY);

      if (raw === undefined) return;

      const valid = validateSave(raw);

      if (valid) {
        this.data = valid;
        return;
      }

      await dbPut(db, `corrupt-backup-${Date.now()}`, raw);
      console.warn("Save data was not recognised. A backup copy was kept.");
    } catch (error) {
      console.warn("Persistent storage is unavailable.", error);
    }
  }


  save(): void {
    const db = this.db;

    if (!db) return;

    const snapshot = JSON.parse(JSON.stringify(this.data)) as SaveData;

    dbPut(db, KEY, snapshot).catch((error) => {
      console.warn("Could not write save data.", error);
    });
  }


  /** New world: wipe progress, keep name, coins and bought characters. */
  resetWorld(seed: number): void {
    const keep = this.data;

    this.data = {
      ...defaultSave(),
      name: keep.name,
      coins: keep.coins,
      avatars: keep.avatars,
      avatar: keep.avatar,
      settings: keep.settings,
      seed,
    };

    this.save();
  }
}