import * as THREE from "three";
import type { DialogOption, DialogUI } from "../ui/DialogUI";
import type { MinimapMarker } from "../ui/Minimap";
import type { LandmarkDef } from "./Landmarks";
import { TOWNS } from "./Towns";

export type ShopKind = "phone" | "gear" | "garage" | "hospital" | "police" | "mart" | "cycles";

interface Row {
  id: string;
  kind: ShopKind;
  title: string;
  subtitle: string;
  icon: LandmarkDef["icon"];
  color: string;
  h: number;
  staff: string;
  role: string;
  greeting: string;
  x: number;
  z: number;
  w: number;
  face: LandmarkDef["face"];
  doorX: number;
  doorZ: number;
  city: boolean;
}

type Base = Omit<Row, "x" | "z" | "w" | "face" | "doorX" | "doorZ" | "city">;

function cityRow(base: Base, x: number, z: number, face: LandmarkDef["face"], doorX: number, doorZ: number): Row {
  return { ...base, x, z, w: 40, face, doorX, doorZ, city: true };
}

function townRow(base: Base, townId: string): Row {
  const t = TOWNS.find((tw) => tw.id === townId);
  if (!t) throw new Error(`Unknown town: ${townId}`);
  return { ...base, x: t.cx - 31, z: t.cz - 50, w: 36, face: "+x", doorX: t.cx - 11, doorZ: t.cz - 50, city: false };
}

const mobile = (id: string, title: string, staff: string): Base => ({
  id, kind: "phone", title, subtitle: "Phones and plans", icon: "phone", color: "#1f8ef1", h: 16, staff, role: "Store Manager",
  greeting: "Welcome! Looking for a new phone?",
});
const gear = (id: string, title: string, staff: string): Base => ({
  id, kind: "gear", title, subtitle: "Armor, helmets and clothes", icon: "gear", color: "#8e44ad", h: 14, staff, role: "Owner",
  greeting: "Stay safe and look good. What do you need?",
});
const garage = (id: string, title: string, staff: string): Base => ({
  id, kind: "garage", title, subtitle: "Paint, tune and repair", icon: "wrench", color: "#e67e22", h: 14, staff, role: "Head Mechanic",
  greeting: "Bring me anything with wheels and I will make it better.",
});
const hospital = (id: string, title: string, staff: string): Base => ({
  id, kind: "hospital", title, subtitle: "24 hour emergency care", icon: "cross", color: "#e74c3c", h: 22, staff, role: "Emergency Doctor",
  greeting: "Emergency room. Where does it hurt?",
});
const police = (id: string, title: string, staff: string): Base => ({
  id, kind: "police", title, subtitle: "To protect and to serve", icon: "badge", color: "#2c3e87", h: 18, staff, role: "Desk Sergeant",
  greeting: "Police department. Make it quick.",
});
const mart = (id: string, title: string, staff: string): Base => ({
  id, kind: "mart", title, subtitle: "Snacks, drinks and fuel", icon: "fuel", color: "#27ae60", h: 12, staff, role: "Cashier",
  greeting: "Welcome! Hot coffee and cold drinks inside.",
});
const cycles = (id: string, title: string, staff: string): Base => ({
  id, kind: "cycles", title, subtitle: "Bicycles and motorbikes", icon: "bike", color: "#16a085", h: 14, staff, role: "Sales Rep",
  greeting: "Two wheels, zero traffic jams. What will it be?",
});

const ROWS: readonly Row[] = [
  cityRow(mobile("nmobile", "Nexora Mobile", "Jenny Tan"), 154.67, -300, "+x", 183, -300),
  cityRow(gear("gearstyle", "Gear & Style", "Mika Santoso"), 100, -354.67, "-z", 100, -383),
  cityRow(garage("ngarage", "Nexora Garage", "Wayan Gede"), 354.67, 300, "+x", 383, 300),
  cityRow({ ...hospital("nhospital", "Nexora General Hospital", "Dr. Ayu Lestari"), h: 30 }, -154.67, 300, "-x", -183, 300),
  cityRow({ ...police("npd", "Nexora Police Dept.", "Sgt. Budi Hartono"), h: 22 }, -154.67, -300, "-x", -183, -300),
  cityRow(mart("nmart", "Nexora Fuel & Mart", "Pak Slamet"), 354.67, 100, "+x", 383, 100),
  cityRow(cycles("ncycles", "Nexora Cycles", "Putri Handayani"), -100, 354.67, "+z", -100, 383),
  townRow(mart("cedarmart", "Cedar Fuel & Mart", "Ibu Sari"), "cedarfalls"),
  townRow(hospital("highclinic", "Highland Clinic", "Dr. Hendra"), "highland"),
  townRow(garage("copgarage", "Copper Ridge Garage", "Eko Prasetyo"), "copperridge"),
  townRow(gear("sunsetgear", "Sunset Surf Gear", "Lani Kahale"), "sunsetbay"),
  townRow(mobile("dustmobile", "Dustwell Mobile", "Rafi Alamsyah"), "dustwell"),
  townRow(police("lakesheriff", "Lakeview Sheriff", "Sheriff Tomo"), "lakeview"),
  townRow(cycles("oakcycles", "Oakhurst Cycles", "Dani Kusuma"), "oakhurst"),
];

export const SERVICE_LANDMARKS: readonly LandmarkDef[] = ROWS.map((r) => ({
  id: r.id,
  title: r.title,
  subtitle: r.subtitle,
  icon: r.icon,
  color: r.color,
  x: r.x,
  z: r.z,
  w: r.w,
  d: r.w,
  h: r.h,
  face: r.face,
  doorX: r.doorX,
  doorZ: r.doorZ,
  city: r.city,
}));

const SHOPS: Readonly<Record<string, { kind: ShopKind; staff: string; role: string; greeting: string }>> = Object.fromEntries(
  ROWS.map((r) => [r.id, { kind: r.kind, staff: r.staff, role: r.role, greeting: r.greeting }]),
);

// ---------------------------------------------------------------------- shop dialogs

export interface ShopHost {
  money(): number;
  spend(amount: number): boolean;
  earn(amount: number): void;
  toast(text: string): void;
  heal(amount: number): void;
  health(): number;
  armor(): number;
  addArmor(amount: number): void;
  flag(name: string): number;
  setFlag(name: string, value: number): void;
  setShirt(hex: number): void;
  resprayVehicle(hex: number): void;
  refillNitro(): void;
  wantedStars(): number;
  clearWanted(): void;
  spawnBike(specId: string): boolean;
  vehicleName(): string;
  vehicleId(): string;
  retune(): void;
}

interface Offer {
  label: string;
  price: number;
  blocked?: string;
  run: () => string;
}

const SHIRTS: ReadonlyArray<readonly [string, number]> = [
  ["Crimson", 0xd94f4f],
  ["Black", 0x2b2f36],
  ["White", 0xf2f2f2],
  ["Yellow", 0xe8c547],
];

const PAINTS: ReadonlyArray<readonly [string, number]> = [
  ["Crimson", 0xc0182d],
  ["Midnight", 0x101a3a],
  ["Pearl", 0xe9e6dc],
  ["Lime", 0x7ed321],
  ["Orange", 0xff7a00],
  ["Violet", 0x8e44ad],
];

function offersFor(kind: ShopKind, h: ShopHost): Offer[] {
  switch (kind) {
    case "phone": {
      const tier = h.flag("phone");
      return [
        {
          label: "Nexora Phone (call your vehicle, order taxis)",
          price: 300,
          blocked: tier >= 1 ? "Owned" : undefined,
          run: () => {
            h.setFlag("phone", 1);
            return "Phone bought. Press P (or TEL) to use it.";
          },
        },
        {
          label: "Nexora Phone Pro (taxi fares halved)",
          price: 900,
          blocked: tier >= 2 ? "Owned" : tier < 1 ? "Needs the phone first" : undefined,
          run: () => {
            h.setFlag("phone", 2);
            return "Upgraded to Nexora Phone Pro.";
          },
        },
      ];
    }
    case "gear":
      return [
        {
          label: "Body armor (+50)",
          price: 250,
          blocked: h.armor() >= 100 ? "Armor is full" : undefined,
          run: () => {
            h.addArmor(50);
            return "Body armor equipped.";
          },
        },
        {
          label: "Helmet (half crash damage)",
          price: 120,
          blocked: h.flag("helmet") > 0 ? "Owned" : undefined,
          run: () => {
            h.setFlag("helmet", 1);
            return "Helmet bought.";
          },
        },
        ...SHIRTS.map(([name, hex]) => ({
          label: `${name} shirt`,
          price: 60,
          run: () => {
            h.setShirt(hex);
            return `Now wearing the ${name.toLowerCase()} shirt.`;
          },
        })),
      ];
    case "garage": {
      const id = h.vehicleId();
      const upgrade = (key: string, name: string, prices: readonly number[]): Offer => {
        const level = h.flag(`tune:${id}:${key}`);
        const maxed = level >= prices.length;
        return {
          label: `${name} level ${Math.min(level + 1, prices.length)}`,
          price: maxed ? 0 : prices[level],
          blocked: maxed ? "Maxed out" : undefined,
          run: () => {
            h.setFlag(`tune:${id}:${key}`, level + 1);
            h.retune();
            return `${name} upgraded on the ${h.vehicleName()}.`;
          },
        };
      };
      return [
        ...PAINTS.map(([name, hex]) => ({
          label: `Respray: ${name}`,
          price: 150,
          run: () => {
            h.resprayVehicle(hex);
            return `${h.vehicleName()} resprayed ${name.toLowerCase()}.`;
          },
        })),
        upgrade("engine", "Engine", [400, 900]),
        upgrade("tires", "Tires", [300, 700]),
        upgrade("brakes", "Brakes", [250]),
        upgrade("nitro", "Nitro kit", [350]),
      ];
    }
    case "hospital": {
      const healthy = h.health() >= 99 ? "You are healthy" : undefined;
      return [
        { label: "Full treatment (restore health)", price: 100, blocked: healthy, run: () => { h.heal(100); return "You feel much better."; } },
        { label: "Quick patch (+40 health)", price: 40, blocked: healthy, run: () => { h.heal(40); return "Patched up."; } },
      ];
    }
    case "police": {
      const stars = h.wantedStars();
      return [
        {
          label: stars > 0 ? `Pay off the desk sergeant (${stars} star${stars > 1 ? "s" : ""})` : "Pay off the desk sergeant",
          price: stars * 300,
          blocked: stars > 0 ? undefined : "You are not wanted",
          run: () => {
            h.clearWanted();
            return "The sergeant looks the other way. Wanted level cleared.";
          },
        },
      ];
    }
    case "mart": {
      const healthy = h.health() >= 99 ? "You are healthy" : undefined;
      return [
        { label: "Energy drink (+25 health)", price: 20, blocked: healthy, run: () => { h.heal(25); return "Refreshing."; } },
        { label: "Sandwich (+15 health)", price: 12, blocked: healthy, run: () => { h.heal(15); return "Tasty."; } },
        { label: "Nitro refill (current vehicle)", price: 30, run: () => { h.refillNitro(); return "Nitro tank refilled."; } },
      ];
    }
    case "cycles": {
      const bike = (specId: string, label: string, price: number): Offer => ({
        label,
        price,
        run: () => {
          if (h.spawnBike(specId)) return "Your new ride is waiting outside.";
          h.earn(price);
          return "No space outside. You were refunded.";
        },
      });
      return [
        bike("nexora-bmx", "BMX bicycle", 80),
        bike("nexora-scrambler", "Scrambler dirt bike", 900),
        bike("nexora-viper", "Viper sport bike", 1500),
      ];
    }
  }
}

export function openShop(id: string, host: ShopHost, dialog: DialogUI, close: () => void, note = ""): void {
  const shop = SHOPS[id];
  const place = SERVICE_LANDMARKS.find((l) => l.id === id);
  if (!shop || !place) {
    close();
    return;
  }
  const offers = offersFor(shop.kind, host);
  const options: DialogOption[] = offers.map((offer) => ({
    label: offer.blocked
      ? `${offer.label}  -  ${offer.blocked}`
      : offer.price > 0
        ? `${offer.label}  -  $${offer.price}`
        : offer.label,
    primary: !offer.blocked,
    onSelect: () => {
      if (offer.blocked) {
        host.toast(offer.blocked);
        return;
      }
      if (!host.spend(offer.price)) {
        host.toast("Not enough money");
        return;
      }
      const message = offer.run();
      host.toast(message);
      openShop(id, host, dialog, close, message);
    },
  }));
  options.push({ label: "Leave", onSelect: close });
  dialog.show({
    place: place.title,
    speaker: shop.staff,
    role: shop.role,
    color: place.color,
    text: `${note || shop.greeting}  Money: $${host.money()}`,
    options,
  });
}

// ---------------------------------------------------------------------- markers and triggers

function beacon(hexColor: number): THREE.Group {
  const group = new THREE.Group();
  const color = new THREE.Color(hexColor).multiplyScalar(2.2);
  const columnGeometry = new THREE.CylinderGeometry(2.4, 2.4, 40, 20, 1, true);
  columnGeometry.translate(0, 20, 0);
  const column = new THREE.Mesh(
    columnGeometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const ringGeometry = new THREE.RingGeometry(2.0, 2.9, 32);
  ringGeometry.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(
    ringGeometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.position.y = 0.15;
  group.add(column, ring);
  return group;
}

/** Green door markers. Stepping on one on foot opens the shop dialog. */
export class ShopManager {
  private readonly beacons: THREE.Group[] = [];
  private latched = false;
  private pulse = 0;

  constructor(
    scene: THREE.Scene,
    private readonly onEnter: (id: string) => void,
  ) {
    for (const l of SERVICE_LANDMARKS) {
      const b = beacon(0x4cff7a);
      b.position.set(l.doorX, 0, l.doorZ);
      scene.add(b);
      this.beacons.push(b);
    }
  }

  update(dt: number, px: number, pz: number, onFoot: boolean, busy: boolean): void {
    this.pulse += dt;
    const opacity = 0.2 + 0.08 * Math.sin(this.pulse * 3);
    for (const b of this.beacons) {
      const column = b.children[0] as THREE.Mesh;
      (column.material as THREE.MeshBasicMaterial).opacity = opacity;
    }

    let near: string | null = null;
    let anyClose = false;
    for (const l of SERVICE_LANDMARKS) {
      const d = Math.hypot(px - l.doorX, pz - l.doorZ);
      if (d < 3.6) near = l.id;
      if (d < 12) anyClose = true;
    }
    if (!anyClose) this.latched = false;
    if (near && onFoot && !busy && !this.latched) {
      this.latched = true;
      this.onEnter(near);
    }
  }

  nearby(px: number, pz: number): string | null {
    for (const l of SERVICE_LANDMARKS) {
      if (Math.hypot(px - l.doorX, pz - l.doorZ) < 16) return l.title;
    }
    return null;
  }

  markers(): MinimapMarker[] {
    return SERVICE_LANDMARKS.map((l) => ({ x: l.doorX, z: l.doorZ, color: "#4cff7a", size: 3.5 }));
  }
}