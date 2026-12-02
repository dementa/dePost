// Usage: npm run timed -- <slug> [--clip 23-58]
//
// Builds public/songs/<slug>/song.json straight from timestamped lyrics, with no AI and no
// transcription. Use it when you already know when each line starts (or the AI key is out of credits).
//
// songs/<slug>/lyrics.txt, one line per lyric:   0:23 – I want to heal you, babe
// (bullets, "-", "–", "—" or "[0:23]" all work). Long lines are split into short on-screen chunks,
// and words are spread across each line's time. Fine-tune afterwards in the Studio (Clip & sync).
// If song.json already exists, its style and design are kept and only the lyrics are replaced.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Line, SongData, Style } from "../src/schema";

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("--"));
if (!slug) {
  console.error("Usage: npm run timed -- <slug> [--clip 23-58]");
  process.exit(1);
}
const songDir = path.join("songs", slug);
const outDir = path.join("public", "songs", slug);
const outJson = path.join(outDir, "song.json");

const MAX_WORDS = 5; // per on-screen line
const GAP_MS = 150; // breathing room before the next line starts

const parsed = fs
  .readFileSync(path.join(songDir, "lyrics.txt"), "utf8")
  .split("\n")
  .map((raw) => raw.match(/^\W*\[?(\d+):(\d{1,2}(?:\.\d+)?)\]?\s*[-–—:]?\s*(.+)$/))
  .filter((m): m is RegExpMatchArray => !!m)
  .map((m) => ({ startMs: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000), text: m[3].trim() }))
  .sort((a, b) => a.startMs - b.startMs);
if (!parsed.length) {
  console.error(`No timestamped lines in ${songDir}/lyrics.txt (expected e.g. "0:23 – I want to heal you")`);
  process.exit(1);
}

// Audio for the player/renderer, same as `npm run make`.
fs.mkdirSync(outDir, { recursive: true });
const input = fs.readdirSync(songDir).find((f) => /^song\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(f));
if (!input) throw new Error(`No song.mp3 in ${songDir}`);
const audioOut = path.join(outDir, "song.mp3");
if (!fs.existsSync(audioOut)) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(songDir, input), "-b:a", "256k", audioOut]);
}
const durationMs = Math.round(
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audioOut]).toString()) * 1000,
);

// Split a lyric line at commas, then cut each part into near-equal chunks of <= MAX_WORDS.
const chunk = (text: string): string[][] =>
  text
    .split(/(?<=[,;])\s+/)
    .map((part) => part.split(/\s+/).filter(Boolean))
    .filter((ws) => ws.length)
    // Glue a one-word part (e.g. "Yeah,") onto the next one.
    .reduce<string[][]>((acc, ws) => {
      const last = acc[acc.length - 1];
      if (last && last.length === 1) acc[acc.length - 1] = [...last, ...ws];
      else acc.push(ws);
      return acc;
    }, [])
    // ...and a trailing one-word part (", babe") onto the previous one.
    .reduce<string[][]>((acc, ws, i, all) => {
      if (i === all.length - 1 && ws.length === 1 && acc.length) acc[acc.length - 1] = [...acc[acc.length - 1], ...ws];
      else acc.push(ws);
      return acc;
    }, [])
    .flatMap((ws) => {
      const k = Math.ceil(ws.length / MAX_WORDS);
      const size = Math.ceil(ws.length / k);
      return Array.from({ length: k }, (_, i) => ws.slice(i * size, (i + 1) * size)).filter((c) => c.length);
    });

// Words that should never be the big emphasized word.
const FILLER = new Set(
  "the a an and or but to of in on at for with from this that these those is are was were be been am i you he she it we they me my your our their him her them what though dont don't want just so all oh yeah babe".split(" "),
);

const lines: Line[] = [];
parsed.forEach((p, i) => {
  const next = parsed[i + 1]?.startMs;
  // The last line gets ~0.45s per word, capped by the song's end.
  const words = p.text.split(/\s+/).length;
  const endMs = Math.min(next !== undefined ? next - GAP_MS : p.startMs + words * 450 + 800, durationMs - 300);
  const chunks = chunk(p.text);
  // Time is shared by word length (plus a base), so long words get a bit longer.
  const weight = (w: string) => 2 + w.replace(/\W/g, "").length;
  const total = chunks.flat().reduce((s, w) => s + weight(w), 0);
  let t = p.startMs;
  for (const c of chunks) {
    const ws = c.map((text) => {
      const dur = ((endMs - p.startMs) * weight(text)) / total;
      const word = { text: text.replace(/[,;]$/, ""), startMs: Math.round(t), endMs: Math.round(t + dur - 40) };
      t += dur;
      return word;
    });
    // Emphasis: the longest non-filler word (a decent stand-in for the punchiest one).
    const score = (w: string) => (FILLER.has(w.toLowerCase().replace(/[^\w']/g, "")) ? 0 : w.length);
    const best = ws.reduce((b, w, k) => (score(w.text) > score(ws[b].text) ? k : b), 0);
    lines.push({ words: ws, emphasis: score(ws[best].text) >= 4 ? best : null });
  }
});

const clipArg = args[args.indexOf("--clip") + 1];
const [clipStart, clipEnd] =
  args.includes("--clip") && clipArg
    ? clipArg.split("-").map((s) => Math.round(Number(s) * 1000))
    : [Math.max(0, parsed[0].startMs - 500), Math.min(durationMs, lines[lines.length - 1].words.at(-1)!.endMs + 1500)];

const meta: { title?: string; artist?: string } = fs.existsSync(path.join(songDir, "meta.json"))
  ? JSON.parse(fs.readFileSync(path.join(songDir, "meta.json"), "utf8"))
  : {};
const existing: SongData | null = fs.existsSync(outJson) ? JSON.parse(fs.readFileSync(outJson, "utf8")) : null;

const defaultStyle: Style = {
  template: "kinetic",
  font: "DM Serif Display",
  palette: { background: "#16070F", backgroundAlt: "#8C1C4A", text: "#FFF4F7", accent: "#FF7AB0" },
  mood: "tender late-night love",
  energy: "medium",
  animation: "rise",
  transition: "blur-out",
  effect: "shadow",
};

const song: SongData = {
  ...existing,
  slug,
  audio: `songs/${slug}/song.mp3`,
  durationMs,
  title: meta.title ?? existing?.title ?? slug,
  artist: meta.artist ?? existing?.artist ?? "",
  lines,
  clip: { startMs: clipStart, endMs: Math.max(clipEnd, clipStart + 15000), reason: "From timestamped lyrics" },
  style: existing?.style ?? defaultStyle,
};
fs.writeFileSync(outJson, JSON.stringify(song, null, 2));
console.log(`✓ ${song.title}: ${lines.length} on-screen lines from ${parsed.length} lyric lines`);
console.log(`  clip ${(song.clip.startMs / 1000).toFixed(1)}s → ${(song.clip.endMs / 1000).toFixed(1)}s. Open it in the Studio to fine-tune.`);
