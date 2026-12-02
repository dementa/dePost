import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  type CalculateMetadataFunction,
  Html5Audio,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Backdrop } from "./components/Backdrop";
import { Logo } from "./components/Logo";
import { resolveDesign, resolveLogo, type ResolvedDesign } from "./design";
import { resolveFont } from "./fonts";
import type { Brand, SongData } from "./schema";
import { Kinetic } from "./templates/Kinetic";

export type LyricVideoProps = {
  slug: string;
  fullSong: boolean;
  song?: SongData; // filled in by calculateMetadata from public/songs/<slug>/song.json
  brand?: Brand; // filled in by calculateMetadata from public/brand/brand.json (shared by all songs)
  // Lightweight mode for the in-browser preview on phones: no grain/blur filters and
  // native <audio>. Renders always use the full-quality path.
  preview?: boolean;
};

export const FPS = 30;

const range = (song: SongData, fullSong: boolean) =>
  fullSong ? { startMs: 0, endMs: song.durationMs } : song.clip;

export const calculateLyricMetadata: CalculateMetadataFunction<LyricVideoProps> = async ({
  props,
  abortSignal,
}) => {
  const res = await fetch(staticFile(`songs/${props.slug}/song.json`), { signal: abortSignal });
  if (!res.ok) throw new Error(`No song.json for "${props.slug}". Run: npm run make -- ${props.slug}`);
  const song: SongData = await res.json();
  // Brand settings are optional; a missing or broken file just means the defaults.
  const brand: Brand =
    props.brand ??
    (await fetch(staticFile("brand/brand.json"), { signal: abortSignal })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})));
  const { startMs, endMs } = range(song, props.fullSong);
  return {
    durationInFrames: Math.max(1, Math.ceil(((endMs - startMs) / 1000) * FPS)),
    props: { ...props, song, brand },
    defaultOutName: props.slug,
  };
};

const Credit: React.FC<{ song: SongData; design: ResolvedDesign }> = ({ song, design }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const font = resolveFont(song.style, design);
  return (
    <div
      style={{
        position: "absolute",
        top: 170,
        left: 90,
        right: 150,
        textAlign: "center",
        color: song.style.palette.text,
        fontFamily: font.fontFamily,
        fontSize: 40,
        letterSpacing: "0.18em",
        textTransform: "uppercase",
        opacity: interpolate(frame, [0.2 * fps, 1 * fps], [0, 0.72], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        }),
      }}
    >
      {song.title}
      <span style={{ opacity: 0.6 }}> · {song.artist}</span>
    </div>
  );
};

export const LyricVideo: React.FC<LyricVideoProps> = ({ song, brand, fullSong, preview = false }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  if (!song) return null;
  const { startMs, endMs } = range(song, fullSong);
  const design = resolveDesign(song);

  return (
    <AbsoluteFill
      style={{
        opacity: interpolate(
          frame,
          [0, 0.3 * fps, durationInFrames - 0.5 * fps, durationInFrames],
          [0, 1, 1, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        ),
        backgroundColor: "black",
      }}
    >
      <Backdrop style={song.style} design={design} lite={preview} />
      {design.layout.showCredit && <Credit song={song} design={design} />}
      <Kinetic song={song} design={design} offsetMs={startMs} endMs={endMs} lite={preview} />
      <Logo logo={resolveLogo(brand)} style={song.style} audio={song.audio} startFrame={Math.round((startMs / 1000) * fps)} />
      {preview ? (
        <Html5Audio src={staticFile(song.audio)} trimBefore={Math.round((startMs / 1000) * fps)} />
      ) : (
        <Audio src={staticFile(song.audio)} trimBefore={Math.round((startMs / 1000) * fps)} />
      )}
    </AbsoluteFill>
  );
};
