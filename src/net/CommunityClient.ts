import { getClient } from "./Net";

export const CHANNELS = ["general", "racing", "help"] as const;

export type CommunityKind = "text" | "image" | "video";

export type CommunityMessage = {
  id: string;
  channel: string;
  user_name: string;
  avatar: string;
  kind: CommunityKind;
  body: string;
  media_url: string | null;
  created_at: string;
};

type NewRow = {
  channel: string;
  user_name: string;
  avatar: string;
  kind: CommunityKind;
  body: string;
  media_url: string | null;
};

const TABLE = "community_messages";
const BUCKET = "community-media";
const COLUMNS =
  "id, channel, user_name, avatar, kind, body, media_url, created_at";

const MAX_TEXT = 400;
const MAX_IMAGE_EDGE = 1280;
const MAX_GIF_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const SEND_GAP_MS = 1500;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

let lastSend = 0;

function guardRate(): void {
  const now = Date.now();

  if (now - lastSend < SEND_GAP_MS) {
    throw new Error("Slow down a little.");
  }

  lastSend = now;
}

function toMessage(raw: unknown): CommunityMessage | null {
  if (!raw || typeof raw !== "object") return null;

  const r = raw as Record<string, unknown>;
  const kind = r.kind;

  if (kind !== "text" && kind !== "image" && kind !== "video") {
    return null;
  }

  if (typeof r.id !== "string") return null;
  if (typeof r.channel !== "string") return null;
  if (typeof r.user_name !== "string") return null;
  if (typeof r.created_at !== "string") return null;

  const media = typeof r.media_url === "string" ? r.media_url : null;

  if (media !== null && !media.startsWith("https://")) return null;

  return {
    id: r.id,
    channel: r.channel,
    user_name: r.user_name,
    avatar: typeof r.avatar === "string" ? r.avatar : "raka",
    kind,
    body: typeof r.body === "string" ? r.body : "",
    media_url: media,
    created_at: r.created_at,
  };
}

async function insertRow(row: NewRow): Promise<CommunityMessage> {
  const { data, error } = await getClient()
    .from(TABLE)
    .insert(row)
    .select(COLUMNS)
    .single();

  if (error) throw new Error(error.message);

  const message = toMessage(data);

  if (!message) throw new Error("Unexpected server response.");

  return message;
}

async function shrinkImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });

  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(1, MAX_IMAGE_EDGE / longest);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");

  if (!ctx) throw new Error("2D canvas is not available");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not process the image."));
      },
      "image/jpeg",
      0.82,
    );
  });
}

export async function fetchRecent(
  channel: string,
  limit = 60,
): Promise<CommunityMessage[]> {
  const { data, error } = await getClient()
    .from(TABLE)
    .select(COLUMNS)
    .eq("channel", channel)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  const list: CommunityMessage[] = [];

  for (const row of data ?? []) {
    const message = toMessage(row);
    if (message) list.push(message);
  }

  return list.reverse();
}

export function subscribeChannel(
  channel: string,
  onMessage: (message: CommunityMessage) => void,
  onStatus: (connected: boolean) => void,
): () => void {
  const supabase = getClient();
  const suffix = Math.random().toString(36).slice(2, 8);

  const live = supabase
    .channel(`community:${channel}:${suffix}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: TABLE,
        filter: `channel=eq.${channel}`,
      },
      (payload) => {
        const message = toMessage(payload.new);
        if (message) onMessage(message);
      },
    )
    .subscribe((status) => {
      onStatus(String(status) === "SUBSCRIBED");
    });

  return () => {
    void supabase.removeChannel(live);
  };
}

export async function sendText(
  channel: string,
  userName: string,
  avatar: string,
  text: string,
): Promise<CommunityMessage> {
  const body = text.trim().slice(0, MAX_TEXT);

  if (!body) throw new Error("Message is empty.");

  guardRate();

  return insertRow({
    channel,
    user_name: userName,
    avatar,
    kind: "text",
    body,
    media_url: null,
  });
}

export async function sendMedia(
  channel: string,
  userName: string,
  avatar: string,
  file: File,
): Promise<CommunityMessage> {
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");

  if (!isImage && !isVideo) {
    throw new Error("Only images and videos can be sent.");
  }

  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    throw new Error("Video is too large (max 20 MB).");
  }

  if (file.type === "image/gif" && file.size > MAX_GIF_BYTES) {
    throw new Error("GIF is too large (max 8 MB).");
  }

  guardRate();

  let blob: Blob = file;
  let contentType = file.type;

  if (isImage && file.type !== "image/gif") {
    blob = await shrinkImage(file);
    contentType = "image/jpeg";
  }

  const extension = EXTENSIONS[contentType];

  if (!extension) throw new Error("This file type is not supported.");

  const random = Math.random().toString(36).slice(2, 8);
  const path = `${channel}/${Date.now()}-${random}.${extension}`;
  const storage = getClient().storage.from(BUCKET);

  const { error } = await storage.upload(path, blob, {
    contentType,
    cacheControl: "31536000",
    upsert: false,
  });

  if (error) throw new Error(error.message);

  const { data } = storage.getPublicUrl(path);

  return insertRow({
    channel,
    user_name: userName,
    avatar,
    kind: isImage ? "image" : "video",
    body: "",
    media_url: data.publicUrl,
  });
}