// Builds a self-contained demo (original placeholder lyrics + synthesized beat) so the
// template can be previewed without a real song or an API key.  Usage: npm run demo
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Line, SongData } from "../src/schema";

const BEAT_MS = 600; // 100 BPM
const outDir = path.join(process.cwd(), "public", "songs", "demo");
fs.mkdirSync(outDir, { recursive: true });

// [lyric line, index of emphasis word or null]
const script: [string, number | null][] = [
  ["City lights are fading out", 3],
  ["But I still hear your voice", 5],
  ["Every street we used to own", null],
  ["Turns to echoes in the noise", 5],
  ["So hold me like", null],
  ["We're running out of time", 4],
  ["Hold me like", null],
  ["The night is still ours", 4],
];

let t = 1200;
const lines: Line[] = script.map(([text, emphasis]) => {
  const words = text.split(" ").map((w) => {
    const startMs = t;
    t += BEAT_MS / 2;
    return { text: w, startMs, endMs: t - 40 };
  });
  t += BEAT_MS * 1.5;
  return { words, emphasis };
});
const durationMs = t + 1500;

execFileSync("ffmpeg", [
  "-y", "-loglevel", "error",
  "-f", "lavfi",
  "-i", `aevalsrc='0.6*sin(2*PI*(45+90*exp(-mod(t,0.6)*30))*t)*exp(-mod(t,0.6)*9) + 0.08*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.25*t)) + 0.06*sin(2*PI*277.2*t) + 0.05*sin(2*PI*329.6*t)':s=44100:d=${durationMs / 1000}`,
  "-b:a", "192k",
  path.join(outDir, "song.mp3"),
]);

const song: SongData = {
  slug: "demo",
  title: "Still Ours",
  artist: "Demo",
  audio: "songs/demo/song.mp3",
  durationMs,
  lines,
  clip: { startMs: 900, endMs: durationMs - 500, reason: "demo" },
  style: {
    template: "kinetic",
    font: "Anton",
    palette: { background: "#0B0A1A", backgroundAlt: "#3B1C6E", text: "#F4EFFF", accent: "#FF4D8D" },
    mood: "late-night neon longing",
    energy: "high",
    animation: "pop",
    transition: "fade-up",
    effect: "glow",
  },
};
fs.writeFileSync(path.join(outDir, "song.json"), JSON.stringify(song, null, 2));
console.log(`✓ demo ready (${(durationMs / 1000).toFixed(1)}s). Preview: npm run dev`);
