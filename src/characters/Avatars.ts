import type { HumanLook } from "./HumanRenderer";

export interface AvatarColors {
  shirt: number;
  skin: number;
  pants: number;
}

export interface AvatarDef {
  id: string;
  name: string;
  role: string;
  price: number;
  color: string;
  colors: AvatarColors;
  look: HumanLook;
}

export const AVATARS: readonly AvatarDef[] = [
  { id: "raka", name: "Raka Aditya", role: "Street racer", price: 0, color: "#2b6fff",
    colors: { shirt: 0x2b6fff, skin: 0xe0b48f, pants: 0x23262b },
    look: { height: 1.02, width: 1.0, hair: 0x1b1410, hairStyle: 0, outfit: 0 } },
  { id: "maya", name: "Maya Putri", role: "Courier", price: 0, color: "#e84393",
    colors: { shirt: 0xe84393, skin: 0xd9a27a, pants: 0x1f2f4a },
    look: { height: 0.94, width: 0.92, hair: 0x3a2418, hairStyle: 2, outfit: 0 } },
  { id: "bima", name: "Bima Santoso", role: "Mechanic", price: 0, color: "#f2f2f2",
    colors: { shirt: 0xf2f2f2, skin: 0x8d5a3b, pants: 0x4a4f57 },
    look: { height: 1.06, width: 1.14, hair: 0x111111, hairStyle: 0, outfit: 1 } },
  { id: "putri", name: "Putri Ayu", role: "Student", price: 300, color: "#e8c547",
    colors: { shirt: 0xe8c547, skin: 0xf1cfae, pants: 0xc0392b },
    look: { height: 0.97, width: 0.9, hair: 0x0d0d0d, hairStyle: 2, outfit: 3 } },
  { id: "kenji", name: "Kenji Mori", role: "Drift king", price: 400, color: "#9aa4b5",
    colors: { shirt: 0x2b2f36, skin: 0xf1cfae, pants: 0x1f2f4a },
    look: { height: 1.0, width: 0.98, hair: 0x222222, hairStyle: 3, outfit: 2 } },
  { id: "zara", name: "Zara Quinn", role: "Rally driver", price: 500, color: "#16a085",
    colors: { shirt: 0x16a085, skin: 0xc68c5f, pants: 0x2b2f36 },
    look: { height: 0.98, width: 0.95, hair: 0x7a2c20, hairStyle: 2, outfit: 4 } },
  { id: "haji", name: "Pak Haji", role: "Veteran", price: 600, color: "#d8d8d8",
    colors: { shirt: 0xf2f2f2, skin: 0xc68c5f, pants: 0x3a4a63 },
    look: { height: 0.95, width: 1.16, hair: 0xb5b5b5, hairStyle: 1, outfit: 2 } },
  { id: "nova", name: "Nova Neon", role: "Streamer", price: 800, color: "#00e5ff",
    colors: { shirt: 0x00e5ff, skin: 0xe0b48f, pants: 0x111111 },
    look: { height: 1.03, width: 0.95, hair: 0x9b59b6, hairStyle: 0, outfit: 1 } },
  { id: "ghost", name: "Ghost", role: "Night runner", price: 1000, color: "#6b7280",
    colors: { shirt: 0x15161a, skin: 0x6b4430, pants: 0x15161a },
    look: { height: 1.08, width: 1.0, hair: 0x000000, hairStyle: 3, outfit: 2 } },
  { id: "captain", name: "Captain Reyes", role: "Ex-pilot", price: 1200, color: "#1b2a4a",
    colors: { shirt: 0x1b2a4a, skin: 0xd9a27a, pants: 0x16213a },
    look: { height: 1.1, width: 1.08, hair: 0x888888, hairStyle: 0, outfit: 2 } },
];

export function avatarById(id: string): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}