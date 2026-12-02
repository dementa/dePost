// Usage: npm run render -- <slug> [--full] [--post]
//   default : renders the AI-picked clip WITH audio  -> out/<slug>.preview.mp4
//   --post  : renders WITHOUT audio for TikTok         -> out/<slug>.tiktok.mp4
//             (add the official sound inside TikTok so the post uses licensed audio)
//   --full  : render the whole song instead of the clip
//
// Remotion's bundled FFmpeg needs macOS 15+. On older macOS we render a JPEG frame
// sequence (through the installed Chrome, see remotion.config.ts) and encode it with the
// system ffmpeg, mixing in the audio ourselves.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SongData } from "../src/schema";

const FPS = 30;
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("--"));
if (!slug) {
  console.error("Usage: npm run render -- <slug> [--full] [--post]");
  process.exit(1);
}
const post = args.includes("--post");
const full = args.includes("--full");
const out = `out/${slug}${full ? ".full" : ""}.${post ? "tiktok" : "preview"}.mp4`;
const props = `--props=${JSON.stringify({ slug, fullSong: full })}`;
const run = (cmd: string, a: string[]) => execFileSync(cmd, a, { stdio: "inherit" });

fs.mkdirSync("out", { recursive: true });

const legacyMac = process.platform === "darwin" && Number(os.release().split(".")[0]) < 24;

if (!legacyMac) {
  run("npx", [
    "remotion", "render", "LyricVideo", out, props,
    "--codec=h264", "--crf=16", ...(post ? ["--muted"] : []),
  ]);
} else {
  const song: SongData = JSON.parse(
    fs.readFileSync(path.join("public", "songs", slug, "song.json"), "utf8"),
  );
  const { startMs, endMs } = full ? { startMs: 0, endMs: song.durationMs } : song.clip;
  const seconds = (endMs - startMs) / 1000;
  const framesDir = path.join("out", ".frames", slug);
  fs.rmSync(framesDir, { recursive: true, force: true });

  run("npx", [
    "remotion", "render", "LyricVideo", framesDir, props,
    "--sequence", "--image-format=jpeg", "--jpeg-quality=95",
    "--image-sequence-pattern=f[frame].[ext]",
  ]);

  const frames = fs.readdirSync(framesDir).filter((f) => f.endsWith(".jpeg")).sort();
  const digits = frames[0].match(/f(\d+)\./)![1].length;

  run("ffmpeg", [
    "-y", "-loglevel", "error", "-stats",
    "-framerate", String(FPS),
    "-i", path.join(framesDir, `f%0${digits}d.jpeg`),
    ...(post
      ? ["-an"]
      : [
          "-ss", String(startMs / 1000), "-t", String(seconds),
          "-i", path.join("public", song.audio),
          "-af", `afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, seconds - 0.5)}:d=0.5`,
          "-c:a", "aac", "-b:a", "256k", "-shortest",
        ]),
    "-c:v", "libx264", "-crf", "16", "-preset", "medium",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    out,
  ]);
  fs.rmSync(framesDir, { recursive: true, force: true });
}
console.log(`\n✓ ${out}`);
