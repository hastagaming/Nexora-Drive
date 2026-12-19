import * as THREE from "three";
import { TOWN_LANDMARKS } from "./Towns";
import type { BoxCollider } from "../vehicle/VehiclePhysics";
import { SERVICE_LANDMARKS } from "./Shops";

export type LandmarkIcon =
  | "pizza"
  | "taxi"
  | "drift"
  | "race"
  | "bank"
  | "speed"
  | "hotel"
  | "casino"
  | "yacht"
  | "mine"
  | "home"
  | "ski"
  | "palm"
  | "oil"
  | "plane"
  | "phone"
  | "gear"
  | "wrench"
  | "cross"
  | "badge"
  | "fuel"
  | "bike";

export type DoorFace = "+x" | "-x" | "+z" | "-z";

export interface LandmarkDef {
  id: string;
  title: string;
  subtitle: string;
  icon: LandmarkIcon;
  color: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  face: DoorFace;
  /** Spot on the pavement in front of the door; missions trigger here. */
  doorX: number;
  doorZ: number;
  /** True when the building replaces a lot in the city grid. */
  city: boolean;
}

const BASE_LANDMARKS: readonly LandmarkDef[] = [
  { id: "pizza", title: "Mama's Pizza", subtitle: "Hot delivery jobs", icon: "pizza", color: "#c0392b", x: 45.33, z: -245.33, w: 40, d: 40, h: 22, face: "+z", doorX: 45.33, doorZ: -216, city: true },
  { id: "taxi", title: "Metro Taxi HQ", subtitle: "Passengers wanted", icon: "taxi", color: "#e0b800", x: -45.33, z: 245.33, w: 40, d: 40, h: 22, face: "-z", doorX: -45.33, doorZ: 216, city: true },
  { id: "drift", title: "Drift Club", subtitle: "Slide or go home", icon: "drift", color: "#8e44ad", x: 245.33, z: 45.33, w: 40, d: 40, h: 22, face: "-x", doorX: 216, doorZ: 45.33, city: true },
  { id: "turbo", title: "Turbo Works", subtitle: "Downtown sprint", icon: "race", color: "#2980b9", x: 245.33, z: 245.33, w: 40, d: 40, h: 24, face: "-x", doorX: 216, doorZ: 245.33, city: true },
  { id: "bank", title: "Nexora Bank", subtitle: "Big money, big heat", icon: "bank", color: "#1e8449", x: -45.33, z: -245.33, w: 40, d: 40, h: 26, face: "+z", doorX: -45.33, doorZ: -216, city: true },
  { id: "speedhq", title: "Harbor Racing HQ", subtitle: "Bridge speed runs", icon: "speed", color: "#e67e22", x: 245.33, z: 354.67, w: 40, d: 40, h: 22, face: "+z", doorX: 245.33, doorZ: 381, city: true },
  { id: "hotel", title: "Harbor Hotel", subtitle: "5 star on the island", icon: "hotel", color: "#34495e", x: 1100, z: 70, w: 44, d: 40, h: 62, face: "-z", doorX: 1100, doorZ: 34, city: false },
  { id: "casino", title: "Neon Casino", subtitle: "Always open", icon: "casino", color: "#b0003a", x: 1300, z: 90, w: 46, d: 42, h: 34, face: "-z", doorX: 1300, doorZ: 58, city: false },
  { id: "yacht", title: "Yacht Club", subtitle: "Members only", icon: "yacht", color: "#16a085", x: 1300, z: -80, w: 38, d: 30, h: 14, face: "+z", doorX: 1300, doorZ: -56, city: false },
];

export const LANDMARKS: readonly LandmarkDef[] = [...BASE_LANDMARKS, ...TOWN_LANDMARKS, ...SERVICE_LANDMARKS];

export function landmarkById(id: string): LandmarkDef {
  const found = LANDMARKS.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown landmark: ${id}`);
  return found;
}

export function isReservedLot(cx: number, cz: number): boolean {
  return LANDMARKS.some((l) => l.city && Math.abs(cx - l.x) < 8 && Math.abs(cz - l.z) < 8);
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: LandmarkIcon, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = r * 0.07;
  switch (icon) {
    case "pizza": {
      ctx.fillStyle = "#f4c542";
      ctx.strokeStyle = "#a8641c";
      ctx.beginPath();
      ctx.moveTo(0, r * 0.8);
      ctx.lineTo(-r * 0.7, -r * 0.55);
      ctx.quadraticCurveTo(0, -r * 0.9, r * 0.7, -r * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#c0392b";
      for (const [px, py] of [
        [-0.25, -0.3],
        [0.22, -0.28],
        [0, 0.1],
        [-0.08, 0.45],
      ] as const) {
        ctx.beginPath();
        ctx.arc(px * r, py * r, r * 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "taxi": {
      ctx.fillStyle = "#f6d02f";
      ctx.fillRect(-r * 0.85, -r * 0.05, r * 1.7, r * 0.5);
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, -r * 0.05);
      ctx.lineTo(-r * 0.3, -r * 0.5);
      ctx.lineTo(r * 0.35, -r * 0.5);
      ctx.lineTo(r * 0.6, -r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#222";
      ctx.fillRect(-r * 0.2, -r * 0.75, r * 0.4, r * 0.22);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 === 0 ? "#111" : "#fff";
        ctx.fillRect(-r * 0.85 + i * r * 0.2125, r * 0.18, r * 0.2125, r * 0.1);
      }
      ctx.fillStyle = "#111";
      for (const wx of [-0.5, 0.5]) {
        ctx.beginPath();
        ctx.arc(wx * r, r * 0.5, r * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "drift": {
      ctx.strokeStyle = "rgba(20,20,20,0.9)";
      ctx.lineWidth = r * 0.16;
      ctx.beginPath();
      ctx.arc(-r * 0.2, r * 0.7, r * 1.15, -Math.PI * 0.9, -Math.PI * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 0.05, r * 0.85, r * 1.1, -Math.PI * 0.95, -Math.PI * 0.2);
      ctx.stroke();
      ctx.rotate(-0.5);
      ctx.fillStyle = "#e84393";
      ctx.fillRect(-r * 0.45, -r * 0.18, r * 0.9, r * 0.36);
      ctx.fillStyle = "#fff";
      ctx.fillRect(-r * 0.12, -r * 0.14, r * 0.3, r * 0.28);
      break;
    }
    case "race": {
      ctx.strokeStyle = "#ddd";
      ctx.lineWidth = r * 0.1;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, r * 0.8);
      ctx.lineTo(-r * 0.7, -r * 0.8);
      ctx.stroke();
      const cell = r * 0.28;
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 3; j++) {
          ctx.fillStyle = (i + j) % 2 === 0 ? "#111" : "#fff";
          ctx.fillRect(-r * 0.62 + i * cell, -r * 0.8 + j * cell, cell, cell);
        }
      }
      break;
    }
    case "bank": {
      ctx.fillStyle = "#f1c40f";
      ctx.strokeStyle = "#8a6d0a";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#6b5206";
      ctx.font = `bold ${Math.round(r * 1.1)}px Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("$", 0, r * 0.06);
      break;
    }
    case "speed": {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = r * 0.12;
      ctx.beginPath();
      ctx.arc(0, r * 0.25, r * 0.8, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
      ctx.lineWidth = r * 0.05;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * 0.85 + (i * Math.PI * 1.3) / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.62, r * 0.25 + Math.sin(a) * r * 0.62);
        ctx.lineTo(Math.cos(a) * r * 0.78, r * 0.25 + Math.sin(a) * r * 0.78);
        ctx.stroke();
      }
      ctx.strokeStyle = "#ff3b30";
      ctx.lineWidth = r * 0.09;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.25);
      ctx.lineTo(r * 0.5, -r * 0.2);
      ctx.stroke();
      break;
    }
    case "hotel": {
      ctx.fillStyle = "#f7d774";
      star(ctx, 0, -r * 0.1, r * 0.55);
      star(ctx, -r * 0.62, r * 0.4, r * 0.32);
      star(ctx, r * 0.62, r * 0.4, r * 0.32);
      break;
    }
    case "casino": {
      ctx.fillStyle = "#f5f5f5";
      ctx.strokeStyle = "#222";
      ctx.fillRect(-r * 0.6, -r * 0.6, r * 1.2, r * 1.2);
      ctx.strokeRect(-r * 0.6, -r * 0.6, r * 1.2, r * 1.2);
      ctx.fillStyle = "#b0003a";
      for (const [px, py] of [
        [-0.32, -0.32],
        [0.32, -0.32],
        [0, 0],
        [-0.32, 0.32],
        [0.32, 0.32],
      ] as const) {
        ctx.beginPath();
        ctx.arc(px * r, py * r, r * 0.11, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "mine": {
      ctx.strokeStyle = "#8a5a2b";
      ctx.lineWidth = r * 0.16;
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, r * 0.75);
      ctx.lineTo(r * 0.45, -r * 0.5);
      ctx.stroke();
      ctx.strokeStyle = "#d5d9de";
      ctx.lineWidth = r * 0.2;
      ctx.beginPath();
      ctx.arc(r * 0.1, -r * 0.1, r * 0.8, -Math.PI * 0.95, -Math.PI * 0.15);
      ctx.stroke();
      break;
    }
    case "home": {
      ctx.fillStyle = "#f2e3c6";
      ctx.fillRect(-r * 0.55, -r * 0.05, r * 1.1, r * 0.8);
      ctx.fillStyle = "#b03a2e";
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, -r * 0.05);
      ctx.lineTo(0, -r * 0.8);
      ctx.lineTo(r * 0.8, -r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#5d4037";
      ctx.fillRect(-r * 0.14, r * 0.3, r * 0.28, r * 0.45);
      break;
    }
    case "ski": {
      ctx.fillStyle = "#7f8c8d";
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, r * 0.7);
      ctx.lineTo(-r * 0.2, -r * 0.6);
      ctx.lineTo(r * 0.3, r * 0.2);
      ctx.lineTo(r * 0.55, -r * 0.2);
      ctx.lineTo(r * 0.95, r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, -r * 0.6);
      ctx.lineTo(-r * 0.45, -r * 0.2);
      ctx.lineTo(-r * 0.2, -r * 0.1);
      ctx.lineTo(0, -r * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "palm": {
      ctx.strokeStyle = "#8d6e47";
      ctx.lineWidth = r * 0.14;
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, r * 0.8);
      ctx.quadraticCurveTo(r * 0.2, r * 0.1, 0, -r * 0.35);
      ctx.stroke();
      ctx.strokeStyle = "#2ecc71";
      ctx.lineWidth = r * 0.12;
      for (const a of [-2.6, -2.0, -1.0, -0.5]) {
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.35);
        ctx.quadraticCurveTo(
          Math.cos(a) * r * 0.5,
          -r * 0.35 + Math.sin(a) * r * 0.5 - r * 0.2,
          Math.cos(a) * r * 0.9,
          -r * 0.35 + Math.sin(a) * r * 0.2 + r * 0.25,
        );
        ctx.stroke();
      }
      break;
    }
    case "oil": {
      ctx.fillStyle = "#1c1c1c";
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.bezierCurveTo(r * 0.75, -r * 0.1, r * 0.7, r * 0.8, 0, r * 0.8);
      ctx.bezierCurveTo(-r * 0.7, r * 0.8, -r * 0.75, -r * 0.1, 0, -r * 0.85);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath();
      ctx.arc(-r * 0.22, r * 0.25, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "plane": {
      ctx.fillStyle = "#ecf0f1";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.14, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.1);
      ctx.lineTo(-r * 0.85, r * 0.25);
      ctx.lineTo(-r * 0.85, r * 0.4);
      ctx.lineTo(0, r * 0.15);
      ctx.lineTo(r * 0.85, r * 0.4);
      ctx.lineTo(r * 0.85, r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, r * 0.55);
      ctx.lineTo(-r * 0.32, r * 0.8);
      ctx.lineTo(r * 0.32, r * 0.8);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "phone": {
      ctx.fillStyle = "#1d2733";
      ctx.fillRect(-r * 0.38, -r * 0.8, r * 0.76, r * 1.6);
      ctx.fillStyle = "#4fc3f7";
      ctx.fillRect(-r * 0.3, -r * 0.62, r * 0.6, r * 1.1);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, r * 0.65, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "gear": {
      ctx.fillStyle = "#ecf0f1";
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.6);
      ctx.lineTo(r * 0.7, -r * 0.6);
      ctx.lineTo(r * 0.7, r * 0.1);
      ctx.quadraticCurveTo(r * 0.7, r * 0.7, 0, r * 0.85);
      ctx.quadraticCurveTo(-r * 0.7, r * 0.7, -r * 0.7, r * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#8e44ad";
      ctx.fillRect(-r * 0.12, -r * 0.4, r * 0.24, r * 0.8);
      ctx.fillRect(-r * 0.4, -r * 0.12, r * 0.8, r * 0.24);
      break;
    }
    case "wrench": {
      ctx.strokeStyle = "#dfe4ea";
      ctx.lineWidth = r * 0.22;
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, r * 0.65);
      ctx.lineTo(r * 0.2, -r * 0.2);
      ctx.stroke();
      ctx.fillStyle = "#dfe4ea";
      ctx.beginPath();
      ctx.arc(r * 0.35, -r * 0.35, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(r * 0.3, -r * 0.8, r * 0.18, r * 0.5);
      break;
    }
    case "cross": {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
      ctx.fillStyle = "#e74c3c";
      ctx.fillRect(-r * 0.2, -r * 0.6, r * 0.4, r * 1.2);
      ctx.fillRect(-r * 0.6, -r * 0.2, r * 1.2, r * 0.4);
      break;
    }
    case "badge": {
      ctx.fillStyle = "#f1c40f";
      star(ctx, 0, 0, r * 0.9);
      ctx.fillStyle = "#2c3e87";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "fuel": {
      ctx.fillStyle = "#ecf0f1";
      ctx.fillRect(-r * 0.5, -r * 0.7, r * 0.7, r * 1.4);
      ctx.fillStyle = "#27ae60";
      ctx.fillRect(-r * 0.4, -r * 0.55, r * 0.5, r * 0.4);
      ctx.strokeStyle = "#ecf0f1";
      ctx.lineWidth = r * 0.12;
      ctx.beginPath();
      ctx.moveTo(r * 0.2, -r * 0.4);
      ctx.lineTo(r * 0.6, -r * 0.2);
      ctx.lineTo(r * 0.6, r * 0.4);
      ctx.stroke();
      break;
    }
    case "bike": {
      ctx.strokeStyle = "#ecf0f1";
      ctx.lineWidth = r * 0.1;
      for (const wx of [-0.55, 0.55]) {
        ctx.beginPath();
        ctx.arc(wx * r, r * 0.3, r * 0.38, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, r * 0.3);
      ctx.lineTo(-r * 0.1, -r * 0.3);
      ctx.lineTo(r * 0.35, -r * 0.3);
      ctx.lineTo(r * 0.55, r * 0.3);
      ctx.moveTo(-r * 0.1, -r * 0.3);
      ctx.lineTo(r * 0.05, r * 0.3);
      ctx.lineTo(-r * 0.55, r * 0.3);
      ctx.stroke();
      break;
    }
    case "yacht": {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r * 0.7, r * 0.3);
      ctx.lineTo(0, r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#e8f4ff";
      ctx.beginPath();
      ctx.moveTo(-r * 0.08, -r * 0.6);
      ctx.lineTo(-r * 0.7, r * 0.3);
      ctx.lineTo(-r * 0.08, r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#1b3a5c";
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, r * 0.42);
      ctx.lineTo(r * 0.85, r * 0.42);
      ctx.lineTo(r * 0.55, r * 0.75);
      ctx.lineTo(-r * 0.55, r * 0.75);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, weight: string): number {
  let size = startSize;
  ctx.font = `${weight} ${size}px "Arial Black", Arial, sans-serif`;
  while (ctx.measureText(text).width > maxWidth && size > 8) {
    size -= 2;
    ctx.font = `${weight} ${size}px "Arial Black", Arial, sans-serif`;
  }
  return size;
}

function lit(col: number, row: number): boolean {
  const v = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
  return v - Math.floor(v) > 0.55;
}

function drawFacade(def: LandmarkDef): HTMLCanvasElement {
  const ppm = 16;
  const W = Math.round(def.w * ppm);
  const H = Math.round(def.h * ppm);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");

  ctx.fillStyle = shade(def.color, 0.5);
  ctx.fillRect(0, 0, W, H);

  const cw = 3.2 * ppm;
  const ch = 3.4 * ppm;
  const signTop = H - 8.6 * ppm;
  for (let row = 0, y = 1.0 * ppm; y + ch * 0.7 < signTop - 0.5 * ppm; row++, y += ch) {
    for (let col = 0, x = 1.0 * ppm; x + cw * 0.7 < W - ppm; col++, x += cw) {
      ctx.fillStyle = lit(col, row) ? "#f2d58a" : "#1b2733";
      ctx.fillRect(x, y, cw * 0.62, ch * 0.62);
    }
  }

  const upperH = signTop - 1.2 * ppm;
  const discR = Math.min(W * 0.34, upperH * 0.42);
  const discY = 0.6 * ppm + upperH / 2;
  ctx.fillStyle = shade(def.color, 1.25);
  ctx.beginPath();
  ctx.arc(W / 2, discY, discR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 5;
  ctx.stroke();
  drawIcon(ctx, def.icon, W / 2, discY, discR * 0.72);

  ctx.fillStyle = "#0e141b";
  ctx.fillRect(0, H - 4.4 * ppm, W, 4.4 * ppm);
  ctx.fillStyle = "rgba(120,190,230,0.5)";
  const bay = 5 * ppm;
  for (let x = 1.2 * ppm; x + bay < W - ppm; x += bay + 1.2 * ppm) {
    if (Math.abs(x + bay / 2 - W / 2) < 3.4 * ppm) continue;
    ctx.fillRect(x, H - 3.9 * ppm, bay, 3.1 * ppm);
  }

  const doorW = 3.4 * ppm;
  const doorH = 3.4 * ppm;
  ctx.fillStyle = "#06090d";
  ctx.fillRect(W / 2 - doorW / 2, H - doorH, doorW, doorH);
  ctx.strokeStyle = "#ffe08a";
  ctx.lineWidth = 6;
  ctx.strokeRect(W / 2 - doorW / 2, H - doorH, doorW, doorH);

  const signW = W * 0.82;
  const signH = 3.2 * ppm;
  const signY = signTop + 0.6 * ppm;
  ctx.fillStyle = def.color;
  ctx.fillRect(W / 2 - signW / 2, signY, signW, signH);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4;
  ctx.strokeRect(W / 2 - signW / 2, signY, signW, signH);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  fitText(ctx, def.title.toUpperCase(), signW * 0.92, Math.round(1.7 * ppm), "bold");
  ctx.fillText(def.title.toUpperCase(), W / 2, signY + signH * 0.36);
  fitText(ctx, def.subtitle, signW * 0.9, Math.round(0.85 * ppm), "bold");
  ctx.fillStyle = "#ffe9a8";
  ctx.fillText(def.subtitle, W / 2, signY + signH * 0.78);
  return canvas;
}

function drawBanner(def: LandmarkDef): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  ctx.scale(0.5, 0.5);
  const gradient = ctx.createLinearGradient(0, 0, 1024, 0);
  gradient.addColorStop(0, shade(def.color, 0.8));
  gradient.addColorStop(1, shade(def.color, 1.4));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 1008, 240);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.fill();
  drawIcon(ctx, def.icon, 128, 128, 84);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  fitText(ctx, def.title.toUpperCase(), 760, 92, "bold");
  ctx.fillText(def.title.toUpperCase(), 260, 100);
  fitText(ctx, def.subtitle, 740, 44, "bold");
  ctx.fillStyle = "#ffe9a8";
  ctx.fillText(def.subtitle, 262, 190);
  return canvas;
}

function windowsTexture(color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");
  ctx.fillStyle = shade(color, 0.55);
  ctx.fillRect(0, 0, 128, 128);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = lit(c, r) ? "#f2d58a" : "#1b2733";
      ctx.fillRect(10 + c * 64, 12 + r * 64, 42, 44);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function faceIndex(face: DoorFace): number {
  switch (face) {
    case "+x":
      return 0;
    case "-x":
      return 1;
    case "+z":
      return 4;
    default:
      return 5;
  }
}

export class LandmarkBuilder {
  private readonly glowMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly bannerMaterials: THREE.MeshStandardMaterial[] = [];

  constructor(scene: THREE.Scene, colliders: BoxCollider[]) {
    const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.9 });
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.6, metalness: 0.4 });

    for (const def of LANDMARKS) {
      const base = windowsTexture(def.color);
      const sideMaterial = (width: number): THREE.MeshStandardMaterial => {
        const t = base.clone();
        t.repeat.set(width / 3.2, def.h / 3.4);
        t.needsUpdate = true;
        return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
      };

      const facade = new THREE.CanvasTexture(drawFacade(def));
      facade.colorSpace = THREE.SRGBColorSpace;
      facade.anisotropy = 4;
      const doorMaterial = new THREE.MeshStandardMaterial({
        map: facade,
        emissive: 0xffffff,
        emissiveMap: facade,
        emissiveIntensity: 0.12,
        roughness: 0.7,
      });
      this.glowMaterials.push(doorMaterial);

      const materials: THREE.Material[] = [
        sideMaterial(def.d),
        sideMaterial(def.d),
        roofMaterial,
        roofMaterial,
        sideMaterial(def.w),
        sideMaterial(def.w),
      ];
      materials[faceIndex(def.face)] = doorMaterial;

      const building = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d), materials);
      building.position.set(def.x, def.h / 2, def.z);
      building.castShadow = true;
      building.receiveShadow = true;
      scene.add(building);
      colliders.push({
        minX: def.x - def.w / 2,
        maxX: def.x + def.w / 2,
        minZ: def.z - def.d / 2,
        maxZ: def.z + def.d / 2,
      });

      let nx = 0;
      let nz = 0;
      let rotation = 0;
      if (def.face === "+z") {
        nz = 1;
      } else if (def.face === "-z") {
        nz = -1;
        rotation = Math.PI;
      } else if (def.face === "+x") {
        nx = 1;
        rotation = Math.PI / 2;
      } else {
        nx = -1;
        rotation = -Math.PI / 2;
      }
      const reach = nz !== 0 ? def.d / 2 : def.w / 2;
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(nz !== 0 ? 5.2 : 2.6, 0.3, nz !== 0 ? 2.6 : 5.2),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(def.color), roughness: 0.5 }),
      );
      awning.position.set(def.x + nx * (reach + 1.3), 3.9, def.z + nz * (reach + 1.3));
      awning.castShadow = true;
      scene.add(awning);

      const bannerTexture = new THREE.CanvasTexture(drawBanner(def));
      bannerTexture.colorSpace = THREE.SRGBColorSpace;
      const bannerMaterial = new THREE.MeshStandardMaterial({
        map: bannerTexture,
        emissive: 0xffffff,
        emissiveMap: bannerTexture,
        emissiveIntensity: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.6,
      });
      this.bannerMaterials.push(bannerMaterial);
      const bw = Math.min(def.w, def.d) * 0.9;
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(bw, bw / 4), bannerMaterial);
      banner.position.set(def.x + nx * 2, def.h + 5.4, def.z + nz * 2);
      banner.rotation.y = rotation;
      scene.add(banner);
      for (const offset of [-bw * 0.35, bw * 0.35]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.2, 0.3), poleMaterial);
        const px = nz !== 0 ? def.x + offset : def.x + nx * 2;
        const pz = nz !== 0 ? def.z + nz * 2 : def.z + offset;
        leg.position.set(px, def.h + 2.1, pz);
        scene.add(leg);
      }
    }
  }

  update(night: number): void {
    for (const m of this.glowMaterials) m.emissiveIntensity = 0.12 + night * 1.0;
    for (const m of this.bannerMaterials) m.emissiveIntensity = 0.4 + night * 1.3;
  }
}