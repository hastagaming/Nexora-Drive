import type { InputAction, InputManager, TouchSource } from "../core/InputManager";

const TAP_ACTIONS: ReadonlySet<string> = new Set([
  "camera",
  "reset",
  "pause",
  "interact",
  "nextVehicle",
  "quality",
  "map",
  "characters",
  "phone",
]);

/**
 * Binds every element with a data-touch attribute: the on-screen controls and the HUD tool
 * buttons (CAM, MAP, GFX, RST, pause), which also work with a mouse on desktop.
 */
export class TouchControls implements TouchSource {
  stickX = 0;
  stickY = 0;

  private readonly held = new Set<string>();
  private readonly buttons: HTMLElement[] = [];
  private readonly carPanel: HTMLElement | null;
  private readonly footPanel: HTMLElement | null;
  private readonly stick: HTMLElement | null;
  private readonly knob: HTMLElement | null;
  private stickPointer: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly input: InputManager,
  ) {
    this.carPanel = document.getElementById("touch-car");
    this.footPanel = document.getElementById("touch-foot");
    this.stick = document.getElementById("stick");
    this.knob = document.getElementById("stick-knob");

    for (const id of ["touch-controls", "hud-tools"]) {
      const element = document.getElementById(id);
      if (element) element.addEventListener("contextmenu", (event) => event.preventDefault());
    }

    document.querySelectorAll<HTMLElement>("[data-touch]").forEach((button) => {
      this.buttons.push(button);
      this.bind(button);
    });
    this.bindStick();
  }

  isHeld(name: string): boolean {
    return this.held.has(name);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle("hidden", !visible);
    if (!visible) this.releaseAll();
  }

  setMode(mode: "car" | "foot"): void {
    if (this.carPanel) this.carPanel.classList.toggle("hidden", mode !== "car");
    if (this.footPanel) this.footPanel.classList.toggle("hidden", mode !== "foot");
    this.releaseAll();
  }

  private releaseAll(): void {
    this.held.clear();
    for (const button of this.buttons) button.classList.remove("active");
    this.resetStick();
  }

  private bind(button: HTMLElement): void {
    const name = button.dataset.touch;
    if (!name) return;
    const isTap = TAP_ACTIONS.has(name);

    const press = (event: PointerEvent): void => {
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional.
      }
      button.classList.add("active");
      if (isTap) this.input.trigger(name as InputAction);
      else this.held.add(name);
    };

    const release = (): void => {
      button.classList.remove("active");
      this.held.delete(name);
    };

    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", () => {
      release();
      button.blur();
    });
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  }

  private bindStick(): void {
    const stick = this.stick;
    const knob = this.knob;
    if (!stick || !knob) return;

    const update = (event: PointerEvent): void => {
      const rect = stick.getBoundingClientRect();
      const radius = rect.width / 2;
      const dx = event.clientX - (rect.left + radius);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const len = Math.hypot(dx, dy);
      const k = len > radius ? radius / len : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      this.stickX = Math.max(-1, Math.min(1, (dx * k) / radius));
      this.stickY = Math.max(-1, Math.min(1, (-dy * k) / radius));
    };

    stick.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.stickPointer = event.pointerId;
      try {
        stick.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional.
      }
      update(event);
    });
    stick.addEventListener("pointermove", (event) => {
      if (event.pointerId === this.stickPointer) update(event);
    });
    const end = (event: PointerEvent): void => {
      if (event.pointerId === this.stickPointer) this.resetStick();
    };
    stick.addEventListener("pointerup", end);
    stick.addEventListener("pointercancel", end);
  }

  private resetStick(): void {
    this.stickPointer = null;
    this.stickX = 0;
    this.stickY = 0;
    if (this.knob) this.knob.style.transform = "translate(0px, 0px)";
  }
}