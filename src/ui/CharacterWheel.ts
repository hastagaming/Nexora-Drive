function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required element #${id}`);
  return node as T;
}

export interface WheelItem {
  name: string;
  role: string;
  color: string;
  place: string;
  money: number;
  active: boolean;
}

/** Character picker shown by the SWAP button or the Q key. */
export class CharacterWheel {
  isOpen = false;

  private readonly root = byId("char-wheel");
  private readonly row = byId("cw-row");

  show(items: readonly WheelItem[], onPick: (index: number) => void): void {
    this.row.replaceChildren();
    items.forEach((item, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = item.active ? "cw-card active" : "cw-card";

      const avatar = document.createElement("div");
      avatar.className = "cw-avatar";
      avatar.style.background = item.color;
      avatar.textContent = item.name.charAt(0);

      const name = document.createElement("div");
      name.className = "cw-name";
      name.textContent = item.name;
      const role = document.createElement("div");
      role.className = "cw-role";
      role.textContent = item.role;
      const place = document.createElement("div");
      place.className = "cw-place";
      place.textContent = item.place;
      const money = document.createElement("div");
      money.className = "cw-money";
      money.textContent = `$${item.money}`;

      card.append(avatar, name, role, place, money);
      card.addEventListener("click", () => onPick(index));
      this.row.appendChild(card);
    });
    this.root.classList.remove("hidden");
    this.isOpen = true;
  }

  hide(): void {
    this.root.classList.add("hidden");
    this.isOpen = false;
  }
}