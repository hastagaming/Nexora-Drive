import { createClient } from "@supabase/supabase-js";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export type NetErrorCode = "config" | "not-found" | "in-use" | "full" | "timeout" | "closed";

export class NetError extends Error {
  constructor(
    readonly code: NetErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type NetState = {
  id: string;
  /** 0 driving, 1 on foot, 2 away (lobby) */
  m: 0 | 1 | 2;
  x: number;
  z: number;
  yaw: number;
  sp: number;
  v: string;
  sw: 0 | 1;
  st: number;
  n: 0 | 1;
};

export type PresencePayload = {
  id: string;
  name: string;
  avatar: string;
  host: boolean;
  room: string;
  max: number;
  seed: number;
  at: number;
};

export interface RoomMeta {
  name: string;
  max: number;
  seed: number;
}

export interface OpenOptions {
  role: "create" | "join";
  code: string;
  name: string;
  avatar: string;
  room?: string;
  max?: number;
  seed?: number;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function isNetConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

export function makeRoomCode(): string {
  const buffer = new Uint32Array(5);
  crypto.getRandomValues(buffer);
  let out = "";
  for (const n of buffer) out += ALPHABET[n % ALPHABET.length];
  return out;
}

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
}

function makeId(): string {
  const buffer = new Uint8Array(8);
  crypto.getRandomValues(buffer);
  return Array.from(buffer, (b) => b.toString(16).padStart(2, "0")).join("");
}

let client: SupabaseClient | null = null;

export function getClient(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new NetError("config", "Multiplayer is not configured yet (Supabase keys are missing).");
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      realtime: { params: { eventsPerSecond: 20 } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export class NetSession {
  onPlayers?: (players: PresencePayload[], joined: PresencePayload[], left: PresencePayload[]) => void;
  onState?: (state: NetState) => void;
  onClosed?: (reason: string) => void;

  room: RoomMeta = { name: "", max: 6, seed: 0 };

  private playersMap = new Map<string, PresencePayload>();
  private profile: PresencePayload | null = null;
  private established = false;
  private syncWaiters: Array<() => void> = [];

  constructor(
    private readonly supabase: SupabaseClient,
    private readonly channel: RealtimeChannel,
    readonly id: string,
    readonly code: string,
    readonly isHost: boolean,
  ) {}

  get players(): ReadonlyMap<string, PresencePayload> {
    return this.playersMap;
  }

  playerList(): PresencePayload[] {
    return [...this.playersMap.values()];
  }

  async start(options: OpenOptions): Promise<void> {
    const channel = this.channel;

    channel.on("broadcast", { event: "state" }, (message) => {
      const payload = message.payload as NetState | undefined;
      if (payload && typeof payload.id === "string" && payload.id !== this.id) this.onState?.(payload);
    });
    channel.on("presence", { event: "sync" }, () => this.handleSync());

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new NetError("timeout", "Could not reach the multiplayer server.")),
        10000,
      );
      channel.subscribe((status) => {
        const value = String(status);
        if (value === "SUBSCRIBED") {
          window.clearTimeout(timer);
          resolve();
        } else if (value === "CHANNEL_ERROR" || value === "TIMED_OUT" || value === "CLOSED") {
          if (!this.established) {
            window.clearTimeout(timer);
            reject(new NetError("closed", "The multiplayer connection failed."));
          } else {
            this.established = false;
            this.onClosed?.("Connection lost");
          }
        }
      });
    });

    try {
      await this.waitForSync(2500);
      const others = this.flatPresence();
      const hosts = others.filter((p) => p.host);

      if (options.role === "create") {
        if (hosts.length > 0) throw new NetError("in-use", "Room code already in use.");
        this.room = { name: options.room ?? "", max: options.max ?? 6, seed: options.seed ?? 0 };
      } else {
        const host = hosts[0];
        if (!host) throw new NetError("not-found", "Room not found, or its host is offline.");
        if (others.length >= host.max) throw new NetError("full", "That room is full.");
        this.room = { name: host.room, max: host.max, seed: host.seed };
      }

      this.profile = {
        id: this.id,
        name: options.name,
        avatar: options.avatar,
        host: this.isHost,
        room: this.room.name,
        max: this.room.max,
        seed: this.room.seed,
        at: Date.now(),
      };
      await channel.track(this.profile);
      this.established = true;
      this.handleSync();
    } catch (error) {
      this.leave();
      throw error;
    }
  }

  sendState(state: Omit<NetState, "id">): void {
    if (!this.established) return;
    void this.channel.send({ type: "broadcast", event: "state", payload: { ...state, id: this.id } });
  }

  setProfile(name: string, avatar: string): void {
    if (!this.established || !this.profile) return;
    this.profile = { ...this.profile, name, avatar };
    void this.channel.track(this.profile);
  }

  leave(): void {
    this.established = false;
    this.onClosed = undefined;
    this.onPlayers = undefined;
    this.onState = undefined;
    void this.channel.untrack();
    void this.supabase.removeChannel(this.channel);
  }

  private flatPresence(): PresencePayload[] {
    const state = this.channel.presenceState<PresencePayload>();
    const list: PresencePayload[] = [];
    for (const key of Object.keys(state)) {
      for (const entry of state[key]) {
        if (entry.id !== this.id) list.push(entry);
      }
    }
    return list;
  }

  private waitForSync(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, timeoutMs);
      this.syncWaiters.push(done);
    });
  }

  private handleSync(): void {
    const state = this.channel.presenceState<PresencePayload>();
    const next = new Map<string, PresencePayload>();
    for (const key of Object.keys(state)) {
      for (const entry of state[key]) next.set(entry.id, entry);
    }

    const joined: PresencePayload[] = [];
    const left: PresencePayload[] = [];
    for (const [id, entry] of next) if (!this.playersMap.has(id)) joined.push(entry);
    for (const [id, entry] of this.playersMap) if (!next.has(id)) left.push(entry);
    this.playersMap = next;

    const waiters = this.syncWaiters;
    this.syncWaiters = [];
    for (const wake of waiters) wake();

    if (!this.established) return;
    this.onPlayers?.([...next.values()], joined, left);
    if (!this.isHost && left.some((p) => p.host)) this.onClosed?.("The host closed the room");
  }
}

export async function openSession(options: OpenOptions): Promise<NetSession> {
  const supabase = getClient();
  const id = makeId();
  const channel = supabase.channel(`nexora:${options.code}`, {
    config: { broadcast: { self: false, ack: false }, presence: { key: id } },
  });
  const session = new NetSession(supabase, channel, id, options.code, options.role === "create");
  await session.start(options);
  return session;
}