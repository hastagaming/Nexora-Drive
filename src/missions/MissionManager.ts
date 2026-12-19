import * as THREE from "three";
import type { MinimapMarker } from "../ui/Minimap";
import { landmarkById } from "../world/Landmarks";
import { isOnBridge } from "../world/MapData";

export type ObjectiveKind = "reach" | "pickup" | "enter" | "drift" | "speed" | "evade";

export interface Objective {
  kind: ObjectiveKind;
  label: string;
  landmark?: string;
  x?: number;
  z?: number;
  radius?: number;
  target?: number;
  bridge?: boolean;
}

export interface MissionDef {
  id: string;
  title: string;
  startLandmark: string;
  timeLimit: number;
  reward: number;
  startHeat: number;
  objectives: Objective[];
}

export interface Boss {
  name: string;
  role: string;
  greeting: string;
  ask: string;
}

export const BOSSES: Readonly<Record<string, Boss>> = {
  pizza: { name: "Luigi Rossi", role: "Owner, Mama's Pizza", greeting: "Welcome to Mama's Pizza! Take a seat. What can I do for you?", ask: "Work? Ha! Always. My delivery boys quit again. Pick whatever suits you." },
  taxi: { name: "Dewi Anggraini", role: "Dispatcher, Metro Taxi", greeting: "Metro Taxi dispatch. Are you here for a ride or for something else?", ask: "We are short on drivers tonight. Passengers do not like waiting, so keep it quick." },
  drift: { name: "Kenji Tanaka", role: "Founder, Drift Club", greeting: "Hey, newcomer. Nobody enters the Drift Club without burning some rubber.", ask: "You want to prove yourself? Show me smoke, angle and style." },
  turbo: { name: "Bima Pratama", role: "Chief Mechanic, Turbo Works", greeting: "Turbo Works. If it has wheels I can make it faster. What brings you in?", ask: "I organise street time trials. The faster you finish, the happier I am." },
  speedhq: { name: "Rina Saputra", role: "Manager, Harbor Racing HQ", greeting: "Harbor Racing HQ. We time everything that goes over the bridge.", ask: "We always need testers with a steady hand and a heavy foot." },
  bank: { name: "Mr. Hartono", role: "Branch Manager, Nexora Bank", greeting: "Good day. Please keep your voice down. How may I assist you?", ask: "I might have jobs that are not exactly on the books. Discretion is required." },
  hotel: { name: "Adrian Wibowo", role: "Concierge, Harbor Hotel", greeting: "Welcome to the Harbor Hotel. Our guests expect perfection.", ask: "Our guests have errands that need a reliable driver. Tips are generous." },
  casino: { name: "Vincent Lau", role: "Owner, Neon Casino", greeting: "The house always wins. But you look like someone who can be useful.", ask: "Special errands for special people. Do not ask questions and do not be late." },
  yacht: { name: "Captain Marlow", role: "Harbour Master, Yacht Club", greeting: "Ahoy. Members only, but I could use a hand on land.", ask: "Cargo comes and goes at odd hours. Do it fast and keep it quiet." },
  mine: { name: "Gustav Brandt", role: "Foreman, Ironvale Mining Co.", greeting: "Mind the dust. Ironvale does not stop for visitors, so state your business.", ask: "Ore piles up faster than my trucks can clear it. Haul it, race it, or deliver it - your call." },
  estate: { name: "Margaret Hale", role: "Agent, Sunridge Estates", greeting: "Welcome to Sunridge. Every house here has a story and a very good view.", ask: "Clients are waiting and my driver is late again. Can you help me out?" },
  lodge: { name: "Olaf Berg", role: "Manager, Pinecrest Lodge", greeting: "Come in from the cold! Pinecrest Lodge is warm and the coffee is hot.", ask: "Guests, supplies and a few favours - the mountain keeps me busy. Interested?" },
  surf: { name: "Kai Nakoa", role: "Owner, Palmbay Surf Shack", greeting: "Aloha! Surf is up and so is my delivery list. What do you need?", ask: "Boards to deliver, customers to pick up, and the coast road is calling. Take your pick." },
  refinery: { name: "Tex Calloway", role: "Boss, Redmesa Oil Co.", greeting: "Mind the fumes, friend. Time is money and money is oil.", ask: "I have runs that pay well and questions that go unanswered. Which one do you want?" },
  airfield: { name: "Captain Reyes", role: "Chief, Eastgate Air Terminal", greeting: "Eastgate Air Terminal. Flights wait for nobody, and neither do I.", ask: "Cargo, VIPs and the odd speed record. Choose a job and keep to the schedule." },
  sawmill: { name: "Hans Becker", role: "Owner, Cedar Falls Sawmill", greeting: "Cedar Falls Sawmill. Mind the sawdust, it gets everywhere.", ask: "Logs pile up and customers wait. Haul, race or run - whatever pays." },
  ranch: { name: "Rosa Delgado", role: "Owner, Highland Ranch", greeting: "Welcome to Highland Ranch. Wipe your boots, friend.", ask: "Cattle, feed and a few favours. Pick the job that fits you." },
  copper: { name: "Silas Reed", role: "Foreman, Copper Ridge Smelting", greeting: "Copper Ridge. Hot, loud and always hiring drivers.", ask: "Metal needs moving and some of it needs moving quietly. Interested?" },
  dive: { name: "Nia Folau", role: "Instructor, Sunset Dive Center", greeting: "Welcome to Sunset Bay! Ready to see what is under the waves?", ask: "I need gear delivered and divers fetched. The coast road does the rest." },
  garage: { name: "Rudi Hartanto", role: "Mechanic, Dustwell Garage", greeting: "Dustwell Garage. If it rolls, I can fix it. What do you need?", ask: "Parts to deliver, engines to test, and a few jobs that do not get written down." },
  realty: { name: "Clara Wenzel", role: "Agent, Lakeview Realty", greeting: "Lakeview Realty. Waterfront or hillside, I have it.", ask: "Buyers want viewings and sellers want drama. Take a job and charm someone." },
  farm: { name: "Joko Susanto", role: "Manager, Oakhurst Farm Co-op", greeting: "Oakhurst Co-op. Fresh crates, early starts, honest work.", ask: "Deliveries do not make themselves. Which run do you want today?" },
};

const reach = (label: string, landmark: string, radius = 26): Objective => ({ kind: "reach", label, landmark, radius });
const enter = (label: string, landmark: string): Objective => ({ kind: "enter", label, landmark });
const pickup = (label: string, landmark: string): Objective => ({ kind: "pickup", label, landmark, radius: 18 });
const fast = (label: string, target: number, bridge = false): Objective => ({ kind: "speed", label, target, bridge });
const slide = (label: string, target: number): Objective => ({ kind: "drift", label, target });
const evade = (): Objective => ({ kind: "evade", label: "Lose the police" });

/** Each job is handed out by the person inside the starting building. */
export const MISSIONS: readonly MissionDef[] = [
  { id: "pizza-run", title: "Pizza Run", startLandmark: "pizza", timeLimit: 220, reward: 450, startHeat: 0, objectives: [reach("Drive the pizza to the Harbor Hotel", "hotel", 28), enter("Walk into the hotel lobby", "hotel")] },
  { id: "lunch-rush", title: "Lunch Rush", startLandmark: "pizza", timeLimit: 150, reward: 400, startHeat: 0, objectives: [reach("Drop order 1 at Metro Taxi HQ", "taxi"), reach("Drop order 2 at Nexora Bank", "bank"), reach("Drop order 3 at Turbo Works", "turbo")] },
  { id: "taxi-fare", title: "Taxi Fare", startLandmark: "taxi", timeLimit: 260, reward: 600, startHeat: 0, objectives: [pickup("Pick up the passenger at Nexora Bank", "bank"), reach("Drive the passenger to the Yacht Club", "yacht", 28), enter("Walk the passenger to the club door", "yacht")] },
  { id: "night-shift", title: "Night Shift", startLandmark: "taxi", timeLimit: 240, reward: 650, startHeat: 0, objectives: [pickup("Pick up a VIP at Harbor Racing HQ", "speedhq"), reach("Take the VIP to the Neon Casino", "casino", 30), enter("Walk the VIP inside", "casino")] },
  { id: "drift-club", title: "Drift Club", startLandmark: "drift", timeLimit: 120, reward: 500, startHeat: 0, objectives: [slide("Score 2500 drift points", 2500), enter("Return to the Drift Club entrance", "drift")] },
  { id: "drift-master", title: "Drift Master", startLandmark: "drift", timeLimit: 150, reward: 800, startHeat: 0, objectives: [slide("Score 5000 drift points", 5000), enter("Report back to Kenji", "drift")] },
  { id: "downtown-sprint", title: "Downtown Sprint", startLandmark: "turbo", timeLimit: 150, reward: 550, startHeat: 0, objectives: [reach("Checkpoint 1: Harbor Racing HQ", "speedhq"), reach("Checkpoint 2: Metro Taxi HQ", "taxi"), reach("Checkpoint 3: Mama's Pizza", "pizza"), reach("Finish at Turbo Works", "turbo")] },
  { id: "night-circuit", title: "Night Circuit", startLandmark: "turbo", timeLimit: 170, reward: 750, startHeat: 0, objectives: [reach("Checkpoint 1: Drift Club", "drift"), reach("Checkpoint 2: Harbor Racing HQ", "speedhq"), reach("Checkpoint 3: Metro Taxi HQ", "taxi"), reach("Checkpoint 4: Mama's Pizza", "pizza"), reach("Finish at Turbo Works", "turbo")] },
  { id: "bridge-run", title: "Bridge Run", startLandmark: "speedhq", timeLimit: 160, reward: 700, startHeat: 0, objectives: [fast("Hit 170 km/h on the Harbor Bridge", 170, true), reach("Cross to the island: Neon Casino", "casino", 30), enter("Walk into the casino", "casino")] },
  { id: "island-sprint", title: "Island Sprint", startLandmark: "speedhq", timeLimit: 130, reward: 650, startHeat: 0, objectives: [fast("Hit 150 km/h on the Harbor Bridge", 150, true), reach("Race on to the Yacht Club", "yacht", 30), enter("Step inside the Yacht Club", "yacht")] },
  { id: "bank-job", title: "Bank Job", startLandmark: "bank", timeLimit: 150, reward: 1000, startHeat: 3, objectives: [reach("Run to the Yacht Club", "yacht", 30), evade()] },
  { id: "getaway", title: "Getaway Driver", startLandmark: "bank", timeLimit: 140, reward: 900, startHeat: 2, objectives: [reach("Get to the Harbor Hotel", "hotel", 30), evade()] },
  { id: "valet-run", title: "Valet Run", startLandmark: "hotel", timeLimit: 260, reward: 600, startHeat: 0, objectives: [pickup("Pick up the guest at Metro Taxi HQ", "taxi"), reach("Drive the guest back to the hotel", "hotel", 30), enter("Escort the guest to the lobby", "hotel")] },
  { id: "cash-transfer", title: "Cash Transfer", startLandmark: "casino", timeLimit: 220, reward: 700, startHeat: 0, objectives: [reach("Collect the cash at Nexora Bank", "bank"), reach("Bring it to the Neon Casino", "casino", 30), enter("Hand it to Vincent", "casino")] },
  { id: "dock-delivery", title: "Dock Delivery", startLandmark: "yacht", timeLimit: 240, reward: 550, startHeat: 0, objectives: [reach("Pick up the crate at Harbor Racing HQ", "speedhq"), reach("Deliver it to the Yacht Club", "yacht", 30), enter("Hand over the crate", "yacht")] },
  { id: "smuggler-run", title: "Smuggler Run", startLandmark: "yacht", timeLimit: 160, reward: 1100, startHeat: 3, objectives: [reach("Flee to the Drift Club", "drift", 30), evade()] },

  // Ironvale
  { id: "ore-haul", title: "Ore Haul", startLandmark: "mine", timeLimit: 340, reward: 1500, startHeat: 0, objectives: [reach("Haul the ore to Redmesa Oil Co.", "refinery", 30), enter("Sign the delivery slip at the refinery", "refinery")] },
  { id: "quarry-sprint", title: "Quarry Sprint", startLandmark: "mine", timeLimit: 150, reward: 750, startHeat: 0, objectives: [fast("Reach 160 km/h on the open road", 160), reach("Race on to the Ironvale Smelter", "smelter"), enter("Report to the smelter", "smelter")] },
  { id: "blasting-run", title: "Blasting Run", startLandmark: "mine", timeLimit: 330, reward: 1300, startHeat: 2, objectives: [reach("Deliver the charges to Sunridge Estates", "estate", 30), evade()] },

  // Sunridge
  { id: "house-hunter", title: "House Hunter", startLandmark: "estate", timeLimit: 360, reward: 1000, startHeat: 0, objectives: [pickup("Pick up the client at the Country Club", "club"), reach("Drive the client to the Harbor Hotel", "hotel", 30), enter("Show the client the lobby", "hotel")] },
  { id: "contract-run", title: "Contract Run", startLandmark: "estate", timeLimit: 320, reward: 1100, startHeat: 0, objectives: [reach("Deliver the contract to Pinecrest Lodge", "lodge", 30), enter("Hand it to Olaf", "lodge")] },
  { id: "mansion-drift", title: "Mansion Drift", startLandmark: "estate", timeLimit: 150, reward: 650, startHeat: 0, objectives: [slide("Impress the neighbours: 3500 drift points", 3500), enter("Return to the estate office", "estate")] },

  // Pinecrest
  { id: "ski-shuttle", title: "Ski Shuttle", startLandmark: "lodge", timeLimit: 420, reward: 1400, startHeat: 0, objectives: [pickup("Pick up the skiers at Summit Outfitters", "outfit"), reach("Drive them to Palmbay", "surf", 30), enter("Drop them at the Surf Shack", "surf")] },
  { id: "mountain-run", title: "Mountain Run", startLandmark: "lodge", timeLimit: 260, reward: 1000, startHeat: 0, objectives: [fast("Hit 150 km/h on the mountain road", 150), reach("Finish at Sunridge Estates", "estate", 30)] },
  { id: "snow-drift", title: "Snow Drift", startLandmark: "lodge", timeLimit: 150, reward: 650, startHeat: 0, objectives: [slide("Score 3000 drift points in the snow", 3000), enter("Show off at Summit Outfitters", "outfit")] },

  // Palmbay
  { id: "board-delivery", title: "Board Delivery", startLandmark: "surf", timeLimit: 420, reward: 1600, startHeat: 0, objectives: [reach("Deliver boards to the Yacht Club", "yacht", 30), enter("Hand them over at the club", "yacht")] },
  { id: "beach-cruiser", title: "Beach Cruiser", startLandmark: "surf", timeLimit: 120, reward: 500, startHeat: 0, objectives: [slide("Cruise the beach road: 2000 drift points", 2000), enter("Park at the Pier Cafe", "pier")] },
  { id: "sunset-taxi", title: "Sunset Taxi", startLandmark: "surf", timeLimit: 420, reward: 1300, startHeat: 0, objectives: [pickup("Pick up a customer at the Pier Cafe", "pier"), reach("Take them to the Neon Casino", "casino", 30), enter("Walk them inside", "casino")] },

  // Redmesa
  { id: "crude-run", title: "Crude Run", startLandmark: "refinery", timeLimit: 340, reward: 1500, startHeat: 0, objectives: [reach("Take the samples to Ironvale Mining Co.", "mine", 30), enter("Hand them to Gustav", "mine")] },
  { id: "roadhouse-burn", title: "Roadhouse Burn", startLandmark: "refinery", timeLimit: 160, reward: 800, startHeat: 0, objectives: [slide("Burn rubber: 4000 drift points", 4000), enter("Meet the bikers at the Roadhouse", "diner")] },
  { id: "oil-money", title: "Oil Money", startLandmark: "refinery", timeLimit: 300, reward: 1800, startHeat: 3, objectives: [reach("Run to the Eastgate Air Terminal", "airfield", 30), evade()] },

  // Eastgate
  { id: "cargo-express", title: "Cargo Express", startLandmark: "airfield", timeLimit: 380, reward: 1500, startHeat: 0, objectives: [pickup("Collect the cargo at Eastgate Tech Labs", "tech"), reach("Rush it to the Harbor Hotel", "hotel", 30), enter("Deliver it to the concierge", "hotel")] },
  { id: "runway-sprint", title: "Runway Sprint", startLandmark: "airfield", timeLimit: 240, reward: 1200, startHeat: 0, objectives: [fast("Hit 200 km/h on the expressway", 200), reach("Finish at Redmesa Oil Co.", "refinery", 30)] },
  { id: "vip-flight", title: "VIP Flight", startLandmark: "airfield", timeLimit: 420, reward: 1700, startHeat: 0, objectives: [pickup("Pick up the VIP at the Neon Casino", "casino"), reach("Drive the VIP to the terminal", "airfield", 30), enter("Escort the VIP to the gate", "airfield")] },

  // Cedar Falls
  { id: "timber-haul", title: "Timber Haul", startLandmark: "sawmill", timeLimit: 300, reward: 1200, startHeat: 0, objectives: [reach("Deliver the timber to Ironvale Mining Co.", "mine", 30), enter("Sign for it at the mine", "mine")] },
  { id: "falls-sprint", title: "Falls Sprint", startLandmark: "sawmill", timeLimit: 240, reward: 900, startHeat: 0, objectives: [fast("Hit 160 km/h on the open road", 160), reach("Finish at Highland Ranch", "ranch", 30)] },
  { id: "log-escape", title: "Log Truck Escape", startLandmark: "sawmill", timeLimit: 330, reward: 1300, startHeat: 2, objectives: [reach("Run to the Oakhurst Farm Co-op", "farm", 30), evade()] },
  // Highland Ranch
  { id: "cattle-run", title: "Cattle Run", startLandmark: "ranch", timeLimit: 380, reward: 1300, startHeat: 0, objectives: [reach("Take the cattle papers to Copper Ridge Smelting", "copper", 30), enter("Hand them to the foreman", "copper")] },
  { id: "harvest-drift", title: "Harvest Drift", startLandmark: "ranch", timeLimit: 140, reward: 600, startHeat: 0, objectives: [slide("Tear up the stubble: 3000 drift points", 3000), enter("Return to the ranch house", "ranch")] },
  { id: "hay-express", title: "Hay Express", startLandmark: "ranch", timeLimit: 420, reward: 1400, startHeat: 0, objectives: [pickup("Pick up the feed order at the Eastgate Air Terminal", "airfield"), reach("Bring it back to Highland Ranch", "ranch", 30), enter("Unload at the ranch house", "ranch")] },
  // Copper Ridge
  { id: "copper-run", title: "Copper Run", startLandmark: "copper", timeLimit: 360, reward: 1400, startHeat: 0, objectives: [reach("Deliver copper to the Eastgate Air Terminal", "airfield", 30), enter("Load it onto the plane", "airfield")] },
  { id: "ridge-sprint", title: "Ridge Sprint", startLandmark: "copper", timeLimit: 240, reward: 1000, startHeat: 0, objectives: [fast("Hit 170 km/h on the ridge road", 170), reach("Finish at Redmesa Oil Co.", "refinery", 30)] },
  { id: "saloon-escape", title: "Saloon Escape", startLandmark: "copper", timeLimit: 330, reward: 1700, startHeat: 3, objectives: [reach("Hide out at Sunset Dive Center", "dive", 30), evade()] },
  // Sunset Bay
  { id: "reef-delivery", title: "Reef Delivery", startLandmark: "dive", timeLimit: 300, reward: 1100, startHeat: 0, objectives: [reach("Deliver the dive gear to Palmbay Surf Shack", "surf", 30), enter("Hand it over at the shack", "surf")] },
  { id: "sunset-drift", title: "Sunset Drift", startLandmark: "dive", timeLimit: 130, reward: 550, startHeat: 0, objectives: [slide("Drift the beach road: 2500 points", 2500), enter("Back to the dive center", "dive")] },
  { id: "night-dive", title: "Night Dive", startLandmark: "dive", timeLimit: 340, reward: 1200, startHeat: 0, objectives: [pickup("Pick up a diver at Mesa Roadhouse", "diner"), reach("Drive the diver back to Sunset Bay", "dive", 30), enter("Walk the diver inside", "dive")] },
  // Dustwell
  { id: "parts-run", title: "Parts Run", startLandmark: "garage", timeLimit: 340, reward: 1250, startHeat: 0, objectives: [reach("Deliver the engine parts to Pinecrest Lodge", "lodge", 30), enter("Hand them to Olaf", "lodge")] },
  { id: "tune-up-test", title: "Tune-up Test", startLandmark: "garage", timeLimit: 200, reward: 800, startHeat: 0, objectives: [fast("Test the tune-up at 180 km/h", 180), reach("Return to Dustwell Garage", "garage", 30), enter("Report to the mechanic", "garage")] },
  { id: "chop-shop", title: "Chop Shop", startLandmark: "garage", timeLimit: 330, reward: 1700, startHeat: 3, objectives: [reach("Dump the car at Lakeview Realty", "realty", 30), evade()] },
  // Lakeview
  { id: "open-house", title: "Open House", startLandmark: "realty", timeLimit: 340, reward: 1100, startHeat: 0, objectives: [pickup("Pick up the buyer at Sunridge Estates", "estate"), reach("Drive the buyer to Lakeview Realty", "realty", 30), enter("Show the buyer inside", "realty")] },
  { id: "lake-sprint", title: "Lake Sprint", startLandmark: "realty", timeLimit: 240, reward: 900, startHeat: 0, objectives: [fast("Hit 150 km/h along the lake", 150), reach("Finish at Dustwell Garage", "garage", 30)] },
  { id: "mansion-flip", title: "Mansion Flip", startLandmark: "realty", timeLimit: 150, reward: 700, startHeat: 0, objectives: [slide("Show off the driveway: 3500 drift points", 3500), enter("Return to the realty office", "realty")] },
  // Oakhurst
  { id: "market-day", title: "Market Day", startLandmark: "farm", timeLimit: 300, reward: 1000, startHeat: 0, objectives: [reach("Deliver the crates to Cedar Falls Sawmill", "sawmill", 30), enter("Get them signed for", "sawmill")] },
  { id: "tractor-drift", title: "Tractor Drift", startLandmark: "farm", timeLimit: 130, reward: 550, startHeat: 0, objectives: [slide("Race the tractor: 2500 drift points", 2500), enter("Back to the co-op", "farm")] },
  { id: "organic-express", title: "Organic Express", startLandmark: "farm", timeLimit: 400, reward: 1400, startHeat: 0, objectives: [pickup("Pick up the organic order at Highland Ranch", "ranch"), reach("Bring it to Oakhurst Farm Co-op", "farm", 30), enter("Unload at the co-op", "farm")] },
];

export interface MissionCallbacks {
  onOffer(landmarkId: string): void;
  onStart(def: MissionDef): void;
  onObjective(label: string): void;
  onComplete(def: MissionDef, reward: number, seconds: number): void;
  onFail(def: MissionDef, reason: string): void;
}

export interface MissionPlayerState {
  x: number;
  z: number;
  speedKmh: number;
  driving: boolean;
  onFoot: boolean;
  driftDelta: number;
  stars: number;
}

export interface MissionInfo {
  title: string;
  objective: string;
  timeLeft: number;
  progress: string;
  distance: number | null;
  targetX: number | null;
  targetZ: number | null;
}

const START_RADIUS = 3.6;

function targetOf(obj: Objective): { x: number; z: number } | null {
  if (obj.landmark) {
    const l = landmarkById(obj.landmark);
    return { x: l.doorX, z: l.doorZ };
  }
  if (obj.x !== undefined && obj.z !== undefined) return { x: obj.x, z: obj.z };
  return null;
}

function createBeacon(hexColor: number): THREE.Group {
  const group = new THREE.Group();
  const color = new THREE.Color(hexColor).multiplyScalar(2.2);
  const columnGeometry = new THREE.CylinderGeometry(3, 3, 60, 24, 1, true);
  columnGeometry.translate(0, 30, 0);
  const column = new THREE.Mesh(
    columnGeometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const ringGeometry = new THREE.RingGeometry(2.6, 3.6, 40);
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

export class MissionManager {
  private active: MissionDef | null = null;
  private objIndex = 0;
  private timeLeft = 0;
  private elapsed = 0;
  private progress = 0;
  private hold = 0;
  private cooldown = 0;
  private pulse = 0;
  private lastSpeed = 0;
  private lastX = 0;
  private lastZ = 0;
  private latched = false;
  private completed = new Set<string>();

  private readonly hosts: string[];
  private readonly starts: THREE.Group[] = [];
  private readonly objectiveBeacon = createBeacon(0x33e6ff);

  constructor(
    scene: THREE.Scene,
    private readonly callbacks: MissionCallbacks,
  ) {
    this.hosts = [...new Set(MISSIONS.map((m) => m.startLandmark))];
    for (const id of this.hosts) {
      const door = landmarkById(id);
      const beacon = createBeacon(0xffc933);
      beacon.position.set(door.doorX, 0, door.doorZ);
      scene.add(beacon);
      this.starts.push(beacon);
    }
    this.objectiveBeacon.visible = false;
    scene.add(this.objectiveBeacon);
  }

  get activeMission(): MissionDef | null {
    return this.active;
  }

  isDone(id: string): boolean {
    return this.completed.has(id);
  }

  missionsFor(landmarkId: string): MissionDef[] {
    return MISSIONS.filter((m) => m.startLandmark === landmarkId);
  }

  setCompleted(ids: readonly string[]): void {
    this.completed = new Set(ids);
  }

  completedIds(): string[] {
    return [...this.completed];
  }

  nearbyStart(x: number, z: number): string | null {
    if (this.active) return null;
    for (const id of this.hosts) {
      const door = landmarkById(id);
      if (Math.hypot(x - door.doorX, z - door.doorZ) < 16) return id;
    }
    return null;
  }

  dismissOffer(): void {
    this.cooldown = 2;
  }

  start(def: MissionDef): void {
    this.active = def;
    this.objIndex = 0;
    this.timeLeft = def.timeLimit;
    this.elapsed = 0;
    this.callbacks.onStart(def);
    this.setupObjective();
  }

  update(dt: number, p: MissionPlayerState): void {
    this.pulse += dt;
    this.lastX = p.x;
    this.lastZ = p.z;
    const opacity = 0.22 + 0.1 * Math.sin(this.pulse * 3);
    for (const beacon of this.starts) {
      beacon.visible = this.active === null;
      const column = beacon.children[0] as THREE.Mesh;
      (column.material as THREE.MeshBasicMaterial).opacity = opacity;
    }

    if (!this.active) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      let near: string | null = null;
      let anyClose = false;
      for (const id of this.hosts) {
        const door = landmarkById(id);
        const d = Math.hypot(p.x - door.doorX, p.z - door.doorZ);
        if (d < START_RADIUS) near = id;
        if (d < 12) anyClose = true;
      }
      if (!anyClose) this.latched = false;
      if (near && p.onFoot && !this.latched && this.cooldown <= 0 && p.stars === 0) {
        this.latched = true;
        this.callbacks.onOffer(near);
      }
      return;
    }
    this.tick(dt, p);
  }

  info(): MissionInfo | null {
    const def = this.active;
    if (!def) return null;
    const obj = def.objectives[this.objIndex];
    let progress = "";
    if (obj.kind === "drift") progress = `${Math.floor(this.progress)} / ${obj.target ?? 0}`;
    else if (obj.kind === "speed") progress = `${Math.floor(this.lastSpeed)} / ${obj.target ?? 0} km/h`;
    else if (obj.kind === "pickup") progress = `${Math.min(100, Math.floor((this.hold / 1.5) * 100))}%`;
    else if (def.objectives.length > 1) progress = `${this.objIndex + 1}/${def.objectives.length}`;

    const target = targetOf(obj);
    return {
      title: def.title,
      objective: obj.label,
      timeLeft: this.timeLeft,
      progress,
      distance: target ? Math.hypot(target.x - this.lastX, target.z - this.lastZ) : null,
      targetX: target ? target.x : null,
      targetZ: target ? target.z : null,
    };
  }

  markers(): MinimapMarker[] {
    const list: MinimapMarker[] = [];
    if (this.active) {
      const target = targetOf(this.active.objectives[this.objIndex]);
      if (target) list.push({ x: target.x, z: target.z, color: "#33e6ff", size: 5 });
    } else {
      for (const id of this.hosts) {
        const door = landmarkById(id);
        list.push({ x: door.doorX, z: door.doorZ, color: "#ffc933", size: 4 });
      }
    }
    return list;
  }

  failActive(reason: string): void {
    if (this.active) this.fail(reason);
  }

  private setupObjective(): void {
    const def = this.active;
    if (!def) return;
    this.progress = 0;
    this.hold = 0;
    const target = targetOf(def.objectives[this.objIndex]);
    if (target) {
      this.objectiveBeacon.position.set(target.x, 0, target.z);
      this.objectiveBeacon.visible = true;
    } else {
      this.objectiveBeacon.visible = false;
    }
  }

  private tick(dt: number, p: MissionPlayerState): void {
    const def = this.active;
    if (!def) return;
    this.elapsed += dt;
    this.timeLeft -= dt;
    this.lastSpeed = p.speedKmh;
    if (this.timeLeft <= 0) {
      this.fail("Time is up");
      return;
    }

    const obj = def.objectives[this.objIndex];
    const target = targetOf(obj);
    const dist = target ? Math.hypot(p.x - target.x, p.z - target.z) : Infinity;
    let done = false;

    switch (obj.kind) {
      case "reach":
        done = p.driving && dist < (obj.radius ?? 26);
        break;
      case "pickup":
        if (p.driving && dist < (obj.radius ?? 18) && p.speedKmh < 10) this.hold += dt;
        else this.hold = Math.max(0, this.hold - dt);
        done = this.hold >= 1.5;
        break;
      case "enter":
        done = p.onFoot && dist < START_RADIUS;
        break;
      case "drift":
        this.progress += p.driftDelta;
        done = this.progress >= (obj.target ?? 0);
        break;
      case "speed":
        done = p.speedKmh >= (obj.target ?? 0) && (!obj.bridge || isOnBridge(p.x, p.z));
        break;
      case "evade":
        done = p.stars === 0 && this.elapsed > 4;
        break;
    }
    if (done) this.advance();
  }

  private advance(): void {
    const def = this.active;
    if (!def) return;
    this.objIndex++;
    if (this.objIndex >= def.objectives.length) {
      this.finish();
    } else {
      this.setupObjective();
      this.callbacks.onObjective(def.objectives[this.objIndex].label);
    }
  }

  private finish(): void {
    const def = this.active;
    if (!def) return;
    const first = !this.completed.has(def.id);
    const reward = first ? def.reward : Math.round(def.reward * 0.4);
    const seconds = this.elapsed;
    this.completed.add(def.id);
    this.clearActive();
    this.callbacks.onComplete(def, reward, seconds);
  }

  private fail(reason: string): void {
    const def = this.active;
    if (!def) return;
    this.clearActive();
    this.callbacks.onFail(def, reason);
  }

  private clearActive(): void {
    this.active = null;
    this.objectiveBeacon.visible = false;
    this.cooldown = 10;
  }
}