# Spotify — Song Info Copier & Translated Lyrics

Paste any Spotify track link to copy the song title, artist name (including native scripts like `ヨルシカ` or `周杰倫`), and read original or translated lyrics with pronunciation guides and tap-to-define vocabulary.

## Features

- **One-click copy** for Song Title, Artist(s), Native Artist/Title names, `Song — Artist`, Album, and full or individual lyric lines.
- **Pronunciation & Reading Guides**:
  - **Japanese**: Inline Furigana (`<ruby>`) above kanji + Hepburn Romaji (powered by `kuromoji` + Jisho fallback).
  - **Korean**: Revised Romanization (`es-hangul`).
  - **Chinese**: Tone-marked Pinyin above characters or as a reading line (`pinyin-pro`).
- **Lyrics & Translation Modes**: Switch between **Original**, **Translated**, **Side by Side**, and **Stacked** (Original + Reading + Translation), with a **Poetic / Literal** style switcher and 12 target languages.
- **Song Context & Poetic Notes**: Collapsible Wikipedia song/album/artist background and notable poetic/literary expressions from the lyrics.
- **Tap-to-Define & Vocabulary Deck**: Click any lyric word for its reading, part of speech, and definition (Jisho / Wiktionary), save words locally, and export to **Anki (`.tsv`)** or **CSV**.
- **Minimal Cross-Platform Links**: Direct links to Spotify, YouTube, YouTube Music, Apple Music, and Genius.

## Deploying a Live Page

> **Note about GitHub Pages:** GitHub Pages only serves static HTML/CSS/JS files and cannot run the Node.js backend (`server.js`). Because Spotify and Jisho block direct browser fetches via CORS, deploying this repo on **Vercel** or **Render** (both free and connected directly to GitHub) gives you a live public page with all features working.

### Option A: Deploy on Vercel (Free)
1. Go to [vercel.com/new](https://vercel.com/new) and import this GitHub repository.
2. Keep the default settings (`vercel.json` is already configured) and click **Deploy**.

### Option B: Deploy on Render (Free)
1. Go to [render.com](https://render.com) → **New → Blueprint** (or **Web Service**) and select this repository.
2. `render.yaml` configures `npm install` and `npm start` automatically.

### Optional: Upgraded AI Poetic Translation
Poetic translation works out of the box with zero API keys. To optionally enable full LLM literary translation, set either environment variable on your host or locally:
- `GEMINI_API_KEY` (uses `gemini-2.5-flash`)
- `OPENAI_API_KEY` (uses `gpt-4o-mini`)

## Run Locally

```bash
npm install
npm start
```

Then open `http://localhost:3000`.
