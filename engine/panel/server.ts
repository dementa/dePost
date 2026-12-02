// Local API for the control panel, mounted into the Vite dev server.
// Only listens on localhost; it shells out to the same npm scripts you'd run by hand.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { Plugin } from "vite";

const ROOT = process.cwd(); // `npm run panel` runs from engine/
const SONGS = path.join(ROOT, "songs");
const PUBLIC_SONGS = path.join(ROOT, "public", "songs");
const OUT = path.join(ROOT, "out");
const ENV = path.join(ROOT, ".env");

const FONTS_DIR = path.join(ROOT, "public", "fonts");
const BRAND_DIR = path.join(ROOT, "public", "brand");
const BRAND_JSON = path.join(BRAND_DIR, "brand.json");

const SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/;
const SAFE_FILE = /^[\w][\w.-]{0,100}$/;
const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;
const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
const LOGO_EXT = /\.(png|webp|svg)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|flac|ogg|mp4|mov|webm|mkv)$/i;

type Job = {
  id: string;
  slug: string;
  kind: "make" | "render";
  status: "running" | "done" | "error";
  log: string[];
  progress: string;
  startedAt: number;
};
const jobs = new Map<string, Job>();

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
};

const readBody = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const readJson = async <T,>(req: IncomingMessage) => JSON.parse((await readBody(req)).toString("utf8")) as T;

type EnvKey = "ANTHROPIC_API_KEY" | "OPENAI_API_KEY";

const hasEnvKey = (name: EnvKey) => {
  if (process.env[name]) return true;
  if (!fs.existsSync(ENV)) return false;
  return new RegExp(`^${name}=\\S+`, "m").test(fs.readFileSync(ENV, "utf8"));
};

const writeEnvKey = (name: EnvKey, value: string) => {
  const current = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
  const line = `${name}=${value.trim()}`;
  const re = new RegExp(`^${name}=.*$`, "m");
  const next = re.test(current) ? current.replace(re, line) : `${line}\n${current}`;
  fs.writeFileSync(ENV, next, { mode: 0o600 });
};

const readJsonFile = <T,>(p: string): T | null =>
  fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : null;

const songSummary = (slug: string) => {
  const dir = path.join(SONGS, slug);
  const meta = readJsonFile<{ title?: string; artist?: string }>(path.join(dir, "meta.json")) ?? {};
  const song = readJsonFile<{ title: string; artist: string }>(path.join(PUBLIC_SONGS, slug, "song.json"));
  const renders = fs.existsSync(OUT)
    ? fs.readdirSync(OUT).filter((f) => f.startsWith(`${slug}.`) && f.endsWith(".mp4"))
    : [];
  const running = [...jobs.values()].find((j) => j.slug === slug && j.status === "running");
  return {
    slug,
    title: song?.title ?? meta.title ?? slug,
    artist: song?.artist ?? meta.artist ?? "",
    hasAudio: fs.existsSync(path.join(dir, "song.mp3")) || fs.existsSync(path.join(PUBLIC_SONGS, slug, "song.mp3")),
    hasTranscript: fs.existsSync(path.join(dir, "transcript.json")),
    hasSong: !!song,
    renders,
    runningJob: running?.id ?? null,
  };
};

const listSlugs = () => {
  const set = new Set<string>();
  for (const base of [SONGS, PUBLIC_SONGS]) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base)) {
      if (SLUG.test(d) && fs.statSync(path.join(base, d)).isDirectory()) set.add(d);
    }
  }
  return [...set].sort();
};

const startJob = (slug: string, kind: Job["kind"], extra: string[]) => {
  const id = `${kind}-${slug}-${Date.now()}`;
  const job: Job = { id, slug, kind, status: "running", log: [], progress: "", startedAt: Date.now() };
  jobs.set(id, job);

  const child = spawn("npm", ["run", "--silent", kind, "--", slug, ...extra], {
    cwd: ROOT,
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  // Strip ANSI codes; a carriage return (progress bar) overwrites the current line.
  let pending = "";
  const lastSegment = (line: string) => line.split("\r").filter(Boolean).pop() ?? "";
  const onData = (buf: Buffer) => {
    // eslint-disable-next-line no-control-regex -- stripping ANSI color codes from script output
    pending += buf.toString("utf8").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    job.log.push(...lines.map(lastSegment));
    if (job.log.length > 400) job.log.splice(0, job.log.length - 400);
    job.progress = lastSegment(pending);
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("close", (code) => {
    if (pending) job.log.push(lastSegment(pending));
    job.progress = "";
    job.status = code === 0 ? "done" : "error";
  });
  return job;
};

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

// Stream a request body straight to disk (videos can be large; don't buffer them in memory).
const saveUpload = (req: IncomingMessage, dest: string) =>
  new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(dest);
    req.pipe(out);
    out.on("finish", () => resolve());
    out.on("error", reject);
    req.on("error", reject);
  });

const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) =>
    execFile(cmd, args, { maxBuffer: 1 << 24 }, (err, _out, stderr) =>
      err ? reject(new Error(`${cmd} failed: ${stderr.slice(-400) || err.message}`)) : resolve(),
    ),
  );

const safeBase = (filename: string) =>
  path.basename(filename).replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";

// Normalize an uploaded background so every browser (and the renderer) can use it:
// photos (incl. iPhone HEIC) -> JPEG, max 2160px; videos -> H.264 1080x1920, muted, max 60s.
const processMedia = async (src: string, dir: string, filename: string) => {
  const stamp = Date.now().toString(36);
  if (IMAGE_EXT.test(filename)) {
    const out = path.join(dir, `${safeBase(filename)}-${stamp}.jpg`);
    try {
      await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "88", "-Z", "2160", src, "--out", out]);
    } catch {
      await run("ffmpeg", ["-y", "-loglevel", "error", "-i", src, "-vf", "scale='min(2160,iw)':-2", "-frames:v", "1", "-q:v", "3", out]);
    }
    return { file: path.basename(out), kind: "image" as const };
  }
  const out = path.join(dir, `${safeBase(filename)}-${stamp}.mp4`);
  await run("ffmpeg", [
    "-y", "-loglevel", "error", "-i", src, "-t", "60", "-an",
    "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out,
  ]);
  return { file: path.basename(out), kind: "video" as const };
};

// Streams a file with HTTP range support (needed for media seeking on phones).
const serveFile = (req: IncomingMessage, res: ServerResponse, file: string) => {
  const { size } = fs.statSync(file);
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  res.setHeader("Content-Type", CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Accept-Ranges", "bytes");
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : size - 1;
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Content-Length", end - start + 1);
    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.setHeader("Content-Length", size);
    fs.createReadStream(file).pipe(res);
  }
};

const handle = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean);
  const method = req.method ?? "GET";

  // Rendered videos: /out/<file>.mp4
  if (parts[0] === "out" && parts.length === 2 && /^[\w.-]+\.mp4$/.test(parts[1])) {
    const file = path.join(OUT, parts[1]);
    if (!fs.existsSync(file)) return send(res, 404, { error: "Not found" }), true;
    if (url.searchParams.has("download")) {
      res.setHeader("Content-Disposition", `attachment; filename="${parts[1]}"`);
    }
    serveFile(req, res, file);
    return true;
  }

  // Song assets for the live preview (/songs/<slug>/song.json|song.mp3|media/<file>) and custom
  // fonts (/fonts/<file>). Served here rather than by Vite's public folder, which only knows
  // about files that existed when the server started.
  if (parts[0] === "songs" && SLUG.test(parts[1] ?? "")) {
    const rel =
      parts.length === 3 && /^song\.(json|mp3)$/.test(parts[2])
        ? parts[2]
        : parts.length === 4 && parts[2] === "media" && SAFE_FILE.test(parts[3])
          ? path.join("media", parts[3])
          : null;
    if (rel) {
      const file = path.join(PUBLIC_SONGS, parts[1], rel);
      if (!fs.existsSync(file)) return send(res, 404, { error: "Not found" }), true;
      serveFile(req, res, file);
      return true;
    }
  }
  if (parts[0] === "fonts" && parts.length === 2 && SAFE_FILE.test(parts[1])) {
    const file = path.join(FONTS_DIR, parts[1]);
    if (!fs.existsSync(file)) return send(res, 404, { error: "Not found" }), true;
    serveFile(req, res, file);
    return true;
  }
  if (parts[0] === "brand" && parts.length === 2 && SAFE_FILE.test(parts[1])) {
    const file = path.join(BRAND_DIR, parts[1]);
    if (!fs.existsSync(file)) return send(res, 404, { error: "Not found" }), true;
    serveFile(req, res, file);
    return true;
  }
  if (parts[0] !== "api") return false;

  // /api/client-error: the browser (often a phone) reports crashes here so they can be
  // diagnosed from the Mac. Appends to .cache/client-errors.log.
  if (parts[1] === "client-error" && method === "POST") {
    const body = (await readBody(req)).toString("utf8").slice(0, 8000);
    const line = `[${new Date().toISOString()}] ${req.headers["user-agent"] ?? "?"}\n${body}\n\n`;
    fs.mkdirSync(path.join(ROOT, ".cache"), { recursive: true });
    fs.appendFileSync(path.join(ROOT, ".cache", "client-errors.log"), line);
    console.error(`[client error] ${body.split("\n")[0]}`);
    return send(res, 200, { ok: true }), true;
  }
  // /api/status
  if (parts[1] === "status" && method === "GET") {
    return send(res, 200, { hasKey: hasEnvKey("ANTHROPIC_API_KEY"), hasOpenAI: hasEnvKey("OPENAI_API_KEY") }), true;
  }
  // /api/settings
  if (parts[1] === "settings" && method === "POST") {
    const { apiKey, openaiKey } = await readJson<{ apiKey?: string; openaiKey?: string }>(req);
    if (!apiKey?.trim() && !openaiKey?.trim()) return send(res, 400, { error: "Missing key" }), true;
    if (apiKey?.trim()) writeEnvKey("ANTHROPIC_API_KEY", apiKey);
    if (openaiKey?.trim()) writeEnvKey("OPENAI_API_KEY", openaiKey);
    return send(res, 200, { ok: true }), true;
  }
  // /api/jobs/:id
  if (parts[1] === "jobs" && parts[2] && method === "GET") {
    const job = jobs.get(parts[2]);
    return send(res, job ? 200 : 404, job ?? { error: "No such job" }), true;
  }
  // /api/fonts: shared custom font library (public/fonts)
  if (parts[1] === "fonts") {
    fs.mkdirSync(FONTS_DIR, { recursive: true });
    if (parts.length === 2 && method === "GET") {
      return send(res, 200, fs.readdirSync(FONTS_DIR).filter((f) => FONT_EXT.test(f)).sort()), true;
    }
    if (parts.length === 2 && method === "POST") {
      const filename = url.searchParams.get("filename") ?? "";
      if (!FONT_EXT.test(filename)) return send(res, 400, { error: "Use a .ttf, .otf, .woff or .woff2 font file" }), true;
      const name = `${safeBase(filename)}${path.extname(filename).toLowerCase()}`;
      await saveUpload(req, path.join(FONTS_DIR, name));
      return send(res, 200, { file: name }), true;
    }
    if (parts.length === 3 && method === "DELETE" && SAFE_FILE.test(parts[2])) {
      fs.rmSync(path.join(FONTS_DIR, parts[2]), { force: true });
      return send(res, 200, { ok: true }), true;
    }
  }
  // /api/brand: logo settings shared by every video (public/brand/brand.json)
  if (parts[1] === "brand") {
    fs.mkdirSync(BRAND_DIR, { recursive: true });
    const current = () => readJsonFile<{ logo?: { file?: string } }>(BRAND_JSON) ?? {};
    // Delete uploaded logos that the settings no longer point at.
    const prune = (keep?: string) => {
      for (const f of fs.readdirSync(BRAND_DIR)) {
        if (f.startsWith("logo-") && `brand/${f}` !== keep) fs.rmSync(path.join(BRAND_DIR, f), { force: true });
      }
    };
    if (parts.length === 2 && method === "GET") return send(res, 200, current()), true;
    if (parts.length === 2 && method === "PUT") {
      const brand = await readJson<{ logo?: { file?: string } }>(req);
      fs.writeFileSync(BRAND_JSON, JSON.stringify(brand, null, 2));
      prune(brand.logo?.file);
      return send(res, 200, { ok: true }), true;
    }
    // POST /api/brand/logo?filename=  (replace the logo image; returns its path)
    if (parts[2] === "logo" && method === "POST") {
      const filename = url.searchParams.get("filename") ?? "";
      if (!LOGO_EXT.test(filename)) {
        return send(res, 400, { error: "Use a PNG, WebP or SVG with a transparent background" }), true;
      }
      // New name on every upload so browsers and the renderer never show a cached old logo.
      const name = `logo-${Date.now().toString(36)}${path.extname(filename).toLowerCase()}`;
      await saveUpload(req, path.join(BRAND_DIR, name));
      return send(res, 200, { file: `brand/${name}` }), true;
    }
    return send(res, 404, { error: "Unknown route" }), true;
  }
  if (parts[1] !== "songs") return send(res, 404, { error: "Unknown route" }), true;

  // /api/songs
  if (parts.length === 2) {
    if (method === "GET") return send(res, 200, listSlugs().map(songSummary)), true;
    if (method === "POST") {
      // Raw file upload: ?slug=&filename=
      const slug = url.searchParams.get("slug") ?? "";
      const filename = url.searchParams.get("filename") ?? "";
      if (!SLUG.test(slug)) return send(res, 400, { error: "Invalid name" }), true;
      if (!AUDIO_EXT.test(filename)) return send(res, 400, { error: "Unsupported file type" }), true;
      const dir = path.join(SONGS, slug);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, `upload${path.extname(filename).toLowerCase()}`);
      await saveUpload(req, tmp);
      await new Promise<void>((resolve, reject) =>
        execFile("ffmpeg", ["-y", "-loglevel", "error", "-i", tmp, "-vn", "-b:a", "256k", path.join(dir, "song.mp3")], (err) =>
          err ? reject(err) : resolve(),
        ),
      ).finally(() => fs.rmSync(tmp, { force: true }));
      // New audio invalidates any old transcript.
      fs.rmSync(path.join(dir, "transcript.json"), { force: true });
      return send(res, 200, songSummary(slug)), true;
    }
  }

  const slug = parts[2];
  if (!slug || !SLUG.test(slug)) return send(res, 400, { error: "Invalid song" }), true;
  const dir = path.join(SONGS, slug);
  const songJson = path.join(PUBLIC_SONGS, slug, "song.json");

  // /api/songs/:slug
  if (parts.length === 3 && method === "GET") {
    const lyricsPath = path.join(dir, "lyrics.txt");
    return (
      send(res, 200, {
        ...songSummary(slug),
        meta: readJsonFile(path.join(dir, "meta.json")) ?? {},
        lyrics: fs.existsSync(lyricsPath) ? fs.readFileSync(lyricsPath, "utf8") : "",
        song: readJsonFile(songJson),
      }),
      true
    );
  }
  // /api/songs/:slug/meta
  if (parts[3] === "meta" && method === "PUT") {
    const { title, artist, lyrics } = await readJson<{ title: string; artist: string; lyrics: string }>(req);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ title, artist }, null, 2));
    fs.writeFileSync(path.join(dir, "lyrics.txt"), lyrics ?? "");
    return send(res, 200, { ok: true }), true;
  }
  // /api/songs/:slug/song  (save edits from the panel)
  if (parts[3] === "song" && method === "PUT") {
    const song = await readJson<unknown>(req);
    fs.mkdirSync(path.dirname(songJson), { recursive: true });
    fs.writeFileSync(songJson, JSON.stringify(song, null, 2));
    return send(res, 200, { ok: true }), true;
  }
  // /api/songs/:slug/make | /render
  if ((parts[3] === "make" || parts[3] === "render") && method === "POST") {
    if (songSummary(slug).runningJob) return send(res, 409, { error: "A job is already running for this song" }), true;
    type Opts = { retranscribe?: boolean; post?: boolean; full?: boolean };
    const opts = await readJson<Opts>(req).catch((): Opts => ({}));
    const extra =
      parts[3] === "make"
        ? opts.retranscribe ? ["--retranscribe"] : []
        : [...(opts.post ? ["--post"] : []), ...(opts.full ? ["--full"] : [])];
    const job = startJob(slug, parts[3], extra);
    return send(res, 200, { id: job.id }), true;
  }
  // POST /api/songs/:slug/media?filename=  (background photo or video)
  if (parts[3] === "media" && parts.length === 4 && method === "POST") {
    const filename = url.searchParams.get("filename") ?? "";
    if (!IMAGE_EXT.test(filename) && !VIDEO_EXT.test(filename)) {
      return send(res, 400, { error: "Use a photo (JPG, PNG, HEIC, WebP) or a video (MP4, MOV)" }), true;
    }
    const mediaDir = path.join(PUBLIC_SONGS, slug, "media");
    fs.mkdirSync(mediaDir, { recursive: true });
    const tmp = path.join(mediaDir, `.upload-${Date.now()}${path.extname(filename).toLowerCase()}`);
    await saveUpload(req, tmp);
    try {
      const { file, kind } = await processMedia(tmp, mediaDir, filename);
      return send(res, 200, { src: `songs/${slug}/media/${file}`, kind }), true;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  // DELETE /api/songs/:slug/media/:file
  if (parts[3] === "media" && parts[4] && method === "DELETE" && SAFE_FILE.test(parts[4])) {
    fs.rmSync(path.join(PUBLIC_SONGS, slug, "media", parts[4]), { force: true });
    return send(res, 200, { ok: true }), true;
  }
  // DELETE /api/songs/:slug/renders/:file
  if (parts[3] === "renders" && parts[4] && method === "DELETE" && parts[4].startsWith(`${slug}.`)) {
    fs.rmSync(path.join(OUT, path.basename(parts[4])), { force: true });
    return send(res, 200, { ok: true }), true;
  }

  return send(res, 404, { error: "Unknown route" }), true;
};

export const panelApi = (): Plugin => ({
  name: "delyrics-panel-api",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      handle(req, res)
        .then((handled) => !handled && next())
        .catch((err: Error) => send(res, 500, { error: err.message }));
    });
  },
});
