import type { LandmarkDef } from "./Landmarks";

export type TownTheme = "mining" | "suburb" | "alpine" | "beach" | "desert" | "airport" | "farm";

export interface TownDef {
  id: string;
  name: string;
  cx: number;
  cz: number;
  theme: TownTheme;
  ground: number;
  groundRadius: number;
  /** Direction of travel when the highway enters the town. */
  entryDx: number;
  entryDz: number;
  hq: string;
  depot?: string;
}

export const TOWN_HALF = 200;

export const TOWNS: readonly TownDef[] = [
  { id: "ironvale", name: "IRONVALE", cx: 0, cz: -1900, theme: "mining", ground: 0x6f6a60, groundRadius: 520, entryDx: 0, entryDz: -1, hq: "mine", depot: "smelter" },
  { id: "sunridge", name: "SUNRIDGE", cx: -1700, cz: -1500, theme: "suburb", ground: 0x3f7a40, groundRadius: 520, entryDx: 0, entryDz: -1, hq: "estate", depot: "club" },
  { id: "pinecrest", name: "PINECREST", cx: -2300, cz: 250, theme: "alpine", ground: 0xe8eef2, groundRadius: 560, entryDx: -1, entryDz: 0, hq: "lodge", depot: "outfit" },
  { id: "palmbay", name: "PALMBAY", cx: -1500, cz: 1800, theme: "beach", ground: 0xd8c690, groundRadius: 560, entryDx: 0, entryDz: 1, hq: "surf", depot: "pier" },
  { id: "redmesa", name: "REDMESA", cx: 400, cz: 2300, theme: "desert", ground: 0xc08a4a, groundRadius: 600, entryDx: 0, entryDz: 1, hq: "refinery", depot: "diner" },
  { id: "eastgate", name: "EASTGATE", cx: 2100, cz: 1500, theme: "airport", ground: 0x59704a, groundRadius: 520, entryDx: 1, entryDz: 0, hq: "airfield", depot: "tech" },
  { id: "cedarfalls", name: "CEDAR FALLS", cx: 1000, cz: -2000, theme: "suburb", ground: 0x4b8a45, groundRadius: 520, entryDx: 0, entryDz: -1, hq: "sawmill" },
  { id: "highland", name: "HIGHLAND RANCH", cx: 1900, cz: -1200, theme: "farm", ground: 0x7a9a45, groundRadius: 560, entryDx: 1, entryDz: 0, hq: "ranch" },
  { id: "copperridge", name: "COPPER RIDGE", cx: 1200, cz: 2100, theme: "mining", ground: 0x8a6a4a, groundRadius: 520, entryDx: 0, entryDz: 1, hq: "copper" },
  { id: "sunsetbay", name: "SUNSET BAY", cx: -600, cz: 2300, theme: "beach", ground: 0xd8c690, groundRadius: 560, entryDx: 0, entryDz: 1, hq: "dive" },
  { id: "dustwell", name: "DUSTWELL", cx: -2200, cz: 1200, theme: "desert", ground: 0xc9985a, groundRadius: 580, entryDx: -1, entryDz: 0, hq: "garage" },
  { id: "lakeview", name: "LAKEVIEW", cx: -2300, cz: -700, theme: "suburb", ground: 0x3f7a40, groundRadius: 520, entryDx: -1, entryDz: 0, hq: "realty" },
  { id: "oakhurst", name: "OAKHURST", cx: -1000, cz: -2000, theme: "farm", ground: 0x6a8f3a, groundRadius: 560, entryDx: 0, entryDz: -1, hq: "farm" },
];

interface Info {
  id: string;
  title: string;
  subtitle: string;
  icon: LandmarkDef["icon"];
  color: string;
  h: number;
}

const INFO: Readonly<Record<string, { hq: Info; depot?: Info }>> = {
  ironvale: {
    hq: { id: "mine", title: "Ironvale Mining Co.", subtitle: "Ore, steel and hard work", icon: "mine", color: "#6c7a89", h: 24 },
    depot: { id: "smelter", title: "Ironvale Smelter", subtitle: "Hot metal daily", icon: "mine", color: "#a04000", h: 22 },
  },
  sunridge: {
    hq: { id: "estate", title: "Sunridge Estates", subtitle: "Homes with a view", icon: "home", color: "#2e8b57", h: 20 },
    depot: { id: "club", title: "Sunridge Country Club", subtitle: "Members and guests", icon: "hotel", color: "#4b6cb7", h: 16 },
  },
  pinecrest: {
    hq: { id: "lodge", title: "Pinecrest Lodge", subtitle: "Warm beds, cold slopes", icon: "ski", color: "#2874a6", h: 22 },
    depot: { id: "outfit", title: "Summit Outfitters", subtitle: "Gear for the mountain", icon: "ski", color: "#7d3c98", h: 16 },
  },
  palmbay: {
    hq: { id: "surf", title: "Palmbay Surf Shack", subtitle: "Boards and good vibes", icon: "palm", color: "#17a589", h: 14 },
    depot: { id: "pier", title: "Palmbay Pier Cafe", subtitle: "Fresh seafood", icon: "yacht", color: "#e67e22", h: 12 },
  },
  redmesa: {
    hq: { id: "refinery", title: "Redmesa Oil Co.", subtitle: "Black gold since 1952", icon: "oil", color: "#b9770e", h: 22 },
    depot: { id: "diner", title: "Mesa Roadhouse", subtitle: "Burgers and bikers", icon: "pizza", color: "#c0392b", h: 12 },
  },
  eastgate: {
    hq: { id: "airfield", title: "Eastgate Air Terminal", subtitle: "Flights and freight", icon: "plane", color: "#2e86c1", h: 26 },
    depot: { id: "tech", title: "Eastgate Tech Labs", subtitle: "Tomorrow, today", icon: "race", color: "#884ea0", h: 30 },
  },
  cedarfalls: {
    hq: { id: "sawmill", title: "Cedar Falls Sawmill", subtitle: "Timber since 1948", icon: "mine", color: "#8d6e3f", h: 20 },
  },
  highland: {
    hq: { id: "ranch", title: "Highland Ranch", subtitle: "Beef, hay and horses", icon: "home", color: "#a0522d", h: 16 },
  },
  copperridge: {
    hq: { id: "copper", title: "Copper Ridge Smelting", subtitle: "Red metal, green profits", icon: "mine", color: "#b5651d", h: 24 },
  },
  sunsetbay: {
    hq: { id: "dive", title: "Sunset Dive Center", subtitle: "Wrecks and reefs", icon: "palm", color: "#1abc9c", h: 14 },
  },
  dustwell: {
    hq: { id: "garage", title: "Dustwell Garage", subtitle: "We fix anything with wheels", icon: "race", color: "#d35400", h: 14 },
  },
  lakeview: {
    hq: { id: "realty", title: "Lakeview Realty", subtitle: "Waterfront dreams", icon: "home", color: "#2980b9", h: 18 },
  },
  oakhurst: {
    hq: { id: "farm", title: "Oakhurst Farm Co-op", subtitle: "Fresh from the field", icon: "home", color: "#27ae60", h: 14 },
  },
};

/** The HQ sits east/north of the main crossing facing west, the depot opposite it facing east. */
function make(town: TownDef, info: Info, hq: boolean): LandmarkDef {
  const k = hq ? 1 : -1;
  return {
    id: info.id,
    title: info.title,
    subtitle: info.subtitle,
    icon: info.icon,
    color: info.color,
    x: town.cx + k * 31,
    z: town.cz + k * 50,
    w: 36,
    d: 36,
    h: info.h,
    face: hq ? "-x" : "+x",
    doorX: town.cx + k * 11,
    doorZ: town.cz + k * 50,
    city: false,
  };
}

export const TOWN_LANDMARKS: readonly LandmarkDef[] = TOWNS.flatMap((town) => {
  const info = INFO[town.id];
  const list = [make(town, info.hq, true)];
  if (info.depot) list.push(make(town, info.depot, false));
  return list;
});