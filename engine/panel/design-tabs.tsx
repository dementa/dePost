import { AnimatePresence, Reorder, motion, useDragControls, type TargetAndTransition } from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_LOGO,
  DEFAULT_LOGO_FILE,
  clipKey,
  lookFilter,
  resolveDesign,
  resolveLogo,
  resolveLook,
  type ResolvedDesign,
  type ResolvedLogo,
  type ResolvedLook,
} from "../src/design";
import { FONTS } from "../src/fonts";
import {
  ANIMATIONS,
  BG_TRANSITIONS,
  EFFECTS,
  FONT_CHOICES,
  LOGO_POSITIONS,
  TRANSITIONS,
  type BgTransition,
  type Brand,
  type MediaItem,
  type SongData,
  type Style,
} from "../src/schema";
import { api } from "./api";

type Edit = (fn: (s: SongData) => SongData) => void;
type Layout = ResolvedDesign["layout"];
type Background = ResolvedDesign["background"];

const springy = { type: "spring", stiffness: 420, damping: 30 } as const;

// ───────────────────────── shared controls ─────────────────────────

export const Tap: React.FC<React.ComponentProps<typeof motion.button>> = (props) => (
  <motion.button whileTap={{ scale: 0.96 }} transition={springy} {...props} />
);

const Section: React.FC<{ title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  hint,
  action,
  children,
}) => (
  <section className="section">
    <div className="section-head">
      <h3>{title}</h3>
      {action}
    </div>
    {hint && <p className="hint">{hint}</p>}
    {children}
  </section>
);

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, format = (v) => String(v), onChange }) => (
  <label className="slider">
    <span className="slider-top">
      <span>{label}</span>
      <output>{format(value)}</output>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
    />
  </label>
);

function Segmented<T extends string>({
  options,
  value,
  onChange,
  labels,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o} className={value === o ? "on" : ""} onClick={() => onChange(o)}>
          {value === o && <motion.span layoutId={`seg-${options.join("-")}`} className="seg-pill" transition={springy} />}
          <span className="seg-label">{labels?.[o] ?? o[0].toUpperCase() + o.slice(1)}</span>
        </button>
      ))}
    </div>
  );
}

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({ label, checked, onChange }) => (
  <button className={`toggle ${checked ? "on" : ""}`} onClick={() => onChange(!checked)} role="switch" aria-checked={checked}>
    <span>{label}</span>
    <span className="toggle-track">
      <motion.span className="toggle-thumb" layout transition={springy} />
    </span>
  </button>
);

const patchDesign = (s: SongData, patch: (d: ResolvedDesign) => Partial<NonNullable<SongData["design"]>>): SongData => {
  const d = resolveDesign(s);
  return { ...s, design: { ...s.design, ...patch(d) } };
};

// ───────────────────────── Motion tab ─────────────────────────

const ANIMATION_INFO: Record<(typeof ANIMATIONS)[number], { label: string; demo: TargetAndTransition }> = {
  pop: { label: "Pop", demo: { scale: [0.4, 1.15, 1], opacity: [0, 1, 1] } },
  rise: { label: "Rise", demo: { y: [16, 0], opacity: [0, 1] } },
  bounce: { label: "Bounce", demo: { y: [-22, 4, -3, 0], opacity: [0, 1, 1, 1] } },
  wave: { label: "Wave", demo: { y: [0, -5, 0, 5, 0] } },
  typewriter: { label: "Typewriter", demo: { clipPath: ["inset(0 100% 0 0)", "inset(0 0% 0 0)"] } },
  karaoke: { label: "Karaoke", demo: { opacity: [0.35, 1] } },
  glitch: { label: "Glitch", demo: { x: [0, -4, 3, -2, 1, 0], opacity: [0.3, 1, 0.4, 1, 1, 1] } },
  zoom: { label: "Zoom", demo: { scale: [2.2, 1], opacity: [0, 1] } },
  slide: { label: "Slide", demo: { x: [22, 0], opacity: [0, 1] } },
  blur: { label: "Blur in", demo: { filter: ["blur(8px)", "blur(0px)"], opacity: [0, 1] } },
};

// Each demo fades in, holds, then plays the exit, so the card is never blank between loops.
const TRANSITION_INFO: Record<(typeof TRANSITIONS)[number], { label: string; demo: TargetAndTransition }> = {
  "fade-up": { label: "Fade up", demo: { y: [0, 0, 0, -14], opacity: [0, 1, 1, 0] } },
  "blur-out": { label: "Blur out", demo: { filter: ["blur(0px)", "blur(0px)", "blur(0px)", "blur(8px)"], opacity: [0, 1, 1, 0] } },
  "zoom-out": { label: "Zoom out", demo: { scale: [1, 1, 1, 1.6], opacity: [0, 1, 1, 0] } },
  "slide-left": { label: "Slide left", demo: { x: [0, 0, 0, -26], opacity: [0, 1, 1, 0] } },
  drop: { label: "Drop", demo: { y: [0, 0, 0, 22], rotate: [0, 0, 0, 8], opacity: [0, 1, 1, 0] } },
};

const EFFECT_LABELS: Record<(typeof EFFECTS)[number], string> = {
  shadow: "Shadow",
  glow: "Glow",
  outline: "Outline",
  box: "Highlight",
  gradient: "Gradient",
  none: "Clean",
};

const effectPreview = (effect: (typeof EFFECTS)[number], p: Style["palette"]): React.CSSProperties => {
  switch (effect) {
    case "shadow":
      return { color: p.text, textShadow: "0 3px 10px rgba(0,0,0,0.6)" };
    case "glow":
      return { color: p.accent, textShadow: `0 0 8px ${p.accent}, 0 0 18px ${p.accent}88` };
    case "outline":
      return { color: "transparent", WebkitTextStroke: `1.5px ${p.text}` };
    case "box":
      return { color: p.background, background: p.text, padding: "0 6px", borderRadius: 4 };
    case "gradient":
      return {
        color: "transparent",
        backgroundImage: `linear-gradient(180deg, ${p.text} 30%, ${p.accent})`,
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
      };
    case "none":
      return { color: p.text };
  }
};

export const MotionTab: React.FC<{ song: SongData; edit: Edit; onPreview: () => void }> = ({ song, edit, onPreview }) => {
  const d = resolveDesign(song);
  const p = song.style.palette;
  const setStyle = (patch: Partial<Style>) => {
    edit((s) => ({ ...s, style: { ...s.style, ...patch } }));
    onPreview();
  };

  return (
    <div className="design-tab">
      <Section title="Word animation" hint="How each word appears as it's sung. Tap one and the preview replays.">
        <div className="preset-grid">
          {ANIMATIONS.map((a) => (
            <Tap key={a} className={`preset ${d.animation === a ? "on" : ""}`} onClick={() => setStyle({ animation: a })}>
              <span className="preset-stage" style={{ fontFamily: FONTS["Anton"].fontFamily }}>
                <motion.span
                  className="preset-word"
                  style={{ color: a === "karaoke" ? p.accent : p.text }}
                  animate={ANIMATION_INFO[a].demo}
                  transition={{ duration: 0.7, repeat: Infinity, repeatDelay: 0.9, ease: [0.16, 1, 0.3, 1] }}
                >
                  Aa
                </motion.span>
              </span>
              <span className="preset-label">{ANIMATION_INFO[a].label}</span>
            </Tap>
          ))}
        </div>
      </Section>

      <Section title="Line transition" hint="How a finished line leaves the screen.">
        <div className="preset-grid">
          {TRANSITIONS.map((t) => (
            <Tap key={t} className={`preset ${d.transition === t ? "on" : ""}`} onClick={() => setStyle({ transition: t })}>
              <span className="preset-stage" style={{ fontFamily: FONTS["Anton"].fontFamily }}>
                <motion.span
                  className="preset-word"
                  style={{ color: p.text }}
                  animate={TRANSITION_INFO[t].demo}
                  transition={{ duration: 1.6, times: [0, 0.15, 0.65, 1], repeat: Infinity, repeatDelay: 0.15, ease: "easeIn" }}
                >
                  Aa
                </motion.span>
              </span>
              <span className="preset-label">{TRANSITION_INFO[t].label}</span>
            </Tap>
          ))}
        </div>
      </Section>

      <Section title="Text effect">
        <div className="preset-grid">
          {EFFECTS.map((e) => (
            <Tap key={e} className={`preset ${d.effect === e ? "on" : ""}`} onClick={() => setStyle({ effect: e })}>
              <span className="preset-stage" style={{ background: p.background, fontFamily: FONTS["Anton"].fontFamily }}>
                <span className="preset-word" style={effectPreview(e, p)}>Aa</span>
              </span>
              <span className="preset-label">{EFFECT_LABELS[e]}</span>
            </Tap>
          ))}
        </div>
      </Section>

      <Section title="Energy" hint="How snappy and bouncy the motion feels.">
        <Segmented options={["calm", "medium", "high"] as const} value={song.style.energy} onChange={(v) => setStyle({ energy: v })} />
      </Section>
    </div>
  );
};

// ───────────────────────── Text tab (fonts + colors) ─────────────────────────

const loadedPanelFonts = new Set<string>();
const panelFontFamily = (file: string) => {
  const family = `panel-${file.replace(/[^\w]/g, "-")}`;
  if (!loadedPanelFonts.has(file)) {
    loadedPanelFonts.add(file);
    new FontFace(family, `url(/fonts/${encodeURIComponent(file)})`)
      .load()
      .then((f) => document.fonts.add(f))
      .catch(() => {});
  }
  return family;
};

export const TextTab: React.FC<{ song: SongData; edit: Edit }> = ({ song, edit }) => {
  const d = resolveDesign(song);
  const [fonts, setFonts] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.fonts().then(setFonts).catch(() => {});
  }, []);

  const pickBuiltIn = (f: Style["font"]) =>
    edit((s) => patchDesign({ ...s, style: { ...s.style, font: f } }, () => ({ customFont: null })));
  const pickCustom = (file: string) => edit((s) => patchDesign(s, () => ({ customFont: file })));
  const setColor = (k: keyof Style["palette"], v: string) =>
    edit((s) => ({ ...s, style: { ...s.style, palette: { ...s.style.palette, [k]: v } } }));

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const { file: name } = await api.uploadFont(file);
      setFonts(await api.fonts());
      pickCustom(name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="design-tab">
      <Section title="Font" hint={`The AI picked this look for the mood “${song.style.mood}”.`}>
        <div className="font-grid">
          {FONT_CHOICES.map((f) => (
            <Tap
              key={f}
              className={`font-opt ${!d.customFont && song.style.font === f ? "on" : ""}`}
              style={{ fontFamily: FONTS[f].fontFamily, fontWeight: FONTS[f].fontWeight }}
              onClick={() => pickBuiltIn(f)}
            >
              {f}
            </Tap>
          ))}
        </div>
      </Section>

      <Section
        title="Your fonts"
        hint="Upload a font file once and use it in any song."
        action={
          <button className="btn btn-ghost btn-sm" disabled={uploading} onClick={() => input.current?.click()}>
            {uploading ? "Uploading…" : "+ Upload font"}
          </button>
        }
      >
        <input
          ref={input}
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f);
          }}
        />
        {error && <div className="alert">{error}</div>}
        {fonts.length ? (
          <div className="font-grid">
            {fonts.map((f) => (
              <div key={f} className={`font-opt custom ${d.customFont === f ? "on" : ""}`}>
                <button className="font-pick" style={{ fontFamily: panelFontFamily(f) }} onClick={() => pickCustom(f)}>
                  {f.replace(/\.[^.]+$/, "")}
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Delete ${f}`}
                  onClick={async () => {
                    await api.deleteFont(f);
                    setFonts(await api.fonts());
                    if (d.customFont === f) pickBuiltIn(song.style.font);
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">No custom fonts yet. Supports .ttf, .otf, .woff and .woff2.</p>
        )}
      </Section>

      <Section title="Colors">
        <div className="colors">
          {(
            [
              ["background", "Background"],
              ["backgroundAlt", "Glow"],
              ["text", "Lyrics"],
              ["accent", "Accent"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="color">
              <input type="color" value={song.style.palette[k]} onChange={(e) => setColor(k, e.target.value)} />
              <span>{label}</span>
              <code>{song.style.palette[k]}</code>
            </label>
          ))}
        </div>
      </Section>
    </div>
  );
};

// ───────────────────────── Layout tab ─────────────────────────

export const LayoutTab: React.FC<{ song: SongData; edit: Edit }> = ({ song, edit }) => {
  const { layout } = resolveDesign(song);
  const set = (patch: Partial<Layout>) =>
    edit((s) => patchDesign(s, (d) => ({ layout: { ...d.layout, ...patch } })));
  const px = (v: number) => `${v}px`;
  const em = (v: number) => `${v.toFixed(2)}em`;

  return (
    <div className="design-tab">
      <Section
        title="Text"
        action={
          <button className="btn btn-ghost btn-sm" onClick={() => edit((s) => patchDesign(s, () => ({ layout: undefined })))}>
            Reset
          </button>
        }
      >
        <div className="sliders">
          <Slider label="Size" value={layout.fontScale} min={0.5} max={1.6} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ fontScale: v })} />
          <Slider label="Line height" value={layout.lineHeight} min={0.8} max={1.6} step={0.02} format={(v) => v.toFixed(2)} onChange={(v) => set({ lineHeight: v })} />
          <Slider label="Letter spacing" value={layout.letterSpacing} min={-0.1} max={0.3} step={0.01} format={em} onChange={(v) => set({ letterSpacing: v })} />
          <Slider label="Word gap" value={layout.wordGap} min={0.05} max={0.8} step={0.01} format={em} onChange={(v) => set({ wordGap: v })} />
        </div>
        <label className="field-label">Capitals</label>
        <Segmented options={["auto", "on", "off"] as const} value={layout.uppercase} labels={{ auto: "Font default", on: "ALL CAPS", off: "Normal" }} onChange={(v) => set({ uppercase: v })} />
      </Section>

      <Section title="Position">
        <label className="field-label">Vertical</label>
        <Segmented options={["top", "center", "bottom"] as const} value={layout.vertical} onChange={(v) => set({ vertical: v })} />
        <label className="field-label">Alignment</label>
        <Segmented options={["left", "center", "right"] as const} value={layout.align} onChange={(v) => set({ align: v })} />
      </Section>

      <Section
        title="Padding"
        hint="Space around the lyrics. The defaults keep text clear of TikTok's buttons and caption. An extra 60px is always kept on the right for the like/share buttons."
      >
        <div className="sliders">
          <Slider label="Sides" value={layout.paddingX} min={0} max={300} step={5} format={px} onChange={(v) => set({ paddingX: v })} />
          <Slider label="Top" value={layout.paddingTop} min={0} max={900} step={10} format={px} onChange={(v) => set({ paddingTop: v })} />
          <Slider label="Bottom" value={layout.paddingBottom} min={0} max={900} step={10} format={px} onChange={(v) => set({ paddingBottom: v })} />
        </div>
      </Section>

      <Section title="Extras">
        <Toggle label="Show song title & artist" checked={layout.showCredit} onChange={(v) => set({ showCredit: v })} />
      </Section>
    </div>
  );
};

// ───────────────────────── Background tab ─────────────────────────

const TRANSITION_LABELS: Record<BgTransition, string> = {
  fade: "Fade",
  cut: "Cut",
  zoom: "Zoom",
  slide: "Slide",
  blur: "Blur",
  flash: "Flash",
  wipe: "Wipe",
  spin: "Spin",
};

type ColorLook = Pick<ResolvedLook, "brightness" | "contrast" | "saturation" | "warmth" | "fade" | "vignette" | "grain">;
const LOOK_PRESETS: { name: string; look: ColorLook }[] = [
  { name: "Original", look: { brightness: 1, contrast: 1, saturation: 1, warmth: 0, fade: 0, vignette: 0.55, grain: 0.13 } },
  { name: "Moody", look: { brightness: 0.85, contrast: 1.15, saturation: 0.8, warmth: -0.2, fade: 0, vignette: 0.75, grain: 0.15 } },
  { name: "Vintage", look: { brightness: 1.02, contrast: 0.9, saturation: 0.75, warmth: 0.45, fade: 0.35, vignette: 0.6, grain: 0.3 } },
  { name: "B&W", look: { brightness: 1, contrast: 1.2, saturation: 0, warmth: 0, fade: 0.1, vignette: 0.6, grain: 0.25 } },
  { name: "Warm", look: { brightness: 1.05, contrast: 1.05, saturation: 1.1, warmth: 0.5, fade: 0, vignette: 0.5, grain: 0.13 } },
  { name: "Cool", look: { brightness: 0.95, contrast: 1.1, saturation: 0.9, warmth: -0.5, fade: 0, vignette: 0.55, grain: 0.13 } },
  { name: "Faded", look: { brightness: 1.05, contrast: 0.85, saturation: 0.8, warmth: 0.1, fade: 0.45, vignette: 0.4, grain: 0.2 } },
  { name: "Punchy", look: { brightness: 1.05, contrast: 1.3, saturation: 1.4, warmth: 0, fade: 0, vignette: 0.5, grain: 0.1 } },
];
const COLOR_KEYS = Object.keys(LOOK_PRESETS[0].look) as (keyof ColorLook)[];
const samePreset = (l: ResolvedLook, p: ColorLook) => COLOR_KEYS.every((k) => Math.abs(l[k] - p[k]) < 0.001);

// Thumbnail with the clip's look applied (CSS approximation of the render).
const LookThumb: React.FC<{ item: MediaItem; look: ResolvedLook; className?: string }> = ({ item, look, className = "media-thumb" }) => {
  const style: React.CSSProperties = {
    filter: lookFilter(look),
    objectFit: look.fit ? "contain" : "cover",
    transform: `translate(${look.panX}%, ${look.panY}%) scale(${look.mirror ? -look.zoom : look.zoom}, ${look.zoom})`,
  };
  return (
    <span className={className}>
      {item.kind === "video" ? (
        <video src={`/${item.src}#t=${(item.startAt ?? 0) + 0.5}`} muted playsInline preload="metadata" style={style} />
      ) : (
        <img src={`/${item.src}`} alt="" loading="lazy" style={style} />
      )}
      {look.warmth !== 0 && (
        <span className="thumb-layer" style={{ background: look.warmth > 0 ? "#ff9a3c" : "#3c8cff", mixBlendMode: "soft-light", opacity: Math.abs(look.warmth) * 0.7 }} />
      )}
      {look.fade > 0 && <span className="thumb-layer" style={{ background: "#5a5560", mixBlendMode: "lighten", opacity: look.fade }} />}
      {look.vignette > 0 && (
        <span className="thumb-layer" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${look.vignette}) 100%)` }} />
      )}
    </span>
  );
};

const ClipEditor: React.FC<{
  item: MediaItem;
  bg: Background;
  multi: boolean;
  update: (patch: Partial<MediaItem>) => void;
  applyLookToAll: () => void;
  applyTimingToAll: () => void;
}> = ({ item, bg, multi, update, applyLookToAll, applyTimingToAll }) => {
  const look = resolveLook(item);
  const setLook = (patch: Partial<ResolvedLook> & { kenBurns?: boolean }) => update({ look: { ...item.look, ...patch } });
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const signed = (v: number) => (v === 0 ? "0" : `${v > 0 ? "+" : ""}${Math.round(v * 100)}`);
  const [applied, setApplied] = useState<"look" | "timing" | null>(null);
  const flash = (what: "look" | "timing") => {
    setApplied(what);
    setTimeout(() => setApplied(null), 1600);
  };

  return (
    <motion.div
      className="clip-editor"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      style={{ overflow: "hidden" }}
    >
      <div className="clip-editor-inner">
        <label className="field-label">Filters</label>
        <div className="look-presets">
          {LOOK_PRESETS.map((p) => (
            <Tap key={p.name} className={`look-preset ${samePreset(look, p.look) ? "on" : ""}`} onClick={() => setLook(p.look)}>
              <LookThumb item={item} look={{ ...look, ...p.look }} className="look-preset-thumb" />
              <span>{p.name}</span>
            </Tap>
          ))}
        </div>

        <label className="field-label">Adjust</label>
        <div className="sliders">
          <Slider label="Brightness" value={look.brightness} min={0.4} max={1.8} step={0.05} format={pct} onChange={(v) => setLook({ brightness: v })} />
          <Slider label="Contrast" value={look.contrast} min={0.5} max={1.8} step={0.05} format={pct} onChange={(v) => setLook({ contrast: v })} />
          <Slider label="Saturation" value={look.saturation} min={0} max={2} step={0.05} format={pct} onChange={(v) => setLook({ saturation: v })} />
          <Slider label="Warmth" value={look.warmth} min={-1} max={1} step={0.05} format={signed} onChange={(v) => setLook({ warmth: v })} />
          <Slider label="Fade" value={look.fade} min={0} max={1} step={0.05} format={pct} onChange={(v) => setLook({ fade: v })} />
          <Slider label="Vignette" value={look.vignette} min={0} max={1} step={0.05} format={pct} onChange={(v) => setLook({ vignette: v })} />
          <Slider label="Grain" value={look.grain} min={0} max={0.6} step={0.01} format={(v) => `${Math.round((v / 0.6) * 100)}%`} onChange={(v) => setLook({ grain: v })} />
        </div>

        <label className="field-label">Frame</label>
        <div className="sliders">
          <Slider label="Zoom" value={look.zoom} min={0.5} max={2.5} step={0.05} format={pct} onChange={(v) => setLook({ zoom: v })} />
          <Slider label="Move ← →" value={look.panX} min={-50} max={50} step={1} format={(v) => `${v > 0 ? "+" : ""}${v}`} onChange={(v) => setLook({ panX: v })} />
          <Slider label="Move ↑ ↓" value={look.panY} min={-50} max={50} step={1} format={(v) => `${v > 0 ? "+" : ""}${v}`} onChange={(v) => setLook({ panY: v })} />
        </div>
        <Toggle label="Fit whole image (no crop)" checked={look.fit} onChange={(v) => setLook({ fit: v })} />
        {(look.zoom !== 1 || look.panX !== 0 || look.panY !== 0 || look.fit) && (
          <div className="clip-actions">
            <button className="btn btn-ghost btn-sm" onClick={() => setLook({ zoom: 1, panX: 0, panY: 0, fit: false })}>Reset framing</button>
          </div>
        )}
        <Toggle label="Slow zoom (Ken Burns)" checked={item.look?.kenBurns ?? bg.kenBurns} onChange={(v) => setLook({ kenBurns: v })} />
        <Toggle label="Mirror" checked={look.mirror} onChange={(v) => setLook({ mirror: v })} />
        <div className="clip-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => update({ look: undefined })}>Reset look</button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              applyLookToAll();
              flash("look");
            }}
          >
            {applied === "look" ? "✓ Applied to all" : "Apply look to all clips"}
          </button>
        </div>

        {(multi || item.kind === "video") && <div className="clip-divider" />}
        {multi && (
          <>
            <label className="field-label">Timing</label>
            <div className="sliders">
              <Slider
                label="Show for"
                value={item.seconds ?? bg.slideSeconds}
                min={0.5}
                max={10}
                step={0.5}
                format={(v) => `${v}s`}
                onChange={(v) => update({ seconds: v })}
              />
            </div>
            <label className="field-label">Transition in</label>
            <div className="chip-grid">
              {BG_TRANSITIONS.map((t) => (
                <button key={t} className={(item.transition ?? bg.transition) === t ? "on" : ""} onClick={() => update({ transition: t })}>
                  {TRANSITION_LABELS[t]}
                </button>
              ))}
            </div>
          </>
        )}
        {item.kind === "video" && (
          <>
            <label className="field-label">Video</label>
            <div className="sliders">
              <Slider label="Start at" value={item.startAt ?? 0} min={0} max={55} step={0.5} format={(v) => `${v}s`} onChange={(v) => update({ startAt: v })} />
            </div>
            <label className="field-label">Speed</label>
            <Segmented
              options={["0.5", "0.75", "1", "1.5", "2"] as const}
              value={String(item.speed ?? 1) as "1"}
              labels={{ "0.5": "0.5×", "0.75": "0.75×", "1": "1×", "1.5": "1.5×", "2": "2×" }}
              onChange={(v) => update({ speed: Number(v) })}
            />
          </>
        )}
        {multi && (
          <div className="clip-actions">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                applyTimingToAll();
                flash("timing");
              }}
            >
              {applied === "timing" ? "✓ Applied to all" : "Apply timing & transition to all"}
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
};

const MediaRow: React.FC<{
  item: MediaItem;
  index: number;
  bg: Background;
  open: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  update: (patch: Partial<MediaItem>) => void;
  applyLookToAll: () => void;
  applyTimingToAll: () => void;
}> = ({ item, index, bg, open, onToggle, onRemove, onDuplicate, update, applyLookToAll, applyTimingToAll }) => {
  const controls = useDragControls();
  const multi = bg.media.length > 1;
  const summary = [
    item.kind === "video" ? "Video" : "Photo",
    multi ? `${item.seconds ?? bg.slideSeconds}s` : null,
    multi && index > 0 ? TRANSITION_LABELS[item.transition ?? bg.transition] : null,
    LOOK_PRESETS.find((p) => samePreset(resolveLook(item), p.look))?.name.replace("Original", "") || (item.look ? "Custom look" : null),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={controls}
      className={`media-item ${open ? "open" : ""}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      whileDrag={{ scale: 1.03, boxShadow: "0 16px 40px rgba(0,0,0,0.5)" }}
    >
      <div className="media-row">
        <span className="drag-handle" onPointerDown={(e) => controls.start(e)} aria-label="Drag to reorder">
          ⋮⋮
        </span>
        <button className="media-open" onClick={onToggle} aria-expanded={open}>
          <LookThumb item={item} look={resolveLook(item)} />
          {item.kind === "video" && <span className="media-badge">▶</span>}
          <span className="media-name">
            <span>Clip {index + 1}</span>
            <span className="muted small">{summary}</span>
          </span>
          <span className={`chevron ${open ? "up" : ""}`}>⌄</span>
        </button>
        <button className="icon-btn icon-btn-lg" aria-label="Duplicate" title="Duplicate" onClick={onDuplicate}>
          ⧉
        </button>
        <button className="icon-btn icon-btn-lg" aria-label="Remove" title="Remove" onClick={onRemove}>
          ✕
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <ClipEditor
            item={item}
            bg={bg}
            multi={multi}
            update={update}
            applyLookToAll={applyLookToAll}
            applyTimingToAll={applyTimingToAll}
          />
        )}
      </AnimatePresence>
    </Reorder.Item>
  );
};

export const BackgroundTab: React.FC<{ song: SongData; edit: Edit }> = ({ song, edit }) => {
  const { background: bg } = resolveDesign(song);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<Background>) =>
    edit((s) => patchDesign(s, (d) => ({ background: { ...d.background, ...patch } })));
  const setMedia = (fn: (media: MediaItem[]) => MediaItem[]) =>
    edit((s) => patchDesign(s, (d) => ({ background: { ...d.background, media: fn(d.background.media) } })));
  const updateItem = (key: string, patch: Partial<MediaItem>) =>
    setMedia((media) => media.map((m) => (clipKey(m) === key ? { ...m, ...patch } : m)));

  const upload = async (files: File[]) => {
    setError(null);
    setUploading({ done: 0, total: files.length });
    const added: MediaItem[] = [];
    for (const [i, file] of files.entries()) {
      try {
        added.push(await api.uploadMedia(song.slug, file));
      } catch (e) {
        setError(`${file.name}: ${(e as Error).message}`);
      }
      setUploading({ done: i + 1, total: files.length });
    }
    if (added.length) setMedia((media) => [...media, ...added]);
    setUploading(null);
  };

  const remove = (item: MediaItem) => {
    const rest = bg.media.filter((m) => clipKey(m) !== clipKey(item));
    setMedia(() => rest);
    // Only delete the file when no duplicate still uses it.
    if (!rest.some((m) => m.src === item.src)) api.deleteMedia(song.slug, item.src).catch(() => {});
  };
  const duplicate = (item: MediaItem) => {
    const copy = { ...item, id: `${Date.now().toString(36)}-${bg.media.length}` };
    setMedia((media) => media.flatMap((m) => (clipKey(m) === clipKey(item) ? [m, copy] : [m])));
    setOpenKey(clipKey(copy));
  };
  const applyLookToAll = (item: MediaItem) => setMedia((media) => media.map((m) => ({ ...m, look: item.look })));
  const applyTimingToAll = (item: MediaItem) => {
    const seconds = item.seconds ?? bg.slideSeconds;
    const transition = item.transition ?? bg.transition;
    edit((s) =>
      patchDesign(s, (d) => ({
        background: {
          ...d.background,
          slideSeconds: seconds,
          transition,
          media: d.background.media.map((m) => ({ ...m, seconds: null, transition: null })),
        },
      })),
    );
  };

  return (
    <div className="design-tab">
      <Section
        title="Photos & videos"
        hint={
          bg.media.length
            ? "Tap a clip to edit its look, timing and transition. Drag ⋮⋮ to reorder; ⧉ duplicates a clip so you can reuse it with a different look."
            : "Add photos or video clips to play behind the lyrics. Without any, the animated color gradient is used."
        }
      >
        <input
          ref={input}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) upload(files);
          }}
        />
        <Tap className="btn btn-primary btn-block" disabled={!!uploading} onClick={() => input.current?.click()}>
          {uploading
            ? `Processing ${Math.min(uploading.done + 1, uploading.total)} of ${uploading.total}…`
            : bg.media.length
              ? "+ Add more clips"
              : "+ Add photos or videos"}
        </Tap>
        {uploading && <p className="muted small center">Videos are converted for smooth playback. This can take a minute.</p>}
        {error && <div className="alert">{error}</div>}

        <Reorder.Group axis="y" values={bg.media} onReorder={(media) => set({ media })} className="media-list">
          <AnimatePresence initial={false}>
            {bg.media.map((item, i) => (
              <MediaRow
                key={clipKey(item)}
                item={item}
                index={i}
                bg={bg}
                open={openKey === clipKey(item)}
                onToggle={() => setOpenKey((k) => (k === clipKey(item) ? null : clipKey(item)))}
                onRemove={() => remove(item)}
                onDuplicate={() => duplicate(item)}
                update={(patch) => updateItem(clipKey(item), patch)}
                applyLookToAll={() => applyLookToAll(item)}
                applyTimingToAll={() => applyTimingToAll(item)}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      </Section>

      <AnimatePresence initial={false}>
        {bg.media.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            style={{ overflow: "hidden" }}
          >
            {bg.media.length > 1 && (
              <Section title="Slideshow" hint="Sets every clip at once. You can still change single clips afterwards.">
                <div className="sliders">
                  <Slider
                    label="Each clip"
                    value={bg.slideSeconds}
                    min={0.5}
                    max={10}
                    step={0.5}
                    format={(v) => `${v}s`}
                    onChange={(v) =>
                      edit((s) =>
                        patchDesign(s, (d) => ({
                          background: { ...d.background, slideSeconds: v, media: d.background.media.map((m) => ({ ...m, seconds: null })) },
                        })),
                      )
                    }
                  />
                </div>
                <label className="field-label">Transition</label>
                <div className="chip-grid">
                  {BG_TRANSITIONS.map((t) => (
                    <button
                      key={t}
                      className={bg.transition === t && bg.media.every((m) => !m.transition || m.transition === t) ? "on" : ""}
                      onClick={() =>
                        edit((s) =>
                          patchDesign(s, (d) => ({
                            background: { ...d.background, transition: t, media: d.background.media.map((m) => ({ ...m, transition: null })) },
                          })),
                        )
                      }
                    >
                      {TRANSITION_LABELS[t]}
                    </button>
                  ))}
                </div>
              </Section>
            )}
            <Section title="Overall" hint="Applies on top of every clip so the lyrics stay easy to read.">
              <div className="sliders">
                <Slider label="Darken" value={bg.dim} min={0} max={0.9} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ dim: v })} />
                <Slider label="Blur" value={bg.blur} min={0} max={30} step={1} format={(v) => `${v}px`} onChange={(v) => set({ blur: v })} />
              </div>
              <Toggle
                label="Slow zoom on all clips (Ken Burns)"
                checked={bg.kenBurns}
                onChange={(v) =>
                  edit((s) =>
                    patchDesign(s, (d) => ({
                      background: {
                        ...d.background,
                        kenBurns: v,
                        media: d.background.media.map((m) => (m.look ? { ...m, look: { ...m.look, kenBurns: null } } : m)),
                      },
                    })),
                  )
                }
              />
              <Toggle label="Tint with song colors" checked={bg.tint} onChange={(v) => set({ tint: v })} />
            </Section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ───────────────────────── Logo tab (global brand) ─────────────────────────

export const LogoTab: React.FC<{ brand: Brand; setBrand: (b: Brand) => void }> = ({ brand, setBrand }) => {
  const logo = resolveLogo(brand);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<ResolvedLogo>) => setBrand({ ...brand, logo: { ...logo, ...patch } });
  const px = (v: number) => `${v > 0 ? "+" : ""}${v}px`;

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const { file: path } = await api.uploadLogo(file);
      set({ file: path });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="design-tab">
      <p className="hint brand-note">These settings apply to every video, not just this song.</p>

      <Section title="Logo">
        <Toggle label="Show logo on videos" checked={logo.enabled} onChange={(v) => set({ enabled: v })} />
        <div className="logo-file">
          <span className="logo-thumb">
            <img src={`/${logo.file}`} alt="Current logo" />
          </span>
          <div className="logo-file-actions">
            <button className="btn btn-ghost btn-sm" disabled={uploading} onClick={() => input.current?.click()}>
              {uploading ? "Uploading…" : "Replace logo"}
            </button>
            {logo.file !== DEFAULT_LOGO_FILE && (
              <button className="btn btn-ghost btn-sm" onClick={() => set({ file: DEFAULT_LOGO_FILE })}>
                Use deLyrics logo
              </button>
            )}
          </div>
        </div>
        <input
          ref={input}
          type="file"
          accept=".png,.webp,.svg,image/png,image/webp,image/svg+xml"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f);
          }}
        />
        <p className="muted small">PNG, WebP or SVG with a transparent background works best.</p>
        {error && <div className="alert">{error}</div>}
      </Section>

      <AnimatePresence initial={false}>
        {logo.enabled && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            style={{ overflow: "hidden" }}
          >
            <Section
              title="Position"
              hint="Pick a spot, then nudge it. Top and bottom spots stay clear of TikTok's tabs and caption."
              action={
                <button className="btn btn-ghost btn-sm" onClick={() => setBrand({ ...brand, logo: { ...DEFAULT_LOGO, file: logo.file } })}>
                  Reset
                </button>
              }
            >
              <div className="pos-grid" role="radiogroup" aria-label="Logo position">
                {LOGO_POSITIONS.map((p) => (
                  <button
                    key={p}
                    role="radio"
                    aria-checked={logo.position === p}
                    aria-label={p.replace("-", " ")}
                    className={logo.position === p ? "on" : ""}
                    onClick={() => set({ position: p, offsetX: 0, offsetY: 0 })}
                  >
                    <span className="pos-dot" />
                  </button>
                ))}
              </div>
              <div className="sliders">
                <Slider label="Move left / right" value={logo.offsetX} min={-500} max={500} step={5} format={px} onChange={(v) => set({ offsetX: v })} />
                <Slider label="Move up / down" value={logo.offsetY} min={-900} max={900} step={5} format={px} onChange={(v) => set({ offsetY: v })} />
              </div>
            </Section>

            <Section title="Look">
              <div className="sliders">
                <Slider label="Size" value={logo.size} min={5} max={90} step={1} format={(v) => `${v}%`} onChange={(v) => set({ size: v })} />
                <Slider label="Opacity" value={logo.opacity} min={0.05} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ opacity: v })} />
                <Slider label="Rotation" value={logo.rotation} min={-45} max={45} step={1} format={(v) => `${v}°`} onChange={(v) => set({ rotation: v })} />
              </div>
              <label className="field-label">Color</label>
              <Segmented
                options={["original", "text", "accent"] as const}
                value={logo.color}
                labels={{ original: "Original", text: "Lyrics color", accent: "Accent color" }}
                onChange={(v) => set({ color: v })}
              />
              <Toggle label="Drop shadow" checked={logo.shadow} onChange={(v) => set({ shadow: v })} />
            </Section>

            <Section title="Music wave" hint="Bars that move with the song, right next to the logo. They follow the logo's position, size, color, opacity and timing.">
              <Toggle label="Show music wave" checked={logo.wave} onChange={(v) => set({ wave: v })} />
              <AnimatePresence initial={false}>
                {logo.wave && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ overflow: "hidden" }}
                  >
                    <label className="field-label">Where</label>
                    <Segmented
                      options={["left", "right", "above", "below"] as const}
                      value={logo.waveSide}
                      onChange={(v) => set({ waveSide: v })}
                    />
                    <label className="field-label">Style</label>
                    <Segmented
                      options={["bars", "equalizer"] as const}
                      value={logo.waveStyle}
                      labels={{ bars: "Wave", equalizer: "Equalizer" }}
                      onChange={(v) => set({ waveStyle: v })}
                    />
                    <div className="sliders">
                      <Slider label="Bars" value={logo.waveBars} min={6} max={40} step={1} onChange={(v) => set({ waveBars: v })} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </Section>

            <Section title="Timing">
              <Segmented
                options={["always", "start", "end"] as const}
                value={logo.show}
                labels={{ always: "Whole video", start: "First 3s", end: "Last 3s" }}
                onChange={(v) => set({ show: v })}
              />
            </Section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
