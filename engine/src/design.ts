import type { Brand, ClipLook, Design, MediaItem, SongData, Style } from "./schema";

export type ResolvedDesign = {
  layout: Required<NonNullable<Design["layout"]>>;
  background: Required<Omit<NonNullable<Design["background"]>, "media">> & { media: MediaItem[] };
  customFont: string | null;
  animation: NonNullable<Style["animation"]>;
  transition: NonNullable<Style["transition"]>;
  effect: NonNullable<Style["effect"]>;
};

// TikTok safe area for 1080x1920: clear of the top tabs, the right-hand
// action buttons (extra 60px on the right) and the caption block at the bottom.
export const DEFAULT_DESIGN: ResolvedDesign = {
  layout: {
    fontScale: 1,
    vertical: "center",
    align: "center",
    paddingX: 90,
    paddingTop: 300,
    paddingBottom: 520,
    lineHeight: 0.98,
    letterSpacing: 0,
    wordGap: 0.26,
    uppercase: "auto",
    showCredit: true,
  },
  background: {
    media: [],
    slideSeconds: 3,
    transition: "fade",
    kenBurns: true,
    dim: 0.45,
    blur: 0,
    tint: true,
  },
  customFont: null,
  animation: "pop",
  transition: "fade-up",
  effect: "shadow",
};

// Older song.json files predate these options, so every field is optional on disk.
export const resolveDesign = (song: SongData): ResolvedDesign => ({
  layout: { ...DEFAULT_DESIGN.layout, ...song.design?.layout },
  background: { ...DEFAULT_DESIGN.background, ...song.design?.background },
  customFont: song.design?.customFont ?? null,
  animation: song.style.animation ?? DEFAULT_DESIGN.animation,
  transition: song.style.transition ?? DEFAULT_DESIGN.transition,
  effect: song.style.effect ?? DEFAULT_DESIGN.effect,
});

export type ResolvedLook = Required<Omit<ClipLook, "kenBurns">>;

// Matches the look backgrounds had before per-clip editing (edge vignette + light grain).
export const DEFAULT_LOOK: ResolvedLook = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  warmth: 0,
  fade: 0,
  vignette: 0.55,
  grain: 0.13,
  zoom: 1,
  panX: 0,
  panY: 0,
  fit: false,
  mirror: false,
};

export const resolveLook = (item: MediaItem): ResolvedLook => ({ ...DEFAULT_LOOK, ...stripUndefined(item.look ?? {}) });

const stripUndefined = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;

// CSS filter for the color part of a look (also used for panel thumbnails).
export const lookFilter = (l: ResolvedLook) =>
  l.brightness === 1 && l.contrast === 1 && l.saturation === 1
    ? undefined
    : `brightness(${l.brightness}) contrast(${l.contrast}) saturate(${l.saturation})`;

export const clipKey = (item: MediaItem) => item.id ?? item.src;

export type ResolvedLogo = Required<NonNullable<Brand["logo"]>>;

export const DEFAULT_LOGO_FILE = "brand/logo.png";

// Sits just under the lyrics' safe area and above TikTok's caption block.
export const DEFAULT_LOGO: ResolvedLogo = {
  enabled: true,
  file: DEFAULT_LOGO_FILE,
  position: "bottom-center",
  size: 32,
  opacity: 0.85,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  color: "original",
  shadow: true,
  show: "always",
  wave: true,
  waveSide: "right",
  waveStyle: "bars",
  waveBars: 14,
};

export const resolveLogo = (brand: Brand | undefined): ResolvedLogo => ({ ...DEFAULT_LOGO, ...brand?.logo });
