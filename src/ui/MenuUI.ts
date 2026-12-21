function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export interface LobbyAvatar {
  id: string;
  name: string;
  role: string;
  price: number;
  owned: boolean;
  selected: boolean;
  color: string;
}

export interface LobbyView {
  coins: number;
  name: string;
  selectedName: string;
  avatars: LobbyAvatar[];
}

export interface MenuHandlers {
  onLoad(): void;
  onSingle(): void;
  onBack(): void;
  onPlay(): void;
  onPick(id: string): void;
  onBuy(id: string): void;
  onName(name: string): void;
  onExport(): void;
  onImport(file: File): void;
}

export class MenuUI {
  private readonly menuRoot = byId("overlay-start");
  private readonly lobbyRoot = byId("lobby");
  private readonly loadButton = byId<HTMLButtonElement>("menu-load");
  private readonly loadInfo = byId("menu-load-info");
  private readonly note = byId("menu-note");
  private readonly list = byId("lobby-list");
  private readonly coins = byId("lobby-coins");
  private readonly nameInput = byId<HTMLInputElement>("lobby-name");
  private readonly tag = byId("lobby-name-tag");
  private readonly lobbyNote = byId("lobby-note");
  private noteTimer = 0;

  constructor(private readonly handlers: MenuHandlers) {
    this.loadButton.addEventListener("click", () => {
      if (!this.loadButton.disabled) handlers.onLoad();
    });
    byId("menu-single").addEventListener("click", () => handlers.onSingle());
    const file = byId<HTMLInputElement>("menu-file");
    byId("menu-import").addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
      const picked = file.files?.[0];
      if (picked) handlers.onImport(picked);
      file.value = "";
    });
    byId("lobby-back").addEventListener("click", () => handlers.onBack());
    byId("lobby-play").addEventListener("click", () => handlers.onPlay());
    byId("lobby-export").addEventListener("click", () => handlers.onExport());
    this.nameInput.addEventListener("input", () => handlers.onName(this.nameInput.value));
  }

  showMenu(hasSave: boolean, info: string): void {
    this.menuRoot.classList.remove("hidden");
    this.loadButton.disabled = !hasSave;
    this.loadInfo.textContent = hasSave ? info : "no save yet";
    this.note.textContent = "";
  }

  hideMenu(): void {
    this.menuRoot.classList.add("hidden");
  }

  showLobby(): void {
    this.lobbyRoot.classList.remove("hidden");
  }

  hideLobby(): void {
    this.lobbyRoot.classList.add("hidden");
  }

  setNote(text: string): void {
    this.note.textContent = text;
  }

  setLobbyNote(text: string): void {
    this.lobbyNote.textContent = text;
    this.lobbyNote.classList.remove("hidden");
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.lobbyNote.classList.add("hidden"), 3200);
  }

  renderLobby(view: LobbyView): void {
    this.coins.textContent = `${view.coins} coins`;
    this.tag.textContent = view.selectedName;
    if (document.activeElement !== this.nameInput) this.nameInput.value = view.name;
    this.list.textContent = "";
    for (const avatar of view.avatars) {
      const card = document.createElement("div");
      card.className = "av-card" + (avatar.selected ? " selected" : "");

      const dot = document.createElement("div");
      dot.className = "av-dot";
      dot.style.background = avatar.color;
      dot.textContent = avatar.name.charAt(0);

      const text = document.createElement("div");
      text.className = "av-text";
      const title = document.createElement("div");
      title.className = "av-name";
      title.textContent = avatar.name;
      const role = document.createElement("div");
      role.className = "av-role";
      role.textContent = avatar.role;
      text.append(title, role);

      const action = document.createElement("button");
      action.className = "av-action";
      if (avatar.selected) {
        action.textContent = "Selected";
        action.disabled = true;
      } else if (avatar.owned) {
        action.textContent = "Select";
        action.addEventListener("click", () => this.handlers.onPick(avatar.id));
      } else {
        action.textContent = `Buy ${avatar.price}`;
        if (avatar.price > view.coins) action.classList.add("poor");
        action.addEventListener("click", () => this.handlers.onBuy(avatar.id));
      }
      card.append(dot, text, action);
      this.list.append(card);
    }
  }
}