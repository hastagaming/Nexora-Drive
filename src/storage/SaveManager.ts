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
}

const DB_NAME = "nexora-drive";
const STORE = "save";
const KEY = "main";

export function defaultSave(): SaveData {
  return {
    version: 1,
    money: 0,
    completed: [],
    bestTimes: {},
    settings: { quality: -1, music: true },
    active: 0,
    characters: [],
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
      if (typeof c[key] !== "number" || !Number.isFinite(c[key] as number)) return [];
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

/** Validates stored data. Returns null when the shape is unknown (the caller keeps a backup copy). */
function validate(raw: unknown): SaveData | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1) return null;
  if (typeof r.money !== "number" || !Number.isFinite(r.money) || r.money < 0) return null;
  if (!Array.isArray(r.completed) || !r.completed.every((x) => typeof x === "string")) return null;
  if (typeof r.bestTimes !== "object" || r.bestTimes === null) return null;

  const bestTimes: Record<string, number> = {};
  for (const [key, value] of Object.entries(r.bestTimes as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value)) bestTimes[key] = value;
  }

  const defaults = defaultSave().settings;
  const s = typeof r.settings === "object" && r.settings !== null ? (r.settings as Record<string, unknown>) : {};
  const quality = typeof s.quality === "number" && Number.isInteger(s.quality) ? s.quality : defaults.quality;
  const music = typeof s.music === "boolean" ? s.music : defaults.music;
  const active = typeof r.active === "number" && Number.isInteger(r.active) ? r.active : 0;

  return {
    version: 1,
    money: Math.floor(r.money),
    completed: [...(r.completed as string[])],
    bestTimes,
    settings: { quality, music },
    active,
    characters: parseCharacters(r.characters),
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
      const valid = validate(raw);
      if (valid) {
        this.data = valid;
      } else {
        await dbPut(db, `corrupt-backup-${Date.now()}`, raw);
        console.warn("Save data was not recognised. A backup copy was kept and a fresh save was started.");
      }
    } catch (error) {
      console.warn("Persistent storage is unavailable; progress will not be saved.", error);
    }
  }

  save(): void {
    const db = this.db;
    if (!db) return;
    const snapshot = JSON.parse(JSON.stringify(this.data)) as SaveData;
    dbPut(db, KEY, snapshot).catch((error) => console.warn("Could not write save data.", error));
  }
}