import type { Brand, SongData } from "../src/schema";

export type SongSummary = {
  slug: string;
  title: string;
  artist: string;
  hasAudio: boolean;
  hasTranscript: boolean;
  hasSong: boolean;
  renders: string[];
  runningJob: string | null;
};

export type SongDetail = SongSummary & {
  meta: { title?: string; artist?: string };
  lyrics: string;
  song: SongData | null;
};

export type Job = {
  id: string;
  slug: string;
  kind: "make" | "render";
  status: "running" | "done" | "error";
  log: string[];
  progress: string;
};

const json = async <T,>(res: Response): Promise<T> => {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
};
const send = (method: string, url: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const api = {
  status: () => fetch("/api/status").then((r) => json<{ hasKey: boolean; hasOpenAI: boolean }>(r)),
  saveKeys: (keys: { apiKey?: string; openaiKey?: string }) => send("POST", "/api/settings", keys).then((r) => json(r)),
  songs: () => fetch("/api/songs").then((r) => json<SongSummary[]>(r)),
  song: (slug: string) => fetch(`/api/songs/${slug}`).then((r) => json<SongDetail>(r)),
  upload: (slug: string, file: File) =>
    fetch(`/api/songs?slug=${slug}&filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).then(
      (r) => json<SongSummary>(r),
    ),
  saveMeta: (slug: string, meta: { title: string; artist: string; lyrics: string }) =>
    send("PUT", `/api/songs/${slug}/meta`, meta).then((r) => json(r)),
  saveSong: (slug: string, song: SongData) => send("PUT", `/api/songs/${slug}/song`, song).then((r) => json(r)),
  make: (slug: string, retranscribe = false) =>
    send("POST", `/api/songs/${slug}/make`, { retranscribe }).then((r) => json<{ id: string }>(r)),
  render: (slug: string, opts: { post: boolean; full: boolean }) =>
    send("POST", `/api/songs/${slug}/render`, opts).then((r) => json<{ id: string }>(r)),
  job: (id: string) => fetch(`/api/jobs/${id}`).then((r) => json<Job>(r)),
  uploadMedia: (slug: string, file: File) =>
    fetch(`/api/songs/${slug}/media?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).then(
      (r) => json<{ src: string; kind: "image" | "video" }>(r),
    ),
  deleteMedia: (slug: string, src: string) =>
    send("DELETE", `/api/songs/${slug}/media/${src.split("/").pop()}`).then((r) => json(r)),
  fonts: () => fetch("/api/fonts").then((r) => json<string[]>(r)),
  uploadFont: (file: File) =>
    fetch(`/api/fonts?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).then((r) =>
      json<{ file: string }>(r),
    ),
  deleteFont: (file: string) => send("DELETE", `/api/fonts/${file}`).then((r) => json(r)),
  brand: () => fetch("/api/brand").then((r) => json<Brand>(r)),
  saveBrand: (brand: Brand) => send("PUT", "/api/brand", brand).then((r) => json(r)),
  uploadLogo: (file: File) =>
    fetch(`/api/brand/logo?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).then((r) =>
      json<{ file: string }>(r),
    ),
  deleteRender: (slug: string, file: string) => send("DELETE", `/api/songs/${slug}/renders/${file}`).then((r) => json(r)),
};

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 60);
