import {
  BLOCK_H,
  CAMERA_SMOOTHING,
  PERFECT,
  BASE_SPEED,
  MAX_SPEED,
  SPEED_STEP,
  GRAVITY,
} from "./constants";
import type { World } from "./types";

export type DropResult = "perfect" | "placed" | "miss";

// World-space top edge of block `index` (height above the tower floor).
export function blockTop(index: number): number {
  "worklet";
  return (index + 1) * BLOCK_H;
}

// World y → screen y for a block index (H = visible floor height).
export function screenTop(index: number, world: World, H: number): number {
  "worklet";
  return H - blockTop(index) + world.cameraY;
}

export function freshWorld(W: number, _H: number): World {
  "worklet";
  const baseW = W * 0.55;
  return {
    blocks: [{ x: (W - baseW) / 2, width: baseW }],
    current: null,
    debris: [],
    pulses: [],
    cameraY: 0,
    score: 0,
    shake: 0,
    combo: 0,
    maxCombo: 0,
  };
}

// True once nothing is animating anymore — lets the game-over frames stop
// ticking when the missed block has fallen and every effect has settled.
export function worldQuiescent(world: World): boolean {
  "worklet";
  if (world.debris.length > 0 || world.pulses.length > 0 || world.shake > 0) {
    return false;
  }
  for (let i = 0; i < world.blocks.length; i++) {
    const s = world.blocks[i].squash;
    if (s !== undefined && s > 0) return false;
  }
  return true;
}

export function spawnCurrent(world: World): void {
  "worklet";
  const top = world.blocks[world.blocks.length - 1];
  world.current = {
    x: 0,
    width: top.width,
    dir: 1,
    speed: Math.min(MAX_SPEED, BASE_SPEED + world.score * SPEED_STEP),
  };
}

export function updateWorld(
  world: World,
  W: number,
  H: number,
  dt: number
): void {
  "worklet";
  // Move current block + bounce off walls. Decays below still run without a
  // current block (e.g. the game-over frames, while the missed block falls).
  const c = world.current;
  if (c) {
    c.x += c.dir * c.speed * dt;
    if (c.x <= 0) {
      c.x = 0;
      c.dir = 1;
    } else if (c.x + c.width >= W) {
      c.x = W - c.width;
      c.dir = -1;
    }
  }

  // Camera glides up so the active block stays ~1/3 down the screen.
  // Exponential form so the glide converges identically at any frame rate
  // (a linear dt factor decays faster at 120 Hz than at 60 Hz).
  const target = Math.max(
    0,
    (world.blocks.length + 1) * BLOCK_H - H * 0.68
  );
  world.cameraY += (target - world.cameraY) * (1 - Math.exp(-CAMERA_SMOOTHING * dt));

  // Squash decay on all blocks
  for (let i = 0; i < world.blocks.length; i++) {
    const b = world.blocks[i];
    if (b.squash) {
      b.squash = Math.max(0, b.squash - dt / 350);
    }
  }

  // Shake decay
  if (world.shake > 0) {
    world.shake = Math.max(0, world.shake - dt * 0.025);
  }

  // Debris physics — integrate in world space (falling = y decreasing), then
  // compact survivors in place (no per-frame array allocation on the hot
  // path). A piece is culled once it fades out or drops 80dp below the
  // visible floor (world y = cameraY at the screen bottom).
  let keep = 0;
  for (let i = 0; i < world.debris.length; i++) {
    const d = world.debris[i];
    d.vy += GRAVITY * dt;
    d.y -= d.vy * dt;
    d.x += d.vx * dt;
    d.rot += d.vr * dt;
    d.alpha -= dt * 0.0014;
    if (d.alpha > 0 && d.y > world.cameraY - 80) {
      world.debris[keep++] = d;
    }
  }
  world.debris.length = keep;

  // Pulse decay — same in-place compaction.
  keep = 0;
  for (let i = 0; i < world.pulses.length; i++) {
    const p = world.pulses[i];
    p.life -= dt * 0.004;
    if (p.life > 0) {
      world.pulses[keep++] = p;
    }
  }
  world.pulses.length = keep;
}

export function dropBlock(world: World): DropResult {
  "worklet";
  const c = world.current;
  if (!c) return "miss";

  const below = world.blocks[world.blocks.length - 1];

  // Perfect drop: snap to full width, no shrink
  if (Math.abs(c.x - below.x) <= PERFECT) {
    world.combo++;
    const intensity = 1 + Math.min(world.combo - 1, 4) * 0.4;
    world.blocks.push({
      x: below.x,
      width: below.width,
      squash: 1,
      perfect: true,
    });
    world.pulses.push({
      x: below.x + below.width / 2,
      y: blockTop(world.blocks.length - 1),
      w: below.width,
      life: 1,
      intensity,
    });
    world.maxCombo = Math.max(world.maxCombo, world.combo);
    world.score += 1 + world.combo; // 1st perfect +2, 2nd +3, 3rd +4 …
    spawnCurrent(world);
    return "perfect";
  }

  // Calculate overlap
  const left = Math.max(c.x, below.x);
  const right = Math.min(c.x + c.width, below.x + below.width);
  const overlap = right - left;
  const idx = world.blocks.length;

  if (overlap <= 0) {
    // The lost block tips off the tower as one debris piece, drifting in the
    // direction it was travelling. The loop keeps ticking through the "over"
    // phase (see GameCanvas) so the fall plays out behind the overlay.
    world.debris.push({
      x: c.x,
      y: blockTop(idx),
      width: c.width,
      index: idx,
      vx: c.dir * 0.06,
      vy: 0,
      rot: 0,
      vr: c.dir * 0.0005,
      alpha: 1,
    });
    world.current = null;
    world.shake = 10;
    world.combo = 0;
    return "miss";
  }

  world.combo = 0;
  world.shake = 4;

  const placedTop = blockTop(idx);

  // Left overhang -> debris
  if (c.x < left) {
    world.debris.push({
      x: c.x,
      y: placedTop,
      width: left - c.x,
      index: idx,
      vx: -0.12,
      vy: 0,
      rot: 0,
      vr: -0.12 * 0.004,
      alpha: 1,
    });
  }

  // Right overhang -> debris
  if (c.x + c.width > right) {
    world.debris.push({
      x: right,
      y: placedTop,
      width: c.x + c.width - right,
      index: idx,
      vx: 0.12,
      vy: 0,
      rot: 0,
      vr: 0.12 * 0.004,
      alpha: 1,
    });
  }

  world.blocks.push({ x: left, width: overlap, squash: 1 });
  world.score += 1;
  spawnCurrent(world);
  return "placed";
}
