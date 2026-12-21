import {
  CHANNELS,
  fetchRecent,
  sendMedia,
  sendText,
  subscribeChannel,
} from "../net/CommunityClient";
import type { CommunityMessage } from "../net/CommunityClient";
import { isNetConfigured } from "../net/Net";

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);

  if (!el) throw new Error(`Missing element #${id}`);

  return el as T;
}

const LABELS: Record<string, string> = {
  general: "General",
  racing: "Racing",
  help: "Help",
};

const MAX_MESSAGES = 200;

export interface CommunityIdentity {
  name: string;
  avatar: string;
}

export interface CommunityHooks {
  getIdentity(): CommunityIdentity;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export class CommunityUI {
  private readonly root = byId("community");
  private readonly list = byId("community-list");
  private readonly status = byId("community-status");
  private readonly tabs = byId("community-tabs");
  private readonly input = byId<HTMLInputElement>("community-input");
  private readonly file = byId<HTMLInputElement>("community-file");
  private readonly sendButton = byId<HTMLButtonElement>("community-send");
  private readonly attachButton = byId<HTMLButtonElement>("community-attach");

  private readonly seen = new Set<string>();
  private readonly mine = new Set<string>();

  private channel: string = CHANNELS[0];
  private stop: (() => void) | null = null;
  private busy = false;
  private token = 0;

  constructor(private readonly hooks: CommunityHooks) {
    byId("community-close").addEventListener("click", () => this.hide());

    this.sendButton.addEventListener("click", () => {
      void this.submitText();
    });

    this.attachButton.addEventListener("click", () => {
      if (!this.busy) this.file.click();
    });

    this.file.addEventListener("change", () => {
      const picked = this.file.files?.[0];

      this.file.value = "";

      if (picked) void this.submitFile(picked);
    });

    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void this.submitText();
      }
    });

    this.buildTabs();
  }

  show(): void {
    this.root.classList.remove("hidden");
    void this.openChannel(this.channel);
  }

  hide(): void {
    this.root.classList.add("hidden");
    this.token += 1;
    this.closeStream();
  }

  private buildTabs(): void {
    this.tabs.textContent = "";

    for (const channel of CHANNELS) {
      const button = document.createElement("button");

      button.className = "cm-tab";
      button.textContent = LABELS[channel] ?? channel;
      button.dataset.channel = channel;

      button.addEventListener("click", () => {
        if (channel === this.channel) return;

        this.channel = channel;
        this.markTabs();
        void this.openChannel(channel);
      });

      this.tabs.append(button);
    }

    this.markTabs();
  }

  private markTabs(): void {
    for (const el of Array.from(this.tabs.children)) {
      const active = (el as HTMLElement).dataset.channel === this.channel;

      el.classList.toggle("active", active);
    }
  }

  private closeStream(): void {
    if (this.stop) {
      this.stop();
      this.stop = null;
    }
  }

  private async openChannel(channel: string): Promise<void> {
    this.token += 1;

    const token = this.token;

    this.closeStream();
    this.list.textContent = "";
    this.seen.clear();

    if (!isNetConfigured()) {
      this.setStatus("Community is not configured yet (Supabase keys missing).");
      return;
    }

    this.setStatus("Loading...");

    try {
      const items = await fetchRecent(channel);

      if (token !== this.token) return;

      for (const item of items) this.add(item);

      this.scrollToBottom();
      this.setStatus("");

      this.stop = subscribeChannel(
        channel,
        (message) => this.add(message),
        (connected) => {
          if (token !== this.token) return;
          this.setStatus(connected ? "" : "Reconnecting...");
        },
      );
    } catch (error) {
      if (token !== this.token) return;
      this.setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  private add(message: CommunityMessage): void {
    if (this.seen.has(message.id)) return;

    this.seen.add(message.id);

    const nearBottom =
      this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;

    this.list.append(this.build(message));

    while (this.list.children.length > MAX_MESSAGES) {
      this.list.firstElementChild?.remove();
    }

    if (nearBottom || this.mine.has(message.id)) this.scrollToBottom();
  }

  private build(message: CommunityMessage): HTMLElement {
    const wrap = document.createElement("div");

    wrap.className = "cm-msg";

    if (this.mine.has(message.id)) wrap.classList.add("mine");

    const head = document.createElement("div");
    head.className = "cm-head";

    const name = document.createElement("span");
    name.className = "cm-name";
    name.textContent = message.user_name;

    const time = document.createElement("span");
    time.className = "cm-time";
    time.textContent = formatTime(message.created_at);

    head.append(name, time);
    wrap.append(head);

    if (message.kind === "text") {
      const text = document.createElement("div");

      text.className = "cm-body";
      text.textContent = message.body;
      wrap.append(text);

      return wrap;
    }

    if (!message.media_url) return wrap;

    if (message.kind === "image") {
      const link = document.createElement("a");

      link.href = message.media_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";

      const image = document.createElement("img");

      image.className = "cm-media";
      image.loading = "lazy";
      image.alt = "Shared image";
      image.src = message.media_url;

      link.append(image);
      wrap.append(link);

      return wrap;
    }

    const video = document.createElement("video");

    video.className = "cm-media";
    video.controls = true;
    video.preload = "metadata";
    video.playsInline = true;
    video.src = message.media_url;

    wrap.append(video);

    return wrap;
  }

  private scrollToBottom(): void {
    this.list.scrollTop = this.list.scrollHeight;
  }

  private setStatus(text: string): void {
    this.status.textContent = text;
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.sendButton.disabled = busy;
    this.attachButton.disabled = busy;
    this.input.disabled = busy;
  }

  private async submitText(): Promise<void> {
    const text = this.input.value;

    if (!text.trim() || this.busy) return;

    const identity = this.hooks.getIdentity();

    this.setBusy(true);
    this.setStatus("");

    try {
      const message = await sendText(
        this.channel,
        identity.name,
        identity.avatar,
        text,
      );

      this.mine.add(message.id);
      this.add(message);
      this.input.value = "";
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      this.setBusy(false);
    }
  }

  private async submitFile(file: File): Promise<void> {
    if (this.busy) return;

    const identity = this.hooks.getIdentity();

    this.setBusy(true);
    this.setStatus("Uploading...");

    try {
      const message = await sendMedia(
        this.channel,
        identity.name,
        identity.avatar,
        file,
      );

      this.mine.add(message.id);
      this.add(message);
      this.setStatus("");
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      this.setBusy(false);
    }
  }
}