import "./style.css";
import { Game } from "./core/Game";
import { showFatalError } from "./ui/FatalError";

window.addEventListener("error", (event) => {
  showFatalError(`Runtime error: ${event.message}`);
});

window.addEventListener("unhandledrejection", (event) => {
  showFatalError(`Unhandled promise rejection: ${String(event.reason)}`);
});

function boot(): void {
  const canvas = document.getElementById("game-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("Canvas element #game-canvas was not found.");
  }
  const game = new Game(canvas);
  game.start();
}

try {
  boot();
} catch (error) {
  showFatalError(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error));
}