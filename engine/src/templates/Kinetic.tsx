import {
  AbsoluteFill,
  Easing,
  Sequence,
  interpolate,
  random,
  spring,
  useCurrentFrame,
  useVideoConfig,
  type SpringConfig,
} from "remotion";
import type { ResolvedDesign } from "../design";
import { resolveFont } from "../fonts";
import type { Line, SongData, Style, Word } from "../schema";

const TIKTOK_RIGHT_RAIL = 60; // extra right padding so lyrics clear TikTok's action buttons
const MAX_ROWS = 3;
const MAX_FONT = 170;
const LEAD_MS = 70; // words land a hair before they're sung, which reads as "on time"
const HOLD_MS = 1400; // how long a finished line may linger before the next one
const EXIT_MS = 280;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Spring physics (the same model Framer Motion uses), driven by the frame number so
// previews and renders are identical. Energy sets how snappy and bouncy they are.
const SPRINGS: Record<Style["energy"], Partial<SpringConfig>> = {
  high: { damping: 11, stiffness: 190, mass: 0.6 },
  medium: { damping: 14, stiffness: 140, mass: 0.7 },
  calm: { damping: 22, stiffness: 90, mass: 0.9 },
};
const SMOOTH: Partial<SpringConfig> = { damping: 200, stiffness: 120 };
const BOUNCY: Partial<SpringConfig> = { damping: 7, stiffness: 200, mass: 0.6 };

const fitFontSize = (line: Line, widthFactor: number, safeWidth: number) => {
  const words = line.words.map((w) => w.text);
  const longest = Math.max(...words.map((w) => w.length), 1);
  const totalChars = words.join(" ").length;
  const byWord = safeWidth / (longest * widthFactor);
  const byRows = (safeWidth * MAX_ROWS) / (totalChars * widthFactor * 1.08);
  return Math.min(MAX_FONT, byWord, byRows);
};

type WordMotion = {
  style: React.CSSProperties;
  text?: string; // typewriter shows a partial word
};

// Each preset maps "frames since this word appeared" to a style.
const animateWord = ({
  preset,
  f,
  fps,
  energy,
  index,
  word,
  nowMs,
  lite,
  t,
}: {
  preset: ResolvedDesign["animation"];
  f: number;
  fps: number;
  energy: Style["energy"];
  index: number;
  word: Word;
  nowMs: number;
  lite: boolean;
  t: number; // seconds, for continuous motion
}): WordMotion => {
  const s = f < 0 ? 0 : spring({ frame: f, fps, config: SPRINGS[energy] });
  const smooth = f < 0 ? 0 : spring({ frame: f, fps, config: SMOOTH, durationInFrames: Math.round(0.45 * fps) });
  const hidden = { style: { opacity: 0 } };

  switch (preset) {
    case "pop":
      if (f < 0) return hidden;
      return {
        style: {
          opacity: Math.min(1, s * 2),
          scale: interpolate(s, [0, 1], [0.55, 1]),
          translate: `0px ${(1 - smooth) * 0.2}em`,
        },
      };
    case "rise":
      if (f < 0) return hidden;
      return { style: { opacity: smooth, translate: `0px ${(1 - smooth) * 0.6}em` } };
    case "bounce": {
      if (f < 0) return hidden;
      const b = spring({ frame: f, fps, config: BOUNCY });
      return { style: { opacity: Math.min(1, f / 3), translate: `0px ${(1 - b) * -0.9}em` } };
    }
    case "wave": {
      if (f < 0) return hidden;
      const bob = Math.sin(t * 4.2 + index * 0.75) * 0.06 * smooth;
      return { style: { opacity: smooth, translate: `0px ${(1 - smooth) * 0.5 + bob}em` } };
    }
    case "typewriter": {
      if (f < 0) return hidden;
      const durFrames = Math.max(2, ((word.endMs - word.startMs) / 1000) * fps * 0.8);
      const chars = Math.ceil(interpolate(f, [0, durFrames], [1, word.text.length], clamp));
      return { style: { opacity: 1 }, text: word.text.slice(0, chars) };
    }
    case "karaoke": {
      // All words of the line are visible; they light up as they're sung.
      const sung = nowMs >= word.startMs;
      const lit = f < 0 ? 0 : interpolate(f, [0, 4], [0, 1], clamp);
      const active = nowMs >= word.startMs && nowMs < word.endMs;
      return { style: { opacity: sung ? 0.35 + 0.65 * lit : 0.35, scale: active ? 1.06 : 1 } };
    }
    case "glitch": {
      if (f < 0) return hidden;
      const settle = interpolate(f, [0, 9], [1, 0], clamp);
      const jx = (random(`gx${index}-${f}`) - 0.5) * 0.16 * settle;
      const jy = (random(`gy${index}-${f}`) - 0.5) * 0.08 * settle;
      const flicker = settle > 0 && random(`gf${index}-${f}`) < 0.3 * settle ? 0.25 : 1;
      const split = 6 * settle;
      return {
        style: {
          opacity: flicker,
          translate: `${jx}em ${jy}em`,
          textShadow: settle > 0 ? `${split}px 0 rgba(255,0,80,0.85), ${-split}px 0 rgba(0,240,255,0.85)` : undefined,
        },
      };
    }
    case "zoom":
      if (f < 0) return hidden;
      return { style: { opacity: smooth, scale: interpolate(smooth, [0, 1], [2.4, 1]) } };
    case "slide":
      if (f < 0) return hidden;
      return { style: { opacity: smooth, translate: `${(1 - smooth) * 0.8}em 0px` } };
    case "blur":
      if (f < 0) return hidden;
      return {
        style: {
          opacity: smooth,
          scale: interpolate(smooth, [0, 1], [1.06, 1]),
          filter: lite ? undefined : `blur(${(1 - smooth) * 14}px)`,
        },
      };
  }
};

// Text treatment, applied to every word.
const effectStyle = (
  effect: ResolvedDesign["effect"],
  color: string,
  palette: Style["palette"],
  size: number,
  isEmphasis: boolean,
): React.CSSProperties => {
  switch (effect) {
    case "shadow":
      return { color, textShadow: "0 6px 30px rgba(0,0,0,0.45)" };
    case "glow":
      return { color, textShadow: `0 0 ${size * 0.18}px ${color}cc, 0 0 ${size * 0.5}px ${color}66` };
    case "outline":
      return isEmphasis
        ? { color, textShadow: `0 0 ${size * 0.3}px ${color}88` }
        : { color: "transparent", WebkitTextStroke: `${Math.max(2, size * 0.028)}px ${color}` };
    case "box":
      return {
        color: palette.background,
        backgroundColor: isEmphasis ? palette.accent : palette.text,
        padding: "0.02em 0.16em 0.06em",
        borderRadius: "0.12em",
        boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
      };
    case "gradient":
      return {
        color: "transparent",
        backgroundImage: `linear-gradient(180deg, ${isEmphasis ? palette.accent : palette.text} 35%, ${palette.accent} 130%)`,
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        filter: "drop-shadow(0 6px 24px rgba(0,0,0,0.35))",
      };
    case "none":
      return { color };
  }
};

// How the whole line leaves (e: 0 → 1).
const exitStyle = (transition: ResolvedDesign["transition"], e: number, lite: boolean): React.CSSProperties => {
  switch (transition) {
    case "fade-up":
      return { opacity: 1 - e, translate: `0px ${-60 * e}px` };
    case "blur-out":
      return { opacity: 1 - e, scale: 1 + 0.06 * e, filter: lite || e === 0 ? undefined : `blur(${14 * e}px)` };
    case "zoom-out":
      return { opacity: 1 - e, scale: 1 + 0.4 * e };
    case "slide-left":
      return { opacity: 1 - e, translate: `${-45 * e}% 0px` };
    case "drop":
      return { opacity: 1 - e, translate: `0px ${160 * e}px`, rotate: `${5 * e}deg` };
  }
};

const LyricLine: React.FC<{
  line: Line;
  lineStartMs: number; // absolute song time this Sequence starts at
  exitAtMs: number; // absolute song time the line starts leaving
  style: Style;
  design: ResolvedDesign;
  lite: boolean;
}> = ({ line, lineStartMs, exitAtMs, style, design, lite }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const font = resolveFont(style, design);
  const { layout } = design;
  const nowMs = lineStartMs + (frame / fps) * 1000;
  const t = nowMs / 1000;
  const safeWidth = width - layout.paddingX * 2 - TIKTOK_RIGHT_RAIL;
  const base = fitFontSize(line, font.widthFactor, safeWidth) * layout.fontScale;
  const isBox = design.effect === "box";

  const exit = interpolate(nowMs, [exitAtMs, exitAtMs + EXIT_MS], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  // karaoke shows the full line up front, so give it a quick line-level fade in
  const lineIn = design.animation === "karaoke" ? interpolate(frame, [0, 5], [0, 1], clamp) : 1;
  const justify = { top: "flex-start", center: "center", bottom: "flex-end" }[layout.vertical];
  const alignItems = { left: "flex-start", center: "center", right: "flex-end" }[layout.align];

  return (
    <AbsoluteFill
      style={{
        paddingLeft: layout.paddingX,
        paddingRight: layout.paddingX + TIKTOK_RIGHT_RAIL,
        paddingTop: layout.paddingTop,
        paddingBottom: layout.paddingBottom,
        justifyContent: justify,
        alignItems,
        opacity: lineIn,
        ...exitStyle(design.transition, exit, lite),
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: alignItems,
          alignItems: "baseline",
          columnGap: base * layout.wordGap,
          rowGap: base * (isBox ? 0.14 : 0.02),
          fontFamily: font.fontFamily,
          fontWeight: font.fontWeight,
          fontStyle: font.fontStyle,
          letterSpacing: font.letterSpacing,
          textTransform: font.uppercase ? "uppercase" : "none",
          lineHeight: layout.lineHeight,
          textAlign: layout.align,
          maxWidth: "100%",
        }}
      >
        {line.words.map((word, i) => {
          const isEmphasis = line.emphasis === i;
          const appearMs = word.startMs - LEAD_MS;
          const f = ((nowMs - appearMs) / 1000) * fps;
          const motion = animateWord({
            preset: design.animation,
            f,
            fps,
            energy: style.energy,
            index: i,
            word,
            nowMs,
            lite,
            t,
          });
          const size = isEmphasis
            ? Math.min(base * 1.35, safeWidth / (word.text.length * font.widthFactor))
            : base;
          const color = isEmphasis ? style.palette.accent : style.palette.text;
          // Emphasis words get an extra punch on top of the preset.
          const punch = isEmphasis && f >= 0 ? spring({ frame: f, fps, config: BOUNCY }) : 1;
          const fx = effectStyle(design.effect, color, style.palette, size, isEmphasis);

          return (
            <span
              key={i}
              style={{
                display: "inline-block",
                fontSize: size,
                ...fx,
                ...motion.style,
                // preset text-shadow (glitch) wins over the effect's shadow while it plays
                textShadow: motion.style.textShadow ?? fx.textShadow,
                scale: `${Number(motion.style.scale ?? 1) * interpolate(punch, [0, 1], [1.35, 1])}`,
                rotate: isEmphasis ? "-2deg" : undefined,
              }}
            >
              {motion.text ?? word.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const Kinetic: React.FC<{
  song: SongData;
  design: ResolvedDesign;
  offsetMs: number;
  endMs: number;
  lite?: boolean;
}> = ({ song, design, offsetMs, endMs, lite = false }) => {
  const { fps } = useVideoConfig();
  const toFrame = (ms: number) => Math.round(((ms - offsetMs) / 1000) * fps);

  return (
    <>
      {song.lines.map((line, i) => {
        const first = line.words[0].startMs - LEAD_MS;
        const last = line.words[line.words.length - 1].endMs;
        const next = song.lines[i + 1]?.words[0].startMs ?? Infinity;
        const exitAt = Math.min(next - LEAD_MS - EXIT_MS * 0.6, last + HOLD_MS);
        const goneAt = exitAt + EXIT_MS;
        if (goneAt < offsetMs || first > endMs) return null;

        const from = toFrame(first);
        const duration = toFrame(goneAt) - from;
        if (duration <= 0) return null;

        return (
          <Sequence key={i} from={from} durationInFrames={duration} name={line.words.map((w) => w.text).join(" ")}>
            <LyricLine line={line} lineStartMs={first} exitAtMs={exitAt} style={song.style} design={design} lite={lite} />
          </Sequence>
        );
      })}
    </>
  );
};
