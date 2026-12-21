import { validateSave } from "./SaveManager";
import type { SaveData } from "./SaveManager";

export type ExportMethod = "picker" | "share" | "download" | "cancelled";

export interface ExportResult {
  method: ExportMethod;
  name: string;
}

interface SaveFile {
  game: string;
  format: number;
  exportedAt: string;
  data: SaveData;
}

function wrap(data: SaveData): SaveFile {
  return { game: "NEXORA DRIVE", format: 1, exportedAt: new Date().toISOString(), data };
}

export function parseSaveFile(text: string): SaveData | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (raw && typeof raw === "object" && "data" in raw) {
      return validateSave((raw as { data: unknown }).data);
    }
    return validateSave(raw);
  } catch {
    return null;
  }
}

function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

interface PickerWindow {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
}

/**
 * Keeps IndexedDB from being evicted by the browser. Returns true when storage is persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // not supported
  }
  return false;
}

/**
 * Desktop Chromium: save dialog that opens in Documents.
 * Android: share sheet (choose Files, then Documents). Fallback: normal download.
 */
export async function exportSave(data: SaveData): Promise<ExportResult> {
  const name = `nexora-drive-${stamp()}.nexsave.json`;
  const blob = new Blob([JSON.stringify(wrap(data), null, 2)], { type: "application/json" });

  const picker = (window as unknown as PickerWindow).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const handle = await picker.call(window, {
        suggestedName: name,
        startIn: "documents",
        types: [{ description: "NEXORA DRIVE save", accept: { "application/json": [".json"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { method: "picker", name: handle.name };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return { method: "cancelled", name };
    }
  }

  const file = new File([blob], name, { type: "application/json" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "NEXORA DRIVE save" });
      return { method: "share", name };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return { method: "cancelled", name };
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { method: "download", name };
}