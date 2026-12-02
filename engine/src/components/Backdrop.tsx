import { Video } from "@remotion/media";
import { AbsoluteFill, Easing, Html5Video, Img, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { lookFilter, resolveLook, type ResolvedDesign } from "../design";
import type { BgTransition, MediaItem, Style } from "../schema";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Moody animated gradient: two slow-drifting color fields, film grain and a vignette.
const GradientBackdrop: React.FC<{ style: Style; lite: boolean }> = ({ style, lite }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const { background, backgroundAlt, accent } = style.palette;
  const speed = style.energy === "high" ? 1.6 : style.energy === "medium" ? 1 : 0.6;

  return (
    <AbsoluteFill style={{ backgroundColor: background, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          width: width * 1.4,
          height: width * 1.4,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${backgroundAlt} 0%, transparent 65%)`,
          left: -width * 0.45 + Math.sin(t * 0.25 * speed) * 160,
          top: -height * 0.12 + Math.cos(t * 0.2 * speed) * 220,
          opacity: 0.95,
        }}
      />
      <div
        style={{
          position: "absolute",
          width: width * 1.2,
          height: width * 1.2,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent} 0%, transparent 62%)`,
          right: -width * 0.55 + Math.cos(t * 0.3 * speed) * 140,
          bottom: -height * 0.1 + Math.sin(t * 0.22 * speed) * 200,
          opacity: 0.28,
        }}
      />
      {!lite && <Grain />}
    </AbsoluteFill>
  );
};

// Film grain, re-seeded every 2 frames so it shimmers like real film. Skipped in lite preview.
const Grain: React.FC<{ opacity?: number; id?: string }> = ({ opacity = 0.13, id = "grain" }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (opacity <= 0) return null;
  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0, opacity, mixBlendMode: "overlay" }}>
      <filter id={id}>
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={Math.floor(frame / 2) % 50} />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter={`url(#${id})`} />
    </svg>
  );
};

const vignette = (amount: number) => `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${amount}) 100%)`;

// How a clip enters, given progress e (0 → 1). Flash is drawn as an overlay in Slide.
const enterStyle = (t: BgTransition, e: number, dir: number, lite: boolean): React.CSSProperties => {
  switch (t) {
    case "cut":
    case "flash":
      return {};
    case "zoom":
      return { opacity: e, scale: interpolate(e, [0, 1], [1.25, 1]) };
    case "slide":
      return { translate: `${(1 - e) * 100 * dir}% 0%` };
    case "blur":
      return { opacity: e, filter: lite || e >= 1 ? undefined : `blur(${(1 - e) * 30}px)` };
    case "wipe":
      return { clipPath: dir > 0 ? `inset(0 0 0 ${(1 - e) * 100}%)` : `inset(0 ${(1 - e) * 100}% 0 0)` };
    case "spin":
      return { opacity: e, rotate: `${(1 - e) * -12 * dir}deg`, scale: interpolate(e, [0, 1], [1.4, 1]) };
    case "fade":
      return { opacity: e };
  }
};

// One slide of the slideshow. Lives in its own <Sequence>, so frame 0 is when it enters.
const Slide: React.FC<{
  item: MediaItem;
  index: number;
  enterFrames: number;
  totalFrames: number;
  transition: BgTransition;
  kenBurns: boolean;
  lite: boolean;
}> = ({ item, index, enterFrames, totalFrames, transition, kenBurns, lite }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = resolveLook(item);
  const enter =
    transition === "cut" || enterFrames === 0
      ? 1
      : interpolate(frame, [0, enterFrames], [0, 1], { ...clamp, easing: Easing.bezier(0.33, 1, 0.68, 1) });

  // Ken Burns: slow push-in with a pan that alternates direction each slide.
  const life = interpolate(frame, [0, totalFrames], [0, 1], clamp);
  const dir = index % 2 === 0 ? 1 : -1;
  const scale = (kenBurns ? 1.06 + 0.12 * life : 1) * look.zoom;

  // Ken Burns drift (pan alternates direction each slide) plus the clip's own pan.
  const drift = kenBurns ? life - 0.5 : 0;
  const translate = `${dir * drift * 3 + look.panX}% ${-drift * 2 + look.panY}%`;
  const objectFit = look.fit ? "contain" : "cover";
  const mediaStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit,
    scale: `${look.mirror ? -scale : scale} ${scale}`,
    translate,
    filter: lookFilter(look),
  };
  // Zoomed out, fitted or panned clips leave gaps: fill them with a blurred, cropped copy.
  const needsFill = look.fit || look.zoom < 1 || look.panX !== 0 || look.panY !== 0;
  const fillStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    scale: `${look.mirror ? -1.15 : 1.15} 1.15`,
    filter: `${lookFilter(look) ?? ""} blur(${lite ? 24 : 48}px) brightness(0.7)`,
  };
  const trimBefore = item.startAt ? Math.round(item.startAt * fps) : undefined;
  const speed = item.speed ?? 1;

  const media = (s: React.CSSProperties, fit: "cover" | "contain") =>
    item.kind === "video" ? (
      lite ? (
        <Html5Video src={staticFile(item.src)} muted loop trimBefore={trimBefore} playbackRate={speed} style={s} />
      ) : (
        <Video src={staticFile(item.src)} muted loop trimBefore={trimBefore} playbackRate={speed} objectFit={fit} style={s} />
      )
    ) : (
      <Img src={staticFile(item.src)} style={s} />
    );

  return (
    <AbsoluteFill style={{ overflow: "hidden", ...enterStyle(transition, enter, dir, lite) }}>
      {needsFill && <AbsoluteFill>{media(fillStyle, "cover")}</AbsoluteFill>}
      <AbsoluteFill>{media(mediaStyle, objectFit)}</AbsoluteFill>
      {look.warmth !== 0 && (
        <AbsoluteFill
          style={{ backgroundColor: look.warmth > 0 ? "#ff9a3c" : "#3c8cff", mixBlendMode: "soft-light", opacity: Math.abs(look.warmth) * 0.7 }}
        />
      )}
      {look.fade > 0 && <AbsoluteFill style={{ backgroundColor: "#5a5560", mixBlendMode: "lighten", opacity: look.fade }} />}
      {look.vignette > 0 && <AbsoluteFill style={{ background: vignette(look.vignette) }} />}
      {!lite && <Grain opacity={look.grain} id={`grain-${index}`} />}
      {transition === "flash" && enter < 1 && <AbsoluteFill style={{ backgroundColor: "white", opacity: 1 - enter }} />}
    </AbsoluteFill>
  );
};

type Slot = { item: MediaItem; from: number; frames: number; enter: number; transition: BgTransition };

// Lay the clips end to end (looping the list) until the video is filled.
const buildTimeline = (design: ResolvedDesign, fps: number, durationInFrames: number): Slot[] => {
  const { media, slideSeconds, transition: defaultTransition } = design.background;
  if (media.length === 1) {
    return [{ item: media[0], from: 0, frames: durationInFrames, enter: 0, transition: "cut" }];
  }
  const slots: Slot[] = [];
  for (let t = 0, k = 0; t < durationInFrames; k++) {
    const item = media[k % media.length];
    const frames = Math.max(15, Math.round((item.seconds ?? slideSeconds) * fps));
    const transition = item.transition ?? defaultTransition;
    const enter = k === 0 || transition === "cut" ? 0 : Math.min(Math.round(0.6 * fps), Math.floor(frames / 3));
    slots.push({ item, from: t, frames, enter, transition });
    t += frames;
  }
  return slots;
};

const MediaBackdrop: React.FC<{ style: Style; design: ResolvedDesign; lite: boolean }> = ({ style, design, lite }) => {
  const { fps, durationInFrames } = useVideoConfig();
  const { dim, blur, tint, kenBurns } = design.background;
  const slots = buildTimeline(design, fps, durationInFrames);

  return (
    <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
      <AbsoluteFill style={{ filter: blur > 0 ? `blur(${blur}px)` : undefined, scale: blur > 0 ? 1.06 : 1 }}>
        {slots.map((slot, k) => {
          // Stay on screen while the next clip transitions in over this one.
          const overlap = slots[k + 1]?.enter ?? 0;
          return (
            <Sequence key={k} from={slot.from} durationInFrames={slot.frames + overlap} layout="absolute-fill">
              <Slide
                item={slot.item}
                index={k}
                enterFrames={slot.enter}
                totalFrames={slot.frames + overlap}
                transition={slot.transition}
                kenBurns={slot.item.look?.kenBurns ?? kenBurns}
                lite={lite}
              />
            </Sequence>
          );
        })}
      </AbsoluteFill>
      {tint && (
        <AbsoluteFill
          style={{
            background: `linear-gradient(160deg, ${style.palette.backgroundAlt}, ${style.palette.background})`,
            mixBlendMode: "soft-light",
            opacity: 0.85,
          }}
        />
      )}
      <AbsoluteFill style={{ backgroundColor: `rgba(0,0,0,${dim})` }} />
    </AbsoluteFill>
  );
};

export const Backdrop: React.FC<{ style: Style; design: ResolvedDesign; lite?: boolean }> = ({
  style,
  design,
  lite = false,
}) =>
  design.background.media.length > 0 ? (
    <MediaBackdrop style={style} design={design} lite={lite} />
  ) : (
    <AbsoluteFill>
      <GradientBackdrop style={style} lite={lite} />
      <AbsoluteFill style={{ background: vignette(0.55) }} />
    </AbsoluteFill>
  );
