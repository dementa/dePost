import { Player, type PlayerRef } from "@remotion/player";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_LOGO_FILE } from "../src/design";
import { FPS, LyricVideo } from "../src/LyricVideo";
import type { Brand, Line, SongData } from "../src/schema";
import { api, slugify, type Job, type SongDetail, type SongSummary } from "./api";
import { BackgroundTab, LayoutTab, LogoTab, MotionTab, TextTab } from "./design-tabs";

// ───────────────────────── helpers ─────────────────────────

const lineText = (l: Line) => l.words.map((w) => w.text).join(" ");
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;

// Replace a line's words, keeping timings when the word count is unchanged,
// otherwise spreading the new words evenly across the line's original span.
const retime = (line: Line, text: string): Line => {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return line;
  if (words.length === line.words.length) {
    return { ...line, words: line.words.map((w, i) => ({ ...w, text: words[i] })) };
  }
  const start = line.words[0].startMs;
  const end = line.words[line.words.length - 1].endMs;
  const step = (end - start) / words.length;
  return {
    emphasis: line.emphasis !== null && line.emphasis < words.length ? line.emphasis : null,
    words: words.map((text, i) => ({
      text,
      startMs: Math.round(start + i * step),
      endMs: Math.round(start + (i + 1) * step - 30),
    })),
  };
};

const usePoll = (fn: () => void, ms: number, active: boolean) => {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, active]);
};

const statusOf = (s: SongSummary) =>
  s.runningJob ? { label: "Working", tone: "busy" }
  : s.renders.length ? { label: "Rendered", tone: "done" }
  : s.hasSong ? { label: "Ready", tone: "ready" }
  : s.hasTranscript ? { label: "Transcribed", tone: "idle" }
  : { label: "New", tone: "idle" };

// ───────────────────────── app shell ─────────────────────────

export const App = () => {
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState(true);
  const [dialog, setDialog] = useState<"new" | "settings" | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  const refresh = useCallback(async () => {
    const list = await api.songs();
    setSongs(list);
    setSelected((cur) => cur ?? list.find((s) => s.slug !== "demo")?.slug ?? list[0]?.slug ?? null);
  }, []);

  useEffect(() => {
    refresh();
    api.status().then((s) => setHasKey(s.hasKey || s.hasOpenAI));
  }, [refresh]);
  usePoll(refresh, 2500, songs.some((s) => s.runningJob));

  const current = songs.find((s) => s.slug === selected);
  const openDialog = (d: "new" | "settings") => {
    setNavOpen(false);
    setDialog(d);
  };

  return (
    <div className="app">
      {/* Mobile top bar; on wide screens the sidebar is always visible instead */}
      <header className="topbar">
        <button className="icon-btn icon-btn-lg" aria-label="Open song list" onClick={() => setNavOpen(true)}>
          <span className="burger" />
        </button>
        <div className="topbar-title">
          <span className="brand-mark">◆</span> {current?.title ?? "deLyrics"}
        </div>
        <button
          className={`icon-btn icon-btn-lg key-dot ${hasKey ? "ok" : "missing"}`}
          aria-label={hasKey ? "AI connected" : "Add API key"}
          onClick={() => openDialog("settings")}
        >
          <span className="dot" />
        </button>
      </header>
      {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}

      <aside className={`sidebar ${navOpen ? "open" : ""}`}>
        <div className="brand">
          <img className="brand-logo" src={`/${DEFAULT_LOGO_FILE}`} alt="deLyrics" /> <span className="brand-sub">Studio</span>
          <button className="icon-btn icon-btn-lg sidebar-close" aria-label="Close" onClick={() => setNavOpen(false)}>✕</button>
        </div>
        <button className="btn btn-primary btn-block" onClick={() => openDialog("new")}>
          + New song
        </button>
        <div className="song-list">
          {songs.map((s) => {
            const st = statusOf(s);
            return (
              <button
                key={s.slug}
                className={`song-item ${selected === s.slug ? "active" : ""}`}
                onClick={() => {
                  setSelected(s.slug);
                  setNavOpen(false);
                }}
              >
                <div className="song-item-title">{s.title}</div>
                <div className="song-item-meta">
                  <span className="truncate">{s.artist || s.slug}</span>
                  <span className={`chip chip-${st.tone}`}>{st.label}</span>
                </div>
              </button>
            );
          })}
          {!songs.length && <p className="muted small">No songs yet. Add your first one.</p>}
        </div>
        <button className={`key-status ${hasKey ? "ok" : "missing"}`} onClick={() => openDialog("settings")}>
          <span className="dot" /> {hasKey ? "AI connected" : "Add API key"}
        </button>
      </aside>

      <main className="main">
        {selected ? (
          <SongView key={selected} slug={selected} hasKey={hasKey} onChanged={refresh} onNeedKey={() => setDialog("settings")} />
        ) : (
          <div className="empty">
            <h2>Make your first lyric video</h2>
            <p className="muted">Upload a song or a TikTok video. The AI handles the lyrics, timing, clip and design.</p>
            <button className="btn btn-primary" onClick={() => setDialog("new")}>+ New song</button>
          </div>
        )}
      </main>

      {dialog === "new" && (
        <NewSongDialog
          existing={songs.map((s) => s.slug)}
          onClose={() => setDialog(null)}
          onCreated={async (slug) => {
            setDialog(null);
            await refresh();
            setSelected(slug);
          }}
        />
      )}
      {dialog === "settings" && (
        <SettingsDialog
          onClose={() => setDialog(null)}
          onSaved={() => {
            api.status().then((st) => setHasKey(st.hasKey || st.hasOpenAI));
            setDialog(null);
          }}
        />
      )}
    </div>
  );
};

// ───────────────────────── song view ─────────────────────────

type Tab = "source" | "lyrics" | "motion" | "text" | "layout" | "background" | "logo" | "timing" | "export";
const TABS: { id: Tab; label: string }[] = [
  { id: "source", label: "Song info" },
  { id: "lyrics", label: "Lyrics" },
  { id: "motion", label: "Motion" },
  { id: "text", label: "Text" },
  { id: "layout", label: "Layout" },
  { id: "background", label: "Background" },
  { id: "logo", label: "Logo" },
  { id: "timing", label: "Clip & sync" },
  { id: "export", label: "Export" },
];

const SongView: React.FC<{ slug: string; hasKey: boolean; onChanged: () => void; onNeedKey: () => void }> = ({
  slug,
  hasKey,
  onChanged,
  onNeedKey,
}) => {
  const [detail, setDetail] = useState<SongDetail | null>(null);
  const [song, setSong] = useState<SongData | null>(null);
  const [tab, setTab] = useState<Tab>("lyrics");
  const [fullSong, setFullSong] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [jobId, setJobId] = useState<string | null>(null);
  // Logo settings are global (shared by all songs) and saved separately from the song.
  const [brand, setBrand] = useState<Brand>({});
  const [brandDirty, setBrandDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playerRef = useRef<PlayerRef>(null);
  // Restart the preview so a newly picked animation is visible right away.
  const replay = () => {
    playerRef.current?.seekTo(0);
    playerRef.current?.play();
  };

  const load = useCallback(async () => {
    const d = await api.song(slug);
    setDetail(d);
    setSong(d.song);
    if (d.runningJob) setJobId(d.runningJob);
    if (!d.song) setTab("source");
  }, [slug]);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api.brand().then(setBrand).catch(() => {});
  }, []);
  useEffect(() => {
    if (!brandDirty) return;
    const t = setTimeout(async () => {
      setBrandDirty(false);
      await api.saveBrand(brand);
    }, 700);
    return () => clearTimeout(t);
  }, [brand, brandDirty]);
  const editBrand = (b: Brand) => {
    setBrand(b);
    setBrandDirty(true);
  };

  // Debounced autosave of edits.
  useEffect(() => {
    if (saveState !== "dirty" || !song) return;
    const t = setTimeout(async () => {
      setSaveState("saving");
      await api.saveSong(slug, song);
      setSaveState("saved");
    }, 700);
    return () => clearTimeout(t);
  }, [song, saveState, slug]);

  const edit = (fn: (s: SongData) => SongData) => {
    setSong((s) => (s ? fn(s) : s));
    setSaveState("dirty");
  };

  const generate = async (retranscribe = false) => {
    if (!hasKey) return onNeedKey();
    setError(null);
    try {
      const { id } = await api.make(slug, retranscribe);
      setJobId(id);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const range = song ? (fullSong ? { startMs: 0, endMs: song.durationMs } : song.clip) : null;
  const durationInFrames = range ? Math.max(1, Math.ceil(((range.endMs - range.startMs) / 1000) * FPS)) : 1;
  const inputProps = useMemo(
    () => ({ slug, fullSong, song: song ?? undefined, brand, preview: true }),
    [slug, fullSong, song, brand],
  );

  if (!detail) return <div className="loading">Loading…</div>;

  return (
    <div className="song-view">
      <header className="song-header">
        <div>
          <h1>{song?.title ?? detail.title}</h1>
          <p className="muted">{song?.artist ?? detail.artist}</p>
        </div>
        <div className="header-actions">
          {song && (
            <span className={`save-state ${saveState}`}>
              {saveState === "saved" ? "All changes saved" : saveState === "saving" ? "Saving…" : "Unsaved"}
            </span>
          )}
          <button className="btn btn-primary" disabled={!!jobId} onClick={() => generate()}>
            {song ? "↻ Regenerate with AI" : "✦ Generate with AI"}
          </button>
        </div>
      </header>

      <Pipeline detail={detail} running={!!jobId} />
      {error && <div className="alert">{error}</div>}
      {jobId && (
        <JobPanel
          id={jobId}
          onFinish={(ok) => {
            setJobId(null);
            onChanged();
            if (ok) load();
          }}
        />
      )}

      <div className="workspace">
        <div className="preview">
          {song ? (
            <>
              <div className="phone">
                <Player
                  ref={playerRef}
                  component={LyricVideo}
                  inputProps={inputProps}
                  durationInFrames={durationInFrames}
                  fps={FPS}
                  compositionWidth={1080}
                  compositionHeight={1920}
                  initialFrame={Math.min(Math.round(1.5 * FPS), durationInFrames - 1)}
                  controls
                  loop
                  acknowledgeRemotionLicense
                  errorFallback={({ error }) => (
                    <div className="player-error">
                      <strong>Preview couldn't load</strong>
                      <span>{error.message}</span>
                    </div>
                  )}
                  style={{ width: "100%", height: "100%" }}
                />
              </div>
              <div className="segmented">
                <button className={!fullSong ? "on" : ""} onClick={() => setFullSong(false)}>
                  Clip · {fmt(song.clip.endMs - song.clip.startMs)}
                </button>
                <button className={fullSong ? "on" : ""} onClick={() => setFullSong(true)}>
                  Full song · {fmt(song.durationMs)}
                </button>
              </div>
            </>
          ) : (
            <div className="phone phone-empty">
              <p>
                Preview appears here after the AI
                <br />
                creates the lyrics.
              </p>
            </div>
          )}
        </div>

        <div className="editor">
          <nav className="tabs">
            {TABS.map(({ id, label }) => (
              <button key={id} className={tab === id ? "on" : ""} disabled={!song && id !== "source"} onClick={() => setTab(id)}>
                {label}
                {tab === id && <motion.span layoutId="tab-underline" className="tab-underline" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              </button>
            ))}
          </nav>
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            className="tab-body"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {tab === "source" && <SourceTab detail={detail} onSaved={load} onGenerate={generate} running={!!jobId} />}
            {song && tab === "lyrics" && <LyricsTab song={song} edit={edit} playerRef={playerRef} fullSong={fullSong} />}
            {song && tab === "motion" && <MotionTab song={song} edit={edit} onPreview={replay} />}
            {song && tab === "text" && <TextTab song={song} edit={edit} />}
            {song && tab === "layout" && <LayoutTab song={song} edit={edit} />}
            {song && tab === "background" && <BackgroundTab song={song} edit={edit} />}
            {song && tab === "logo" && <LogoTab brand={brand} setBrand={editBrand} />}
            {song && tab === "timing" && (
              <TimingTab song={song} edit={edit} playerRef={playerRef} fullSong={fullSong} setFullSong={setFullSong} />
            )}
            {song && tab === "export" && (
              <ExportTab
                slug={slug}
                renders={detail.renders}
                busy={!!jobId}
                onStart={async (opts) => {
                  const { id } = await api.render(slug, opts);
                  setJobId(id);
                  onChanged();
                }}
                onDeleted={load}
              />
            )}
          </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};

const Pipeline: React.FC<{ detail: SongDetail; running: boolean }> = ({ detail, running }) => {
  const steps = [
    { label: "Audio", done: detail.hasAudio },
    { label: "Transcribe", done: detail.hasTranscript },
    { label: "AI lyrics & design", done: detail.hasSong },
    { label: "Render", done: detail.renders.length > 0 },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="pipeline">
      {steps.map((s, i) => (
        <li key={s.label} className={s.done ? "done" : i === current ? (running ? "active" : "next") : ""}>
          <span className="step-dot">{s.done ? "✓" : i + 1}</span>
          {s.label}
        </li>
      ))}
    </ol>
  );
};

const JobPanel: React.FC<{ id: string; onFinish: (ok: boolean) => void }> = ({ id, onFinish }) => {
  const [job, setJob] = useState<Job | null>(null);
  const logRef = useRef<HTMLPreElement>(null);
  const finished = useRef(false);

  usePoll(
    async () => {
      const j = await api.job(id).catch(() => null);
      if (!j) return;
      setJob(j);
      if (j.status !== "running" && !finished.current) {
        finished.current = true;
        setTimeout(() => onFinish(j.status === "done"), j.status === "done" ? 1200 : 0);
      }
    },
    1000,
    true,
  );
  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [job]);

  const lines = job ? [...job.log.filter(Boolean), job.progress].filter(Boolean) : ["Starting…"];
  const failed = job?.status === "error";
  return (
    <div className={`job ${failed ? "failed" : ""}`}>
      <div className="job-head">
        <span className={`spinner ${job?.status === "running" || !job ? "" : "hidden"}`} />
        <strong>{job?.kind === "render" ? "Rendering video" : "AI is working on your song"}</strong>
        <span className="muted small">
          {failed ? "Failed. See the log below." : job?.status === "done" ? "Done ✓" : "This can take a few minutes"}
        </span>
        {failed && (
          <button className="btn btn-ghost btn-sm" onClick={() => onFinish(false)}>
            Dismiss
          </button>
        )}
      </div>
      <pre ref={logRef} className="job-log">{lines.slice(-60).join("\n")}</pre>
    </div>
  );
};

// ───────────────────────── tabs ─────────────────────────

const LyricsTab: React.FC<{
  song: SongData;
  edit: (fn: (s: SongData) => SongData) => void;
  playerRef: React.RefObject<PlayerRef | null>;
  fullSong: boolean;
}> = ({ song, edit, playerRef, fullSong }) => {
  const setLine = (i: number, line: Line | null) =>
    edit((s) => ({ ...s, lines: line ? s.lines.map((l, j) => (j === i ? line : l)) : s.lines.filter((_, j) => j !== i) }));
  const merge = (i: number) =>
    edit((s) => {
      const a = s.lines[i];
      const b = s.lines[i + 1];
      const merged: Line = { words: [...a.words, ...b.words], emphasis: a.emphasis ?? (b.emphasis !== null ? a.words.length + b.emphasis : null) };
      return { ...s, lines: [...s.lines.slice(0, i), merged, ...s.lines.slice(i + 2)] };
    });
  const seek = (ms: number) => {
    const offset = fullSong ? 0 : song.clip.startMs;
    playerRef.current?.seekTo(Math.max(0, Math.round(((ms - offset) / 1000) * FPS)));
  };

  return (
    <div className="lyrics">
      <p className="hint">Edit the text directly. Tap a word to make it the big accent word. Tap a time to jump there.</p>
      {song.lines.map((line, i) => {
        const inClip = line.words[0].startMs >= song.clip.startMs && line.words[0].startMs < song.clip.endMs;
        return (
          <div key={i} className={`line ${inClip ? "in-clip" : ""}`}>
            <button className="line-time" onClick={() => seek(line.words[0].startMs)} title="Jump here">
              {fmt(line.words[0].startMs)}
            </button>
            <div className="line-main">
              <input
                className="line-input"
                defaultValue={lineText(line)}
                key={lineText(line)}
                onBlur={(e) => e.target.value.trim() !== lineText(line) && setLine(i, retime(line, e.target.value))}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <div className="word-chips">
                {line.words.map((w, wi) => (
                  <button
                    key={wi}
                    className={`word ${line.emphasis === wi ? "emph" : ""}`}
                    onClick={() => setLine(i, { ...line, emphasis: line.emphasis === wi ? null : wi })}
                  >
                    {w.text}
                  </button>
                ))}
              </div>
            </div>
            <div className="line-actions">
              {i < song.lines.length - 1 && (
                <button className="icon-btn" title="Merge with next line" onClick={() => merge(i)}>⤓</button>
              )}
              <button className="icon-btn" title="Delete line" onClick={() => setLine(i, null)}>✕</button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const TimingTab: React.FC<{
  song: SongData;
  edit: (fn: (s: SongData) => SongData) => void;
  playerRef: React.RefObject<PlayerRef | null>;
  fullSong: boolean;
  setFullSong: (v: boolean) => void;
}> = ({ song, edit, playerRef, fullSong, setFullSong }) => {
  const [offset, setOffset] = useState(0);
  const playheadMs = () => Math.round(((playerRef.current?.getCurrentFrame() ?? 0) / FPS) * 1000);
  const setClip = (patch: Partial<SongData["clip"]>) => edit((s) => ({ ...s, clip: { ...s.clip, ...patch } }));
  const shift = (ms: number) => {
    setOffset((o) => o + ms);
    edit((s) => ({
      ...s,
      lines: s.lines.map((l) => ({
        ...l,
        words: l.words.map((w) => ({ ...w, startMs: Math.max(0, w.startMs + ms), endMs: Math.max(0, w.endMs + ms) })),
      })),
    }));
  };
  return (
    <div className="timing">
      <section>
        <h3>TikTok clip</h3>
        <p className="hint">Drag the handles to choose where the video starts and ends. Ticks mark where lyric lines begin. TikTok works best with 15 to 40 seconds.</p>
        <ClipTrimmer song={song} setClip={setClip} />
        {fullSong ? (
          <div className="row">
            <button className="btn btn-ghost btn-sm" onClick={() => setClip({ startMs: playheadMs() })}>Set start at playhead</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setClip({ endMs: playheadMs() })}>Set end at playhead</button>
          </div>
        ) : (
          <button className="btn btn-ghost btn-sm" onClick={() => setFullSong(true)}>
            Switch to full song to pick start and end with the playhead
          </button>
        )}
      </section>
      <section>
        <h3>Lyric sync</h3>
        <p className="hint">Do words appear too early or too late? Shift all of them together.</p>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={() => shift(-100)}>« 100ms earlier</button>
          <button className="btn btn-ghost btn-sm" onClick={() => shift(-25)}>‹ 25ms</button>
          <span className="offset">{offset > 0 ? "+" : ""}{offset}ms</span>
          <button className="btn btn-ghost btn-sm" onClick={() => shift(25)}>25ms ›</button>
          <button className="btn btn-ghost btn-sm" onClick={() => shift(100)}>100ms later »</button>
        </div>
      </section>
    </div>
  );
};

// ───────────────────────── clip trimmer ─────────────────────────

const MIN_CLIP_MS = 3000;
const snap = (ms: number) => Math.round(ms / 100) * 100;
const secs = (ms: number) => (ms / 1000).toFixed(1);

// Number box that only commits on Enter/blur, so typing "23." isn't reformatted mid-edit.
const SecondsInput: React.FC<{ label: string; ms: number; onCommit: (ms: number) => void }> = ({ label, ms, onCommit }) => {
  const [text, setText] = useState(secs(ms));
  useEffect(() => setText(secs(ms)), [ms]);
  const commit = () => {
    const v = Number(text);
    if (Number.isFinite(v)) onCommit(Math.round(v * 1000));
    else setText(secs(ms));
  };
  return (
    <label>
      {label}
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
};

const ClipTrimmer: React.FC<{ song: SongData; setClip: (patch: Partial<SongData["clip"]>) => void }> = ({ song, setClip }) => {
  const track = useRef<HTMLDivElement>(null);
  const { startMs, endMs } = song.clip;
  const dur = song.durationMs;
  const pct = (ms: number) => `${(ms / dur) * 100}%`;

  // Keep the clip valid: inside the song and at least MIN_CLIP_MS long.
  const setStart = (ms: number) => setClip({ startMs: Math.max(0, Math.min(snap(ms), endMs - MIN_CLIP_MS)) });
  const setEnd = (ms: number) => setClip({ endMs: Math.min(dur, Math.max(snap(ms), startMs + MIN_CLIP_MS)) });
  // Move the whole window, keeping its length.
  const move = (ms: number) => {
    const len = endMs - startMs;
    const s = Math.max(0, Math.min(snap(ms), dur - len));
    setClip({ startMs: s, endMs: s + len });
  };

  const drag = (which: "start" | "end" | "both") => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = track.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const toMs = (x: number) => ((x - rect.left) / rect.width) * dur;
    const grabOffset = toMs(e.clientX) - startMs;
    const onMove = (ev: PointerEvent) => {
      const ms = toMs(ev.clientX);
      if (which === "start") setStart(ms);
      else if (which === "end") setEnd(ms);
      else move(ms - grabOffset);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const len = endMs - startMs;
  const lineStarts = song.lines.map((l) => l.words[0]?.startMs).filter((v): v is number => v !== undefined);

  return (
    <div className="trimmer">
      <div className="trim-track" ref={track}>
        {lineStarts.map((ms, i) => (
          <span key={i} className="trim-tick" style={{ left: pct(ms) }} />
        ))}
        <div className="trim-shade" style={{ left: 0, width: pct(startMs) }} />
        <div className="trim-shade" style={{ left: pct(endMs), right: 0 }} />
        <div className="trim-window" style={{ left: pct(startMs), width: pct(len) }} onPointerDown={drag("both")} />
        <button className="trim-handle" style={{ left: pct(startMs) }} onPointerDown={drag("start")} aria-label="Clip start" />
        <button className="trim-handle" style={{ left: pct(endMs) }} onPointerDown={drag("end")} aria-label="Clip end" />
      </div>
      <div className="trim-scale">
        <span>0:00</span>
        <span>{fmt(dur)}</span>
      </div>

      <div className="clip-row">
        <SecondsInput label="Start (s)" ms={startMs} onCommit={setStart} />
        <SecondsInput label="End (s)" ms={endMs} onCommit={setEnd} />
        <div className={`clip-len ${len < 15000 || len > 60000 ? "warn" : ""}`}>{secs(len)}s</div>
      </div>
      <div className="trim-nudges">
        <span className="muted small">Start</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setStart(startMs - 1000)}>−1s</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setStart(startMs - 100)}>−0.1</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setStart(startMs + 100)}>+0.1</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setStart(startMs + 1000)}>+1s</button>
      </div>
      <div className="trim-nudges">
        <span className="muted small">End</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setEnd(endMs - 1000)}>−1s</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setEnd(endMs - 100)}>−0.1</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setEnd(endMs + 100)}>+0.1</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setEnd(endMs + 1000)}>+1s</button>
      </div>
    </div>
  );
};

const ExportTab: React.FC<{
  slug: string;
  renders: string[];
  busy: boolean;
  onStart: (opts: { post: boolean; full: boolean }) => void;
  onDeleted: () => void;
}> = ({ slug, renders, busy, onStart, onDeleted }) => {
  const [full, setFull] = useState(false);
  return (
    <div className="export">
      <div className="export-cards">
        <button className="export-card" disabled={busy} onClick={() => onStart({ post: true, full })}>
          <strong>For TikTok</strong>
          <span>Silent video. Add the official sound in TikTok when you post, so the audio is licensed and your post shows up on the sound's page.</span>
        </button>
        <button className="export-card" disabled={busy} onClick={() => onStart({ post: false, full })}>
          <strong>Preview with audio</strong>
          <span>For checking timing, or for platforms where you upload the audio yourself.</span>
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Render the full song instead of the clip
      </label>
      <p className="hint">Rendering takes a few minutes on this Mac.</p>

      {renders.length > 0 && <h3>Your videos</h3>}
      <div className="renders">
        {renders.map((f) => (
          <div key={f} className="render">
            <video src={`/out/${f}`} controls preload="metadata" />
            <div className="render-meta">
              <code>{f.replace(`${slug}.`, "")}</code>
              <a className="btn btn-primary btn-sm" href={`/out/${f}?download`}>Download</a>
              <button className="icon-btn" title="Delete" onClick={async () => { await api.deleteRender(slug, f); onDeleted(); }}>✕</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SourceTab: React.FC<{
  detail: SongDetail;
  onSaved: () => void;
  onGenerate: (retranscribe?: boolean) => void;
  running: boolean;
}> = ({ detail, onSaved, onGenerate, running }) => {
  const [title, setTitle] = useState(detail.meta.title ?? (detail.title !== detail.slug ? detail.title : ""));
  const [artist, setArtist] = useState(detail.meta.artist ?? detail.artist);
  const [lyrics, setLyrics] = useState(detail.lyrics);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    await api.saveMeta(detail.slug, { title, artist, lyrics });
    setSaved(true);
    onSaved();
  };
  return (
    <div className="source">
      <div className="two">
        <label className="field">
          <span className="field-label">Song title</span>
          <input value={title} onChange={(e) => { setTitle(e.target.value); setSaved(false); }} placeholder="e.g. Midnight Rain" />
        </label>
        <label className="field">
          <span className="field-label">Artist</span>
          <input value={artist} onChange={(e) => { setArtist(e.target.value); setSaved(false); }} placeholder="e.g. Artist name" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Lyrics (optional, recommended)</span>
        <textarea
          rows={12}
          value={lyrics}
          onChange={(e) => { setLyrics(e.target.value); setSaved(false); }}
          placeholder="Paste the lyrics here. The AI matches them to the audio, which gives much more accurate results than listening alone."
        />
      </label>
      <div className="row">
        <button className="btn btn-ghost" onClick={save}>{saved ? "Saved ✓" : "Save"}</button>
        <button className="btn btn-primary" disabled={running} onClick={async () => { await save(); onGenerate(); }}>
          Save & generate with AI
        </button>
        {detail.hasTranscript && (
          <button className="btn btn-ghost btn-sm" disabled={running} onClick={() => onGenerate(true)} title="Run Whisper again from scratch">
            Re-listen to audio
          </button>
        )}
      </div>
    </div>
  );
};

// ───────────────────────── dialogs ─────────────────────────

const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <motion.div
    className="overlay"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    onMouseDown={(e) => e.target === e.currentTarget && onClose()}
  >
    <motion.div
      className="dialog"
      role="dialog"
      aria-label={title}
      initial={{ y: 80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {children}
    </motion.div>
  </motion.div>
);

const NewSongDialog: React.FC<{ existing: string[]; onClose: () => void; onCreated: (slug: string) => void }> = ({
  existing,
  onClose,
  onCreated,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const base = slugify(title || file?.name.replace(/\.[^.]+$/, "") || "song") || "song";
  let slug = base;
  for (let n = 2; existing.includes(slug); n++) slug = `${base}-${n}`;

  const create = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await api.upload(slug, file);
      await api.saveMeta(slug, { title, artist, lyrics });
      onCreated(slug);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="New song" onClose={onClose}>
      <label
        className={`drop ${drag ? "drag" : ""} ${file ? "has" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); }}
      >
        <input type="file" accept="audio/*,video/*" hidden onChange={(e) => e.target.files?.[0] && setFile(e.target.files[0])} />
        {file ? (
          <>
            <strong>{file.name}</strong>
            <span className="muted small">{(file.size / 1e6).toFixed(1)} MB · click to change</span>
          </>
        ) : (
          <>
            <strong>Drop a song or a TikTok video</strong>
            <span className="muted small">MP3, WAV, M4A, MP4 or MOV. For videos, only the audio is used.</span>
          </>
        )}
      </label>
      <div className="two">
        <label className="field">
          <span className="field-label">Song title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" />
        </label>
        <label className="field">
          <span className="field-label">Artist</span>
          <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Optional" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Lyrics (optional, recommended)</span>
        <textarea rows={6} value={lyrics} onChange={(e) => setLyrics(e.target.value)} placeholder="Paste the lyrics for the most accurate result" />
      </label>
      {error && <div className="alert">{error}</div>}
      <div className="dialog-foot">
        <span className="muted small">Saved as <code>{slug}</code></span>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!file || busy} onClick={create}>
          {busy ? "Uploading…" : "Add song"}
        </button>
      </div>
    </Dialog>
  );
};

const SettingsDialog: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const [key, setKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  const [status, setStatus] = useState<{ hasKey: boolean; hasOpenAI: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.status().then(setStatus);
  }, []);
  return (
    <Dialog title="Connect the AI" onClose={onClose}>
      <p className="muted">
        Keys are saved only on this computer, in <code>engine/.env</code>. Leave a field empty to keep the current key.
      </p>
      <label className="field">
        <span className="field-label">
          OpenAI API key {status?.hasOpenAI && <span className="chip chip-done">connected</span>}
        </span>
        <input type="password" value={openaiKey} onChange={(e) => setOpenaiKey(e.target.value)} placeholder="sk-…" autoFocus />
      </label>
      <label className="field">
        <span className="field-label">
          Anthropic API key (optional alternative) {status?.hasKey && <span className="chip chip-done">connected</span>}
        </span>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" />
      </label>
      <p className="muted small">
        Get keys at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">platform.openai.com</a> and{" "}
        <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>.
      </p>
      {error && <div className="alert">{error}</div>}
      <div className="dialog-foot">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={!key.trim() && !openaiKey.trim()}
          onClick={async () => {
            try {
              await api.saveKeys({ apiKey: key, openaiKey });
              onSaved();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          Save keys
        </button>
      </div>
    </Dialog>
  );
};
