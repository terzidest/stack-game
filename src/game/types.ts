export type Phase = "idle" | "playing" | "paused" | "over";

export interface Block {
  x: number;
  width: number;
  squash?: number; // 1 = just landed, decays to 0 over ~350ms
  perfect?: boolean; // landed perfectly (drives the hit-pop flash)
}

export interface Current extends Block {
  dir: 1 | -1;
  speed: number;
}

// Debris and pulses live in WORLD space: x is horizontal (same axis as
// blocks), y is the piece's top edge as height above the tower floor
// (block i's top is at y = (i+1) * BLOCK_H). The renderer converts to screen
// space per frame (sy = floorH - y + cameraY), so effects track the camera.

export interface Debris {
  x: number;
  y: number;
  width: number;
  index: number; // source block index (the renderer derives the color from it)
  vx: number;
  vy: number; // downward-positive fall speed
  rot: number;
  vr: number;
  alpha: number;
}

export interface Pulse {
  x: number; // center of the perfect-landed block
  y: number;
  w: number;
  life: number;
  intensity: number; // scales flash brightness & grow with combo
}

export interface World {
  blocks: Block[];
  current: Current | null;
  debris: Debris[];
  pulses: Pulse[];
  cameraY: number;
  score: number;
  shake: number; // pixel amplitude, decays to 0
  combo: number; // current perfect-drop streak
  maxCombo: number; // longest perfect streak this run
}
