function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export interface MultiplayerHandlers {
  onCreate(name: string, room: string, max: number): void;
  onJoin(name: string, code: string): void;
}

export class MultiplayerUI {
  private readonly main = byId("menu-main");
  private readonly box = byId("mp-box");
  private readonly name = byId<HTMLInputElement>("mp-name");
  private readonly room = byId<HTMLInputElement>("mp-room");
  private readonly max = byId<HTMLSelectElement>("mp-max");
  private readonly code = byId<HTMLInputElement>("mp-code");
  private readonly note = byId("mp-note");
  private readonly createButton = byId<HTMLButtonElement>("mp-create");
  private readonly joinButton = byId<HTMLButtonElement>("mp-join");

  constructor(handlers: MultiplayerHandlers) {
    byId("menu-multi").addEventListener("click", () => this.show());
    byId("mp-back").addEventListener("click", () => this.reset());
    this.createButton.addEventListener("click", () => handlers.onCreate(this.name.value, this.room.value, Number(this.max.value)));
    this.joinButton.addEventListener("click", () => handlers.onJoin(this.name.value, this.code.value));
    this.code.addEventListener("input", () => {
      this.code.value = this.code.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    });
  }

  prefill(name: string): void {
    if (!this.name.value) this.name.value = name;
  }

  show(): void {
    this.main.classList.add("hidden");
    this.box.classList.remove("hidden");
  }

  reset(): void {
    this.box.classList.add("hidden");
    this.main.classList.remove("hidden");
    this.setBusy(false, "");
  }

  setNote(text: string): void {
    this.note.textContent = text;
  }

  setBusy(busy: boolean, text: string): void {
    this.createButton.disabled = busy;
    this.joinButton.disabled = busy;
    this.note.textContent = text;
  }
}