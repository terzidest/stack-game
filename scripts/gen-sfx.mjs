// Synthesizes assets/sfx/miss.mp3 — the game-over "womp": a pitch-dropping
// sine with a touch of detune and a soft noise thump, exponentially decaying.
// Companion to gen-assets.mjs (dev-machine tool, not part of the app build).
// Requires `lame` on PATH for the mp3 encode. Run: npm run gen:sfx
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets/sfx/miss.mp3");

const SR = 44100; // sample rate — matches the existing SFX
const DUR = 0.45; // seconds
const N = Math.round(SR * DUR);

// --- Synthesis ---------------------------------------------------------------
const samples = new Float64Array(N);
let phase = 0;
let phase2 = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const p = t / DUR; // 0..1 progress

  // Pitch glide 320 Hz -> 110 Hz (exponential feels more "falling" than linear).
  const f = 320 * Math.pow(110 / 320, p);
  phase += (2 * Math.PI * f) / SR;
  phase2 += (2 * Math.PI * f * 1.01) / SR; // slight detune for body

  // Amplitude: fast attack (5 ms), exponential decay.
  const attack = Math.min(1, t / 0.005);
  const decay = Math.exp(-t * 7);

  // A pinch of noise in the first 40 ms reads as the "thud" of the landing.
  const noise = t < 0.04 ? (Math.random() * 2 - 1) * 0.25 * (1 - t / 0.04) : 0;

  samples[i] =
    (0.7 * Math.sin(phase) + 0.3 * Math.sin(phase2) + noise) * attack * decay;
}

// Normalize to -3 dBFS peak so it sits at the same level as the other SFX.
let peak = 0;
for (const s of samples) peak = Math.max(peak, Math.abs(s));
const gain = Math.pow(10, -3 / 20) / peak;

// --- WAV encode (16-bit PCM mono) ---------------------------------------------
const pcm = Buffer.alloc(N * 2);
for (let i = 0; i < N; i++) {
  pcm.writeInt16LE(Math.round(samples[i] * gain * 32767), i * 2);
}
const header = Buffer.alloc(44);
header.write("RIFF", 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write("WAVEfmt ", 8);
header.writeUInt32LE(16, 16); // fmt chunk size
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 2, 28); // byte rate
header.writeUInt16LE(2, 32); // block align
header.writeUInt16LE(16, 34); // bits per sample
header.write("data", 36);
header.writeUInt32LE(pcm.length, 40);

const wavPath = join(ROOT, "assets/sfx/.miss.tmp.wav");
writeFileSync(wavPath, Buffer.concat([header, pcm]));
try {
  execFileSync("lame", ["--quiet", "-m", "m", "-b", "128", wavPath, OUT]);
} finally {
  unlinkSync(wavPath);
}
console.log(`wrote ${OUT}`);
