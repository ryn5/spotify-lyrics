import { queryJisho, lookupWordDefinition } from './linguistics.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeStr(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/* ==========================================================================
   Idea 6: Minimal Cross-Platform Music Links
   ========================================================================== */

async function resolveAppleMusicDirect(track) {
  const primaryArtist = track.artists?.[0]?.name || '';
  const nativeArtist = track.nativeArtists?.[0] || '';
  const normTitle = normalizeStr(track.title);
  const normArtists = [primaryArtist, nativeArtist].map(normalizeStr).filter(Boolean);

  // Check US storefront first, then native storefront if CJK/Korean
  const countries = ['US'];
  if (/[\u3040-\u30FF]/.test(track.title) || /[\u3040-\u30FF]/.test(nativeArtist)) countries.push('JP');
  else if (/[\uAC00-\uD7AF]/.test(track.title)) countries.push('KR');
  else if (/[\u4E00-\u9FFF]/.test(track.title)) countries.push('TW');

  for (const country of countries) {
    try {
      const term = `${track.title} ${country === 'US' ? primaryArtist : nativeArtist || primaryArtist}`;
      const params = new URLSearchParams({
        term,
        entity: 'song',
        country,
        limit: '5',
      });
      const res = await fetchWithTimeout(
        `https://itunes.apple.com/search?${params.toString()}`,
        { headers: { 'User-Agent': USER_AGENT } },
        5000
      );
      if (!res.ok) continue;
      const data = await res.json();
      for (const item of data.results || []) {
        const itemTitle = normalizeStr(item.trackName);
        const itemArtist = normalizeStr(item.artistName);
        const titleOk =
          itemTitle === normTitle ||
          (normTitle.length >= 2 && (itemTitle.includes(normTitle) || normTitle.includes(itemTitle)));
        const artistOk = normArtists.some((a) => itemArtist === a || itemArtist.includes(a) || a.includes(itemArtist));
        if (titleOk && artistOk && item.trackViewUrl) {
          return item.trackViewUrl;
        }
      }
    } catch {
      // Fallback to Apple Music search URL
    }
  }
  return null;
}

export async function fetchCrossPlatformLinks(track) {
  const primaryArtist = track.artists?.[0]?.name || '';
  const query = `${track.title} ${primaryArtist}`.trim();
  const encodedQuery = encodeURIComponent(query);

  const directApple = await resolveAppleMusicDirect(track);

  return {
    spotify: track.url,
    youtube: `https://www.youtube.com/results?search_query=${encodedQuery}`,
    youtubeMusic: `https://music.youtube.com/search?q=${encodedQuery}`,
    appleMusic: directApple || `https://music.apple.com/us/search?term=${encodedQuery}`,
    appleMusicDirect: Boolean(directApple),
    genius: `https://genius.com/search?q=${encodedQuery}`,
  };
}

/* ==========================================================================
   Idea 2: Song Context (Wikipedia) & Poetic / Cultural Nuance Notes
   ========================================================================== */

async function searchWikipediaSummary(lang, query, verifyKeywords) {
  try {
    const searchParams = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: query,
      format: 'json',
      srlimit: '3',
    });
    const res = await fetchWithTimeout(
      `https://${lang}.wikipedia.org/w/api.php?${searchParams.toString()}`,
      { headers: { 'User-Agent': 'SpotifyLyricHelper/1.0 (https://localhost)' } },
      5500
    );
    if (!res.ok) return null;
    const data = await res.json();
    const hits = data?.query?.search || [];
    if (!hits.length) return null;

    const normKeywords = verifyKeywords.map(normalizeStr).filter((k) => k.length >= 2);
    const matched = hits.find((h) => {
      const hay = normalizeStr(`${h.title} ${h.snippet || ''}`);
      return normKeywords.some((k) => hay.includes(k));
    });
    if (!matched) return null;

    const sumRes = await fetchWithTimeout(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(matched.title.replace(/ /g, '_'))}`,
      { headers: { 'User-Agent': 'SpotifyLyricHelper/1.0 (https://localhost)' } },
      5500
    );
    if (!sumRes.ok) return null;
    const sum = await sumRes.json();
    if (!sum?.extract || sum.type === 'disambiguation') return null;

    // Trim to clean 2–3 sentences
    const sentences = sum.extract.match(/[^.!?。！？]+[.!?。！？]+/g) || [sum.extract];
    const concise = sentences.slice(0, 2).join(' ').trim();

    return {
      title: sum.title,
      summary: concise,
      url: sum.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(matched.title)}`,
      lang,
    };
  } catch {
    return null;
  }
}

export async function fetchSongContext(track, languageCode, translateShortFn) {
  const primaryArtist = track.artists?.[0]?.name || '';
  const nativeArtist = track.nativeArtists?.[0] || '';

  // 1. Try English Wikipedia for the song specifically
  let songWiki = await searchWikipediaSummary(
    'en',
    `"${track.title}" "${primaryArtist}" song`,
    [track.title, primaryArtist]
  );

  // Verify the matched English page is actually about the song (mentions song/single/track)
  if (songWiki && !/\b(song|single|track|ballad|recorded by|released)\b/i.test(songWiki.summary)) {
    songWiki = null;
  }

  // 2. If non-English track and no English song page, check native Wikipedia for song/album
  if (!songWiki && languageCode && ['ja', 'ko', 'zh-CN', 'zh-TW', 'zh'].includes(languageCode)) {
    const wikiLang = languageCode.startsWith('zh') ? 'zh' : languageCode;
    const nativeQ = `${track.title} ${nativeArtist || primaryArtist}`;
    const nativeHit = await searchWikipediaSummary(wikiLang, nativeQ, [
      track.title,
      nativeArtist || primaryArtist,
      track.album || '',
    ]);
    if (nativeHit && nativeHit.summary) {
      let translatedSummary = nativeHit.summary;
      if (translateShortFn) {
        try {
          const tr = await translateShortFn(nativeHit.summary, 'en');
          if (tr?.translatedText) translatedSummary = tr.translatedText;
        } catch {
          // keep original if translation fails
        }
      }
      songWiki = {
        ...nativeHit,
        summary: translatedSummary,
      };
    }
  }

  // 3. Fallback to Artist Wikipedia summary so the user still gets real context
  if (!songWiki && primaryArtist) {
    const artistWiki = await searchWikipediaSummary('en', `"${primaryArtist}" musician OR band OR singer`, [
      primaryArtist,
    ]);
    if (artistWiki) {
      return {
        kind: 'artist',
        heading: `About ${artistWiki.title}`,
        summary: artistWiki.summary,
        url: artistWiki.url,
        source: 'Wikipedia',
      };
    }
  }

  if (songWiki) {
    return {
      kind: 'song',
      heading: songWiki.title,
      summary: songWiki.summary,
      url: songWiki.url,
      source: 'Wikipedia',
    };
  }

  return null;
}

/**
 * Extract 4–6 notable poetic, literary, rare, or culturally specific words/expressions
 * from the analyzed lyrics using real dictionary lookups.
 */
export async function extractPoeticNotes(analyzedLyrics, languageCode) {
  if (!analyzedLyrics?.lines?.length || !languageCode || languageCode === 'en') {
    return [];
  }

  if (languageCode === 'ja') {
    return await extractJapanesePoeticNotes(analyzedLyrics.lines);
  }
  if (languageCode.startsWith('zh')) {
    return await extractChinesePoeticNotes(analyzedLyrics.lines, languageCode);
  }
  if (languageCode === 'ko') {
    return await extractKoreanPoeticNotes(analyzedLyrics.lines);
  }
  return [];
}

async function extractJapanesePoeticNotes(lines) {
  // Collect unique content words containing kanji (nouns, verbs, adjectives)
  const candidates = new Map();
  lines.forEach((line, lineIdx) => {
    for (const tk of line.tokens || []) {
      if (!tk.clickable || !tk.base) continue;
      if (!/[\u4E00-\u9FFF]/.test(tk.base)) continue;
      if (!['Noun', 'Verb', 'Adjective'].includes(tk.pos)) continue;
      if (['私', '僕', '俺', '君', 'お前', '貴方', '人', '事', '時', '今', '日', '中', '上', '下', '前', '後', '何', '誰'].includes(tk.base)) {
        continue;
      }
      if (!candidates.has(tk.base)) {
        candidates.set(tk.base, {
          word: tk.surface,
          base: tk.base,
          reading: tk.reading,
          romaji: tk.romaji,
          pos: tk.pos,
          lineIndices: [lineIdx],
          lineSnippet: line.raw,
        });
      } else {
        candidates.get(tk.base).lineIndices.push(lineIdx);
      }
    }
  });

  // Prioritize multi-kanji compounds & distinctive words first (limit Jisho calls to 14 max)
  const sorted = [...candidates.values()]
    .sort((a, b) => {
      const aKanji = (a.base.match(/[\u4E00-\u9FFF]/g) || []).length;
      const bKanji = (b.base.match(/[\u4E00-\u9FFF]/g) || []).length;
      return bKanji - aKanji || b.base.length - a.base.length;
    })
    .slice(0, 14);

  const enriched = await Promise.all(
    sorted.map(async (item) => {
      const jisho = await queryJisho(item.base);
      if (!jisho || !jisho.senses?.length) return null;

      // Score poetic / literary richness
      let score = 0;
      const allTags = jisho.senses.flatMap((s) => s.tags || []);
      const tagStr = allTags.join(' ').toLowerCase();
      const defs = jisho.senses[0].definitions || [];
      const defStr = defs.join('; ');

      if (!jisho.isCommon) score += 35;
      if (/poet|archaic|literary|idiom|classical|figurative/.test(tagStr + ' ' + defStr.toLowerCase())) score += 45;
      if (jisho.jlpt === 'N1') score += 25;
      else if (jisho.jlpt === 'N2') score += 15;
      if ((item.base.match(/[\u4E00-\u9FFF]/g) || []).length >= 2) score += 15;
      if ((item.base.match(/[\u4E00-\u9FFF]/g) || []).length >= 3) score += 20;
      // Richer/multi-word English glosses tend to capture untranslatable nuance
      if (defs[0] && defs[0].split(' ').length >= 3) score += 15;

      // Skip overly basic common words unless tagged poetic/literary
      if (jisho.isCommon && score < 30) return null;

      return {
        word: item.base,
        surface: item.word,
        reading: jisho.reading || item.reading,
        romaji: jisho.romaji || item.romaji,
        jlpt: jisho.jlpt,
        tags: allTags.slice(0, 2),
        meaning: defs.slice(0, 3).join('; '),
        extraMeaning: jisho.senses[1]?.definitions?.slice(0, 2).join('; ') || null,
        lineIndices: item.lineIndices,
        lineSnippet: item.lineSnippet,
        score,
      };
    })
  );

  return enriched
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}

async function extractChinesePoeticNotes(lines, languageCode) {
  const candidates = new Map();
  lines.forEach((line, lineIdx) => {
    for (const tk of line.tokens || []) {
      if (!tk.clickable || !tk.surface) continue;
      if (!/^[\u4E00-\u9FFF]{2,4}$/.test(tk.surface)) continue;
      if (['我們', '你們', '他們', '什麼', '怎麼', '沒有', '可以', '已經', '還是', '因為', '所以', '自己', '一個', '這樣', '那樣', '这里', '那里', '我们', '什么', '没有'].includes(tk.surface)) {
        continue;
      }
      if (!candidates.has(tk.surface)) {
        candidates.set(tk.surface, {
          word: tk.surface,
          reading: tk.reading,
          romaji: tk.romaji,
          lineIndices: [lineIdx],
          lineSnippet: line.raw,
        });
      } else {
        candidates.get(tk.surface).lineIndices.push(lineIdx);
      }
    }
  });

  const picked = [...candidates.values()]
    .sort((a, b) => b.word.length - a.word.length)
    .slice(0, 10);

  const enriched = await Promise.all(
    picked.map(async (item) => {
      const def = await lookupWordDefinition({ word: item.word, lang: languageCode });
      if (!def?.senses?.length) return null;
      const defs = def.senses[0].definitions.slice(0, 3);
      return {
        word: item.word,
        surface: item.word,
        reading: def.reading || item.reading,
        romaji: def.reading || item.romaji,
        jlpt: null,
        tags: def.senses[0].pos?.slice(0, 1) || [],
        meaning: defs.join('; '),
        extraMeaning: def.senses[1]?.definitions?.slice(0, 2).join('; ') || null,
        lineIndices: item.lineIndices,
        lineSnippet: item.lineSnippet,
        score: item.word.length * 10 + (defs[0]?.split(' ').length || 0) * 4,
      };
    })
  );

  return enriched
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

async function extractKoreanPoeticNotes(lines) {
  const candidates = new Map();
  lines.forEach((line, lineIdx) => {
    for (const tk of line.tokens || []) {
      if (!tk.clickable || !tk.isForeign || !tk.surface) continue;
      if (tk.surface.length < 3) continue;
      if (!candidates.has(tk.surface)) {
        candidates.set(tk.surface, {
          word: tk.surface,
          reading: tk.reading,
          romaji: tk.romaji,
          lineIndices: [lineIdx],
          lineSnippet: line.raw,
        });
      } else {
        candidates.get(tk.surface).lineIndices.push(lineIdx);
      }
    }
  });

  const picked = [...candidates.values()]
    .sort((a, b) => b.word.length - a.word.length)
    .slice(0, 8);

  const enriched = await Promise.all(
    picked.map(async (item) => {
      const def = await lookupWordDefinition({ word: item.word, lang: 'ko' });
      if (!def?.senses?.length) return null;
      const defs = def.senses[0].definitions.slice(0, 3);
      return {
        word: item.word,
        surface: item.word,
        reading: item.reading,
        romaji: item.romaji,
        jlpt: null,
        tags: def.senses[0].pos?.slice(0, 1) || [],
        meaning: defs.join('; '),
        extraMeaning: def.senses[1]?.definitions?.slice(0, 2).join('; ') || null,
        lineIndices: item.lineIndices,
        lineSnippet: item.lineSnippet,
        score: item.word.length * 8 + (defs[0]?.split(' ').length || 0) * 4,
      };
    })
  );

  return enriched
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

/* ==========================================================================
   Nuanced / Poetic Translation Engine
   - Optional LLM mode when GEMINI_API_KEY / OPENAI_API_KEY (or user header) is set
   - Zero-config dictionary-informed poetic refinement out of the box
   ========================================================================== */

async function translateWithGemini(apiKey, track, plainLyrics, targetLangName) {
  const origLines = plainLyrics.replace(/\r\n/g, '\n').split('\n');
  const prompt = `Translate the following song lyrics for "${track?.title || 'Unknown'}" by "${
    track?.artistText || 'Unknown'
  }" into natural, poetic ${targetLangName}.
Rules:
1. Preserve the EXACT number of lines (${origLines.length} lines), keeping blank lines blank so every translated line aligns 1-to-1 with its original line.
2. Preserve poetic imagery, metaphors, seasonal references, and emotional tone rather than translating stiffly or leaving romaji untranslated.
3. Return ONLY valid JSON with this exact schema:
{"lines": ["..."], "theme": "1-2 sentence poetic overview of the song's meaning and mood"}

Original lyrics (JSON array of ${origLines.length} lines):
${JSON.stringify(origLines)}`;

  const res = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      }),
    },
    20000
  );
  if (!res.ok) throw new Error(`Gemini returned ${res.status}`);
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(rawText);
  if (!Array.isArray(parsed.lines) || parsed.lines.length !== origLines.length) {
    throw new Error('Line count mismatch from Gemini');
  }
  return {
    translatedText: parsed.lines.join('\n'),
    themeNote: parsed.theme || null,
    engine: 'Gemini Poetic',
  };
}

async function translateWithOpenAI(apiKey, track, plainLyrics, targetLangName) {
  const origLines = plainLyrics.replace(/\r\n/g, '\n').split('\n');
  const res = await fetchWithTimeout(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a literary song translator. Return JSON {"lines": string[], "theme": string} preserving exact line count and empty lines.',
          },
          {
            role: 'user',
            content: `Translate "${track?.title || ''}" by "${
              track?.artistText || ''
            }" into poetic, natural ${targetLangName}. Preserve all ${
              origLines.length
            } lines:\n${JSON.stringify(origLines)}`,
          },
        ],
      }),
    },
    20000
  );
  if (!res.ok) throw new Error(`OpenAI returned ${res.status}`);
  const data = await res.json();
  const parsed = JSON.parse(data?.choices?.[0]?.message?.content || '{}');
  if (!Array.isArray(parsed.lines) || parsed.lines.length !== origLines.length) {
    throw new Error('Line count mismatch from OpenAI');
  }
  return {
    translatedText: parsed.lines.join('\n'),
    themeNote: parsed.theme || null,
    engine: 'OpenAI Poetic',
  };
}

/**
 * Dictionary-informed poetic refinement when running zero-config (no LLM key):
 * - Replaces untranslated romaji/proper-noun fallbacks with actual dictionary meanings
 * - Smooths common literal lyric awkwardness (e.g. 騒めく "noisy" in nature imagery -> "stir / rustle")
 * - Builds line-level nuance annotations tied to discovered poetic terms
 */
export function refinePoeticTranslation(originalText, standardTranslatedText, languageCode, targetLang, poeticNotes = []) {
  const origLines = String(originalText || '').replace(/\r\n/g, '\n').split('\n');
  const transLines = String(standardTranslatedText || '').replace(/\r\n/g, '\n').split('\n');

  const lineNotes = {};
  for (const note of poeticNotes) {
    for (const idx of note.lineIndices || []) {
      if (!lineNotes[idx]) lineNotes[idx] = [];
      lineNotes[idx].push({
        word: note.word,
        reading: note.reading,
        romaji: note.romaji,
        meaning: note.meaning,
      });
    }
  }

  const refinedLines = transLines.map((line, idx) => {
    const orig = origLines[idx] || '';
    let out = line;
    if (!out.trim()) return '';

    if (targetLang === 'en') {
      // 1. Context-aware Japanese/CJK lyric idiom polish (run before generic romaji substitution)
      if (languageCode === 'ja') {
        if (/騒めく|ざわめく/.test(orig)) {
          out = out
            .replace(/\bmakes (?:the )?flowers noisy\b/gi, 'makes the flowers stir')
            .replace(/\bflowers (?:are |also )?noisy\b/gi, 'flowers rustle softly')
            .replace(/\bwind is noisy\b/gi, 'wind rustles')
            .replace(/\bnoisy\b/gi, 'stirring');
        }
        if (/白妙/.test(orig)) {
          out = out.replace(/\bwhite cloth\b/gi, 'pure white').replace(/\bsnow-white cloth\b/gi, 'snow-white');
        }
        if (/白南風/.test(orig)) {
          out = out
            .replace(/\bwhite south wind\b/gi, 'early-summer south wind')
            .replace(/\bshirahae\b/gi, 'early-summer south wind');
        }
        if (/土用波/.test(orig)) {
          out = out.replace(/\bdoyou?nami\b/gi, 'the midsummer swells');
        }
        if (/乱高下/.test(orig)) {
          out = out.replace(/\bturbulent ups and downs\b/gi, 'rising and falling wildly');
        }
      }

      // 2. Replace any remaining untranslated romaji terms with concise dictionary meanings (<= 4 words)
      for (const note of poeticNotes) {
        if (!note.romaji || !note.meaning) continue;
        const primaryMeaning = note.meaning.split(';')[0].trim();
        if (!primaryMeaning || primaryMeaning.split(/\s+/).length > 4) continue;
        const romVariants = [
          note.romaji,
          note.romaji.replace(/ou/g, 'o'),
          note.romaji.replace(/o/g, 'ou'),
        ].filter((v) => v.length >= 4);

        for (const variant of romVariants) {
          const re = new RegExp(`\\b${variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
          if (re.test(out)) {
            out = out.replace(re, primaryMeaning);
          }
        }
      }

      // 3. Clean lyric capitalization at the start of each line
      out = out.replace(/^([a-z])/, (_, c) => c.toUpperCase());
    }

    return out;
  });

  return {
    translatedText: refinedLines.join('\n'),
    lineNotes,
    engine: 'Dictionary-Refined Poetic',
  };
}

export async function generateNuancedTranslation({
  track,
  plainLyrics,
  standardTranslatedText,
  languageCode,
  targetLang,
  targetLangName,
  poeticNotes,
  userLlmKey,
  userLlmProvider,
}) {
  const geminiKey =
    (userLlmProvider === 'gemini' && userLlmKey) || process.env.GEMINI_API_KEY || null;
  const openaiKey =
    (userLlmProvider === 'openai' && userLlmKey) || process.env.OPENAI_API_KEY || null;

  // Build lineNotes map from poeticNotes in all modes so highlights stay consistent
  const baseRefined = refinePoeticTranslation(
    plainLyrics,
    standardTranslatedText,
    languageCode,
    targetLang,
    poeticNotes
  );

  if (geminiKey) {
    try {
      const llmRes = await translateWithGemini(geminiKey, track, plainLyrics, targetLangName);
      return { ...llmRes, lineNotes: baseRefined.lineNotes };
    } catch {
      // Graceful fallback to dictionary-refined poetic mode
    }
  }

  if (openaiKey) {
    try {
      const llmRes = await translateWithOpenAI(openaiKey, track, plainLyrics, targetLangName);
      return { ...llmRes, lineNotes: baseRefined.lineNotes };
    } catch {
      // Graceful fallback
    }
  }

  return baseRefined;
}
