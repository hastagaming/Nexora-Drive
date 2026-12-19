export interface GameLoopCallbacks {
  /** Called once per rendered frame before physics steps. */
  begin(frameDt: number): void;
  /** Called with a fixed timestep, zero or more times per frame. */
  step(fixedDt: number): void;
  /** Called once per frame; alpha is the interpolation factor between the last two physics states. */
  render(alpha: number, frameDt: number): void;
}

export class GameLoop {
  private running = false;
  private last = 0;
  private accumulator = 0;
  private rafId = 0;
  private readonly maxSteps = 8;

  constructor(
    private readonly callbacks: GameLoopCallbacks,
    private readonly fixedDt: number = 1 / 120,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;

    this.callbacks.begin(dt);

    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSteps) {
      this.callbacks.step(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === this.maxSteps) {
      this.accumulator = 0;
    }

    this.callbacks.render(this.accumulator / this.fixedDt, dt);
  };
}