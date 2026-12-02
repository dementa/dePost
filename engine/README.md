# deLyrics engine: AI lyric videos for TikTok

```
songs/<slug>/song.mp3 (+ lyrics.txt) ─► OpenAI Whisper (word timings) ─► OpenAI (fix lyrics, lines,
emphasis, best clip, art direction, motion) ─► public/songs/<slug>/song.json ─► Remotion ─► out/*.mp4
```

## Start the studio (no terminal needed)

Double-click **`Start Studio.command`** in this folder. It opens the control panel at
http://localhost:5173 and prints the address for your phone (same Wi-Fi). Close the window to stop.

The first time, macOS may say it can't verify the developer: right-click the file → **Open** → **Open**.
After that, double-clicking works. You can drag it to the Dock for one-click access.

In the panel: **+ New song** → upload audio or a TikTok video → **Generate with AI** → tweak Lyrics,
Motion, Text, Layout, Background → **Export → For TikTok**.

## Setup
```
cp .env.example .env     # add OPENAI_API_KEY (or paste it in the panel: "Add API key")
npm i
```

## Make a video
1. Put the audio in `songs/<slug>/song.mp3`. Optionally add `songs/<slug>/lyrics.txt`, which makes the lyrics exact.
2. `npm run make -- <slug> --title "Song" --artist "Artist"`
3. `npm run dev` to preview it in Remotion Studio (set the `slug` prop).
4. `npm run render -- <slug>` writes `out/<slug>.preview.mp4` (the AI-picked clip, with audio).
   `npm run render -- <slug> --post` writes `out/<slug>.tiktok.mp4` with no audio. Add the official sound in TikTok.
   Add `--full` to render the whole song.

`npm run demo` builds a demo song (original lyrics, synthesized beat) that needs no API key.

## Notes
- First `make` downloads whisper.cpp and the model (~1.5 GB for `medium`). Set `WHISPER_MODEL` in `.env`.
- macOS < 15: Remotion's bundled Chrome/FFmpeg won't run. The config uses the installed Google Chrome
  and `render` encodes with the system ffmpeg automatically.
- Templates live in `src/templates/`. Claude picks font, palette, energy and emphasis per song.
