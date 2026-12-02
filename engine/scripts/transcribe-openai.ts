// Cloud transcription via OpenAI's Whisper API: seconds instead of minutes, and no load on
// this machine. whisper-1 is the OpenAI model that returns word-level timestamps.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { Caption } from "@remotion/captions";

type VerboseTranscription = {
  language?: string;
  text: string;
  words?: { word: string; start: number; end: number }[];
};

export const transcribeWithOpenAI = async ({
  inputPath,
  tmpPath,
  language,
}: {
  inputPath: string;
  tmpPath: string; // where to write a compact upload copy (.mp3)
  language: string | null; // ISO-639-1 code, or null to auto-detect
}): Promise<{ captions: Caption[]; language: string | null }> => {
  // Compact mono 64 kbps copy keeps even long songs well under the 25 MB upload limit.
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", inputPath, "-vn", "-ac", "1", "-b:a", "64k", tmpPath]);

  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(tmpPath)], { type: "audio/mpeg" }), "song.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  if (language) form.append("language", language);

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text();
    if (/insufficient_quota|credit_balance_exhausted/.test(body)) {
      throw new Error(
        "Your OpenAI account has no credits left. Add credits at https://platform.openai.com/settings/organization/billing, then press Generate again.",
      );
    }
    throw new Error(`OpenAI transcription failed (${res.status}): ${body}`);
  }
  const data = (await res.json()) as VerboseTranscription;

  const captions: Caption[] = (data.words ?? []).map((w) => ({
    text: ` ${w.word.trim()}`,
    startMs: Math.round(w.start * 1000),
    endMs: Math.round(w.end * 1000),
    timestampMs: Math.round(((w.start + w.end) / 2) * 1000),
    confidence: null,
  }));
  return { captions, language: data.language ?? null };
};
