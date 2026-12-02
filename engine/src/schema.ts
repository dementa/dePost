import { z } from "zod";

// Curated fonts the AI art director may pick from. Each one maps to a loader in fonts.ts.
export const FONT_CHOICES = [
  "Anton",
  "Bebas Neue",
  "Archivo Black",
  "Unbounded",
  "Syne",
  "Space Grotesk",
  "Playfair Display",
  "DM Serif Display",
] as const;

export const TEMPLATE_CHOICES = ["kinetic"] as const;

// How each word arrives on screen.
export const ANIMATIONS = [
  "pop", "rise", "bounce", "wave", "typewriter", "karaoke", "glitch", "zoom", "slide", "blur",
] as const;
// How a finished line leaves before the next one.
export const TRANSITIONS = ["fade-up", "blur-out", "zoom-out", "slide-left", "drop"] as const;
// Text treatment.
export const EFFECTS = ["shadow", "glow", "outline", "box", "gradient", "none"] as const;

export const wordSchema = z.object({
  text: z.string(),
  startMs: z.number().int(),
  endMs: z.number().int(),
});

export const lineSchema = z.object({
  words: z.array(wordSchema),
  // Index into `words` of the single punchiest word, rendered big in the accent color.
  emphasis: z.number().int().nullable(),
});

export const styleSchema = z.object({
  template: z.enum(TEMPLATE_CHOICES),
  font: z.enum(FONT_CHOICES),
  palette: z.object({
    background: z.string().describe("Hex, dominant background color"),
    backgroundAlt: z.string().describe("Hex, second gradient color"),
    text: z.string().describe("Hex, main lyric color; must contrast strongly with background"),
    accent: z.string().describe("Hex, color for emphasis words"),
  }),
  mood: z.string().describe("2-5 words, e.g. 'late-night heartbreak neon'"),
  energy: z.enum(["calm", "medium", "high"]),
  animation: z.enum(ANIMATIONS).describe("Word entrance animation"),
  transition: z.enum(TRANSITIONS).describe("How each line exits"),
  effect: z.enum(EFFECTS).describe("Text treatment"),
});

// What Claude returns.
export const directionSchema = z.object({
  title: z.string(),
  artist: z.string(),
  lines: z.array(lineSchema),
  clip: z.object({
    startMs: z.number().int(),
    endMs: z.number().int(),
    reason: z.string(),
  }),
  style: styleSchema,
});

export type Word = z.infer<typeof wordSchema>;
export type Line = z.infer<typeof lineSchema>;
export type Style = z.infer<typeof styleSchema>;
export type Direction = z.infer<typeof directionSchema>;

// User-controlled design options (layout, background media, custom font). All optional:
// missing values fall back to DEFAULT_DESIGN in design.ts.
// How a background clip enters (each clip sets its own; the Slideshow defaults apply otherwise).
export const BG_TRANSITIONS = ["fade", "cut", "zoom", "slide", "blur", "flash", "wipe", "spin"] as const;
export type BgTransition = (typeof BG_TRANSITIONS)[number];

// Per-clip color and texture. All optional; DEFAULT_LOOK in design.ts fills the gaps.
export type ClipLook = {
  brightness?: number; // 0.4 - 1.8
  contrast?: number; // 0.5 - 1.8
  saturation?: number; // 0 - 2 (0 = black & white)
  warmth?: number; // -1 (cool/blue) - 1 (warm/orange)
  fade?: number; // 0 - 1, lifts the blacks for a washed film look
  vignette?: number; // 0 - 1, darkens the edges
  grain?: number; // 0 - 1, film grain
  zoom?: number; // 0.5 - 2.5; <1 zooms out (a blurred copy fills the edges)
  panX?: number; // -50 - 50, % of the frame, moves the clip left/right
  panY?: number; // -50 - 50, % of the frame, moves the clip up/down
  fit?: boolean; // show the whole clip (no crop) over a blurred fill
  mirror?: boolean; // flip horizontally
  kenBurns?: boolean | null; // slow zoom; null/undefined = use the background setting
};

export type MediaItem = {
  src: string;
  kind: "image" | "video";
  id?: string; // lets the same file appear twice (duplicates)
  seconds?: number | null; // how long it stays in a slideshow; null = background default
  transition?: BgTransition | null; // how it enters; null = background default
  startAt?: number; // videos: skip this many seconds from the start
  speed?: number; // videos: 0.25 - 2
  look?: ClipLook;
};
export type Design = {
  layout?: {
    fontScale?: number; // 0.5 - 1.6, multiplies the auto-fit size
    vertical?: "top" | "center" | "bottom";
    align?: "left" | "center" | "right";
    paddingX?: number; // px from each side (right side adds TikTok button space)
    paddingTop?: number;
    paddingBottom?: number;
    lineHeight?: number; // 0.8 - 1.6
    letterSpacing?: number; // em, -0.1 - 0.3
    wordGap?: number; // em, 0.05 - 0.8
    uppercase?: "auto" | "on" | "off";
    showCredit?: boolean;
  };
  background?: {
    media: MediaItem[];
    slideSeconds?: number;
    transition?: BgTransition;
    kenBurns?: boolean;
    dim?: number; // 0 - 0.9
    blur?: number; // px
    tint?: boolean; // wash the media with the palette colors
  };
  customFont?: string | null; // file name in public/fonts/
};

// Global brand settings shared by every video (public/brand/brand.json).
// All optional: missing values fall back to DEFAULT_BRAND in design.ts.
export const LOGO_POSITIONS = [
  "top-left", "top-center", "top-right",
  "middle-left", "center", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
] as const;
export type LogoPosition = (typeof LOGO_POSITIONS)[number];
export type Brand = {
  logo?: {
    enabled?: boolean;
    file?: string; // path relative to public/
    position?: LogoPosition;
    size?: number; // logo width as % of the video width, 5 - 90
    opacity?: number; // 0 - 1
    offsetX?: number; // px nudge from the chosen position
    offsetY?: number;
    rotation?: number; // degrees
    color?: "original" | "text" | "accent"; // recolor to the song's palette
    shadow?: boolean;
    show?: "always" | "start" | "end"; // whole video, first 3s, or last 3s
    // Audio-reactive wave drawn beside the logo; inherits all of the settings above.
    wave?: boolean;
    waveSide?: "right" | "left" | "above" | "below";
    waveStyle?: "bars" | "equalizer"; // bars grow from the middle, equalizer from the bottom
    waveBars?: number; // 6 - 40
  };
};

// What the Remotion composition consumes (public/songs/<slug>/song.json).
export type SongData = Direction & {
  slug: string;
  audio: string; // path relative to public/
  durationMs: number;
  design?: Design;
};
