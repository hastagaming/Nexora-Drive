function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required element #${id}`);
  return node as T;
}

export interface DialogOption {
  label: string;
  primary?: boolean;
  onSelect: () => void;
}

export interface DialogContent {
  place: string;
  speaker: string;
  role: string;
  color: string;
  text: string;
  options: DialogOption[];
}

/** Modal conversation box used when talking to the people inside buildings. */
export class DialogUI {
  isOpen = false;

  private readonly root = byId("dialog");
  private readonly badge = byId("dlg-badge");
  private readonly place = byId("dlg-place");
  private readonly speaker = byId("dlg-speaker");
  private readonly text = byId("dlg-text");
  private readonly options = byId("dlg-options");
  private readonly fadeLayer = byId("fade");

  show(content: DialogContent): void {
    this.badge.style.background = content.color;
    this.badge.textContent = content.place.charAt(0).toUpperCase();
    this.place.textContent = content.place;
    this.speaker.textContent = `${content.speaker}  -  ${content.role}`;
    this.text.textContent = content.text;
    this.options.replaceChildren();
    for (const option of content.options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = option.primary ? "dlg-btn primary" : "dlg-btn";
      button.textContent = option.label;
      button.addEventListener("click", () => option.onSelect());
      this.options.appendChild(button);
    }
    this.root.classList.remove("hidden");
    this.isOpen = true;
  }

  hide(): void {
    this.root.classList.add("hidden");
    this.isOpen = false;
  }

  fade(on: boolean): void {
    this.fadeLayer.classList.toggle("on", on);
  }
}