import { LANDMARKS } from "../world/Landmarks";
import { HIGHWAYS, HIGHWAY_WIDTH } from "../world/Highways";
import { TOWNS, TOWN_HALF } from "../world/Towns";
import {
  CITY_HALF,
  ISLAND_CX,
  ISLAND_HALF,
  LAND_RECTS,
  MAP_MAX_X,
  MAP_MAX_Z,
  MAP_MIN_X,
  MAP_MIN_Z,
  ROAD_SEGMENTS,
} from "../world/MapData";

export interface MinimapMarker {
  x: number;
  z: number;
  color: string;
  size: number;
}

const RANGE = 240;
const TOWN_LANDMARK_IDS: ReadonlySet<string> = new Set(TOWNS.flatMap((t) => (t.depot ? [t.hq, t.depot] : [t.hq])));

/**
 * Heading-up circular minimap. The world is right-handed: facing +Z, the +X axis is on the LEFT.
 * With right = (-cos h, sin h): screen.x = dot(offset, right), screen.y = -dot(offset, forward).
 */
export class Minimap {
  private readonly canvas = document.getElementById("minimap") as HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private frame = 0;

  constructor(onClick: () => void) {
    this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
    if (this.canvas) {
      this.canvas.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
    }
  }

  draw(px: number, pz: number, heading: number, markers: readonly MinimapMarker[]): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    this.frame++;
    if (this.frame % 2 !== 0) return;

    const size = canvas.width;
    const half = size / 2;
    const s = (half - 4) / RANGE;
    const c = Math.cos(heading);
    const n = Math.sin(heading);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#0d2b44";
    ctx.fillRect(0, 0, size, size);

    ctx.setTransform(-c * s, -n * s, n * s, -c * s, half, half);
    ctx.fillStyle = "#2a3a2e";
    for (const r of LAND_RECTS) ctx.fillRect(r.minX - px, r.minZ - pz, r.maxX - r.minX, r.maxZ - r.minZ);
    ctx.fillStyle = "#26303b";
    ctx.fillRect(-CITY_HALF - px, -CITY_HALF - pz, CITY_HALF * 2, CITY_HALF * 2);
    ctx.fillStyle = "#2c4a34";
    ctx.fillRect(ISLAND_CX - ISLAND_HALF - px, -ISLAND_HALF - pz, ISLAND_HALF * 2, ISLAND_HALF * 2);
    ctx.fillStyle = "#26303b";
    for (const t of TOWNS) ctx.fillRect(t.cx - TOWN_HALF - px, t.cz - TOWN_HALF - pz, TOWN_HALF * 2, TOWN_HALF * 2);

    ctx.strokeStyle = "#4a576c";
    for (const seg of ROAD_SEGMENTS) {
      ctx.lineWidth = Math.max(seg.width, 1.5 / s);
      ctx.beginPath();
      ctx.moveTo(seg.x1 - px, seg.z1 - pz);
      ctx.lineTo(seg.x2 - px, seg.z2 - pz);
      ctx.stroke();
    }
    ctx.lineWidth = Math.max(HIGHWAY_WIDTH, 1.5 / s);
    for (const h of HIGHWAYS) {
      let near = false;
      for (let i = 0; i < h.count; i += 20) {
        if (Math.hypot(h.xs[i] - px, h.zs[i] - pz) < 700) {
          near = true;
          break;
        }
      }
      if (!near) continue;
      ctx.beginPath();
      ctx.moveTo(h.xs[0] - px, h.zs[0] - pz);
      for (let i = 2; i < h.count; i += 2) ctx.lineTo(h.xs[i] - px, h.zs[i] - pz);
      ctx.stroke();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const maxRadius = half - 10;
    for (const marker of markers) {
      const dx = marker.x - px;
      const dz = marker.z - pz;
      let sx = (-c * dx + n * dz) * s;
      let sy = (-n * dx - c * dz) * s;
      const d = Math.hypot(sx, sy);
      if (d > maxRadius) {
        sx *= maxRadius / d;
        sy *= maxRadius / d;
      }
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(half + sx, half + sy, marker.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#ff6b6b";
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", half - n * (half - 13), half + c * (half - 13));
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(half, half - 9);
    ctx.lineTo(half + 6, half + 7);
    ctx.lineTo(half, half + 3);
    ctx.lineTo(half - 6, half + 7);
    ctx.closePath();
    ctx.fill();
  }
}

const clampNumber = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Full-screen north-up map: X to close, buttons / wheel / pinch to zoom, drag to pan. North is -Z. */
export class FullMap {
  isOpen = false;

  private readonly canvas = document.getElementById("fullmap") as HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly ui = document.getElementById("map-ui");
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private zoom = 3;
  private viewX = 0;
  private viewZ = 0;
  private lastPinch = 0;
  private frame = 0;
  private dirty = true;
  private playerX = 0;
  private playerZ = 0;

  constructor() {
    this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
    const canvas = this.canvas;
    if (canvas) {
      canvas.addEventListener("pointerdown", this.onDown);
      canvas.addEventListener("pointermove", this.onMove);
      canvas.addEventListener("pointerup", this.onUp);
      canvas.addEventListener("pointercancel", this.onUp);
      canvas.addEventListener("wheel", this.onWheel, { passive: false });
    }
    this.bind("map-close", () => this.close());
    this.bind("map-zoom-in", () => this.zoomAt(1.6, window.innerWidth / 2, window.innerHeight / 2));
    this.bind("map-zoom-out", () => this.zoomAt(1 / 1.6, window.innerWidth / 2, window.innerHeight / 2));
    this.bind("map-center", () => this.centerOnPlayer());
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.classList.remove("hidden");
    if (this.ui) this.ui.classList.remove("hidden");
    this.isOpen = true;
    this.zoom = 3;
    this.centerOnPlayer();
  }

  close(): void {
    if (this.canvas) this.canvas.classList.add("hidden");
    if (this.ui) this.ui.classList.add("hidden");
    this.pointers.clear();
    this.isOpen = false;
  }

  private bind(id: string, handler: () => void): void {
    const button = document.getElementById(id);
    if (button) button.addEventListener("click", handler);
  }

  private centerOnPlayer(): void {
    this.viewX = this.playerX;
    this.viewZ = this.playerZ;
    this.clampView();
    this.dirty = true;
  }

  private clampView(): void {
    this.viewX = clampNumber(this.viewX, MAP_MIN_X, MAP_MAX_X);
    this.viewZ = clampNumber(this.viewZ, MAP_MIN_Z, MAP_MAX_Z);
  }

  private dpr(): number {
    return this.canvas ? this.canvas.width / window.innerWidth : 1;
  }

  private scale(): number {
    const canvas = this.canvas;
    if (!canvas) return 0.05;
    const dpr = this.dpr();
    const base = Math.min(
      (canvas.width - 60 * dpr) / (MAP_MAX_X - MAP_MIN_X),
      (canvas.height - 110 * dpr) / (MAP_MAX_Z - MAP_MIN_Z),
    );
    return base * this.zoom;
  }

  private zoomAt(factor: number, clientX: number, clientY: number): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const dpr = this.dpr();
    const px = clientX * dpr - canvas.width / 2;
    const py = clientY * dpr - canvas.height / 2;
    const before = this.scale();
    const wx = this.viewX + px / before;
    const wz = this.viewZ + py / before;
    this.zoom = clampNumber(this.zoom * factor, 1, 14);
    const after = this.scale();
    this.viewX = wx - px / after;
    this.viewZ = wz - py / after;
    this.clampView();
    this.dirty = true;
  }

  private pinchDistance(): number {
    const list = [...this.pointers.values()];
    return list.length < 2 ? 0 : Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
  }

  private readonly onDown = (event: PointerEvent): void => {
    event.preventDefault();
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      this.canvas?.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    if (this.pointers.size === 2) this.lastPinch = this.pinchDistance();
  };

  private readonly onMove = (event: PointerEvent): void => {
    const p = this.pointers.get(event.pointerId);
    if (!p) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    p.x = event.clientX;
    p.y = event.clientY;
    if (this.pointers.size >= 2) {
      const d = this.pinchDistance();
      if (this.lastPinch > 0 && d > 0) {
        const list = [...this.pointers.values()];
        this.zoomAt(d / this.lastPinch, (list[0].x + list[1].x) / 2, (list[0].y + list[1].y) / 2);
      }
      this.lastPinch = d;
    } else {
      const scale = this.scale();
      this.viewX -= (dx * this.dpr()) / scale;
      this.viewZ -= (dy * this.dpr()) / scale;
      this.clampView();
      this.dirty = true;
    }
  };

  private readonly onUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.lastPinch = 0;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
  };

  draw(px: number, pz: number, yaw: number, markers: readonly MinimapMarker[]): void {
    this.playerX = px;
    this.playerZ = pz;
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!this.isOpen || !ctx || !canvas) return;
    this.frame++;
    if (!this.dirty && this.frame % 3 !== 1) return;
    this.dirty = false;

    const W = canvas.width;
    const H = canvas.height;
    const dpr = this.dpr();
    const scale = this.scale();
    const css = scale / dpr;
    const sx = (x: number): number => W / 2 + (x - this.viewX) * scale;
    const sy = (z: number): number => H / 2 + (z - this.viewZ) * scale;

    ctx.fillStyle = "#0b2438";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#2a3a2e";
    for (const r of LAND_RECTS) ctx.fillRect(sx(r.minX), sy(r.minZ), (r.maxX - r.minX) * scale, (r.maxZ - r.minZ) * scale);
    ctx.fillStyle = "#26303b";
    ctx.fillRect(sx(-CITY_HALF), sy(-CITY_HALF), CITY_HALF * 2 * scale, CITY_HALF * 2 * scale);
    ctx.fillStyle = "#2c4a34";
    ctx.fillRect(sx(ISLAND_CX - ISLAND_HALF), sy(-ISLAND_HALF), ISLAND_HALF * 2 * scale, ISLAND_HALF * 2 * scale);
    ctx.fillStyle = "#3a4552";
    for (const t of TOWNS) ctx.fillRect(sx(t.cx - TOWN_HALF), sy(t.cz - TOWN_HALF), TOWN_HALF * 2 * scale, TOWN_HALF * 2 * scale);

    ctx.strokeStyle = "#5a687d";
    for (const seg of ROAD_SEGMENTS) {
      ctx.lineWidth = Math.max(1.5 * dpr, seg.width * scale);
      ctx.beginPath();
      ctx.moveTo(sx(seg.x1), sy(seg.z1));
      ctx.lineTo(sx(seg.x2), sy(seg.z2));
      ctx.stroke();
    }
    ctx.strokeStyle = "#8a7a52";
    ctx.lineWidth = Math.max(2 * dpr, HIGHWAY_WIDTH * scale);
    for (const h of HIGHWAYS) {
      ctx.beginPath();
      ctx.moveTo(sx(h.xs[0]), sy(h.zs[0]));
      for (let i = 4; i < h.count; i += 4) ctx.lineTo(sx(h.xs[i]), sy(h.zs[i]));
      ctx.lineTo(sx(h.xs[h.count - 1]), sy(h.zs[h.count - 1]));
      ctx.stroke();
    }

    ctx.textAlign = "center";
    ctx.font = `bold ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    for (const l of LANDMARKS) {
      const isTown = TOWN_LANDMARK_IDS.has(l.id);
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.arc(sx(l.x), sy(l.z), (isTown ? 3.5 : 6) * dpr, 0, Math.PI * 2);
      ctx.fill();
      const showLabel = isTown ? css > 0.18 : css > 0.07;
      if (!showLabel) continue;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(l.title, sx(l.x), sy(l.z) - 10 * dpr);
    }

    ctx.font = `bold ${Math.round(13 * dpr)}px system-ui, sans-serif`;
    ctx.fillStyle = "#ffd24a";
    for (const t of TOWNS) ctx.fillText(t.name, sx(t.cx), sy(t.cz) - (TOWN_HALF * scale + 6 * dpr));

    for (const marker of markers) {
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(sx(marker.x), sy(marker.z), (marker.size + 2) * dpr * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(sx(px), sy(pz));
    ctx.rotate(Math.PI - yaw);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, -11 * dpr);
    ctx.lineTo(7 * dpr, 9 * dpr);
    ctx.lineTo(0, 4 * dpr);
    ctx.lineTo(-7 * dpr, 9 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(14 * dpr)}px system-ui, sans-serif`;
    ctx.fillText("NEXORA MAP", W / 2, 26 * dpr);
    ctx.font = `${Math.round(11 * dpr)}px system-ui, sans-serif`;
    ctx.fillStyle = "#8b97ab";
    ctx.fillText("drag to move  -  wheel / pinch / + - to zoom", W / 2, 44 * dpr);
    ctx.fillStyle = "#ff6b6b";
    ctx.font = `bold ${Math.round(14 * dpr)}px system-ui, sans-serif`;
    ctx.fillText("N", 24 * dpr, 28 * dpr);
  }
}