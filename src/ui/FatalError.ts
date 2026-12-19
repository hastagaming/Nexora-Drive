export function showFatalError(message: string): void {
  const overlay = document.getElementById("overlay-error");
  const text = document.getElementById("error-text");
  if (text) {
    text.textContent = message;
  }
  if (overlay) {
    overlay.classList.remove("hidden");
  }
  console.error(message);
}