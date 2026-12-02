// Usage: npm run make -- <slug> [--title "Song"] [--artist "Artist"] [--retranscribe] [--transcribe-only] [--language sw] [--local]
//
// Input folder:  songs/<slug>/song.mp3   (required, any audio format ffmpeg reads)
//                songs/<slug>/lyrics.txt (optional, strongly recommended - makes the AI exact)
//                songs/<slug>/meta.json  (optional, {"title": "...", "artist": "..."})
// Output:        public/songs/<slug>/song.json + audio, ready for Remotion.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  downloadWhisperModel,
  installWhisperCpp,
  toCaptions,
  transcribe,
  type Language,
  type WhisperModel,
} from "@remotion/install-whisper-cpp";
import type { Caption } from "@remotion/captions";
import type { SongData } from "../src/schema";
import { direct, sanitize } from "./direct";
import { transcribeWithOpenAI } from "./transcribe-openai";

const WHISPER_VERSION = "1.5.5";
const WHISPER_MODEL = (process.env.WHISPER_MODEL ?? "medium") as WhisperModel;
// "auto" detects the song's language (whisper.cpp defaults to English otherwise).
// Override per song with --language sw (ISO code) or globally with WHISPER_LANGUAGE.

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("--"));
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};

if (!slug) {
  console.error('Usage: npm run make -- <slug> [--title "Song"] [--artist "Artist"]');
  process.exit(1);
}

const root = process.cwd();
const songDir = path.join(root, "songs", slug);
const outDir = path.join(root, "public", "songs", slug);
const cacheDir = path.join(root, ".cache");
const whisperDir = path.join(cacheDir, "whisper.cpp");

const input = fs
  .readdirSync(songDir)
  .find((f) => /^song\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(f));
if (!input) {
  console.error(`No song.mp3 (or .wav/.m4a/.flac) found in ${songDir}`);
  process.exit(1);
}
const inputPath = path.join(songDir, input);
const lyricsPath = path.join(songDir, "lyrics.txt");
const lyrics = fs.existsSync(lyricsPath) ? fs.readFileSync(lyricsPath, "utf8").trim() || null : null;
const metaPath = path.join(songDir, "meta.json");
const meta: { title?: string; artist?: string } = fs.existsSync(metaPath)
  ? JSON.parse(fs.readFileSync(metaPath, "utf8"))
  : {};

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });

const step = (msg: string) => console.log(`\n▸ ${msg}`);

// 1. Audio for Remotion (normalized to mp3 so the browser can play it).
step("Preparing audio");
const audioOut = path.join(outDir, "song.mp3");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", inputPath, "-b:a", "256k", audioOut]);

const durationMs = Math.round(
  Number(
    execFileSync("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audioOut,
    ]).toString().trim(),
  ) * 1000,
);

// 2. Transcribe with word-level timestamps (cached per song).
const transcriptPath = path.join(songDir, "transcript.json");
let captions: Caption[];
if (fs.existsSync(transcriptPath) && !args.includes("--retranscribe")) {
  step("Using cached transcript");
  captions = JSON.parse(fs.readFileSync(transcriptPath, "utf8"));
} else {
  const languageArg = flag("language") ?? process.env.WHISPER_LANGUAGE ?? "auto";
  if (process.env.OPENAI_API_KEY && !args.includes("--local")) {
    step("Transcribing with OpenAI Whisper (cloud)");
    const result = await transcribeWithOpenAI({
      inputPath,
      tmpPath: path.join(cacheDir, `${slug}.upload.mp3`),
      language: languageArg === "auto" ? null : languageArg,
    });
    captions = result.captions;
    console.log(`  language: ${result.language ?? "unknown"}`);
  } else {
    step(`Installing Whisper.cpp ${WHISPER_VERSION} + model "${WHISPER_MODEL}" (first run only)`);
    await installWhisperCpp({ to: whisperDir, version: WHISPER_VERSION, printOutput: false });
    await downloadWhisperModel({ model: WHISPER_MODEL, folder: whisperDir, printOutput: true });

    step("Transcribing locally (slow on this Mac - add OPENAI_API_KEY for fast cloud transcription)");
    const wavPath = path.join(cacheDir, `${slug}.16k.wav`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", inputPath, "-ar", "16000", "-ac", "1", wavPath]);
    const whisperOutput = await transcribe({
      inputPath: wavPath,
      whisperPath: whisperDir,
      whisperCppVersion: WHISPER_VERSION,
      model: WHISPER_MODEL,
      tokenLevelTimestamps: true,
      splitOnWord: true,
      language: languageArg as Language,
      onProgress: (p) => process.stdout.write(`\r  ${Math.round(p * 100)}%`),
    });
    captions = toCaptions({ whisperCppOutput: whisperOutput }).captions;
  }
  fs.writeFileSync(transcriptPath, JSON.stringify(captions, null, 2));
  console.log(`\n  ${captions.length} words transcribed`);
}

if (args.includes("--transcribe-only")) {
  console.log(`\n✓ Transcript saved to ${transcriptPath}`);
  process.exit(0);
}

if (!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  console.error("\n✗ No AI key set. Add your OpenAI key in the control panel (Add API key) or in engine/.env.");
  process.exit(1);
}

// 3. Claude: fix lyrics, split lines, pick the clip, art-direct.
step("AI director: correcting lyrics, choosing clip and style");
const direction = sanitize(
  await direct({
    captions,
    durationMs,
    lyrics,
    title: flag("title") ?? meta.title ?? null,
    artist: flag("artist") ?? meta.artist ?? null,
  }),
  durationMs,
);

const song: SongData = {
  slug,
  audio: `songs/${slug}/song.mp3`,
  durationMs,
  ...direction,
};
fs.writeFileSync(path.join(outDir, "song.json"), JSON.stringify(song, null, 2));

const s = song.style;
console.log(`
✓ ${song.title} — ${song.artist}
  lines:   ${song.lines.length}
  clip:    ${(song.clip.startMs / 1000).toFixed(1)}s → ${(song.clip.endMs / 1000).toFixed(1)}s  (${song.clip.reason})
  style:   ${s.template} · ${s.font} · ${s.mood} · ${s.energy}
  palette: ${s.palette.background} ${s.palette.backgroundAlt} / text ${s.palette.text} / accent ${s.palette.accent}

Preview:  npm run dev   (pick "LyricVideo", set slug to "${slug}")
Render:   npm run render -- ${slug}
`);
