import { useAudioData, visualizeAudio } from "@remotion/media-utils";
import { Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { ResolvedLogo } from "../design";
import type { Style } from "../schema";

// Distance from the frame edges at each anchor. Top clears TikTok's tab bar,
// bottom clears the caption block.
const MARGIN = { x: 70, top: 170, bottom: 420 };
const WINDOW_S = 3; // how long the logo stays for "start" / "end"
const SAMPLES = 128; // FFT bins (power of two); bars pick from the musical low/mid range

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Audio-reactive bars driven by the song itself (same audio the video plays).
const Wave: React.FC<{
  audio: string;
  startFrame: number;
  color: string;
  bars: number;
  mode: ResolvedLogo["waveStyle"];
  vertical: boolean; // beside the logo (matches its height) vs above/below (matches its width)
  logoWidth: number;
}> = ({ audio, startFrame, color, bars, mode, vertical, logoWidth }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const songFrame = frame + startFrame;
  const audioData = useAudioData(staticFile(audio));

  let levels = new Array<number>(bars).fill(0);
  if (audioData) {
    const fft = visualizeAudio({ audioData, frame: songFrame, fps, numberOfSamples: SAMPLES, smoothing: true });
    // Each bar reads one bin, spread from bass to highs on a curve; dB makes quiet bands visible.
    const level = (i: number, n: number) => {
      const bin = 1 + Math.floor(Math.pow(i / n, 1.4) * 60);
      const db = 20 * Math.log10(Math.max(fft[bin], 1e-6));
      return interpolate(db, [-80, -25], [0, 1], clamp) ** 1.5;
    };
    if (mode === "bars") {
      // Symmetric wave: the full bass-to-highs range on each half, bass in the middle.
      const half = Array.from({ length: Math.ceil(bars / 2) }, (_, i) => level(i, Math.ceil(bars / 2)));
      levels = [...half.slice().reverse(), ...half.slice(bars % 2)];
    } else {
      levels = levels.map((_, i) => level(i, bars));
    }
  }

  const boxWidth = vertical ? logoWidth * Math.min(0.6, bars * 0.025) : logoWidth;
  return (
    // Outer box takes the space in the layout (stretching to the logo's height when beside it);
    // the absolutely positioned inner row then always has a real height for the bar percentages.
    <div style={{ position: "relative", flexShrink: 0, width: boxWidth, ...(vertical ? { alignSelf: "stretch" } : { height: logoWidth * 0.14 }) }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: mode === "bars" ? "center" : "flex-end",
          gap: (boxWidth / bars) * 0.4,
        }}
      >
        {levels.map((v, i) => (
          <div key={i} style={{ flex: 1, height: `${Math.max(8, v * 100)}%`, background: color, borderRadius: 999, minWidth: 0 }} />
        ))}
      </div>
    </div>
  );
};

export const Logo: React.FC<{ logo: ResolvedLogo; style: Style; audio: string; startFrame: number }> = ({
  logo,
  style,
  audio,
  startFrame,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, durationInFrames } = useVideoConfig();
  if (!logo.enabled) return null;

  // Fade in/out at the edges of whichever window the logo is shown in.
  const fade = 0.4 * fps;
  const win = Math.min(WINDOW_S * fps, durationInFrames);
  const [from, to] =
    logo.show === "start" ? [0, win] : logo.show === "end" ? [durationInFrames - win, durationInFrames] : [0, durationInFrames];
  const visible = interpolate(frame, [from, from + fade, to - fade, to], [0, 1, 1, logo.show === "start" ? 0 : 1], clamp);
  if (visible <= 0) return null;

  // Anchor with left/right/top/bottom + translate so the group's own size never matters.
  const [row, col] = logo.position === "center" ? ["middle", "center"] : logo.position.split("-");
  const shiftX = col === "center" ? "-50%" : "0%";
  const shiftY = row === "middle" ? "-50%" : "0%";
  const anchor: React.CSSProperties = {
    ...(col === "left" ? { left: MARGIN.x } : col === "right" ? { right: MARGIN.x } : { left: "50%" }),
    ...(row === "top" ? { top: MARGIN.top } : row === "bottom" ? { bottom: MARGIN.bottom } : { top: "50%" }),
  };

  const src = staticFile(logo.file);
  const tint = logo.color === "original" ? null : logo.color === "accent" ? style.palette.accent : style.palette.text;
  const logoWidth = (width * logo.size) / 100;
  const beside = logo.waveSide === "left" || logo.waveSide === "right";

  const mark = (
    <div style={{ position: "relative", width: logoWidth, flexShrink: 0 }}>
      {/* The Img sets the size (and makes Remotion wait for the file before capturing). */}
      <Img src={src} style={{ display: "block", width: "100%", height: "auto", visibility: tint ? "hidden" : "visible" }} />
      {tint && (
        // Recolor: the logo's alpha masks a solid fill, so a one-color logo can follow the song palette.
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: tint,
            WebkitMaskImage: `url("${src}")`,
            maskImage: `url("${src}")`,
            WebkitMaskSize: "100% 100%",
            maskSize: "100% 100%",
          }}
        />
      )}
    </div>
  );

  const wave = logo.wave && (
    <Wave
      audio={audio}
      startFrame={startFrame}
      color={tint ?? "#ffffff"}
      bars={Math.round(logo.waveBars)}
      mode={logo.waveStyle}
      vertical={beside}
      logoWidth={logoWidth}
    />
  );

  return (
    <div
      style={{
        position: "absolute",
        ...anchor,
        display: "flex",
        flexDirection: beside ? "row" : "column",
        alignItems: "stretch",
        gap: logoWidth * 0.06,
        width: beside ? undefined : logoWidth,
        opacity: logo.opacity * visible,
        transform: `translate(calc(${shiftX} + ${logo.offsetX}px), calc(${shiftY} + ${logo.offsetY}px)) rotate(${logo.rotation}deg)`,
        filter: logo.shadow ? "drop-shadow(0 4px 14px rgba(0,0,0,0.55))" : undefined,
      }}
    >
      {(logo.waveSide === "left" || logo.waveSide === "above") && wave}
      {mark}
      {(logo.waveSide === "right" || logo.waveSide === "below") && wave}
    </div>
  );
};
