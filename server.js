import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeLyrics, lookupWordDefinition } from './lib/linguistics.js';
import {
  fetchCrossPlatformLinks,
  fetchSongContext,
  extractPoeticNotes,
  generateNuancedTranslation,
} from './lib/enrichment.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// In-memory LRU-like cache (bounded) to keep repeat lookups & toggles instant
const trackCache = new Map();
const translationCache = new Map();
const contextCache = new Map();
const MAX_CACHE_ENTRIES = 200;

function setBoundedCache(map, key, value) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
  map.set(key, { value, timestamp: Date.now() });
}

function getBoundedCache(map, key, ttlMs = 1000 * 60 * 30) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > ttlMs) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

const LANGUAGE_NAMES = {
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
  zh: 'Chinese',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  ar: 'Arabic',
  hi: 'Hindi',
  th: 'Thai',
  vi: 'Vietnamese',
  id: 'Indonesian',
  tr: 'Turkish',
  pl: 'Polish',
  nl: 'Dutch',
  sv: 'Swedish',
  tl: 'Tagalog',
  uk: 'Ukrainian',
};

const ALLOWED_REDIRECT_HOSTS = new Set([
  'spotify.link',
  'spoti.fi',
  'open.spotify.com',
  'play.spotify.com',
  'spotify.app.link',
  'spotify.com',
  'www.spotify.com',
]);

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve any pasted Spotify track input (open.spotify.com, intl-xx, embed,
 * spotify:track:ID, spotify.link short URL, or raw 22-char track ID).
 */
async function resolveSpotifyTrackId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw createHttpError(400, 'Please paste a Spotify song link.');
  }

  // Raw 22-char base62 track ID
  if (/^[A-Za-z0-9]{22}$/.test(trimmed)) {
    return trimmed;
  }

  // spotify:track:<id> URI
  const uriMatch = trimmed.match(/spotify:(track|album|playlist|artist|episode):([A-Za-z0-9]{22})/i);
  if (uriMatch) {
    const kind = uriMatch[1].toLowerCase();
    if (kind !== 'track') {
      throw createHttpError(
        400,
        `That looks like a Spotify ${kind} link. Please paste an individual song (track) link instead.`
      );
    }
    return uriMatch[2];
  }

  // Extract first URL in pasted text (handles "Check out this song https://...")
  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  let candidateUrl = urlMatch ? urlMatch[0] : trimmed;
  if (!/^https?:\/\//i.test(candidateUrl) && /spotify/i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let parsed;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    throw createHttpError(
      400,
      'Could not recognize a Spotify link. Try pasting a URL like https://open.spotify.com/track/...'
    );
  }

  if (!ALLOWED_REDIRECT_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw createHttpError(
      400,
      'Please paste a valid Spotify song link (open.spotify.com, spotify.link, or spotify:track:...).'
    );
  }

  // Direct open.spotify.com match
  const direct = extractTrackFromUrl(parsed);
  if (direct) return direct;

  // Follow redirects for short links (spotify.link / spoti.fi / spotify.app.link)
  let currentUrl = parsed.toString();
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetchWithTimeout(
      currentUrl,
      {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT },
      },
      8000
    );

    const location = res.headers.get('location');
    if (location && res.status >= 300 && res.status < 400) {
      const nextUrl = new URL(location, currentUrl);
      if (!ALLOWED_REDIRECT_HOSTS.has(nextUrl.hostname.toLowerCase())) {
        throw createHttpError(400, 'Redirected to a non-Spotify URL.');
      }
      const found = extractTrackFromUrl(nextUrl);
      if (found) return found;
      currentUrl = nextUrl.toString();
      continue;
    }

    // Some spotify.link pages redirect via HTML meta/script
    const body = await res.text();
    const htmlTrackMatch = body.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/i);
    if (htmlTrackMatch) {
      return htmlTrackMatch[1];
    }
    break;
  }

  throw createHttpError(
    400,
    'Could not find a Spotify track ID in that link. Make sure it points to an individual song.'
  );
}

function extractTrackFromUrl(urlObj) {
  const pathname = urlObj.pathname;
  const trackMatch = pathname.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})/i);
  if (trackMatch) return trackMatch[1];

  const nonTrackMatch = pathname.match(
    /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(album|playlist|artist|episode|show)\/([A-Za-z0-9]{22})/i
  );
  if (nonTrackMatch) {
    const kind = nonTrackMatch[1].toLowerCase();
    throw createHttpError(
      400,
      `That looks like a Spotify ${kind} link. Please paste an individual song (track) link instead.`
    );
  }
  return null;
}

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function detectScriptHint(text, minCount = 1) {
  if (!text) return null;
  const kanaCount = (text.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length;
  if (kanaCount >= minCount) return 'ja';
  const hangulCount = (text.match(/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g) || []).length;
  if (hangulCount >= minCount) return 'ko';
  const hanCount = (text.match(/[\u4E00-\u9FFF]/g) || []).length;
  if (hanCount >= minCount) return 'zh';
  return null;
}

async function fetchSpotifyEmbed(trackId, acceptLanguage = 'en-US,en;q=0.9') {
  const embedUrl = `https://open.spotify.com/embed/track/${trackId}`;
  const res = await fetchWithTimeout(
    embedUrl,
    {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': acceptLanguage,
      },
    },
    10000
  );

  if (res.status === 404) {
    throw createHttpError(404, 'Spotify track not found. Double-check the song link.');
  }
  if (!res.ok) {
    throw createHttpError(502, `Spotify returned status ${res.status}. Please try again.`);
  }

  const html = await res.text();
  const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!nextDataMatch) {
    throw createHttpError(502, 'Could not read track metadata from Spotify.');
  }

  const nextData = JSON.parse(nextDataMatch[1]);
  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity || !entity.name) {
    throw createHttpError(404, 'Spotify track details were unavailable for this link.');
  }

  return entity;
}

async function fetchSpotifyPageAlbum(trackId) {
  try {
    const res = await fetchWithTimeout(
      `https://open.spotify.com/track/${trackId}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      7000
    );
    if (!res.ok) return null;
    const html = await res.text();

    // og:description format: "Artist · Album · Song · 2026"
    const descMatch =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i);
    if (!descMatch) return null;

    const desc = decodeHtmlEntities(descMatch[1]);
    const parts = desc.split('·').map((s) => s.trim());
    // Typically: [Artist, Album, "Song", Year]
    if (parts.length >= 3 && parts[1] && parts[1].toLowerCase() !== 'song') {
      return parts[1];
    }
    return null;
  } catch {
    return null;
  }
}

async function getSpotifyMetadata(trackId) {
  const [entity, albumName] = await Promise.all([
    fetchSpotifyEmbed(trackId, 'en-US,en;q=0.9'),
    fetchSpotifyPageAlbum(trackId),
  ]);

  const title = entity.name;
  const artists = (entity.artists || []).map((a) => ({
    name: a.name,
    uri: a.uri || null,
    url: a.uri ? `https://open.spotify.com/artist/${a.uri.split(':').pop()}` : null,
  }));

  // Pick largest album artwork available
  const images = (entity.visualIdentity?.image || []).slice().sort((a, b) => (b.maxWidth || 0) - (a.maxWidth || 0));
  const coverUrl = images[0]?.url || null;

  const bg = entity.visualIdentity?.backgroundBase;
  const dominantColor = bg ? { r: bg.red, g: bg.green, b: bg.blue } : null;

  const releaseIso = entity.releaseDate?.isoString || null;
  const releaseYear = releaseIso ? releaseIso.slice(0, 4) : null;

  // If title has CJK/Hangul script, also query Spotify embed in that locale to discover native artist/title names
  let nativeTitle = null;
  let nativeArtists = [];
  const scriptHint = detectScriptHint(title);
  if (scriptHint) {
    const localeHeader =
      scriptHint === 'ja' ? 'ja,en;q=0.8' : scriptHint === 'ko' ? 'ko,en;q=0.8' : 'zh-TW,zh-CN;q=0.9,en;q=0.7';
    try {
      const nativeEntity = await fetchSpotifyEmbed(trackId, localeHeader);
      if (nativeEntity?.name && nativeEntity.name !== title) {
        nativeTitle = nativeEntity.name;
      }
      const nArtists = (nativeEntity?.artists || []).map((a) => a.name).filter(Boolean);
      const enArtistNames = artists.map((a) => a.name);
      if (nArtists.length && nArtists.join(', ') !== enArtistNames.join(', ')) {
        nativeArtists = nArtists;
      }
    } catch {
      // Optional enrichment; ignore errors
    }
  }

  return {
    id: trackId,
    url: `https://open.spotify.com/track/${trackId}`,
    uri: entity.uri || `spotify:track:${trackId}`,
    title,
    nativeTitle,
    artists,
    artistText: artists.map((a) => a.name).join(', '),
    nativeArtists,
    nativeArtistText: nativeArtists.length ? nativeArtists.join(', ') : null,
    album: albumName,
    releaseDate: releaseIso,
    releaseYear,
    durationMs: entity.duration || null,
    durationSec: entity.duration ? Math.round(entity.duration / 1000) : null,
    isExplicit: Boolean(entity.isExplicit),
    coverUrl,
    dominantColor,
    audioPreviewUrl: entity.audioPreview?.url || null,
  };
}

function stripSyncedTimestamps(syncedLyrics) {
  if (!syncedLyrics) return '';
  return syncedLyrics
    .split('\n')
    .map((line) => line.replace(/^\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s?/, ''))
    .join('\n')
    .trim();
}

function normalizeForMatch(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/\s*[-–—]\s*(remaster|live|radio edit|single version|feat\.|ft\.).*$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanTrackTitle(title) {
  return String(title || '')
    .replace(/\s*[\(\[]\s*(feat\.?|ft\.?|with\s+[^\)\]]+|remaster[^\)\]]*|radio edit|album version|single version)\s*[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(remaster.*|single version|radio edit|bonus track.*|feat\..*)$/i, '')
    .trim();
}

function pickBestLrclibResult(results, targetTitle, targetArtists, durationSec) {
  if (!Array.isArray(results) || results.length === 0) return null;

  const normTargetTitle = normalizeForMatch(targetTitle);
  const normArtists = targetArtists.map(normalizeForMatch).filter(Boolean);

  let best = null;
  let bestScore = -Infinity;

  for (const item of results) {
    const plain = (item.plainLyrics || '').trim() || stripSyncedTimestamps(item.syncedLyrics);
    if (!plain && !item.instrumental) continue;

    let score = 0;
    const itemTitle = normalizeForMatch(item.trackName);
    const itemArtist = normalizeForMatch(item.artistName);

    if (itemTitle === normTargetTitle) score += 60;
    else if (itemTitle.includes(normTargetTitle) || normTargetTitle.includes(itemTitle)) score += 30;

    if (normArtists.some((a) => itemArtist === a)) score += 50;
    else if (normArtists.some((a) => itemArtist.includes(a) || a.includes(itemArtist))) score += 25;

    if (durationSec && item.duration) {
      const diff = Math.abs(Number(item.duration) - durationSec);
      if (diff <= 3) score += 40;
      else if (diff <= 8) score += 25;
      else if (diff <= 15) score += 10;
      else if (diff > 35) score -= 25;
    }

    if (plain) score += 20;
    if (item.syncedLyrics) score += 5;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // Require at least a reasonable match to avoid returning wrong songs
  return bestScore >= 40 ? best : null;
}

async function fetchLrclibGet(trackName, artistName, albumName, durationSec) {
  const params = new URLSearchParams({
    track_name: trackName,
    artist_name: artistName,
  });
  if (albumName) params.set('album_name', albumName);
  if (durationSec) params.set('duration', String(durationSec));

  const res = await fetchWithTimeout(
    `https://lrclib.net/api/get?${params.toString()}`,
    { headers: { 'User-Agent': 'TrackNote/1.0 (https://localhost)' } },
    8000
  );
  if (!res.ok) return null;
  const data = await res.json();
  if (!data) return null;
  const plain = (data.plainLyrics || '').trim() || stripSyncedTimestamps(data.syncedLyrics);
  if (!plain && !data.instrumental) return null;
  return {
    plainLyrics: plain,
    syncedLyrics: data.syncedLyrics || null,
    instrumental: Boolean(data.instrumental),
    source: 'LRCLIB',
  };
}

async function fetchLrclibSearch(query, track) {
  const res = await fetchWithTimeout(
    `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
    { headers: { 'User-Agent': 'TrackNote/1.0 (https://localhost)' } },
    8000
  );
  if (!res.ok) return null;
  const results = await res.json();
  const allArtists = [
    ...track.artists.map((a) => a.name),
    ...(track.nativeArtists || []),
  ];
  const best = pickBestLrclibResult(results, track.title, allArtists, track.durationSec);
  if (!best) return null;
  const plain = (best.plainLyrics || '').trim() || stripSyncedTimestamps(best.syncedLyrics);
  return {
    plainLyrics: plain,
    syncedLyrics: best.syncedLyrics || null,
    instrumental: Boolean(best.instrumental),
    source: 'LRCLIB',
  };
}

async function fetchLyricsOvh(artistName, trackName) {
  try {
    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artistName)}/${encodeURIComponent(trackName)}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 6000);
    if (!res.ok) return null;
    const data = await res.json();
    const raw = (data?.lyrics || '').trim();
    if (!raw) return null;
    // Strip leading "Paroles de la chanson ..." header sometimes returned by lyrics.ovh
    const cleaned = raw.replace(/^Paroles de la chanson[^\n]*\r?\n+/i, '').replace(/\r\n/g, '\n').trim();
    return {
      plainLyrics: cleaned,
      syncedLyrics: null,
      instrumental: false,
      source: 'Lyrics.ovh',
    };
  } catch {
    return null;
  }
}

async function fetchLyricsForTrack(track) {
  const primaryArtist = track.artists[0]?.name || '';
  const cleanedTitle = cleanTrackTitle(track.title);

  // 1. Exact LRCLIB /api/get
  try {
    const exact = await fetchLrclibGet(track.title, primaryArtist, track.album, track.durationSec);
    if (exact) return exact;
  } catch {
    // continue waterfall
  }

  // 2. Try native artist name if different (crucial for Japanese/Korean/Chinese songs)
  if (track.nativeArtists?.length) {
    try {
      const nativeExact = await fetchLrclibGet(
        track.nativeTitle || track.title,
        track.nativeArtists[0],
        track.album,
        track.durationSec
      );
      if (nativeExact) return nativeExact;
    } catch {
      // continue
    }
  }

  // 3. LRCLIB search queries (cleaned title + artist, then native artist, then title alone)
  const searchQueries = [
    `${cleanedTitle} ${primaryArtist}`,
    ...(track.nativeArtists?.length ? [`${cleanedTitle} ${track.nativeArtists[0]}`] : []),
    cleanedTitle,
  ];
  const seen = new Set();
  for (const q of searchQueries) {
    const trimmed = q.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    try {
      const found = await fetchLrclibSearch(trimmed, track);
      if (found) return found;
    } catch {
      // continue
    }
  }

  // 4. Fallback to Lyrics.ovh
  const ovh = await fetchLyricsOvh(primaryArtist, cleanedTitle);
  if (ovh) return ovh;

  return {
    plainLyrics: null,
    syncedLyrics: null,
    instrumental: false,
    source: null,
  };
}

/**
 * Split lyrics into chunks under maxChars while preserving exact line breaks.
 */
function chunkLines(text, maxChars = 2800) {
  const lines = text.split('\n');
  const chunks = [];
  let current = [];
  let currentLen = 0;

  for (const line of lines) {
    const addLen = line.length + 1;
    if (current.length > 0 && currentLen + addLen > maxChars) {
      chunks.push(current.join('\n'));
      current = [line];
      currentLen = line.length;
    } else {
      current.push(line);
      currentLen += addLen;
    }
  }
  if (current.length > 0) {
    chunks.push(current.join('\n'));
  }
  return chunks;
}

async function translateChunkGtx(chunk, sourceLang, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
    sourceLang
  )}&tl=${encodeURIComponent(targetLang)}&dt=t`;
  const body = new URLSearchParams({ q: chunk }).toString();
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body,
    },
    10000
  );
  if (!res.ok) {
    throw new Error(`gtx returned ${res.status}`);
  }
  const data = await res.json();
  const translated = Array.isArray(data?.[0])
    ? data[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('')
    : '';
  const detectedLang = typeof data?.[2] === 'string' ? data[2] : null;
  return { translated, detectedLang };
}

async function translateChunkClients5(chunk, sourceLang, targetLang) {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(
    sourceLang
  )}&tl=${encodeURIComponent(targetLang)}`;
  const body = new URLSearchParams({ q: chunk }).toString();
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body,
    },
    10000
  );
  if (!res.ok) {
    throw new Error(`clients5 returned ${res.status}`);
  }
  const data = await res.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    return { translated: String(data[0][0] || ''), detectedLang: data[0][1] || null };
  }
  if (Array.isArray(data) && typeof data[0] === 'string') {
    return { translated: data[0], detectedLang: null };
  }
  throw new Error('Unexpected clients5 response');
}

async function translateLyrics(text, targetLang = 'en', sourceLang = 'auto') {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  if (!normalized.trim()) {
    return { translatedText: '', detectedLang: 'en', detectedLangName: 'English', targetLang };
  }

  // Refine sourceLang hint for unambiguous CJK/Korean scripts when auto-detecting
  let effectiveSource = sourceLang;
  const scriptHint = detectScriptHint(normalized, 4);
  if (sourceLang === 'auto' && (scriptHint === 'ja' || scriptHint === 'ko')) {
    // Still pass 'auto' to Google Translate so mixed English/Korean lines stay natural,
    // but use scriptHint to refine the reported detected language label.
    effectiveSource = 'auto';
  }

  const chunks = chunkLines(normalized, 2800);
  const translatedChunks = [];
  let detectedLang = null;

  for (const chunk of chunks) {
    let result;
    try {
      result = await translateChunkGtx(chunk, effectiveSource, targetLang);
    } catch {
      result = await translateChunkClients5(chunk, effectiveSource, targetLang);
    }
    translatedChunks.push(result.translated);
    if (!detectedLang && result.detectedLang) {
      detectedLang = result.detectedLang;
    }
  }

  // If Google returns 'en' on a mostly-English song with heavy JP/KR verses, honor unambiguous script presence
  const finalLang =
    detectedLang && detectedLang !== 'en'
      ? detectedLang
      : scriptHint === 'ja'
      ? 'ja'
      : scriptHint === 'ko'
      ? 'ko'
      : scriptHint === 'zh'
      ? 'zh-CN'
      : detectedLang || 'en';

  return {
    translatedText: translatedChunks.join('\n'),
    detectedLang: finalLang,
    detectedLangName: LANGUAGE_NAMES[finalLang] || finalLang.toUpperCase(),
    targetLang,
    targetLangName: LANGUAGE_NAMES[targetLang] || targetLang.toUpperCase(),
  };
}

/**
 * Lightweight language detection for lyrics (uses script detection first,
 * and falls back to quick probe on the first ~400 chars for Latin/other scripts).
 */
async function detectLyricsLanguage(lyricsText) {
  if (!lyricsText || !lyricsText.trim()) return { code: null, name: null };

  const sample = lyricsText.slice(0, 600);
  const scriptHint = detectScriptHint(lyricsText, 4);
  if (scriptHint === 'ja') return { code: 'ja', name: 'Japanese' };
  if (scriptHint === 'ko') return { code: 'ko', name: 'Korean' };
  if (scriptHint === 'zh') return { code: 'zh-CN', name: 'Chinese' };

  // Quick probe for non-CJK languages (Spanish, French, German, Russian, etc.)
  try {
    const probe = await translateChunkGtx(sample, 'auto', 'en');
    const code = probe.detectedLang || 'en';
    return { code, name: LANGUAGE_NAMES[code] || code.toUpperCase() };
  } catch {
    return { code: 'en', name: 'English' };
  }
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      throw createHttpError(400, 'Invalid JSON body.');
    }
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 200_000) {
      throw createHttpError(413, 'Request body too large.');
    }
  }
  try {
    return JSON.parse(body || '{}');
  } catch {
    throw createHttpError(400, 'Invalid JSON body.');
  }
}

function sendJson(res, status, payload) {
  const json = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

async function serveStatic(res, reqPath) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

async function getOrLoadTrackPayload(trackId) {
  const cached = getBoundedCache(trackCache, trackId);
  if (cached) return { payload: cached, fromCache: true };

  const track = await getSpotifyMetadata(trackId);
  const [lyrics, links] = await Promise.all([
    fetchLyricsForTrack(track),
    fetchCrossPlatformLinks(track),
  ]);

  const language = lyrics.plainLyrics
    ? await detectLyricsLanguage(lyrics.plainLyrics)
    : { code: null, name: null };

  const analysis = lyrics.plainLyrics
    ? await analyzeLyrics(lyrics.plainLyrics, language.code)
    : null;

  const payload = {
    track,
    links,
    lyrics: {
      plain: lyrics.plainLyrics,
      hasSynced: Boolean(lyrics.syncedLyrics),
      instrumental: lyrics.instrumental,
      source: lyrics.source,
      languageCode: language.code,
      languageName: language.name,
      isNonEnglish: Boolean(language.code && language.code !== 'en'),
      analysis,
    },
  };

  setBoundedCache(trackCache, trackId, payload);
  return { payload, fromCache: false };
}

async function getOrLoadTrackContext(trackId) {
  const cached = getBoundedCache(contextCache, trackId);
  if (cached) return { context: cached, fromCache: true };

  const { payload } = await getOrLoadTrackPayload(trackId);
  const { track, lyrics } = payload;

  const [wikiContext, poeticNotes] = await Promise.all([
    fetchSongContext(track, lyrics.languageCode, (shortText, tl) => translateLyrics(shortText, tl, 'auto')),
    extractPoeticNotes(lyrics.analysis, lyrics.languageCode),
  ]);

  const context = {
    wikiContext,
    poeticNotes,
    llmConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
  };

  setBoundedCache(contextCache, trackId, context);
  return { context, fromCache: false };
}

export async function handleRequest(req, res) {
  const startedAt = Date.now();
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && urlObj.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/health') {
      return sendJson(res, 200, { status: 'ok' });
    }

    // Track context & poetic nuance notes: GET /api/tracks/:id/context
    const contextMatch =
      req.method === 'GET' && urlObj.pathname.match(/^\/api\/tracks\/([A-Za-z0-9]{22})\/context$/);
    if (contextMatch) {
      const { context, fromCache } = await getOrLoadTrackContext(contextMatch[1]);
      console.log(
        `[http] GET ${urlObj.pathname} -> 200 (${fromCache ? 'cache, ' : ''}${Date.now() - startedAt}ms)`
      );
      return sendJson(res, 200, context);
    }

    // Word tap-to-define dictionary lookup: GET /api/define?word=...&base=...&lang=...
    if (req.method === 'GET' && urlObj.pathname === '/api/define') {
      const word = (urlObj.searchParams.get('word') || '').trim();
      const base = (urlObj.searchParams.get('base') || '').trim();
      const lang = (urlObj.searchParams.get('lang') || 'auto').trim();
      const posHint = (urlObj.searchParams.get('pos') || '').trim();
      const readingHint = (urlObj.searchParams.get('reading') || '').trim();

      if (!word) {
        throw createHttpError(400, 'Word parameter is required.');
      }
      const def = await lookupWordDefinition({ word, base, lang, posHint, readingHint });
      console.log(`[http] GET /api/define (${word}) -> 200 (${Date.now() - startedAt}ms)`);
      return sendJson(res, 200, def || { word, base: base || word, reading: readingHint, senses: [] });
    }

    // Track metadata + lyrics + reading analysis + cross-platform links
    const trackByIdMatch =
      req.method === 'GET' && urlObj.pathname.match(/^\/api\/tracks\/([A-Za-z0-9]{22})$/);

    if (trackByIdMatch || (req.method === 'GET' && urlObj.pathname === '/api/track')) {
      const trackId = trackByIdMatch
        ? trackByIdMatch[1]
        : await resolveSpotifyTrackId(urlObj.searchParams.get('url') || '');

      const { payload, fromCache } = await getOrLoadTrackPayload(trackId);
      console.log(
        `[http] ${req.method} ${urlObj.pathname} -> 200 (${fromCache ? 'cache, ' : ''}${Date.now() - startedAt}ms)`
      );
      return sendJson(res, 200, payload);
    }

    // Lyrics translation (standard or poetic/nuanced)
    if (req.method === 'POST' && urlObj.pathname === '/api/translate') {
      const body = await readJsonBody(req);
      const targetLang = String(body.targetLang || 'en').trim();
      const style = body.style === 'poetic' ? 'poetic' : 'standard';
      const trackId = body.trackId ? String(body.trackId).trim() : null;
      const userLlmKey = typeof req.headers['x-llm-api-key'] === 'string' ? req.headers['x-llm-api-key'].trim() : '';
      const userLlmProvider =
        typeof req.headers['x-llm-provider'] === 'string' ? req.headers['x-llm-provider'].trim() : '';

      let text = typeof body.text === 'string' ? body.text : '';
      let cachedTrackPayload = trackId ? getBoundedCache(trackCache, trackId) : null;

      if (!text && cachedTrackPayload?.lyrics?.plain) {
        text = cachedTrackPayload.lyrics.plain;
      }

      if (!text.trim()) {
        throw createHttpError(400, 'No lyrics text provided to translate.');
      }

      if (!/^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(targetLang)) {
        throw createHttpError(400, 'Invalid target language code.');
      }

      // Skip cache if user supplies a custom LLM key
      const cacheKey = trackId
        ? `track:${trackId}:${targetLang}:${style}`
        : `text:${targetLang}:${style}:${text.slice(0, 80)}:${text.length}`;

      if (!userLlmKey) {
        const cached = getBoundedCache(translationCache, cacheKey);
        if (cached) {
          console.log(`[http] POST /api/translate (${style}) -> 200 (cache, ${Date.now() - startedAt}ms)`);
          return sendJson(res, 200, cached);
        }
      }

      // First obtain standard translation (also cached separately)
      const stdKey = trackId
        ? `track:${trackId}:${targetLang}:standard`
        : `text:${targetLang}:standard:${text.slice(0, 80)}:${text.length}`;
      let stdResult = getBoundedCache(translationCache, stdKey);
      if (!stdResult) {
        stdResult = await translateLyrics(text, targetLang, 'auto');
        setBoundedCache(translationCache, stdKey, stdResult);
      }

      if (style === 'standard') {
        console.log(`[http] POST /api/translate (standard) -> 200 (${Date.now() - startedAt}ms)`);
        return sendJson(res, 200, { ...stdResult, style: 'standard', engine: 'Standard' });
      }

      // Poetic / nuanced mode: combine with discovered poetic notes (and optional LLM key)
      let poeticNotes = [];
      if (trackId) {
        try {
          const { context } = await getOrLoadTrackContext(trackId);
          poeticNotes = context?.poeticNotes || [];
        } catch {
          poeticNotes = [];
        }
      }

      const nuanced = await generateNuancedTranslation({
        track: cachedTrackPayload?.track || null,
        plainLyrics: text,
        standardTranslatedText: stdResult.translatedText,
        languageCode: cachedTrackPayload?.lyrics?.languageCode || stdResult.detectedLang,
        targetLang,
        targetLangName: stdResult.targetLangName,
        poeticNotes,
        userLlmKey,
        userLlmProvider,
      });

      const finalPayload = {
        ...stdResult,
        translatedText: nuanced.translatedText,
        lineNotes: nuanced.lineNotes || {},
        themeNote: nuanced.themeNote || null,
        style: 'poetic',
        engine: nuanced.engine,
      };

      if (!userLlmKey) {
        setBoundedCache(translationCache, cacheKey, finalPayload);
      }
      console.log(`[http] POST /api/translate (poetic:${nuanced.engine}) -> 200 (${Date.now() - startedAt}ms)`);
      return sendJson(res, 200, finalPayload);
    }

    if (req.method === 'GET') {
      return await serveStatic(res, urlObj.pathname);
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    const status = err?.status && Number.isInteger(err.status) ? err.status : 500;
    const message = status >= 500 ? 'Something went wrong while fetching track info. Please try again.' : err.message;
    console.error(`[http] ${req.method} ${req.url} -> ${status}: ${err.message}`);
    sendJson(res, status, { error: message });
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename) && !process.env.VERCEL;

if (isDirectRun) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, HOST, () => {
    console.log(`Spotify lyrics server listening on http://${HOST}:${PORT}`);
  });
}
