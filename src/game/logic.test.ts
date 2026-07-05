import { describe, it, expect } from "@jest/globals";
import {
  freshWorld,
  spawnCurrent,
  updateWorld,
  dropBlock,
  worldQuiescent,
} from "./logic";
import { BASE_SPEED, SPEED_STEP, MAX_SPEED, PERFECT } from "./constants";
import type { World } from "./types";

// Fixed dimensions for predictable geometry.
// baseW = 400 * 0.55 = 220; base block spans x = 90 .. 310.
const W = 400;
const H = 800;

function newGame(): World {
  const world = freshWorld(W, H);
  spawnCurrent(world);
  return world;
}

// The current block's speed for a given score, via the real spawn path.
function speedAtScore(score: number): number {
  const world = freshWorld(W, H);
  world.score = score;
  spawnCurrent(world);
  return world.current!.speed;
}

describe("speed curve", () => {
  it("starts at BASE_SPEED on the first block", () => {
    expect(speedAtScore(0)).toBeCloseTo(BASE_SPEED);
  });

  it("increases with score", () => {
    expect(speedAtScore(10)).toBeGreaterThan(speedAtScore(0));
    expect(speedAtScore(20)).toBeGreaterThan(speedAtScore(10));
  });

  it("caps at MAX_SPEED and never exceeds it", () => {
    expect(speedAtScore(60)).toBe(MAX_SPEED);
    expect(speedAtScore(1000)).toBe(MAX_SPEED);
  });

  it("reaches the cap around score 55 (gentle ramp), not before", () => {
    // (MAX_SPEED - BASE_SPEED) / SPEED_STEP = (0.5 - 0.17) / 0.006 = 55.
    // This pins the tuned ramp: changing SPEED_STEP must update this on purpose.
    expect((MAX_SPEED - BASE_SPEED) / SPEED_STEP).toBeCloseTo(55);
    expect(speedAtScore(54)).toBeLessThan(MAX_SPEED);
    expect(speedAtScore(55)).toBeCloseTo(MAX_SPEED);
  });
});

describe("dropBlock", () => {
  it("returns 'miss' when there is no current block", () => {
    const world = freshWorld(W, H);
    expect(world.current).toBeNull();
    expect(dropBlock(world)).toBe("miss");
  });

  it("perfect drop keeps full width, no debris, bumps score + combo", () => {
    const world = newGame();
    const below = world.blocks[0];
    // Align within PERFECT tolerance (exactly on top).
    world.current!.x = below.x;

    expect(dropBlock(world)).toBe("perfect");
    expect(world.blocks).toHaveLength(2);
    expect(world.blocks[1].width).toBe(below.width); // no shrink
    expect(world.blocks[1].x).toBe(below.x);
    expect(world.blocks[1].squash).toBe(1); // landing squash armed
    expect(world.blocks[1].perfect).toBe(true); // drives the flash
    expect(world.debris).toHaveLength(0); // perfect never spawns debris
    expect(world.pulses).toHaveLength(1);
    expect(world.score).toBe(2); // first perfect = 1 + streak(1)
    expect(world.combo).toBe(1);
    expect(world.maxCombo).toBe(1);
    expect(world.shake).toBe(0); // perfect doesn't shake
  });

  it("PERFECT tolerance is inclusive on both sides, and one hair past is a slice", () => {
    const offsets: Array<[number, "perfect" | "placed"]> = [
      [PERFECT, "perfect"],
      [-PERFECT, "perfect"],
      [PERFECT + 0.01, "placed"],
      [-PERFECT - 0.01, "placed"],
    ];
    for (const [offset, expected] of offsets) {
      const world = newGame();
      world.current!.x = world.blocks[0].x + offset;
      expect(dropBlock(world)).toBe(expected);
    }
  });

  it("partial overlap slices the block and spawns overhang debris", () => {
    const world = newGame();
    const below = world.blocks[0]; // x=90, width=220 -> 90..310
    world.current!.x = below.x + 50; // 140..360, overlap = 140..310 = 170

    expect(dropBlock(world)).toBe("placed");
    expect(world.blocks).toHaveLength(2);
    expect(world.blocks[1].x).toBe(140);
    expect(world.blocks[1].width).toBe(170);
    expect(world.blocks[1].squash).toBe(1);
    expect(world.blocks[1].perfect).toBeFalsy(); // no flash on a normal land
    // Only a right overhang (360 > 310); left edges coincide at 140.
    expect(world.debris).toHaveLength(1);
    expect(world.debris[0].width).toBe(50);
    expect(world.score).toBe(1);
    expect(world.combo).toBe(0); // a non-perfect resets the streak
    expect(world.shake).toBe(4);
  });

  it("zero overlap is a miss: no new block, larger shake, combo reset", () => {
    const world = newGame();
    world.combo = 3;
    const width = world.current!.width;
    world.current!.x = 320; // 320..540, below is 90..310 -> no overlap

    expect(dropBlock(world)).toBe("miss");
    expect(world.blocks).toHaveLength(1); // nothing placed
    expect(world.score).toBe(0);
    expect(world.combo).toBe(0);
    expect(world.shake).toBe(10);
    // The lost block tips off as one full-width debris piece; the run is over.
    expect(world.current).toBeNull();
    expect(world.debris).toHaveLength(1);
    expect(world.debris[0].x).toBe(320);
    expect(world.debris[0].width).toBe(width);
  });

  it("a missed block falls and the world eventually goes quiescent", () => {
    const world = newGame();
    world.current!.x = 320; // no overlap -> miss
    dropBlock(world);

    expect(worldQuiescent(world)).toBe(false); // debris in flight + shake
    // Debris starts above the floor and gravity is on: a few seconds of
    // simulated frames must fall it past the cull line and settle the shake.
    for (let i = 0; i < 400; i++) updateWorld(world, W, H, 16);
    expect(world.debris).toHaveLength(0);
    expect(worldQuiescent(world)).toBe(true);
  });

  it("consecutive perfects accumulate combo and scale pulse intensity", () => {
    const world = newGame();
    world.current!.x = world.blocks[0].x;
    dropBlock(world); // combo 1
    // spawnCurrent reset the current block; realign onto the new top.
    world.current!.x = world.blocks[1].x;
    dropBlock(world); // combo 2

    expect(world.combo).toBe(2);
    expect(world.pulses).toHaveLength(2);
    // intensity = 1 + min(combo-1, 4) * 0.4
    expect(world.pulses[0].intensity).toBeCloseTo(1.0);
    expect(world.pulses[1].intensity).toBeCloseTo(1.4);
  });
});

describe("scoring", () => {
  // Drop a perfect onto the current top, then realign onto the new top so the
  // next drop is also perfect. Returns the world for chaining assertions.
  function perfect(world: World): void {
    world.current!.x = world.blocks[world.blocks.length - 1].x;
    dropBlock(world);
  }
  // Drop a non-perfect (offset enough to clear PERFECT but keep overlap).
  function placed(world: World): void {
    world.current!.x = world.blocks[world.blocks.length - 1].x + 40;
    dropBlock(world);
  }

  it("a normal drop scores +1", () => {
    const world = newGame();
    placed(world);
    expect(world.score).toBe(1);
    expect(world.combo).toBe(0);
  });

  it("a perfect scores 1 + streak (so the first is +2)", () => {
    const world = newGame();
    perfect(world);
    expect(world.score).toBe(2);
    expect(world.combo).toBe(1);
    expect(world.maxCombo).toBe(1);
  });

  it("consecutive perfects ramp the bonus: +2 then +3 (total 5)", () => {
    const world = newGame();
    perfect(world); // +2
    perfect(world); // +3
    expect(world.score).toBe(5);
    expect(world.combo).toBe(2);
    expect(world.maxCombo).toBe(2);
  });

  it("a non-perfect resets the streak but keeps maxCombo at the peak", () => {
    const world = newGame();
    perfect(world); // combo 1, score 2
    perfect(world); // combo 2, score 5
    perfect(world); // combo 3, score 9
    placed(world); // combo -> 0, score 10
    expect(world.score).toBe(10);
    expect(world.combo).toBe(0);
    expect(world.maxCombo).toBe(3);
  });

  it("a later shorter streak does not lower maxCombo", () => {
    const world = newGame();
    perfect(world);
    perfect(world);
    perfect(world); // peak streak of 3
    placed(world);
    perfect(world); // streak of 1 again
    expect(world.combo).toBe(1);
    expect(world.maxCombo).toBe(3);
  });
});

describe("updateWorld", () => {
  it("advances the current block by dir * speed * dt (deterministic)", () => {
    const world = newGame();
    const c = world.current!;
    c.x = 100;
    c.dir = 1;
    const speed = c.speed;
    expect(speed).toBeCloseTo(BASE_SPEED); // score 0 -> base speed

    updateWorld(world, W, H, 10);
    expect(c.x).toBeCloseTo(100 + speed * 10);
  });

  it("is frame-rate independent: one big step == two half steps", () => {
    const a = newGame();
    const b = newGame();
    a.current!.x = 100;
    b.current!.x = 100;

    updateWorld(a, W, H, 20);
    updateWorld(b, W, H, 10);
    updateWorld(b, W, H, 10);

    expect(a.current!.x).toBeCloseTo(b.current!.x);
  });

  it("camera glide is frame-rate independent (exponential smoothing)", () => {
    // Tower tall enough that the camera target is positive:
    // target = (blocks + 1) * BLOCK_H - H * 0.68 > 0 needs 20+ blocks at H=800.
    function tallGame(): World {
      const world = newGame();
      for (let i = 0; i < 30; i++) {
        world.blocks.push({ x: 90, width: 220 });
      }
      return world;
    }
    const a = tallGame();
    const b = tallGame();

    updateWorld(a, W, H, 32);
    for (let i = 0; i < 4; i++) updateWorld(b, W, H, 8);

    expect(a.cameraY).toBeGreaterThan(0);
    expect(a.cameraY).toBeCloseTo(b.cameraY);
  });

  it("bounces the current block off the right wall", () => {
    const world = newGame();
    const c = world.current!;
    c.x = W - c.width; // flush against the right wall
    c.dir = 1;

    updateWorld(world, W, H, 16);
    expect(c.dir).toBe(-1);
    expect(c.x).toBeLessThanOrEqual(W - c.width);
  });

  it("decays block squash toward 0 over ~350ms", () => {
    const world = newGame();
    world.blocks[0].squash = 1;

    updateWorld(world, W, H, 175);
    expect(world.blocks[0].squash).toBeCloseTo(0.5);

    updateWorld(world, W, H, 175);
    expect(world.blocks[0].squash).toBe(0); // clamped, not negative
  });

  it("runs decays even without a current block (game-over frames)", () => {
    const world = freshWorld(W, H);
    expect(world.current).toBeNull();
    world.shake = 10;
    world.blocks[0].squash = 1;

    updateWorld(world, W, H, 16);
    expect(world.shake).toBeLessThan(10);
    expect(world.blocks[0].squash).toBeLessThan(1);
  });

  it("culls debris once it fades out or falls below the visible floor", () => {
    const world = freshWorld(W, H);
    // Debris y is world space (height above the floor); culled at y < cameraY - 80.
    world.debris.push(
      { x: 100, y: 100, width: 40, index: 1, vx: 0, vy: 0, rot: 0, vr: 0, alpha: 0.01 }, // fades this frame
      { x: 100, y: -79, width: 40, index: 1, vx: 0, vy: 1, rot: 0, vr: 0, alpha: 1 }, // falls past cameraY - 80
      { x: 100, y: 100, width: 40, index: 1, vx: 0, vy: 0, rot: 0, vr: 0, alpha: 1 } // survives
    );

    updateWorld(world, W, H, 16);
    expect(world.debris).toHaveLength(1);
    expect(world.debris[0].x).toBe(100);
    expect(world.debris[0].alpha).toBeCloseTo(1 - 16 * 0.0014);
  });

  it("prunes pulses when their life runs out", () => {
    const world = freshWorld(W, H);
    world.pulses.push(
      { x: 100, y: 100, w: 40, life: 0.01, intensity: 1 }, // expires this frame
      { x: 200, y: 100, w: 40, life: 1, intensity: 1 } // survives
    );

    updateWorld(world, W, H, 16);
    expect(world.pulses).toHaveLength(1);
    expect(world.pulses[0].x).toBe(200);
    expect(world.pulses[0].life).toBeCloseTo(1 - 16 * 0.004);
  });

  it("decays screen shake toward 0 and never goes negative", () => {
    const world = newGame();
    world.shake = 10;

    updateWorld(world, W, H, 16);
    expect(world.shake).toBeCloseTo(10 - 16 * 0.025);

    updateWorld(world, W, H, 100000);
    expect(world.shake).toBe(0);
  });
});
