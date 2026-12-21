export interface InputState {
  /** Car controls (W/S/A/D, Space, Shift, H). */
  throttle: number;
  brake: number;
  /** Positive = steer left. */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
  horn: boolean;
  /** On-foot controls: moveX positive = right, moveY positive = forward (relative to the camera). */
  moveX: number;
  moveY: number;
  run: boolean;
}

export type InputAction =
  | "camera"
  | "pause"
  | "reset"
  | "interact"
  | "nextVehicle"
  | "quality"
  | "music"
  | "timeSkip"
  | "map"
  | "blood"
  | "vehicle1"
  | "vehicle2"
  | "vehicle3"
  | "vehicle4"
  | "vehicle5"
  | "vehicle6"
  | "phone"
  | "vehicle7"
  | "vehicle8"
  | "vehicle9"
  | "camfollow"
  | "characters";

export interface TouchSource {
  isHeld(name: string): boolean;
  readonly stickX: number;
  readonly stickY: number;
}

export type HeldSource = TouchSource;

const ACTION_KEYS: Readonly<Partial<Record<string, InputAction>>> = {
  KeyC: "camera",
  Escape: "pause",
  KeyR: "reset",
  KeyF: "interact",
  KeyE: "interact",
  KeyV: "nextVehicle",
  KeyG: "quality",
  KeyM: "music",
  KeyN: "timeSkip",
  KeyB: "blood",
  KeyQ: "characters",
  Tab: "map",
  Digit1: "vehicle1",
  Digit2: "vehicle2",
  Digit3: "vehicle3",
  Digit4: "vehicle4",
  Digit5: "vehicle5",
  Digit6: "vehicle6",
  KeyP: "phone",
  Digit7: "vehicle7",
  Digit8: "vehicle8",
  Digit9: "vehicle9",
  KeyT: "camfollow",
};

const PREVENT_DEFAULT_KEYS: ReadonlySet<string> = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Tab",
]);

const STICK_DEADZONE = 0.12;

function dead(value: number): number {
  const m = Math.abs(value);
  if (m < STICK_DEADZONE) return 0;
  return Math.sign(value) * ((m - STICK_DEADZONE) / (1 - STICK_DEADZONE));
}

export class InputManager {
  readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    horn: false,
    moveX: 0,
    moveY: 0,
    run: false,
  };

  private readonly keys = new Set<string>();
  private readonly handlers = new Map<InputAction, () => void>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private touch: TouchSource | null = null;
  private wheelAccum = 0;
  private pinchAccum = 0;
  private lastPinch = 0;
  private lookPointer: number | null = null;
  private lookX = 0;
  private lookY = 0;
  private padCamera = false;
  private padPause = false;
  private padReset = false;
  private padInteract = false;

  constructor(private readonly target: Window) {
    target.addEventListener("keydown", this.onKeyDown);
    target.addEventListener("keyup", this.onKeyUp);
    target.addEventListener("blur", this.onBlur);
    target.addEventListener("wheel", this.onWheel, { passive: true });
  }

  onAction(action: InputAction, handler: () => void): void {
    this.handlers.set(action, handler);
  }

  trigger(action: InputAction): void {
    const handler = this.handlers.get(action);
    if (handler) handler();
  }

  attachTouch(source: TouchSource): void {
    this.touch = source;
  }

  /** One-finger or mouse drag looks around; two fingers pinch to zoom. */
  attachLook(element: HTMLElement): void {
    element.addEventListener("pointerdown", this.onLookDown);
    element.addEventListener("pointermove", this.onLookMove);
    element.addEventListener("pointerup", this.onLookEnd);
    element.addEventListener("pointercancel", this.onLookEnd);
    element.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  get isLooking(): boolean {
    return this.lookPointer !== null;
  }

  takeLookX(): number {
    const value = this.lookX;
    this.lookX = 0;
    return value;
  }

  takeLookY(): number {
    const value = this.lookY;
    this.lookY = 0;
    return value;
  }

  takePinch(): number {
    const value = this.pinchAccum;
    this.pinchAccum = 0;
    return value;
  }

  consumeWheel(): number {
    const value = this.wheelAccum;
    this.wheelAccum = 0;
    return value;
  }

  update(): void {
    const k = this.keys;
    const up = k.has("KeyW") || k.has("ArrowUp");
    const down = k.has("KeyS") || k.has("ArrowDown");
    const left = k.has("KeyA") || k.has("ArrowLeft");
    const right = k.has("KeyD") || k.has("ArrowRight");

    let throttle = up ? 1 : 0;
    let brake = down ? 1 : 0;
    let steer = (left ? 1 : 0) - (right ? 1 : 0);
    let handbrake = k.has("Space");
    let nitro = k.has("ShiftLeft") || k.has("ShiftRight");
    let horn = k.has("KeyH");
    let moveX = (right ? 1 : 0) - (left ? 1 : 0);
    let moveY = (up ? 1 : 0) - (down ? 1 : 0);
    let run = nitro;

    const touch = this.touch;
    if (touch) {
      if (touch.isHeld("gas")) throttle = 1;
      if (touch.isHeld("brake")) brake = 1;
      if (touch.isHeld("left")) steer += 1;
      if (touch.isHeld("right")) steer -= 1;
      if (touch.isHeld("handbrake")) handbrake = true;
      if (touch.isHeld("nitro")) nitro = true;
      if (touch.isHeld("horn")) horn = true;
      if (touch.isHeld("run")) run = true;
      moveX += touch.stickX;
      moveY += touch.stickY;
    }

    const pad = this.readGamepad();
    if (pad) {
      throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      const ax = dead(pad.axes[0] ?? 0);
      const ay = dead(pad.axes[1] ?? 0);
      steer -= ax;
      moveX += ax;
      moveY -= ay;
      if (pad.buttons[1]?.pressed || pad.buttons[2]?.pressed) handbrake = true;
      if (pad.buttons[0]?.pressed || pad.buttons[5]?.pressed) {
        nitro = true;
        run = true;
      }
      if (pad.buttons[10]?.pressed) horn = true;

      const camera = pad.buttons[3]?.pressed ?? false;
      const pause = pad.buttons[9]?.pressed ?? false;
      const reset = pad.buttons[8]?.pressed ?? false;
      const interact = pad.buttons[4]?.pressed ?? false;
      if (camera && !this.padCamera) this.trigger("camera");
      if (pause && !this.padPause) this.trigger("pause");
      if (reset && !this.padReset) this.trigger("reset");
      if (interact && !this.padInteract) this.trigger("interact");
      this.padCamera = camera;
      this.padPause = pause;
      this.padReset = reset;
      this.padInteract = interact;
    } else {
      this.padCamera = false;
      this.padPause = false;
      this.padReset = false;
      this.padInteract = false;
    }

    const s = this.state;
    s.throttle = Math.min(1, throttle);
    s.brake = Math.min(1, brake);
    s.steer = Math.max(-1, Math.min(1, steer));
    s.handbrake = handbrake;
    s.nitro = nitro;
    s.horn = horn;
    s.moveX = Math.max(-1, Math.min(1, moveX));
    s.moveY = Math.max(-1, Math.min(1, moveY));
    s.run = run;
  }

  dispose(): void {
    this.target.removeEventListener("keydown", this.onKeyDown);
    this.target.removeEventListener("keyup", this.onKeyUp);
    this.target.removeEventListener("blur", this.onBlur);
    this.target.removeEventListener("wheel", this.onWheel);
  }

  private readGamepad(): Gamepad | null {
    if (typeof navigator.getGamepads !== "function") return null;
    for (const pad of navigator.getGamepads()) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }

  private pinchDistance(): number {
    const list = [...this.pointers.values()];
    if (list.length < 2) return 0;
    return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (PREVENT_DEFAULT_KEYS.has(event.code)) event.preventDefault();
    if (event.repeat) return;
    this.keys.add(event.code);
    const action = ACTION_KEYS[event.code];
    if (action) this.trigger(action);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    this.wheelAccum += event.deltaY;
  };

  private readonly onLookDown = (event: PointerEvent): void => {
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    if (this.pointers.size === 1) {
      this.lookPointer = event.pointerId;
    } else {
      this.lookPointer = null;
      this.lastPinch = this.pinchDistance();
    }
  };

  private readonly onLookMove = (event: PointerEvent): void => {
    const p = this.pointers.get(event.pointerId);
    if (!p) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    p.x = event.clientX;
    p.y = event.clientY;
    if (this.pointers.size >= 2) {
      const d = this.pinchDistance();
      if (this.lastPinch > 0) this.pinchAccum += d - this.lastPinch;
      this.lastPinch = d;
    } else if (event.pointerId === this.lookPointer) {
      this.lookX += dx;
      this.lookY += dy;
    }
  };

  private readonly onLookEnd = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.lastPinch = 0;
    if (this.pointers.size === 1) {
      const [id] = [...this.pointers.keys()];
      this.lookPointer = id;
    } else {
      this.lookPointer = null;
    }
  };
}