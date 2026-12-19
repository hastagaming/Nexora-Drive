import type { MissionInfo } from "../missions/MissionManager";
import { wrapAngle } from "../utils/MathUtils";

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required element #${id}`);
  return node as T;
}

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export interface HudSnapshot {
  speedKmh: number;
  gear: number;
  rpm01: number;
  nitro01: number;
  nitroActive: boolean;
  drifting: boolean;
}

export interface HudHandlers {
  onStart(): void;
  onResume(): void;
  onReset(): void;
}

export class HUD {
  private readonly root = byId("hud");
  private readonly vehicleName = byId("hud-vehicle");
  private readonly cameraLabel = byId("hud-camera");
  private readonly fpsLabel = byId("hud-fps");
  private readonly clockLabel = byId("hud-clock");
  private readonly moneyLabel = byId("hud-money");
  private readonly driftLabel = byId("hud-drift");
  private readonly wantedLabel = byId("hud-wanted");
  private readonly promptLabel = byId("hud-prompt");
  private readonly toastLabel = byId("toast");
  private readonly interactButton = byId("btn-interact");
  private readonly speedValue = byId("speed-value");
  private readonly gearValue = byId("gear-value");
  private readonly rpmFill = byId("rpm-fill");
  private readonly nitroWrap = byId("nitro-wrap");
  private readonly nitroFill = byId("nitro-fill");
  private readonly hint = byId("hint");
  private readonly startOverlay = byId("overlay-start");
  private readonly pauseOverlay = byId("overlay-pause");
  private readonly missionBox = byId("hud-mission");
  private readonly missionTitle = byId("mission-title");
  private readonly missionObjective = byId("mission-objective");
  private readonly missionTimer = byId("mission-timer");
  private readonly missionProgress = byId("mission-progress");
  private readonly missionDistance = byId("mission-distance");
  private readonly missionArrow = byId("mission-arrow");
  private readonly healthFill = byId("health-fill");
  private readonly healthText = byId("health-text");
  private readonly damageFlash = byId("damage-flash");
  private readonly wastedLabel = byId("wasted");

  private lastHealth = -1;
  private lastSpeed = -1;
  private lastGear = "";
  private lastRpm = -1;
  private lastNitro = -1;
  private lastNitroActive = false;
  private lastDrifting = false;
  private lastPrompt: string | null = null;
  private missionHidden = true;
  private hintTimer = 0;
  private toastTimer = 0;
  constructor() {
    this.missionBox.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.missionBox.classList.toggle("collapsed");
    });
  }

  bind(handlers: HudHandlers): void {
    byId("btn-start").addEventListener("click", () => handlers.onStart());
    byId("btn-resume").addEventListener("click", () => handlers.onResume());
    byId("btn-reset").addEventListener("click", () => handlers.onReset());
  }

  onPromptClick(callback: () => void): void {
    this.promptLabel.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      callback();
    });
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle("hidden", !visible);
    if (visible) {
      this.hint.classList.remove("faded");
      window.clearTimeout(this.hintTimer);
      this.hintTimer = window.setTimeout(() => this.hint.classList.add("faded"), 16000);
    }
  }

  showStart(visible: boolean): void {
    this.startOverlay.classList.toggle("hidden", !visible);
  }

  showPause(visible: boolean): void {
    this.pauseOverlay.classList.toggle("hidden", !visible);
  }

  private vehicleLabel = "";
  private characterLabel = "";

  setVehicleName(name: string): void {
    this.vehicleLabel = name;
    this.refreshVehicleChip();
  }

  setCharacter(name: string): void {
    this.characterLabel = name;
    this.refreshVehicleChip();
  }

  private refreshVehicleChip(): void {
    setText(
      this.vehicleName,
      this.characterLabel ? `${this.characterLabel} · ${this.vehicleLabel}` : this.vehicleLabel,
    );
  }

  setCameraLabel(label: string): void {
    setText(this.cameraLabel, label);
  }

  setFps(fps: number): void {
    setText(this.fpsLabel, `${fps} FPS`);
  }

  setClock(text: string): void {
    setText(this.clockLabel, text);
  }

  setMoney(amount: number): void {
    setText(this.moneyLabel, `$${amount}`);
  }

  setInteractLabel(text: string): void {
    setText(this.interactButton, text);
  }

  setDrivingUi(driving: boolean): void {
    this.root.classList.toggle("onfoot", !driving);
  }

  setWanted(stars: number): void {
    if (stars <= 0) {
      this.wantedLabel.classList.add("hidden");
      this.wantedLabel.classList.remove("flash");
      this.wantedLabel.textContent = "";
      return;
    }
    this.wantedLabel.textContent = "★".repeat(stars) + "☆".repeat(5 - stars);
    this.wantedLabel.classList.remove("hidden");
    this.wantedLabel.classList.add("flash");
  }

  setPrompt(text: string | null): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    if (text === null) {
      this.promptLabel.classList.add("hidden");
    } else {
      this.promptLabel.textContent = text;
      this.promptLabel.classList.remove("hidden");
    }
  }

  toast(text: string): void {
    this.toastLabel.textContent = text;
    this.toastLabel.classList.add("show");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastLabel.classList.remove("show"), 3000);
  }

  setMission(info: MissionInfo | null, px: number, pz: number, camYaw: number): void {
    if (!info) {
      if (!this.missionHidden) {
        this.missionBox.classList.add("hidden");
        this.missionHidden = true;
      }
      return;
    }
    if (this.missionHidden) {
      this.missionBox.classList.remove("hidden");
      this.missionHidden = false;
    }
    setText(this.missionTitle, info.title);
    setText(this.missionObjective, info.objective);
    const seconds = Math.max(0, Math.ceil(info.timeLeft));
    setText(this.missionTimer, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
    setText(this.missionProgress, info.progress);
    setText(this.missionDistance, info.distance !== null ? `${Math.round(info.distance)} m` : "");
    if (info.targetX !== null && info.targetZ !== null) {
      const relative = wrapAngle(Math.atan2(info.targetX - px, info.targetZ - pz) - camYaw);
      this.missionArrow.style.visibility = "visible";
      this.missionArrow.style.transform = `rotate(${(-relative * 180) / Math.PI}deg)`;
    } else {
      this.missionArrow.style.visibility = "hidden";
    }
  }

  private armor = 0;

  setArmor(value: number): void {
    this.armor = Math.max(0, Math.round(value));
    this.lastHealth = -1;
  }

  setHealth(value: number): void {
    const v = Math.max(0, Math.round(value));
    if (v === this.lastHealth) return;
    this.lastHealth = v;
    this.healthFill.style.width = `${v}%`;
    setText(this.healthText, this.armor > 0 ? `${v}  +${this.armor}` : String(v));
  }

  flashDamage(strength: number): void {
    this.damageFlash.style.transition = "none";
    this.damageFlash.style.opacity = String(Math.min(1, 0.35 + strength));
    void this.damageFlash.offsetWidth;
    this.damageFlash.style.transition = "opacity 0.6s ease-out";
    this.damageFlash.style.opacity = "0";
  }

  showWasted(visible: boolean): void {
    this.wastedLabel.classList.toggle("hidden", !visible);
  }

  update(snapshot: HudSnapshot): void {
    const speed = Math.round(snapshot.speedKmh);
    if (speed !== this.lastSpeed) {
      this.speedValue.textContent = String(speed);
      this.lastSpeed = speed;
    }

    const gear = snapshot.gear < 0 ? "R" : snapshot.gear === 0 ? "N" : String(snapshot.gear);
    if (gear !== this.lastGear) {
      this.gearValue.textContent = gear;
      this.lastGear = gear;
    }

    const rpm = Math.round(snapshot.rpm01 * 100);
    if (rpm !== this.lastRpm) {
      this.rpmFill.style.width = `${rpm}%`;
      this.rpmFill.classList.toggle("redline", snapshot.rpm01 > 0.92);
      this.lastRpm = rpm;
    }

    const nitro = Math.round(snapshot.nitro01 * 100);
    if (nitro !== this.lastNitro) {
      this.nitroFill.style.width = `${nitro}%`;
      this.lastNitro = nitro;
    }

    if (snapshot.nitroActive !== this.lastNitroActive) {
      this.nitroWrap.classList.toggle("active", snapshot.nitroActive);
      this.lastNitroActive = snapshot.nitroActive;
    }

    if (snapshot.drifting !== this.lastDrifting) {
      this.driftLabel.classList.toggle("hidden", !snapshot.drifting);
      this.lastDrifting = snapshot.drifting;
    }
  }
}