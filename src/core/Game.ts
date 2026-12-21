import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CameraController } from "../vehicle/CameraController";
import { ShopManager, openShop } from "../world/Shops";
import type { ShopHost } from "../world/Shops";
import { TOWNS } from "../world/Towns";
import type { CameraMode } from "../vehicle/CameraController";
import { Vehicle } from "../vehicle/Vehicle";
import { PLAYER_VEHICLES } from "../vehicle/VehicleDatabase";
import type { BoxCollider, DriveInput } from "../vehicle/VehiclePhysics";
import { resolveVehicleCollision } from "../vehicle/VehicleCollisions";
import { World } from "../world/World";
import { LandmarkBuilder, landmarkById } from "../world/Landmarks";
import { MapExpansion } from "../world/MapExpansion";
import { WorldExpansion } from "../world/WorldExpansion";
import { TrafficSignals } from "../world/TrafficSignals";
import { ROAD_HALF_WIDTH, nodeCoord, nodeIndexNear } from "../world/RoadNetwork";
import { FootPlayer } from "../characters/FootPlayer";
import { OnFootCamera } from "../characters/OnFootCamera";
import { HumanRenderer } from "../characters/HumanRenderer";
import { RagdollSystem } from "../characters/RagdollSystem";
import type { BodyColors } from "../characters/RagdollSystem";
import { VehicleTransition, doorOutside } from "../characters/VehicleTransition";
import { BloodSystem } from "../fx/BloodSystem";
import { PropSystem } from "../fx/Props";
import { Explosions, Tracers } from "../fx/Weapons";
import { TrafficManager } from "../ai/TrafficManager";
import { HighwayTraffic } from "../ai/HighwayTraffic";
import { PedestrianManager } from "../ai/PedestrianManager";
import { PoliceManager } from "../ai/PoliceManager";
import type { PlayerInfo } from "../ai/PoliceManager";
import { ObstacleField, entityId } from "../ai/ObstacleField";
import type { DriverContext } from "../ai/LaneDriver";
import { HUD } from "../ui/HUD";
import type { HudSnapshot } from "../ui/HUD";
import { TouchControls } from "../ui/TouchControls";
import { FullMap, Minimap } from "../ui/Minimap";
import type { MinimapMarker } from "../ui/Minimap";
import { DialogUI } from "../ui/DialogUI";
import { showFatalError } from "../ui/FatalError";
import { BOSSES, MissionManager } from "../missions/MissionManager";
import type { MissionDef, MissionPlayerState } from "../missions/MissionManager";
import { AudioManager } from "../audio/AudioManager";
import type { AudioFrame } from "../audio/AudioManager";
import { SaveManager } from "../storage/SaveManager";
import { QUALITY_PRESETS, RenderPipeline } from "./RenderPipeline";
import { clamp, createRng, wrapAngle } from "../utils/MathUtils";
import { GameLoop } from "./GameLoop";
import { InputManager } from "./InputManager";
import { CHARACTERS, SwitchFlight, locationName } from "../characters/Characters";
import type { CharacterState } from "../characters/Characters";
import { CharacterWheel } from "../ui/CharacterWheel";
import type { SaveData } from "../storage/SaveManager";
import { distanceToLand, isLand } from "../world/MapData";
import { MenuUI } from "../ui/MenuUI";
import { LobbyScene } from "../lobby/LobbyScene";
import { AVATARS, avatarById } from "../characters/Avatars";
import { readSeed, setBootIntent, setPendingJoin, takeBootIntent, takePendingJoin, writeSeed } from "../config/GameConfig";
import { exportSave, parseSaveFile, requestPersistentStorage } from "../storage/SaveExport";
import { RemotePlayers } from "../net/RemotePlayers";
import { MultiplayerUI } from "../ui/MultiplayerUI";
import { NetError, isNetConfigured, makeRoomCode, normalizeCode, openSession } from "../net/Net";
import type { NetSession } from "../net/Net";
import { CommunityUI } from "../ui/CommunityUI";
import type { BootIntent } from "../config/GameConfig";
import { Terrain, terrainHeight } from "../world/Terrain";
import { Bigfoot } from "../world/Bigfoot";
import type { InputAction } from "./InputManager";

type GameState = "menu" | "lobby" | "playing" | "paused";
type Mode = "driving" | "onfoot";

const KIND_PLAYER = 0;
const KIND_PARKED = 1;
const KIND_TRAFFIC = 2;
const KIND_POLICE = 3;

const ROAD_SPACING = 200;
const ROAD_LIMIT = 400;
const ENTER_RANGE = 6;
const MAX_PARKED = 5;
const BUSTED_FINE = 150;
const DEATH_FEE = 200;
const CRASH_FLOOR = 30;

const PLAYER_COLORS: BodyColors = { shirt: 0x2b6fff, skin: 0xe0b48f, pants: 0x23262b };
const PARK_INPUT: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false };

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly world: World;
  private readonly landmarks: LandmarkBuilder;
  private readonly expansion: MapExpansion;
  private readonly signals: TrafficSignals;
  private readonly input: InputManager;
  private readonly cameraController: CameraController;
  private readonly footCamera = new OnFootCamera();
  private readonly hud = new HUD();
  private readonly dialog = new DialogUI();
  private readonly minimap: Minimap;
  private readonly fullMap = new FullMap();
  private readonly touch: TouchControls;
  private readonly loop: GameLoop;
  private readonly pipeline: RenderPipeline | null;
  private readonly isTouchDevice: boolean;
  private readonly rng = createRng(readSeed());
  private readonly audio = new AudioManager();
  private readonly save = new SaveManager();
  private readonly missions: MissionManager;

  private readonly humans: HumanRenderer;
  private readonly ragdolls: RagdollSystem;
  private readonly blood: BloodSystem;
  private readonly tracers: Tracers;
  private readonly explosions: Explosions;
  private readonly props: PropSystem;
  private readonly field = new ObstacleField();
  private readonly driverCtx: DriverContext;
  private readonly traffic: TrafficManager;
  private readonly highway: HighwayTraffic;
  private readonly wheel = new CharacterWheel();
  private readonly flight: SwitchFlight;
  private readonly chars: CharacterState[] = [];
  private readonly owned = new Set<Vehicle>();
  private readonly safe = { x: 0, z: -90, yaw: 0 };
  private active = 0;
  private charSlot = 0;
  private switching = false;
  private waterTime = 0;
  private safeTimer = 0;
  private autosave = 0;
  private readonly shopHost: ShopHost;
  private readonly shops: ShopManager;
  private armor = 0;
  private tuned: Vehicle | null = null;
  private currentShop = "";
  private readonly menu: MenuUI;
  private readonly remote: RemotePlayers;
  private readonly mp: MultiplayerUI;
  private readonly community: CommunityUI;
  private net: NetSession | null = null;
  private netTimer = 0;
  private readonly lobby = new LobbyScene();
  private readonly ripple: THREE.Mesh;
  private pendingNew = false;
  private bootIntent: BootIntent = "menu";
  private swimWarn = 0;
  private exportBusy = false;
  private readonly regions: WorldExpansion;
  private readonly peds: PedestrianManager;
  private readonly police: PoliceManager;
  private readonly foot = new FootPlayer();
  private readonly terrain: Terrain;
  private readonly bigfoot: Bigfoot;

  private readonly hudData: HudSnapshot = {
    speedKmh: 0,
    gear: 0,
    rpm01: 0,
    nitro01: 1,
    nitroActive: false,
    drifting: false,
  };
  private readonly playerInfo: PlayerInfo = { x: 0, z: 0, vx: 0, vz: 0, speed: 0, onFoot: false, bodyId: 0 };
  private readonly missionState: MissionPlayerState = {
    x: 0,
    z: 0,
    speedKmh: 0,
    driving: true,
    onFoot: false,
    driftDelta: 0,
    stars: 0,
  };
  private readonly audioFrame: AudioFrame = {
    driving: true,
    rpm01: 0,
    throttle: 0,
    speed: 0,
    maxSpeed: 60,
    slip: 0,
    nitro: false,
    engine: null,
    walkSpeed: 0,
    sirenLevel: 0,
    sirenPan: 0,
    traffic: 0,
    night: 0,
    horn: false,
    paused: true,
  };
  private readonly allVehicles: Vehicle[] = [];
  private readonly kinds: number[] = [];
  private readonly parked: Vehicle[] = [];
  private readonly focus = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly outside = { x: 0, z: 0 };

  private vehicle: Vehicle;
  private mode: Mode = "driving";
  private state: GameState = "menu";
  private qualityIndex: number;
  private money = 0;
  private clock = 0;
  private camYaw = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private speedingTime = 0;
  private lastIntersection = -1;
  private nearVehicle: Vehicle | null = null;
  private nearKind = -1;
  private seenImpact = 0;
  private lastStars = 0;
  private markerTick = 0;
  private markerCache: MinimapMarker[] = [];
  private hdrFallback = false;

  private health = 100;
  private regenDelay = 0;
  private dead = false;
  private deadTimer = 0;
  private ragHandle = -1;
  private ragTimer = 0;
  private hitCooldown = 0;
  private transition: VehicleTransition | null = null;
  private uiLock = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.isTouchDevice =
      "ontouchstart" in window || navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
    document.body.classList.toggle("touch", this.isTouchDevice);
    this.qualityIndex = this.isTouchDevice ? 0 : 1;

    this.world = new World(this.scene, this.renderer.capabilities.getMaxAnisotropy());
    this.world.setShadowQuality(QUALITY_PRESETS[this.qualityIndex].shadowSize);
    this.landmarks = new LandmarkBuilder(this.scene, this.world.colliders);
    this.expansion = new MapExpansion(this.scene, this.world.colliders);
    this.regions = new WorldExpansion(this.scene, this.world.colliders, this.rng);
    this.terrain = new Terrain(this.scene, this.world.colliders, this.rng);
    this.bigfoot = new Bigfoot(this.scene, () => {
      this.hud.toast("Something huge is watching you from the hills...");
    });
    this.signals = new TrafficSignals(this.scene, this.world.colliders);
    this.driverCtx = { field: this.field, signals: this.signals };
    this.props = new PropSystem(this.scene, this.rng);
    this.props.populate(this.world.colliders);

    const pedCount = this.isTouchDevice ? 26 : 48;
    const officerCount = this.isTouchDevice ? 8 : 12;
    this.charSlot = 1 + pedCount + officerCount;
    this.humans = new HumanRenderer(this.scene, this.charSlot + CHARACTERS.length);
    this.humans.setColors(0, PLAYER_COLORS.shirt, PLAYER_COLORS.skin, PLAYER_COLORS.pants);
    this.ragdolls = new RagdollSystem(this.scene, this.isTouchDevice ? 14 : 24);
    this.blood = new BloodSystem(this.scene);
    this.tracers = new Tracers(this.scene);
    this.explosions = new Explosions(this.scene);

    const spawn = this.world.spawn;
    this.vehicle = new Vehicle(PLAYER_VEHICLES[0], spawn.x, spawn.z, spawn.yaw);
    this.scene.add(this.vehicle.group);
    this.setupCharacters();
    this.spawnStreetBikes();
    this.foot.place(spawn.x, spawn.z, spawn.yaw);

    this.traffic = new TrafficManager(this.scene, this.rng);
    this.traffic.populate(this.isTouchDevice ? 6 : 10, spawn.x, spawn.z);
    this.highway = new HighwayTraffic(this.scene, this.rng);
    this.highway.populate(this.isTouchDevice ? 3 : 6, spawn.x, spawn.z);
    this.peds = new PedestrianManager(this.humans, this.ragdolls, this.blood, this.rng, 1);
    this.peds.populate(pedCount, spawn.x, spawn.z);
    this.police = new PoliceManager(
      this.scene,
      this.rng,
      this.world.colliders,
      {
        onMessage: (text) => this.hud.toast(text),
        onWantedChanged: (stars) => this.onWantedChanged(stars),
        onBusted: () => this.onBusted(),
        onDamage: (amount, source) => this.damage(amount, source),
        onExplosion: (x, z, radius) => this.onExplosion(x, z, radius),
      },
      this.isTouchDevice ? { patrols: 1, maxGround: 4, maxHeli: 1 } : { patrols: 2, maxGround: 7, maxHeli: 3 },
      {
        tracers: this.tracers,
        explosions: this.explosions,
        humans: this.humans,
        officerStart: 1 + pedCount,
        officerCount,
      },
    );
    this.police.populatePatrols(spawn.x, spawn.z);

    this.missions = new MissionManager(this.scene, {
      onOffer: (id) => this.openOffer(id),
      onStart: (def) => {
        this.hud.toast(`Mission: ${def.title}`);
        this.audio.missionStart();
        if (def.startHeat > 0) {
          const info = this.buildPlayerInfo();
          this.police.report(`Mission: ${def.title}`, def.startHeat, false, info.x, info.z);
        }
      },
      onObjective: (label) => {
        this.hud.toast(label);
        this.audio.checkpoint();
      },
      onComplete: (def, reward, seconds) => {
        this.money += reward;
        this.save.data.coins += Math.max(5, Math.round(reward / 10));
        const best = this.save.data.bestTimes[def.id];
        if (best === undefined || seconds < best) this.save.data.bestTimes[def.id] = seconds;
        this.persist();
        this.hud.toast(`Mission complete: ${def.title}  +$${reward}`);
        this.audio.missionComplete();
      },
      onFail: (_def, reason) => {
        this.hud.toast(`Mission failed: ${reason}`);
        this.audio.missionFail();
      },
    });

    this.cameraController = new CameraController(window.innerWidth / window.innerHeight);
    this.flight = new SwitchFlight(this.cameraController.camera);
    this.shopHost = this.makeShopHost();
    this.shops = new ShopManager(this.scene, (id) => this.openShopDialog(id));
    this.cameraController.snapTo(this.vehicle);

    const preset = QUALITY_PRESETS[this.qualityIndex];
    const ext = this.renderer.extensions;
    if (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float")) {
      this.pipeline = new RenderPipeline(this.renderer, this.scene, this.cameraController.camera, preset);
    } else {
      this.pipeline = null;
      this.hdrFallback = true;
      this.renderer.setPixelRatio(preset.pixelRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }

    this.input = new InputManager(window);
    this.input.attachLook(canvas);
    const touchRoot = document.getElementById("touch-controls");
    if (!touchRoot) throw new Error("Missing required element #touch-controls");
    this.touch = new TouchControls(touchRoot, this.input);
    this.input.attachTouch(this.touch);
    this.minimap = new Minimap(() => this.fullMap.toggle());

    this.input.onAction("camera", () => this.cycleCamera());
    this.input.onAction("pause", () => this.togglePause());
    this.input.onAction("reset", () => this.resetPlayer());
    this.input.onAction("interact", () => this.interact());
    this.input.onAction("nextVehicle", () => this.cycleVehicle());
    this.input.onAction("quality", () => this.applyQuality((this.qualityIndex + 1) % QUALITY_PRESETS.length, true));
    this.input.onAction("music", () => this.toggleMusic());
    this.input.onAction("map", () => this.fullMap.toggle());
    this.input.onAction("blood", () => this.toggleBlood());
    this.input.onAction("characters", () => this.toggleWheel());
    this.input.onAction("phone", () => this.openPhone());
    this.input.onAction("timeSkip", () => {
      this.world.skipHours(3);
      this.hud.toast(`Time: ${this.world.clockText}`);
    });
    for (let i = 0; i < PLAYER_VEHICLES.length; i++) {
      const action = `vehicle${i + 1}` as InputAction;
      this.input.onAction(action, () => this.switchVehicle(i));
    }

    this.hud.bind({
      onStart: () => this.startPlaying(),
      onResume: () => this.resume(),
      onReset: () => {
        this.resetPlayer();
        this.resume();
      },
    });
    this.hud.onPromptClick(() => this.input.trigger("interact"));
    this.menu = new MenuUI({
      onLoad: () => this.menuLoad(),
      onSingle: () => this.menuSingle(),
      onBack: () => this.lobbyBack(),
      onPlay: () => this.lobbyPlay(),
      onPick: (id) => this.pickAvatar(id),
      onBuy: (id) => this.buyAvatar(id),
      onName: (name) => this.setPlayerName(name),
      onExport: () => void this.exportNow(),
      onImport: (file) => void this.importFile(file),
    });
    this.remote = new RemotePlayers(this.scene);
    this.mp = new MultiplayerUI({
      onCreate: (name, room, max) => void this.mpCreate(name, room, max),
      onJoin: (name, code) => void this.mpJoin(name, code),
    });
    this.community = new CommunityUI({
      getIdentity: () => {
        const d = this.save.data;
        const avatar = avatarById(d.avatar);
        return {
          name: (d.name.trim() || avatar.name).slice(0, 16),
          avatar: d.avatar,
        };
      },
    });

    document
      .getElementById("menu-community")
      ?.addEventListener("click", () => this.community.show());

    document
      .getElementById("btn-community")
      ?.addEventListener("click", () => this.community.show());

    const rippleGeometry = new THREE.RingGeometry(0.55, 0.85, 28);
    rippleGeometry.rotateX(-Math.PI / 2);
    this.ripple = new THREE.Mesh(
      rippleGeometry,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.ripple.visible = false;
    this.scene.add(this.ripple);
    this.bootIntent = takeBootIntent();
    document.getElementById("btn-lobby")?.addEventListener("click", () => this.exitToLobby());
    document.getElementById("btn-export")?.addEventListener("click", () => void this.exportNow());
    this.input.onAction("camfollow", () => {
      this.footCamera.autoFollow = !this.footCamera.autoFollow;
      this.hud.toast(this.footCamera.autoFollow ? "Camera follows you on foot" : "Camera stays where you leave it");
    });
    this.hud.setVehicleName(this.vehicle.spec.name);
    this.hud.setCameraLabel("Third Person");
    this.hud.setMoney(0);
    this.hud.setHealth(100);
    this.setPlayMode("driving");
    this.rebuildLists();

    this.loop = new GameLoop({
      begin: (dt) => this.begin(dt),
      step: (dt) => this.step(dt),
      render: (alpha, dt) => this.render(alpha, dt),
    });

    const unlock = (): void => this.audio.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("orientationchange", this.onResize);
    document.addEventListener("visibilitychange", this.onVisibility);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.loop.stop();
      showFatalError("The WebGL context was lost. Please reload the page.");
    });
  }

  start(): void {
    void this.boot();
  }

  private async boot(): Promise<void> {
    await this.save.load();
    void requestPersistentStorage();
    const data = this.save.data;
    this.audio.musicEnabled = data.settings.music;
    if (data.settings.quality >= 0 && data.settings.quality < QUALITY_PRESETS.length) this.applyQuality(data.settings.quality, false);
    this.loop.start();
    this.refreshMenu();
    if (this.bootIntent === "lobby") this.beginLobby();
    else if (this.bootIntent === "load") this.menuLoad();
    const pending = takePendingJoin();
    if (pending) {
      this.mp.show();
      void this.mpJoin(pending.name, pending.code);
    }
  }

  private persist(): void {
    if (this.net) return;
    this.syncActive();
    const data = this.save.data;
    data.money = this.money;
    data.completed = this.missions.completedIds();
    data.settings.quality = this.qualityIndex;
    data.settings.music = this.audio.musicEnabled;
    data.active = this.active;
    data.characters = this.chars.map((c) => {
      const s = c.vehicle.physics.state;
      return {
        money: c.money,
        health: Math.round(c.health),
        mode: c.mode,
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        vx: s.x,
        vz: s.z,
        vyaw: s.yaw,
      };
    });
    this.save.save();
  }

  private applyQuality(index: number, announce: boolean): void {
    this.qualityIndex = index;
    const preset = QUALITY_PRESETS[index];
    if (this.pipeline) {
      this.pipeline.setPreset(preset);
    } else {
      this.renderer.setPixelRatio(preset.pixelRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
    this.world.setShadowQuality(preset.shadowSize);
    if (announce) {
      this.hud.toast(`Graphics: ${preset.label} (HDR RGBA16F, 64-bit per pixel)`);
      this.persist();
    }
  }

  private toggleMusic(): void {
    this.audio.unlock();
    this.audio.setMusicEnabled(!this.audio.musicEnabled);
    this.hud.toast(this.audio.musicEnabled ? "Music on" : "Music off");
    this.persist();
  }

  private toggleBlood(): void {
    this.blood.enabled = !this.blood.enabled;
    this.hud.toast(this.blood.enabled ? "Blood on" : "Blood off");
  }

  /** Positive = zoom in. Works for the car camera, free camera and the on-foot camera. */
  private zoomAll(amount: number): void {
    if (this.mode === "driving" || this.cameraController.mode === "free") this.cameraController.zoom(amount);
    else this.footCamera.adjustDistance(-amount * 0.012);
  }

  private setPlayMode(mode: Mode): void {
    this.mode = mode;
    this.hud.setDrivingUi(mode === "driving");
    this.touch.setMode(mode === "driving" ? "car" : "foot");
    this.hud.setInteractLabel(mode === "driving" ? "EXIT" : "ENTER");
  }

  // ---------------------------------------------------------------- frame loop

  private begin(dt: number): void {
    this.input.update();

    const wheel = this.input.consumeWheel();
    const pinch = this.input.takePinch();
    if (this.state === "playing" && !this.uiLock && !this.mapOrSwitch()) {
      if (wheel !== 0) this.zoomAll(-wheel);
      if (pinch !== 0) this.zoomAll(pinch);
    }

    const lookX = this.input.takeLookX();
    const lookY = this.input.takeLookY();
    const looking = this.input.isLooking;
    if (this.state === "lobby" && lookX !== 0) this.lobby.rotate(lookX);
    this.cameraController.setDragging(looking);
    this.footCamera.setDragging(looking);
    if ((lookX !== 0 || lookY !== 0) && this.state === "playing" && !this.uiLock && !this.mapOrSwitch()) {
      if (this.cameraController.mode === "free" || this.mode === "driving") this.cameraController.addLook(lookX, lookY);
      else this.footCamera.addLook(lookX, lookY);
    }

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.hud.setFps(Math.round(this.fpsFrames / this.fpsTime));
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    this.rebuildLists();
    this.field.clear();
    for (const v of this.allVehicles) {
      const s = v.physics.state;
      this.field.add(s.x, s.z, Math.max(2, v.spec.body.length * 0.4), entityId(v));
    }
    for (const ped of this.peds.peds) {
      if (ped.state !== "ragdoll") this.field.add(ped.x, ped.z, 0.45, ped.id);
    }
    if (this.mode === "onfoot" && !this.dead && this.ragHandle < 0) {
      this.field.add(this.foot.x, this.foot.z, 0.45, entityId(this.foot));
    }

    if (this.state === "playing") {
      const info = this.buildPlayerInfo();
      this.traffic.recycleTick(info.x, info.z);
      this.peds.recycleTick(info.x, info.z);
      this.highway.recycleTick(info.x, info.z);
    }
  }

  private step(dt: number): void {
    if (this.state !== "playing" || this.mapOrSwitch()) return;
    const colliders = this.world.colliders;
    const free = this.cameraController.mode === "free";
    const driving = this.mode === "driving";
    const control = !this.dead && !free && !this.uiLock && this.transition === null;
    const info = this.buildPlayerInfo();

    this.signals.update(dt);
    if (this.tuned !== this.vehicle) {
      this.applyTuning(this.vehicle);
      this.tuned = this.vehicle;
    }
    this.vehicle.step(dt, driving && control ? this.input.state : PARK_INPUT, colliders);
    for (const v of this.parked) v.step(dt, PARK_INPUT, colliders);
    this.traffic.step(dt, this.driverCtx, colliders);
    this.highway.step(dt, this.driverCtx, colliders);
    this.peds.step(dt, this.signals, info.x, info.z);
    this.updatePlayerBody(dt, colliders, control);

    this.resolveVehicleCollisions();
    this.props.step(dt, this.allVehicles, colliders, (strength) => this.audio.impact(strength * 0.6));
    this.peds.checkVehicleHits(this.allVehicles, this.onPedestrianHit);
    this.watchPlayerCrimes(dt);
    this.police.step(dt, this.driverCtx, this.buildPlayerInfo());
    this.updateHealth(dt);
    this.checkWater(dt);
    this.autosaveTick(dt);

    const s = this.vehicle.physics.state;
    if (s.impactSerial !== this.seenImpact) {
      this.seenImpact = s.impactSerial;
      if (driving && !this.dead) {
        this.audio.impact(s.lastImpact / 25);
        const bike = this.vehicle.spec.kind === "motorbike" || this.vehicle.spec.kind === "bicycle";
        const dmg = (s.lastImpact - 12) * 0.6 * (bike ? 2.2 : 1);
        if (dmg > 0) this.damage(Math.min(bike ? 30 : 15, dmg), "crash", CRASH_FLOOR);
      }
    }

    const ms = this.missionState;
    ms.x = info.x;
    ms.z = info.z;
    ms.driving = driving && !this.dead;
    ms.onFoot = !driving && !this.dead && this.ragHandle < 0 && this.transition === null;
    ms.speedKmh = driving ? s.speed * 3.6 : 0;
    ms.driftDelta = driving && s.drifting ? s.speed * s.slipAngle * 8 * dt : 0;
    ms.stars = this.police.stars;
    if (!this.dead) this.missions.update(dt, ms);
    if (!this.dead) {
      this.missions.update(dt, ms);
      this.shops.update(dt, ms.x, ms.z, ms.onFoot, this.uiLock);
    }
  }

  private render(alpha: number, dt: number): void {
    if (this.state === "lobby") {
      this.audioFrame.paused = true;
      this.audio.update(dt, this.audioFrame);
      this.lobby.update(dt);
      this.renderer.render(this.lobby.scene, this.lobby.camera);
      return;
    }
    const a = this.state === "playing" ? alpha : 1;
    this.clock += dt;
    const driving = this.mode === "driving";
    const camMode = this.cameraController.mode;
    const colliders = this.world.colliders;

    this.vehicle.updateVisual(a, dt);
    for (const v of this.parked) v.updateVisual(a, dt);
    this.traffic.updateVisuals(a, dt);
    this.highway.updateVisuals(a, dt);
    this.police.updateVisuals(a, dt, this.clock);

    this.vehicle.setDriverVisible(driving && camMode !== "first" && !this.dead);
    for (const v of this.parked) v.setDriverVisible(false);
    const night = this.world.nightFactor;
    for (const v of this.allVehicles) v.setNight(night);
    this.police.setNight(night);
    this.landmarks.update(night);
    this.expansion.update(dt, night);
    this.regions.update(dt, night);

    this.ragdolls.update(dt, colliders);
    this.blood.update(dt);
    this.tracers.update(dt);
    this.explosions.update(dt);
    this.props.commit();
    this.foot.visible = !driving && !this.dead && this.ragHandle < 0 && this.transition === null;
    this.foot.draw(this.humans, 0);
    this.updateRipple();
    this.remote.update(dt);
    if (this.state === "playing") {
      const driving = this.mode === "driving";
      const ps = this.vehicle.physics.state;

      this.bigfoot.update(
        dt,
        driving ? ps.x : this.foot.x,
        driving ? ps.z : this.foot.z,
      );
    }
    this.pumpNet(dt);
    this.drawInactive();
    if (this.transition) this.transition.draw(this.humans, 0);
    this.humans.commit();

    const camera = this.cameraController.camera;
    if (this.switching) {
      if (this.flight.update(dt)) this.finishSwitch();
      this.focus.set(camera.position.x, 0, camera.position.z);
    } else if (camMode === "free") {
      this.cameraController.updateFree(dt, this.input.state);
      this.focus.set(camera.position.x, 0, camera.position.z);
    } else if (driving) {
      this.vehicle.group.updateMatrixWorld(true);
      this.cameraController.update(this.vehicle, dt, colliders);
      this.focus.copy(this.vehicle.group.position);
    } else {
      this.footCamera.update(camera, this.foot.x, this.foot.z, this.foot.yaw, dt, colliders, Math.abs(this.foot.speed), this.foot.cameraY);
      this.focus.set(this.foot.x, 0, this.foot.z);
    }

    camera.getWorldDirection(this.camDir);
    this.camYaw = Math.atan2(this.camDir.x, this.camDir.z);

    const info = this.buildPlayerInfo();
    const s = this.vehicle.physics.state;
    const d = this.hudData;
    d.speedKmh = s.speed * 3.6;
    d.gear = s.gear;
    d.rpm01 = s.rpm01;
    d.nitro01 = s.nitro / this.vehicle.spec.nitroCapacity;
    d.nitroActive = s.nitroActive;
    d.drifting = driving && s.drifting;
    this.hud.update(d);
    this.hud.setClock(this.world.clockText);
    this.hud.setMoney(this.money);
    this.hud.setHealth(this.health);
    this.hud.setMission(this.missions.info(), info.x, info.z, this.camYaw);

    this.markerTick = (this.markerTick + 1) % 10;
    if (this.markerTick === 0) this.rebuildMarkers();
    this.minimap.draw(info.x, info.z, this.camYaw, this.markerCache);
    this.fullMap.draw(info.x, info.z, driving ? this.vehicle.group.rotation.y : this.foot.yaw, this.markerCache);

    this.updatePrompt(info);
    this.updateAudio(dt, info);
    this.world.update(dt, this.focus, camera.position);

    if (this.pipeline) this.pipeline.render(dt);
    else this.renderer.render(this.scene, camera);
  }

  private updateAudio(dt: number, info: PlayerInfo): void {
    const f = this.audioFrame;
    const s = this.vehicle.physics.state;
    const driving = this.mode === "driving";
    f.driving = driving;
    f.rpm01 = s.rpm01;
    f.throttle = s.throttle;
    f.speed = s.speed;
    f.maxSpeed = this.vehicle.spec.maxSpeed;
    const skid = s.speed > 6 ? clamp(s.slipAngle * 2.5 - 0.15, 0, 1) : 0;
    f.slip = Math.max(skid, s.braking && s.speed > 20 ? 0.35 : 0);
    f.nitro = s.nitroActive;
    f.engine = this.vehicle.spec.engine;
    f.walkSpeed = driving ? 0 : this.foot.speed;

    let level = 0;
    let pan = 0;
    if (this.police.stars > 0) {
      const cam = this.cameraController.camera.position;
      let best = Infinity;
      let bx = 0;
      let bz = 0;
      const consider = (x: number, z: number): void => {
        const dist = Math.hypot(x - cam.x, z - cam.z);
        if (dist < best) {
          best = dist;
          bx = x - cam.x;
          bz = z - cam.z;
        }
      };
      for (const v of this.police.vehicles) consider(v.physics.state.x, v.physics.state.z);
      for (const air of this.police.airPositions()) consider(air.x, air.z);
      if (best < Infinity) {
        level = clamp(1 - best / 220, 0, 1);
        pan = best > 1 ? (-Math.cos(this.camYaw) * bx + Math.sin(this.camYaw) * bz) / best : 0;
      }
    }
    f.sirenLevel = level;
    f.sirenPan = pan;

    let near = 0;
    for (const v of this.traffic.vehicles) {
      const p = v.physics.state;
      if (Math.hypot(p.x - info.x, p.z - info.z) < 90) near++;
    }
    f.traffic = clamp(near / 6, 0, 1);
    f.night = this.world.nightFactor;
    f.horn = driving && !this.dead && !this.uiLock && this.input.state.horn;
    f.paused = this.state !== "playing" || this.mapOrSwitch();
    this.audio.update(dt, f);
  }

  private rebuildMarkers(): void {
    const list = this.missions.markers();
    list.push(...this.shops.markers());
    if (this.police.stars > 0) {
      for (const v of this.police.vehicles) {
        const p = v.physics.state;
        list.push({ x: p.x, z: p.z, color: "#4d7bff", size: 3.5 });
      }
      for (const air of this.police.airPositions()) list.push({ x: air.x, z: air.z, color: "#9ad0ff", size: 4.5 });
    }
    this.markerCache = list;
    this.markerCache.push(...this.remote.markers());
  }

  // ---------------------------------------------------------------- bookkeeping

  private rebuildLists(): void {
    const list = this.allVehicles;
    const kinds = this.kinds;
    list.length = 0;
    kinds.length = 0;
    list.push(this.vehicle);
    kinds.push(this.mode === "driving" ? KIND_PLAYER : KIND_PARKED);
    for (const v of this.parked) {
      list.push(v);
      kinds.push(KIND_PARKED);
    }
    for (const v of this.traffic.vehicles) {
      list.push(v);
      kinds.push(KIND_TRAFFIC);
    }
    for (const v of this.highway.vehicles) {
      list.push(v);
      kinds.push(KIND_TRAFFIC);
    }
    for (const v of this.police.vehicles) {
      list.push(v);
      kinds.push(KIND_POLICE);
    }
  }

  private buildPlayerInfo(): PlayerInfo {
    const info = this.playerInfo;
    if (this.mode === "driving") {
      const s = this.vehicle.physics.state;
      info.x = s.x;
      info.z = s.z;
      info.vx = s.velX;
      info.vz = s.velZ;
      info.speed = s.speed;
      info.onFoot = false;
      info.bodyId = entityId(this.vehicle);
    } else {
      info.x = this.foot.x;
      info.z = this.foot.z;
      info.vx = Math.sin(this.foot.yaw) * this.foot.speed;
      info.vz = Math.cos(this.foot.yaw) * this.foot.speed;
      info.speed = Math.abs(this.foot.speed);
      info.onFoot = true;
      info.bodyId = entityId(this.foot);
    }
    return info;
  }

  private resolveVehicleCollisions(): void {
    const list = this.allVehicles;
    const kinds = this.kinds;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const impact = resolveVehicleCollision(list[i], list[j]);
        if (impact > 0) this.onVehicleImpact(kinds[i], kinds[j], impact);
      }
    }
  }

  private onVehicleImpact(kindA: number, kindB: number, impact: number): void {
    if (impact < 4) return;
    let other = -1;
    if (kindA === KIND_PLAYER) other = kindB;
    else if (kindB === KIND_PLAYER) other = kindA;
    if (other < 0) return;
    const s = this.vehicle.physics.state;
    if (other === KIND_TRAFFIC) {
      this.police.report("Collision with traffic", impact > 10 ? 2 : 1, impact <= 10, s.x, s.z);
    } else if (other === KIND_POLICE) {
      this.police.report("Rammed a police car", 2, false, s.x, s.z);
    }
  }

  private readonly onPedestrianHit = (vehicle: Vehicle, _x: number, _z: number): void => {
    this.audio.thud();
    if (this.mode === "driving" && vehicle === this.vehicle) {
      const s = this.vehicle.physics.state;
      this.police.report("Hit a pedestrian", 2, false, s.x, s.z);
    }
  };

  private onExplosion(x: number, z: number, radius: number): void {
    this.audio.explosion();
    this.peds.explosion(x, z, radius * 1.2);

    for (const v of this.allVehicles) {
      const s = v.physics.state;
      const dx = s.x - x;
      const dz = s.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius * 1.6) continue;
      const k = (28 * (1 - d / (radius * 1.6)) * 1500) / Math.max(v.spec.mass, 1500);
      const inv = 1 / (d || 1);
      s.velX += dx * inv * k;
      s.velZ += dz * inv * k;
      s.impactSerial += 1;
      s.lastImpact = 20;
    }

    const info = this.buildPlayerInfo();
    const dx = info.x - x;
    const dz = info.z - z;
    const d = Math.hypot(dx, dz);
    if (d < radius && !this.dead) {
      this.damage(10 + 60 * (1 - d / radius), "explosion");
      if (this.mode === "onfoot" && this.ragHandle < 0 && !this.dead) {
        const inv = 1 / (d || 1);
        this.startPlayerRagdoll(dx * inv * 16, dz * inv * 16, 8, 2.8, false);
      }
    }
  }

  private watchPlayerCrimes(dt: number): void {
    if (this.mode !== "driving" || this.dead) return;
    const s = this.vehicle.physics.state;

    if (s.speed * 3.6 > 110) {
      this.speedingTime += dt;
      if (this.speedingTime > 2.5) {
        this.speedingTime = 0;
        this.police.report("Speeding", 1, true, s.x, s.z);
      }
    } else {
      this.speedingTime = Math.max(0, this.speedingTime - dt);
    }

    const ix = nodeIndexNear(s.x);
    const iz = nodeIndexNear(s.z);
    const inside = Math.abs(s.x - nodeCoord(ix)) < ROAD_HALF_WIDTH && Math.abs(s.z - nodeCoord(iz)) < ROAD_HALF_WIDTH;
    const key = inside ? ix * 10 + iz : -1;
    if (key !== this.lastIntersection) {
      if (key >= 0 && s.speed > 5) {
        const axis = Math.abs(s.velX) > Math.abs(s.velZ) ? "x" : "z";
        if (this.signals.getState(axis) === "red") this.police.report("Ran a red light", 1, true, s.x, s.z);
      }
      this.lastIntersection = key;
    }
  }

  private onWantedChanged(stars: number): void {
    this.hud.setWanted(stars);
    if (stars > this.lastStars) this.audio.wanted();
    this.lastStars = stars;
  }

  // ---------------------------------------------------------------- building dialogs and missions

  private openOffer(id: string): void {
    if (this.dialog.isOpen || this.dead || this.transition || this.state !== "playing") return;
    const place = landmarkById(id);
    const boss = BOSSES[id];
    if (!boss || this.missions.missionsFor(id).length === 0) return;

    this.uiLock = true;
    this.dialog.fade(true);
    window.setTimeout(() => {
      this.dialog.show({
        place: place.title,
        speaker: boss.name,
        role: boss.role,
        color: place.color,
        text: boss.greeting,
        options: [
          { label: "Excuse me, do you have any work for me?", primary: true, onSelect: () => this.offerJobs(id) },
          { label: "Just looking around, sorry to bother you", onSelect: () => this.closeDialog() },
        ],
      });
      this.dialog.fade(false);
    }, 280);
  }

  private offerJobs(id: string): void {
    const place = landmarkById(id);
    const boss = BOSSES[id];
    const defs = this.missions.missionsFor(id);
    this.dialog.show({
      place: place.title,
      speaker: boss.name,
      role: boss.role,
      color: place.color,
      text: boss.ask,
      options: [
        ...defs.map((def) => ({
          label: `${def.title}  -  $${def.reward}${this.missions.isDone(def.id) ? "  (done, repeat pays 40%)" : ""}`,
          primary: true,
          onSelect: () => this.acceptJob(def),
        })),
        { label: "Maybe later", onSelect: () => this.closeDialog() },
      ],
    });
  }

  private acceptJob(def: MissionDef): void {
    this.closeDialog();
    this.missions.start(def);
  }

  private closeDialog(): void {
    this.dialog.hide();
    this.dialog.fade(false);
    this.uiLock = false;
    this.missions.dismissOffer();
  }

  // ---------------------------------------------------------------- health, ragdoll, death

  /** floor: crashes use a floor so they can hurt but never kill. */
  private damage(amount: number, source: string, floor = 0): void {
    if (this.dead || amount <= 0) return;
    amount = this.absorb(amount, source);
    if (amount <= 0) return;
    const next = Math.min(this.health, Math.max(floor, this.health - amount));
    if (next >= this.health) return;
    this.health = next;
    this.regenDelay = 8;
    this.hud.flashDamage(amount / 40);
    this.audio.hurt();
    const info = this.buildPlayerInfo();
    this.blood.burst(info.x, 1.0, info.z, this.rng() - 0.5, this.rng() - 0.5, Math.min(14, 3 + Math.floor(amount / 4)));
    if (this.health <= 0) this.die(source);
  }

  private updateHealth(dt: number): void {
    if (this.dead) {
      this.deadTimer -= dt;
      if (this.deadTimer <= 0) this.respawn();
      return;
    }
    this.regenDelay = Math.max(0, this.regenDelay - dt);
    if (this.regenDelay <= 0 && this.health < 100) this.health = Math.min(100, this.health + 3 * dt);
  }

  private startPlayerRagdoll(vx: number, vz: number, up: number, duration: number, persistent: boolean): void {
    if (this.ragHandle >= 0) return;
    const handle = this.ragdolls.spawn(this.foot.x, 0, this.foot.z, vx, vz, up, PLAYER_COLORS, persistent);
    if (handle < 0) return;
    this.ragHandle = handle;
    this.ragTimer = duration;
  }

  private standUp(): void {
    if (this.ragHandle >= 0) this.ragdolls.release(this.ragHandle);
    this.ragHandle = -1;
    this.foot.place(this.foot.x, this.foot.z, this.foot.yaw);
  }

  private updatePlayerBody(dt: number, colliders: readonly BoxCollider[], control: boolean): void {
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);

    if (this.transition) {
      const t = this.transition;
      if (t.update(dt)) this.finishTransition();
      else this.foot.place(t.x, t.z, t.yaw);
      return;
    }

    if (this.ragHandle >= 0) {
      if (this.ragdolls.pelvis(this.ragHandle, this.tmp)) {
        this.foot.x = this.tmp.x;
        this.foot.z = this.tmp.z;
      } else if (!this.dead) {
        this.standUp();
      }
      if (!this.dead) {
        this.ragTimer -= dt;
        if (this.ragTimer <= 0) this.standUp();
      }
      return;
    }
    if (this.mode !== "onfoot" || this.dead) return;

    const swimming = !isLand(this.foot.x, this.foot.z);
    this.foot.setEnvironment(swimming, terrainHeight(this.foot.x, this.foot.z));
    const input = this.input.state;
    this.foot.update(
      dt,
      control ? input.moveX : 0,
      control ? input.moveY : 0,
      control && input.run,
      this.camYaw,
      colliders,
      this.allVehicles,
    );

    if (this.hitCooldown > 0) return;
    for (const v of this.allVehicles) {
      const s = v.physics.state;
      if (s.speed < 5) continue;
      const body = v.spec.body;
      if (Math.abs(s.x - this.foot.x) > body.length || Math.abs(s.z - this.foot.z) > body.length) continue;
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const hitRadius = body.width * 0.5 + 0.45;
      let hit = false;
      for (let k = -1; k <= 1; k++) {
        const cx = s.x + fx * k * body.length * 0.3 - this.foot.x;
        const cz = s.z + fz * k * body.length * 0.3 - this.foot.z;
        if (cx * cx + cz * cz < hitRadius * hitRadius) {
          hit = true;
          break;
        }
      }
      if (hit) {
        this.hitCooldown = 1.2;
        this.startPlayerRagdoll(s.velX * 0.9, s.velZ * 0.9, 3 + s.speed * 0.1, 2.6, false);
        this.damage(Math.min(80, s.speed * 1.8), "run over", 5);
        break;
      }
    }
  }

  private die(source: string): void {
    this.dead = true;
    this.deadTimer = 3.6;
    this.transition = null;
    this.hud.showWasted(true);
    this.hud.toast(`Wasted: ${source}`);
    this.money = Math.max(0, this.money - DEATH_FEE);
    this.missions.failActive("You died");
    if (this.dialog.isOpen) this.closeDialog();

    if (this.mode === "driving") {
      const s = this.vehicle.physics.state;
      this.foot.place(s.x, s.z, s.yaw);
      this.setPlayMode("onfoot");
      if (this.cameraController.mode === "first") this.cameraController.setMode("third");
    }
    if (this.ragHandle >= 0) {
      this.ragdolls.release(this.ragHandle);
      this.ragHandle = -1;
    }
    this.startPlayerRagdoll(0, 0, 2, 999, true);
  }

  private respawn(): void {
    this.dead = false;
    this.health = 100;
    this.regenDelay = 0;
    if (this.ragHandle >= 0) this.ragdolls.release(this.ragHandle);
    this.ragHandle = -1;
    this.hud.showWasted(false);
    this.police.reset();
    this.hud.setWanted(0);
    this.lastStars = 0;

    const spawn = this.world.spawn;
    this.vehicle.physics.reset(spawn.x, spawn.z, spawn.yaw);
    this.vehicle.updateVisual(1, 0);
    this.foot.place(spawn.x, spawn.z, spawn.yaw);
    this.setPlayMode("driving");
    this.cameraController.snapTo(this.vehicle);
    this.lastIntersection = -1;
    this.persist();
    this.rebuildLists();
  }

  // ---------------------------------------------------------------- player actions

  private startPlaying(): void {
    this.audio.unlock();
    this.audio.uiClick();
    this.state = "playing";
    this.hud.showStart(false);
    this.hud.setVisible(true);
    this.touch.setVisible(this.isTouchDevice);
    this.touch.setMode(this.mode === "driving" ? "car" : "foot");
    this.canvas.focus();
    if (this.hdrFallback) this.hud.toast("This GPU has no float render targets: HDR 64-bit buffer unavailable");
  }

  private togglePause(): void {
    if (this.wheel.isOpen) {
      this.wheel.hide();
      return;
    }
    if (this.dialog.isOpen) {
      this.closeDialog();
      return;
    }
    if (this.fullMap.isOpen) {
      this.fullMap.close();
      return;
    }
    if (this.state === "playing") this.pause();
    else if (this.state === "paused") this.resume();
  }

  private pause(): void {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.hud.showPause(true);
    this.touch.setVisible(false);
  }

  private resume(): void {
    if (this.state !== "paused") return;
    this.state = "playing";
    this.hud.showPause(false);
    this.touch.setVisible(this.isTouchDevice);
    this.touch.setMode(this.mode === "driving" ? "car" : "foot");
    this.canvas.focus();
  }

  private cycleCamera(): void {
    if ((this.state === "menu" || this.state === "lobby") || this.uiLock) return;
    const order: CameraMode[] = this.mode === "driving" ? ["third", "first", "free"] : ["third", "free"];
    const index = order.indexOf(this.cameraController.mode);
    const next = order[(index + 1) % order.length];
    this.cameraController.setMode(next);
    if (next === "third") this.footCamera.reset();
    const labels: Record<CameraMode, string> = { third: "Third Person", first: "First Person", free: "Free Camera" };
    this.hud.setCameraLabel(labels[next]);
    if (next === "free") this.hud.toast("Free camera: WASD move, Shift fast, drag to look, wheel/pinch zoom");
  }

  private interact(): void {
    if (this.state !== "playing" || this.dead || this.uiLock || this.transition || this.mapOrSwitch()) return;
    this.audio.unlock();
    if (this.mode === "driving") this.exitVehicle();
    else if (this.ragHandle < 0) this.enterNearestVehicle();
  }

  private beginOnFoot(): void {
    this.footCamera.reset(this.camYaw);
    this.setPlayMode("onfoot");
    this.lastIntersection = -1;
    if (this.cameraController.mode === "first") {
      this.cameraController.setMode("third");
      this.hud.setCameraLabel("Third Person");
    }
    this.audio.door();
    this.rebuildLists();
  }

  /**
   * Slow: animated exit through the driver door. Fast: instant jump with fall damage (never lethal)
   * and a ragdoll above 50 km/h.
   */
  private exitVehicle(): void {
    const s = this.vehicle.physics.state;
    const kmh = s.speed * 3.6;

    if (kmh < 14 && !this.vehicle.spec.kind) {
      doorOutside(this.vehicle, this.outside);
      if (!this.insideBuilding(this.outside.x, this.outside.z)) {
        this.transition = new VehicleTransition(this.vehicle, false, s.x, s.z, s.yaw);
        this.foot.place(this.transition.x, this.transition.z, s.yaw);
        this.beginOnFoot();
        return;
      }
    }

    const half = this.vehicle.spec.body.width * 0.5 + 0.9;
    const rightX = -Math.cos(s.yaw);
    const rightZ = Math.sin(s.yaw);
    let x = s.x + rightX * half;
    let z = s.z + rightZ * half;
    if (this.insideBuilding(x, z)) {
      x = s.x - rightX * half;
      z = s.z - rightZ * half;
    }
    this.foot.place(x, z, s.yaw);
    this.beginOnFoot();

    if (kmh > 15) {
      if (kmh > 50) this.startPlayerRagdoll(s.velX * 0.8, s.velZ * 0.8, 3 + kmh * 0.04, 2.6 + kmh * 0.01, false);
      this.damage((kmh - 15) * 0.45, "jumped out of a moving vehicle", 10);
    } else {
      this.hud.toast("On foot: WASD / stick move, Shift / RUN to run");
    }
  }

  private enterNearestVehicle(): void {
    this.scanNearest(this.foot.x, this.foot.z, ENTER_RANGE);
    const target = this.nearVehicle;
    if (!target) {
      this.hud.toast("No vehicle nearby");
      return;
    }
    if (this.nearKind === KIND_POLICE) {
      this.hud.toast("You cannot take a police vehicle");
      return;
    }

    if (this.nearKind === KIND_TRAFFIC) {
      if (!this.traffic.release(target) && !this.highway.release(target)) return;
      this.police.report("Carjacking", 2, false, this.foot.x, this.foot.z);
      this.parkVehicle(target);
    }

    if (target.physics.state.speed > 3.5 || target.spec.kind) {
      this.completeEnter(target);
      return;
    }
    this.transition = new VehicleTransition(target, true, this.foot.x, this.foot.z, this.foot.yaw);
    this.audio.door();
  }

  private finishTransition(): void {
    const t = this.transition;
    if (!t) return;
    this.transition = null;
    if (t.isEnter) {
      this.completeEnter(t.vehicle);
    } else {
      this.foot.place(t.x, t.z, t.yaw);
      this.hud.toast("On foot: WASD / stick move, Shift / RUN to run");
    }
  }

  private completeEnter(target: Vehicle): void {
    const index = this.parked.indexOf(target);
    if (index >= 0) this.parked.splice(index, 1);
    if (target !== this.vehicle) {
      this.parkVehicle(this.vehicle);
      this.vehicle = target;
    }
    this.setPlayMode("driving");
    this.seenImpact = this.vehicle.physics.state.impactSerial;
    this.hud.setVehicleName(this.vehicle.spec.name);
    this.cameraController.snapTo(this.vehicle);
    this.lastIntersection = -1;
    this.audio.door();
    this.rebuildLists();
  }

  private parkVehicle(vehicle: Vehicle): void {
    if (this.parked.includes(vehicle)) return;
    this.parked.push(vehicle);
    if (this.parked.length > MAX_PARKED) {
      const oldest = this.parked.find((v) => !this.owned.has(v) && v !== this.vehicle);
      if (oldest) {
        this.parked.splice(this.parked.indexOf(oldest), 1);
        this.scene.remove(oldest.group);
        oldest.dispose();
      }
    }
  }

  private scanNearest(x: number, z: number, maxDistance: number): void {
    this.nearVehicle = null;
    this.nearKind = -1;
    let best = maxDistance;
    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      const s = v.physics.state;
      const distance = Math.hypot(s.x - x, s.z - z) - v.spec.body.length * 0.25;
      if (distance < best) {
        best = distance;
        this.nearVehicle = v;
        this.nearKind = this.kinds[i];
      }
    }
  }

  private updatePrompt(info: PlayerInfo): void {
    if (this.state !== "playing" || this.dead || this.uiLock || this.transition) {
      this.hud.setPrompt(null);
      return;
    }
    const key = this.isTouchDevice ? "ENTER" : "F";
    if (this.mode === "onfoot") {
      this.scanNearest(this.foot.x, this.foot.z, ENTER_RANGE);
      if (this.nearVehicle) {
        if (this.nearKind === KIND_POLICE) this.hud.setPrompt("Police vehicle - cannot be driven");
        else if (this.nearKind === KIND_TRAFFIC) this.hud.setPrompt(`${key}: Take vehicle (carjacking is illegal)`);
        else this.hud.setPrompt(`${key}: Enter vehicle`);
        return;
      }
      const host = this.missions.nearbyStart(info.x, info.z);
      const shop = this.shops.nearby(info.x, info.z);
      if (host) this.hud.setPrompt(`Step on the glowing marker to talk to ${BOSSES[host].name}`);
      else this.hud.setPrompt(shop ? `Step on the green marker to enter ${shop}` : null);
    } else {
      const kmh = this.vehicle.physics.state.speed * 3.6;
      const exitKey = this.isTouchDevice ? "EXIT" : "F";
      if (kmh < 12) this.hud.setPrompt(`${exitKey}: Exit vehicle (walk into buildings for jobs)`);
      else if (kmh < 120) this.hud.setPrompt(`${exitKey}: Jump out (hurts at speed)`);
      else this.hud.setPrompt(null);
    }
  }

  private insideBuilding(x: number, z: number): boolean {
    for (const c of this.world.colliders) {
      if (x > c.minX - 0.4 && x < c.maxX + 0.4 && z > c.minZ - 0.4 && z < c.maxZ + 0.4) return true;
    }
    return false;
  }

  private cycleVehicle(): void {
    if (this.mode !== "driving") return;
    const current = PLAYER_VEHICLES.findIndex((spec) => spec.id === this.vehicle.spec.id);
    this.switchVehicle((current + 1) % PLAYER_VEHICLES.length);
  }

  private switchVehicle(index: number): void {
    if (this.wheel.isOpen) {
      if (index < this.chars.length) this.pickChar(index);
      return;
    }
    if (this.state !== "playing" || this.mode !== "driving" || this.dead || this.uiLock || this.transition) return;
    const spec = PLAYER_VEHICLES[index];
    if (!spec || spec.id === this.vehicle.spec.id) return;
    const st = this.vehicle.physics.state;
    const next = new Vehicle(spec, st.x, st.z, st.yaw);
    this.scene.remove(this.vehicle.group);
    this.vehicle.dispose();
    this.scene.add(next.group);
    this.vehicle = next;
    this.seenImpact = next.physics.state.impactSerial;
    this.hud.setVehicleName(next.spec.name);
    this.cameraController.snapTo(next);
    this.audio.uiClick();
    this.rebuildLists();
  }

  /** Reset: the vehicle goes back to the nearest road, the pedestrian returns to the spawn point. */
  private resetPlayer(): void {
    if ((this.state === "menu" || this.state === "lobby") || this.dead || this.uiLock || this.transition) return;
    if (this.mode === "onfoot") {
      if (this.ragHandle >= 0) this.standUp();
      const spawn = this.world.spawn;
      this.foot.place(spawn.x + 4, spawn.z, spawn.yaw);
      this.footCamera.reset();
      return;
    }

    const s = this.vehicle.physics.state;
    const roadX = clamp(Math.round(s.x / ROAD_SPACING) * ROAD_SPACING, -ROAD_LIMIT, ROAD_LIMIT);
    const roadZ = clamp(Math.round(s.z / ROAD_SPACING) * ROAD_SPACING, -ROAD_LIMIT, ROAD_LIMIT);
    let x = s.x;
    let z = s.z;
    let headings: number[];
    if (Math.abs(s.x - roadX) <= Math.abs(s.z - roadZ)) {
      x = roadX;
      headings = [0, Math.PI];
    } else {
      z = roadZ;
      headings = [Math.PI / 2, -Math.PI / 2];
    }

    let best = headings[0];
    let bestDiff = Infinity;
    for (const heading of headings) {
      const diff = Math.abs(wrapAngle(heading - s.yaw));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = heading;
      }
    }

    this.vehicle.physics.reset(x, z, best);
    this.vehicle.updateVisual(1, 0);
    this.cameraController.snapTo(this.vehicle);
  }

  private onBusted(): void {
    this.money = Math.max(0, this.money - BUSTED_FINE);
    this.hud.toast(`BUSTED! Fine: $${BUSTED_FINE}`);
    this.missions.failActive("Busted by the police");
    this.police.reset();
    this.hud.setWanted(0);
    this.lastStars = 0;
    this.transition = null;
    if (this.ragHandle >= 0) this.standUp();

    const spawn = this.world.spawn;
    this.vehicle.physics.reset(spawn.x, spawn.z, spawn.yaw);
    this.vehicle.updateVisual(1, 0);
    this.foot.place(spawn.x, spawn.z, spawn.yaw);
    this.setPlayMode("driving");
    this.hud.setVehicleName(this.vehicle.spec.name);
    this.cameraController.snapTo(this.vehicle);
    this.lastIntersection = -1;
    this.persist();
    this.rebuildLists();
  }

  // ---------------------------------------------------------------- characters, water, autosave

  private mapOrSwitch(): boolean {
    return this.fullMap.isOpen || this.switching || this.wheel.isOpen;
  }

  private setupCharacters(): void {
    CHARACTERS.forEach((def, i) => {
      let vehicle: Vehicle = this.vehicle;
      if (i > 0) {
        const spec = PLAYER_VEHICLES.find((v) => v.id === def.vehicleId) ?? PLAYER_VEHICLES[0];
        vehicle = new Vehicle(spec, def.startX, def.startZ, def.startYaw);
        this.scene.add(vehicle.group);
        this.parked.push(vehicle);
      }
      this.owned.add(vehicle);
      this.humans.setColors(this.charSlot + i, def.colors.shirt, def.colors.skin, def.colors.pants);
      this.humans.setLook(this.charSlot + i, def.look);
      this.chars.push({
        def,
        money: def.startMoney,
        health: 100,
        mode: def.startMode,
        x: def.startX,
        z: def.startZ,
        yaw: def.startYaw,
        vehicle,
      });
    });
    const first = CHARACTERS[0];
    this.money = this.chars[0].money;
    Object.assign(PLAYER_COLORS, first.colors);
    this.humans.setColors(0, first.colors.shirt, first.colors.skin, first.colors.pants);
    this.hud.setCharacter(first.name);
  }

  /** Copies the live player state into the active character record. */
  private syncActive(): void {
    const c = this.chars[this.active];
    c.vehicle = this.vehicle;
    this.owned.add(this.vehicle);
    c.mode = this.mode;
    c.health = this.health;
    c.money = this.money;
    if (this.mode === "driving") {
      const s = this.vehicle.physics.state;
      c.x = s.x;
      c.z = s.z;
      c.yaw = s.yaw;
    } else {
      c.x = this.foot.x;
      c.z = this.foot.z;
      c.yaw = this.foot.yaw;
    }
  }

  private occupied(vehicle: Vehicle): boolean {
    return this.chars.some((c, i) => i !== this.active && c.mode === "driving" && c.vehicle === vehicle);
  }

  private drawInactive(): void {
    this.chars.forEach((c, i) => {
      const slot = this.charSlot + i;
      if (i === this.active || c.mode === "driving") this.humans.hide(slot);
      else this.humans.set(slot, c.x, 0, c.z, c.yaw, 0, 0);
    });
  }

  private toggleWheel(): void {
    if (this.state !== "playing" || this.dead || this.uiLock || this.transition || this.switching) return;
    if (this.fullMap.isOpen) return;
    if (this.wheel.isOpen) {
      this.wheel.hide();
      return;
    }
    this.syncActive();
    this.wheel.show(
      this.chars.map((c, i) => ({
        name: c.def.name,
        role: c.def.role,
        color: c.def.color,
        place: locationName(c.x, c.z),
        money: c.money,
        active: i === this.active,
      })),
      (i) => this.pickChar(i),
    );
  }

  private pickChar(index: number): void {
    this.wheel.hide();
    if (index === this.active || index < 0 || index >= this.chars.length) return;
    if (this.police.stars > 0) {
      this.hud.toast("You cannot switch while the police are after you");
      return;
    }
    if (this.missions.activeMission) {
      this.hud.toast("Finish or fail your job before switching");
      return;
    }
    this.syncActive();
    const from = this.chars[this.active];
    const to = this.chars[index];
    this.switching = true;
    this.touch.setVisible(false);
    this.hud.setPrompt(null);
    this.flight.start(from.x, from.z, to.x, to.z, () => this.swapTo(index));
  }

  private swapTo(index: number): void {
    const next = this.chars[index];
    const previous = this.vehicle;
    const slot = this.parked.indexOf(next.vehicle);
    if (slot >= 0) this.parked.splice(slot, 1);
    if (previous !== next.vehicle && !this.parked.includes(previous)) this.parked.push(previous);

    this.vehicle = next.vehicle;
    this.active = index;
    this.transition = null;
    if (this.ragHandle >= 0) {
      this.ragdolls.release(this.ragHandle);
      this.ragHandle = -1;
    }
    this.dead = false;
    this.health = next.health;
    this.money = next.money;
    Object.assign(PLAYER_COLORS, next.def.colors);
    this.humans.setColors(0, next.def.colors.shirt, next.def.colors.skin, next.def.colors.pants);
    this.humans.setLook(0, next.def.look);
    this.foot.place(next.x, next.z, next.yaw);
    this.setPlayMode(next.mode);
    this.seenImpact = this.vehicle.physics.state.impactSerial;
    this.hud.setVehicleName(this.vehicle.spec.name);
    this.hud.setCharacter(next.def.name);
    this.hud.setHealth(this.health);
    this.hud.setMoney(this.money);
    this.lastIntersection = -1;
    this.waterTime = 0;
    this.safe.x = next.x;
    this.safe.z = next.z;
    this.safe.yaw = next.yaw;
    this.rebuildLists();
  }

  private finishSwitch(): void {
    this.switching = false;
    if (this.cameraController.mode !== "third") {
      this.cameraController.setMode("third");
      this.hud.setCameraLabel("Third Person");
    }
    this.cameraController.snapTo(this.vehicle);
    this.footCamera.reset();
    this.touch.setVisible(this.isTouchDevice);
    this.touch.setMode(this.mode === "driving" ? "car" : "foot");
    this.audio.uiClick();
    this.hud.toast(`Now playing as ${this.chars[this.active].def.name}`);
    this.persist();
  }

  private restoreCharacters(data: SaveData): void {
    if (data.characters.length !== this.chars.length) {
      this.chars[0].money = data.money;
      this.money = data.money;
      return;
    }
    data.characters.forEach((s, i) => {
      const c = this.chars[i];
      c.money = s.money;
      c.health = s.health;
      c.mode = s.mode;
      c.x = s.x;
      c.z = s.z;
      c.yaw = s.yaw;
      c.vehicle.physics.reset(s.vx, s.vz, s.vyaw);
      c.vehicle.updateVisual(1, 0);
    });
    const first = this.chars[0];
    this.money = first.money;
    this.health = first.health;
    this.setPlayMode(first.mode);
    if (first.mode === "onfoot") this.foot.place(first.x, first.z, first.yaw);

    const active = Math.min(this.chars.length - 1, Math.max(0, Math.floor(data.active)));
    if (active !== this.active) this.swapTo(active);
    this.cameraController.snapTo(this.vehicle);
  }

  /** There are no walls: leaving the land means the sea. */
  private checkWater(dt: number): void {
    if (this.dead || this.transition) return;
    const driving = this.mode === "driving";
    const s = this.vehicle.physics.state;
    const x = driving ? s.x : this.foot.x;
    const z = driving ? s.z : this.foot.z;

    if (isLand(x, z)) {
      this.waterTime = 0;
      this.swimWarn = 0;
      this.safeTimer -= dt;
      if (this.safeTimer <= 0 && isLand(x, z, 8) && (!driving || s.speed < 60)) {
        this.safeTimer = 0.5;
        this.safe.x = x;
        this.safe.z = z;
        this.safe.yaw = driving ? s.yaw : this.foot.yaw;
      }
      return;
    }

    if (!driving) {
      this.waterTime = 0;
      if (distanceToLand(x, z) > 150) {
        this.swimWarn += dt;
        if (this.swimWarn >= 1) {
          this.swimWarn = 0;
          this.hud.toast("You are too far from shore - swim back!");
          this.damage(5, "drowned");
        }
      } else {
        this.swimWarn = 0;
      }
      return;
    }

    // vehicle in the sea: keep the existing sinking and recovery code below this line

    this.waterTime = 0;
    if (driving) {
      this.vehicle.physics.reset(this.safe.x, this.safe.z, this.safe.yaw);
      this.vehicle.updateVisual(1, 0);
      this.cameraController.snapTo(this.vehicle);
      this.money = Math.max(0, this.money - 100);
      this.hud.toast("Your vehicle sank - recovered for $100");
    } else {
      if (this.ragHandle >= 0) this.standUp();
      this.foot.place(this.safe.x, this.safe.z, this.safe.yaw);
      this.hud.toast("You fell into the water");
    }
  }

  private autosaveTick(dt: number): void {
    this.autosave += dt;
    if (this.autosave < 20) return;
    this.autosave = 0;
    this.persist();
  }

  // ---------------------------------------------------------------- shops, phone, tuning, bikes

  private flag(name: string): number {
    return this.save.data.bestTimes[`flag:${name}`] ?? 0;
  }

  private setFlag(name: string, value: number): void {
    this.save.data.bestTimes[`flag:${name}`] = value;
    this.persist();
  }

  /** Garage upgrades and paint are remembered per vehicle model. */
  private applyTuning(v: Vehicle): void {
    const id = v.spec.id;
    const level = (key: string): number => this.flag(`tune:${id}:${key}`);
    v.applyTuning({
      power: 1 + 0.12 * level("engine"),
      top: 1 + 0.06 * level("engine"),
      grip: 1 + 0.15 * level("tires"),
      brake: 1 + 0.2 * level("brakes"),
      nitro: 1 + 0.3 * level("nitro"),
    });
    const paint = this.flag(`paint:${id}`);
    if (paint > 0) v.setPaint(paint);
  }

  private absorb(amount: number, source: string): number {
    let left = amount;
    if (this.flag("helmet") > 0 && (source === "crash" || source === "run over" || source.startsWith("jumped"))) {
      left *= 0.5;
    }
    if (this.armor > 0) {
      const take = Math.min(this.armor, left);
      this.armor -= take;
      left -= take;
      this.hud.setArmor(this.armor);
    }
    return left;
  }

  private makeShopHost(): ShopHost {
    return {
      money: () => this.money,
      spend: (n) => {
        if (n <= 0) return true;
        if (this.money < n) return false;
        this.money -= n;
        this.audio.cash();
        return true;
      },
      earn: (n) => {
        this.money += n;
      },
      toast: (t) => this.hud.toast(t),
      heal: (n) => {
        this.health = Math.min(100, this.health + n);
      },
      health: () => this.health,
      armor: () => this.armor,
      addArmor: (n) => {
        this.armor = Math.min(100, this.armor + n);
        this.hud.setArmor(this.armor);
      },
      flag: (n) => this.flag(n),
      setFlag: (n, v) => this.setFlag(n, v),
      setShirt: (hex) => {
        PLAYER_COLORS.shirt = hex;
        this.chars[this.active].def.colors.shirt = hex;
        this.humans.setColors(0, PLAYER_COLORS.shirt, PLAYER_COLORS.skin, PLAYER_COLORS.pants);
      },
      resprayVehicle: (hex) => {
        this.vehicle.setPaint(hex);
        this.setFlag(`paint:${this.vehicle.spec.id}`, hex);
      },
      refillNitro: () => {
        const s = this.vehicle.physics.state;
        s.nitro = this.vehicle.spec.nitroCapacity;
        s.nitroLocked = false;
      },
      wantedStars: () => this.police.stars,
      clearWanted: () => {
        this.police.reset();
        this.hud.setWanted(0);
        this.lastStars = 0;
      },
      spawnBike: (id) => this.spawnBikeAtDoor(id),
      vehicleName: () => this.vehicle.spec.name,
      vehicleId: () => this.vehicle.spec.id,
      retune: () => this.applyTuning(this.vehicle),
    };
  }

  private openShopDialog(id: string): void {
    if (this.dialog.isOpen || this.dead || this.transition || this.state !== "playing" || this.mapOrSwitch()) return;
    this.uiLock = true;
    this.currentShop = id;
    this.dialog.fade(true);
    window.setTimeout(() => {
      openShop(id, this.shopHost, this.dialog, () => this.closeDialog());
      this.dialog.fade(false);
    }, 280);
  }

  private blockedAt(x: number, z: number, margin: number): boolean {
    for (const c of this.world.colliders) {
      if (x > c.minX - margin && x < c.maxX + margin && z > c.minZ - margin && z < c.maxZ + margin) return true;
    }
    return false;
  }

  private findSpotNear(x: number, z: number, radius: number): { x: number; z: number; yaw: number } | null {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = x + Math.sin(a) * radius;
      const sz = z + Math.cos(a) * radius;
      if (!isLand(sx, sz, 4) || this.blockedAt(sx, sz, 3)) continue;
      let free = true;
      for (const v of this.allVehicles) {
        const s = v.physics.state;
        if (Math.hypot(s.x - sx, s.z - sz) < 5) {
          free = false;
          break;
        }
      }
      if (free) return { x: sx, z: sz, yaw: this.foot.yaw };
    }
    return null;
  }

  private spawnBikeAtDoor(specId: string): boolean {
    const spec = PLAYER_VEHICLES.find((v) => v.id === specId);
    const shop = landmarkById(this.currentShop);
    if (!spec) return false;
    const spot = this.findSpotNear(shop.doorX, shop.doorZ, 6);
    if (!spot) return false;
    const bike = new Vehicle(spec, spot.x, spot.z, spot.yaw);
    this.scene.add(bike.group);
    this.parked.push(bike);
    this.owned.add(bike);
    this.rebuildLists();
    return true;
  }

  private spawnStreetBikes(): void {
    const spots: Array<[string, number, number]> = [
      ["nexora-viper", 8, -70],
      ["nexora-bmx", -8, -70],
      ["nexora-scrambler", -1485, 1885],
      ["nexora-bmx", 2085, 1585],
    ];
    for (const [id, x, z] of spots) {
      const spec = PLAYER_VEHICLES.find((v) => v.id === id);
      if (!spec) continue;
      const bike = new Vehicle(spec, x, z, 0);
      this.scene.add(bike.group);
      this.parked.push(bike);
      this.owned.add(bike);
    }
  }

  private openPhone(): void {
    if (this.state !== "playing" || this.dead || this.uiLock || this.transition || this.mapOrSwitch()) return;
    const tier = this.flag("phone");
    if (tier < 1) {
      this.hud.toast("You need a phone. Buy one at a Nexora Mobile store.");
      return;
    }
    this.uiLock = true;
    this.dialog.show({
      place: "Nexora Phone",
      speaker: this.chars[this.active].def.name,
      role: tier >= 2 ? "Pro plan" : "Basic plan",
      color: "#1f8ef1",
      text: `Who do you want to call?  Money: $${this.money}`,
      options: [
        { label: "My vehicle  -  $80", primary: true, onSelect: () => this.callVehicle() },
        { label: "Taxi  -  fast travel", primary: true, onSelect: () => this.phoneTaxi(tier >= 2 ? 0.5 : 1) },
        { label: "Hang up", onSelect: () => this.closeDialog() },
      ],
    });
  }

  private callVehicle(): void {
    if (this.mode === "driving") {
      this.hud.toast("You are already in a vehicle");
      return;
    }
    if (this.money < 80) {
      this.hud.toast("Not enough money");
      return;
    }
    const spot = this.findSpotNear(this.foot.x, this.foot.z, 9);
    if (!spot) {
      this.hud.toast("No room nearby for your vehicle");
      return;
    }
    this.money -= 80;
    this.vehicle.physics.reset(spot.x, spot.z, spot.yaw);
    this.vehicle.updateVisual(1, 0);
    this.closeDialog();
    this.hud.toast("Your vehicle has arrived  -$80");
  }

  private phoneTaxi(discount: number): void {
    const pretty = (name: string): string =>
      name
        .split(" ")
        .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
        .join(" ");
    const spawn = this.world.spawn;
    const list: Array<{ name: string; x: number; z: number; dx: number; dz: number }> = [
      { name: "Nexora City - Downtown", x: spawn.x, z: spawn.z + 10, dx: 0, dz: 0 },
      { name: "Harbor Island - Hotel", x: 1100, z: 34, dx: 0, dz: -4 },
    ];
    for (const t of TOWNS) {
      const hq = landmarkById(t.hq);
      list.push({ name: pretty(t.name), x: hq.doorX, z: hq.doorZ, dx: -4, dz: 0 });
    }
    const info = this.buildPlayerInfo();
    this.dialog.show({
      place: "Nexora Taxi",
      speaker: "Dispatcher",
      role: discount < 1 ? "Pro member: half fare" : "Standard fare",
      color: "#f1c40f",
      text: `Where to?  Money: $${this.money}`,
      options: [
        ...list.map((d) => {
          const cost = Math.max(10, Math.round((20 + Math.hypot(d.x - info.x, d.z - info.z) / 25) * discount));
          return { label: `${d.name}  -  $${cost}`, primary: true, onSelect: () => this.taxiTo(d, cost) };
        }),
        { label: "Never mind", onSelect: () => this.closeDialog() },
      ],
    });
  }

  private taxiTo(dest: { x: number; z: number; dx: number; dz: number }, cost: number): void {
    if (this.missions.activeMission) {
      this.hud.toast("You cannot take a taxi during a job");
      return;
    }
    if (this.money < cost) {
      this.hud.toast("Not enough money");
      return;
    }
    this.money -= cost;
    this.dialog.hide();
    this.dialog.fade(true);
    window.setTimeout(() => {
      if (this.ragHandle >= 0) this.standUp();
      this.foot.place(dest.x + dest.dx, dest.z + dest.dz, 0);
      if (this.mode === "driving") this.setPlayMode("onfoot");
      if (this.cameraController.mode !== "third") {
        this.cameraController.setMode("third");
        this.hud.setCameraLabel("Third Person");
      }
      this.footCamera.reset();
      this.safe.x = this.foot.x;
      this.safe.z = this.foot.z;
      this.safe.yaw = 0;
      this.lastIntersection = -1;
      this.dialog.fade(false);
      this.uiLock = false;
      this.hud.toast(`Taxi fare: -$${cost}`);
      this.rebuildLists();
    }, 320);
  }

  // ---------------------------------------------------------------- menu, lobby, save files

  private notify(text: string): void {
    if (this.state === "playing" || this.state === "paused") {
      this.hud.toast(text);
    } else {
      this.menu.setNote(text);
      this.menu.setLobbyNote(text);
    }
  }

  private refreshLobby(): void {
    const d = this.save.data;
    const selected = avatarById(d.avatar);
    this.menu.renderLobby({
      coins: d.coins,
      name: d.name,
      selectedName: d.name.trim() || selected.name,
      avatars: AVATARS.map((a) => ({
        id: a.id,
        name: a.name,
        role: a.role,
        price: a.price,
        owned: d.avatars.includes(a.id),
        selected: a.id === d.avatar,
        color: a.color,
      })),
    });
    this.lobby.setAvatar(selected);
  }

  private beginLobby(): void {
    this.state = "lobby";
    this.pendingNew = false;
    this.menu.hideMenu();
    this.menu.showLobby();
    this.refreshLobby();
    this.lobby.resize(window.innerWidth / window.innerHeight);
  }

  private menuLoad(): void {
    const data = this.save.data;
    if (!data.started) return;
    if (data.seed !== readSeed()) {
      writeSeed(data.seed);
      setBootIntent("load");
      this.menu.setNote("Rebuilding your world...");
      window.setTimeout(() => window.location.reload(), 150);
      return;
    }
    this.missions.setCompleted(data.completed);
    this.restoreCharacters(data);
    this.beginLobby();
  }

  private menuSingle(): void {
    if (!this.save.data.started) {
      this.save.data.seed = readSeed();
      this.beginLobby();
      return;
    }
    if (!this.pendingNew) {
      this.pendingNew = true;
      this.menu.setNote("This replaces your saved world (characters and coins are kept). Tap Single Player again to confirm.");
      return;
    }
    this.pendingNew = false;
    const seed = 1 + Math.floor(Math.random() * 2147483000);
    this.save.resetWorld(seed);
    writeSeed(seed);
    setBootIntent("lobby");
    this.menu.setNote("Generating a new world...");
    window.setTimeout(() => window.location.reload(), 200);
  }

  private applyLooks(): void {
    const active = this.chars[this.active];
    for (let i = 0; i < this.chars.length; i++) {
      const def = this.chars[i].def;
      this.humans.setColors(this.charSlot + i, def.colors.shirt, def.colors.skin, def.colors.pants);
      this.humans.setLook(this.charSlot + i, def.look);
    }
    this.humans.setColors(0, active.def.colors.shirt, active.def.colors.skin, active.def.colors.pants);
    this.humans.setLook(0, active.def.look);
    this.hud.setCharacter(active.def.name);
  }

  private pickAvatar(id: string): void {
    const d = this.save.data;
    if (!d.avatars.includes(id)) return;
    d.avatar = id;
    this.save.save();
    this.syncProfile();
    this.refreshLobby();
  }

  private buyAvatar(id: string): void {
    const d = this.save.data;
    const avatar = avatarById(id);
    if (d.avatars.includes(id)) return;
    if (d.coins < avatar.price) {
      this.menu.setLobbyNote(`Not enough coins for ${avatar.name}`);
      return;
    }
    d.coins -= avatar.price;
    d.avatars.push(id);
    d.avatar = id;
    this.save.save();
    this.menu.setLobbyNote(`${avatar.name} unlocked`);
    this.syncProfile();
    this.refreshLobby();
  }

  private setPlayerName(name: string): void {
    this.save.data.name = name.slice(0, 16);
    this.save.save();
    const selected = avatarById(this.save.data.avatar);
    this.syncProfile();
    this.menu.renderLobby({
      coins: this.save.data.coins,
      name: this.save.data.name,
      selectedName: this.save.data.name.trim() || selected.name,
      avatars: AVATARS.map((a) => ({
        id: a.id,
        name: a.name,
        role: a.role,
        price: a.price,
        owned: this.save.data.avatars.includes(a.id),
        selected: a.id === this.save.data.avatar,
        color: a.color,
      })),
    });
  }

  private async exportNow(): Promise<void> {
    if (this.exportBusy) return;
    this.exportBusy = true;
    try {
      if (this.state === "playing" || this.state === "paused") this.persist();
      const result = await exportSave(this.save.data);
      if (result.method === "cancelled") return;
      if (result.method === "share") this.notify("Pick Files and then Documents in the share sheet to keep your save");
      else if (result.method === "download") this.notify("Save stored in your Downloads folder");
      else this.notify(`Saved ${result.name}`);
    } finally {
      this.exportBusy = false;
    }
  }

  private async importFile(file: File): Promise<void> {
    const parsed = parseSaveFile(await file.text());
    if (!parsed) {
      this.menu.setNote("That file is not a valid NEXORA DRIVE save.");
      return;
    }
    this.save.data = parsed;
    this.save.save();
    this.refreshMenu();
    this.menu.setNote("Save imported. Tap Load to continue.");
  }

  private updateRipple(): void {
    const swimming = this.mode === "onfoot" && !this.dead && !isLand(this.foot.x, this.foot.z);
    this.ripple.visible = swimming;
    if (!swimming) return;
    const pulse = 1 + 0.25 * Math.sin(this.clock * 5);
    this.ripple.position.set(this.foot.x, -2.55, this.foot.z);
    this.ripple.scale.set(pulse, 1, pulse);
  }

  // ---------------------------------------------------------------- multiplayer

  private async mpCreate(rawName: string, room: string, max: number): Promise<void> {
    const name = rawName.trim().slice(0, 16);
    if (!isNetConfigured()) {
      this.mp.setNote("Multiplayer is not configured yet (Supabase keys are missing).");
      return;
    }
    if (!name) {
      this.mp.setNote("Enter your name first.");
      return;
    }
    this.save.data.name = name;
    this.save.save();
    this.mp.setBusy(true, "Creating room...");
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const session = await openSession({
          role: "create",
          code: makeRoomCode(),
          name,
          avatar: this.save.data.avatar,
          room: room.trim().slice(0, 20) || `${name}'s room`,
          max: Math.min(6, Math.max(2, Math.floor(max))),
          seed: readSeed(),
        });
        this.mp.setBusy(false, "");
        this.attachSession(session);
        this.beginLobby();
        return;
      } catch (error) {
        if (error instanceof NetError && error.code === "in-use") continue;
        this.mp.setBusy(false, error instanceof Error ? error.message : String(error));
        return;
      }
    }
    this.mp.setBusy(false, "Could not find a free room code, please try again.");
  }

  private async mpJoin(rawName: string, rawCode: string): Promise<void> {
    const name = rawName.trim().slice(0, 16);
    const code = normalizeCode(rawCode);
    if (!isNetConfigured()) {
      this.mp.setNote("Multiplayer is not configured yet (Supabase keys are missing).");
      return;
    }
    if (!name) {
      this.mp.setNote("Enter your name first.");
      return;
    }
    if (code.length !== 5) {
      this.mp.setNote("A room code has 5 characters.");
      return;
    }
    this.save.data.name = name;
    this.save.save();
    this.mp.setBusy(true, "Joining room...");
    try {
      const session = await openSession({ role: "join", code, name, avatar: this.save.data.avatar });
      if (session.room.seed !== readSeed()) {
        session.leave();
        writeSeed(session.room.seed);
        setPendingJoin({ code, name });
        this.mp.setBusy(true, "Loading the room's world...");
        window.setTimeout(() => window.location.reload(), 250);
        return;
      }
      this.mp.setBusy(false, "");
      this.attachSession(session);
      this.beginLobby();
    } catch (error) {
      this.mp.setBusy(false, error instanceof Error ? error.message : String(error));
    }
  }

  private attachSession(session: NetSession): void {
    this.net = session;
    session.onPlayers = (players, joined, left) => {
      this.remote.sync(players, session.id);
      for (const p of joined) if (p.id !== session.id) this.notify(`${p.name} joined`);
      for (const p of left) if (p.id !== session.id) this.notify(`${p.name} left`);
      this.updateRoomLabel();
    };
    session.onState = (state) => this.remote.applyState(state);
    session.onClosed = (reason) => this.leaveRoom(reason);
    this.remote.sync(session.playerList(), session.id);
    this.updateRoomLabel();
  }

  private leaveRoom(reason: string): void {
    const session = this.net;
    this.net = null;
    if (session) session.leave();
    this.remote.clear();
    document.getElementById("hud-room")?.classList.add("hidden");
    document.getElementById("lobby-room")?.classList.add("hidden");
    this.hud.showPause(false);
    this.hud.setVisible(false);
    this.touch.setVisible(false);
    this.menu.hideLobby();
    this.state = "menu";
    this.refreshMenu();
    if (reason) this.menu.setNote(reason);
  }

  private updateRoomLabel(): void {
    const session = this.net;
    if (!session) return;
    const text = `ROOM ${session.code} - ${session.players.size}/${session.room.max}`;
    for (const id of ["hud-room", "lobby-room"]) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.textContent = text;
      el.classList.remove("hidden");
    }
  }

  private syncProfile(): void {
    if (!this.net) return;
    const d = this.save.data;
    this.net.setProfile(d.name.trim() || avatarById(d.avatar).name, d.avatar);
  }

  private sendAway(): void {
    this.net?.sendState({ m: 2, x: 0, z: 0, yaw: 0, sp: 0, v: "", sw: 0, st: 0, n: 0 });
  }

  private pumpNet(dt: number): void {
    const session = this.net;
    if (!session || (this.state !== "playing" && this.state !== "paused")) return;
    this.netTimer += dt;
    if (this.netTimer < 0.125) return;
    this.netTimer = 0;

    const driving = this.mode === "driving";
    const s = this.vehicle.physics.state;
    const r1 = (n: number): number => Math.round(n * 10) / 10;
    const r2 = (n: number): number => Math.round(n * 100) / 100;
    const r3 = (n: number): number => Math.round(n * 1000) / 1000;
    session.sendState({
      m: driving ? 0 : 1,
      x: r2(driving ? s.x : this.foot.x),
      z: r2(driving ? s.z : this.foot.z),
      yaw: r3(driving ? s.yaw : this.foot.yaw),
      sp: r1(driving ? s.forwardSpeed : this.foot.speed),
      v: this.vehicle.spec.id,
      sw: !driving && this.foot.swimming ? 1 : 0,
      st: driving ? r2(s.steerInput) : 0,
      n: driving && s.nitroActive ? 1 : 0,
    });
  }

  private refreshMenu(): void {
    const d = this.save.data;
    const money = d.characters[d.active]?.money ?? d.money;
    const info = d.started ? `$${money} - ${d.completed.length} jobs` : "";

    this.menu.showMenu(d.started, info);
    this.mp.reset();
    this.mp.prefill(d.name);
  }


  private lobbyBack(): void {
    if (this.net) {
      this.leaveRoom("");
      return;
    }

    this.menu.hideLobby();
    this.state = "menu";
    this.refreshMenu();
  }


  private lobbyPlay(): void {
    const d = this.save.data;
    const avatar = avatarById(d.avatar);
    const first = this.chars[0];

    first.def = {
      ...first.def,
      name: d.name.trim() || avatar.name,
      colors: { ...avatar.colors },
      look: avatar.look,
    };

    this.applyLooks();

    if (!this.net) {
      d.started = true;
      d.seed = readSeed();
    }

    this.menu.hideLobby();
    this.startPlaying();
    this.persist();
  }


  private exitToLobby(): void {
    this.persist();
    this.sendAway();

    this.hud.showPause(false);
    this.hud.setVisible(false);
    this.touch.setVisible(false);

    this.state = "lobby";
    this.menu.showLobby();
    this.refreshLobby();
    this.lobby.resize(window.innerWidth / window.innerHeight);
  }

  private readonly onResize = (): void => {
    if (this.pipeline) this.pipeline.resize();
    else this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.cameraController.resize(window.innerWidth / window.innerHeight);
    if (this.fullMap.isOpen) this.fullMap.open();
    this.lobby.resize(window.innerWidth / window.innerHeight);
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.pause();
  };
}