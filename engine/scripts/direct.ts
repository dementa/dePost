// AI editor + art director: turns a raw Whisper transcript into clean, timed lyric
// lines, picks the TikTok clip, and designs the look.
// Uses OpenAI when OPENAI_API_KEY is set (model: OPENAI_MODEL, default gpt-5), otherwise Claude.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { Caption } from "@remotion/captions";
import { z } from "zod";
import { FONT_CHOICES, directionSchema, type Direction } from "../src/schema";

const SYSTEM = `You are the editor and art director for a TikTok page that posts premium lyric videos (1080x1920, vertical).

You receive a word-level speech-to-text transcript of a song (often imperfect: misheard words, merged/split words, hallucinated phrases like "Thank you for watching" or "[Music]" during instrumentals). You may also receive reference lyrics supplied by the page owner.

Your jobs:
1. LYRICS: Produce the corrected lyrics as short on-screen lines with word-level timing.
   - If reference lyrics are given, their wording is the truth; align it to the transcript timings.
   - Otherwise fix obvious mishearings using context, rhyme, and repetition (choruses repeat - keep them consistent).
   - Drop hallucinated/non-lyric tokens entirely.
   - Every word needs startMs/endMs taken from the matching transcript word(s). If a word was missed by the transcript, interpolate its time inside the surrounding gap. Times must increase monotonically.
   - Lines are what fits on a phone at large size: 1-6 words, broken at natural phrase boundaries. Never span a long pause inside one line.
   - Keep the song's real punctuation-free casing style: Sentence case, no trailing commas or periods. Keep apostrophes.
2. EMPHASIS: For each line, choose at most one word (index into that line's words) that carries the emotional punch, or null. Roughly 1 in 2 lines should have one; don't emphasize filler words.
3. CLIP: Pick the most recognizable, replayable 15-40 second segment (usually the chorus or the hook). Start ~300ms before a line starts and end ~600ms after a line ends. Explain briefly why.
4. STYLE: Design the look to match the song's emotion.
   - font: one of ${FONT_CHOICES.join(", ")}. Condensed display faces (Anton, Bebas Neue) suit hype/rap/pop; serifs (Playfair, DM Serif) suit ballads/R&B; geometric (Unbounded, Syne, Space Grotesk) suit electronic/alt.
   - palette: background + backgroundAlt form a moody gradient; text must have very high contrast against both; accent should pop but stay tasteful. Avoid generic pure #000/#fff unless intentional.
   - template: "kinetic".
   - energy: calm | medium | high (drives animation intensity).
   - animation (how words arrive): pop (punchy, default), rise (smooth, R&B/pop), bounce (playful, afrobeats/dance),
     wave (groovy, amapiano/dancehall), typewriter (spoken/rap verses), karaoke (sing-along choruses), glitch (drill/hyperpop/electronic),
     zoom (hype drops), slide (clean/minimal), blur (dreamy, ballads/lo-fi).
   - transition (how a finished line leaves): fade-up (default), blur-out (dreamy), zoom-out (hype), slide-left (clean), drop (heavy/rap).
   - effect (text treatment): shadow (safe default), glow (neon/night moods), outline (bold/streetwear), box (highlighted words, playful),
     gradient (text fades into the accent color, dreamy/pop), none.

Fill in title and artist if provided; otherwise use your best guess or "Unknown".`;

const formatTranscript = (captions: Caption[]) =>
  captions
    .map((c, i) => `${i}\t${c.startMs}\t${c.endMs}\t${c.text.trim()}`)
    .join("\n");

export const direct = async ({
  captions,
  durationMs,
  lyrics,
  title,
  artist,
}: {
  captions: Caption[];
  durationMs: number;
  lyrics: string | null;
  title: string | null;
  artist: string | null;
}): Promise<Direction> => {
  const userPrompt = [
    `Song title: ${title ?? "(not provided)"}`,
    `Artist: ${artist ?? "(not provided)"}`,
    `Audio duration: ${durationMs} ms`,
    lyrics
      ? `<reference_lyrics>\n${lyrics.trim()}\n</reference_lyrics>`
      : "No reference lyrics provided - correct the transcript yourself.",
    `<transcript format="index\\tstartMs\\tendMs\\ttext">\n${formatTranscript(captions)}\n</transcript>`,
  ].join("\n\n");

  return process.env.OPENAI_API_KEY ? directWithOpenAI(userPrompt) : directWithClaude(userPrompt);
};

const directWithClaude = async (userPrompt: string): Promise<Direction> => {
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: "claude-opus-5-5",
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      effort: "high",
      format: betaZodOutputFormat(directionSchema),
    },
    system: SYSTEM,
    messages: [{ role: "user", content: userPrompt }],
  });

  const message = await stream.finalMessage();

  if (message.stop_reason === "refusal") {
    throw new Error(
      `Claude declined this request (${message.stop_details?.category ?? "unknown"}). ` +
        "Try supplying reference lyrics in lyrics.txt.",
    );
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("Claude ran out of output tokens - the song may be unusually long.");
  }

  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  return directionSchema.parse(JSON.parse(text));
};

// OpenAI strict structured outputs need every object closed and every property required.
const strictJsonSchema = () => {
  const schema = z.toJSONSchema(directionSchema) as Record<string, unknown>;
  delete schema.$schema;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    // zod tags integers with ±MAX_SAFE_INTEGER bounds; they add nothing, so drop them.
    if (n.type === "integer") {
      delete n.minimum;
      delete n.maximum;
    }
    if (n.type === "object" && n.properties) {
      n.additionalProperties = false;
      n.required = Object.keys(n.properties as object);
    }
    for (const v of Object.values(n)) {
      if (Array.isArray(v)) v.forEach(walk);
      else walk(v);
    }
  };
  walk(schema);
  return schema;
};

type OpenAIResponse = {
  status: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message: string } | null;
  output?: { type: string; content?: { type: string; text?: string; refusal?: string }[] }[];
};

const directWithOpenAI = async (userPrompt: string): Promise<Direction> => {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? "gpt-5",
      instructions: SYSTEM,
      input: userPrompt,
      reasoning: { effort: "medium" },
      max_output_tokens: 64000,
      text: {
        format: { type: "json_schema", name: "lyric_video_direction", strict: true, schema: strictJsonSchema() },
      },
    }),
  });
  const data = (await res.json()) as OpenAIResponse;
  if (!res.ok && /insufficient_quota|credit_balance_exhausted/.test(JSON.stringify(data.error ?? ""))) {
    throw new Error("Your OpenAI account has no credits left. Add credits at https://platform.openai.com/settings/organization/billing, then press Generate again.");
  }
  if (!res.ok) throw new Error(`OpenAI request failed (${res.status}): ${data.error?.message ?? "unknown error"}`);
  if (data.status === "incomplete") {
    throw new Error(`OpenAI stopped early (${data.incomplete_details?.reason ?? "unknown"}) - the song may be too long.`);
  }
  const parts = (data.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  const refusal = parts.find((c) => c.type === "refusal");
  if (refusal) throw new Error(`OpenAI declined: ${refusal.refusal}. Try adding the lyrics in Song info.`);
  const text = parts.filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
  return directionSchema.parse(JSON.parse(text));
};

// Guard against small timing mistakes so the renderer never sees broken data.
export const sanitize = (d: Direction, durationMs: number): Direction => {
  let cursor = 0;
  const lines = d.lines
    .map((line) => {
      const words = line.words
        .filter((w) => w.text.trim().length > 0)
        .map((w) => {
          const startMs = Math.min(Math.max(w.startMs, cursor), durationMs);
          const endMs = Math.min(Math.max(w.endMs, startMs + 80), durationMs);
          cursor = startMs;
          return { text: w.text.trim(), startMs, endMs };
        });
      const emphasis =
        line.emphasis !== null && line.emphasis >= 0 && line.emphasis < words.length
          ? line.emphasis
          : null;
      return { words, emphasis };
    })
    .filter((l) => l.words.length > 0);

  // TikTok clips should run at least 15s: extend forward, then backward if the song ends first.
  const MIN_CLIP_MS = 15000;
  let clipStart = Math.max(0, Math.min(d.clip.startMs, durationMs - 1000));
  let clipEnd = Math.min(durationMs, Math.max(d.clip.endMs, clipStart + 1000));
  if (clipEnd - clipStart < MIN_CLIP_MS) {
    clipEnd = Math.min(durationMs, clipStart + MIN_CLIP_MS);
    clipStart = Math.max(0, clipEnd - MIN_CLIP_MS);
  }

  return { ...d, lines, clip: { ...d.clip, startMs: clipStart, endMs: clipEnd } };
};
