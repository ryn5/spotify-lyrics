import path from 'node:path';
import { fileURLToPath } from 'node:url';
import kuromoji from 'kuromoji';
import { pinyin } from 'pinyin-pro';
import { romanize as romanizeKorean } from 'es-hangul';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KUROMOJI_DIC_PATH = path.resolve(__dirname, '..', 'node_modules', 'kuromoji', 'dict');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let tokenizerPromise = null;
const jishoCache = new Map();
const definitionCache = new Map();

function getKuromojiTokenizer() {
  if (!tokenizerPromise) {
    tokenizerPromise = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath: KUROMOJI_DIC_PATH }).build((err, tokenizer) => {
        if (err) {
          tokenizerPromise = null;
          reject(err);
        } else {
          resolve(tokenizer);
        }
      });
    });
  }
  return tokenizerPromise;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function katakanaToHiragana(str) {
  if (!str) return '';
  return str.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function hasKanji(str) {
  return /[\u4E00-\u9FFF\u3400-\u4DBF\u3005]/.test(str || '');
}

function isPureKana(str) {
  return /^[\u3040-\u309F\u30A0-\u30FFー・]+$/.test(str || '');
}

function hasHangul(str) {
  return /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(str || '');
}

function hasHan(str) {
  return /[\u4E00-\u9FFF\u3400-\u4DBF]/.test(str || '');
}

// Modified Hepburn romaji conversion table (digraphs first)
const KANA_DIGRAPHS = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', ヴぁ: 'va', ヴぃ: 'vi', ヴぇ: 've', ヴぉ: 'vo',
};

const KANA_SINGLES = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ヴ: 'vu',
};

export function hiraganaToRomaji(input, pos = '') {
  const hira = katakanaToHiragana(String(input || ''));
  if (!hira) return '';

  // Particle pronunciations
  if (pos === '助詞') {
    if (hira === 'は') return 'wa';
    if (hira === 'へ') return 'e';
    if (hira === 'を') return 'o';
  }

  let out = '';
  let i = 0;
  while (i < hira.length) {
    const ch = hira[i];
    const next2 = hira.slice(i, i + 2);

    // Sokuon (small tsu)
    if (ch === 'っ') {
      const look2 = hira.slice(i + 1, i + 3);
      const look1 = hira[i + 1];
      const mapped = KANA_DIGRAPHS[look2] || KANA_SINGLES[look1] || '';
      if (mapped) {
        out += mapped.startsWith('ch') ? 't' : mapped[0];
      }
      i += 1;
      continue;
    }

    // Long vowel mark ー
    if (ch === 'ー') {
      const lastVowel = out.slice(-1);
      if ('aeiou'.includes(lastVowel)) out += lastVowel;
      i += 1;
      continue;
    }

    if (KANA_DIGRAPHS[next2]) {
      out += KANA_DIGRAPHS[next2];
      i += 2;
      continue;
    }

    if (ch === 'ん') {
      const nextRom = KANA_DIGRAPHS[hira.slice(i + 1, i + 3)] || KANA_SINGLES[hira[i + 1]] || '';
      out += /^[aeiouy]/.test(nextRom) ? "n'" : 'n';
      i += 1;
      continue;
    }

    if (KANA_SINGLES[ch]) {
      out += KANA_SINGLES[ch];
    } else {
      out += ch;
    }
    i += 1;
  }

  return out;
}

/**
 * Align a kanji+kana surface form (e.g. 待ち侘びて) with its hiragana reading (まちわびて)
 * so furigana only sits above kanji runs, leaving okurigana clean.
 */
function buildRubySegments(surface, hiraReading) {
  if (!hasKanji(surface) || !hiraReading) {
    return [{ text: surface, rt: null }];
  }

  // Split surface into alternating kanji runs and kana runs
  const parts = surface.match(/[\u4E00-\u9FFF\u3400-\u4DBF\u3005]+|[^\u4E00-\u9FFF\u3400-\u4DBF\u3005]+/g) || [surface];
  if (parts.length === 1) {
    return [{ text: surface, rt: hiraReading }];
  }

  // Match literal kana anchors against the reading
  const pattern = parts
    .map((p) => {
      if (hasKanji(p)) return '(.+?)';
      const kana = katakanaToHiragana(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return `(${kana})`;
    })
    .join('');

  const match = hiraReading.match(new RegExp(`^${pattern}$`));
  if (!match) {
    return [{ text: surface, rt: hiraReading }];
  }

  return parts.map((p, idx) => ({
    text: p,
    rt: hasKanji(p) ? match[idx + 1] : null,
  }));
}

const JP_POS_MAP = {
  名詞: 'Noun',
  動詞: 'Verb',
  形容詞: 'Adjective',
  副詞: 'Adverb',
  助詞: 'Particle',
  助動詞: 'Aux. Verb',
  接続詞: 'Conjunction',
  感動詞: 'Interjection',
  連体詞: 'Pre-noun',
  接頭詞: 'Prefix',
  フィラー: 'Filler',
  記号: 'Symbol',
};

export async function queryJisho(keyword) {
  const key = String(keyword || '').trim();
  if (!key) return null;
  if (jishoCache.has(key)) return jishoCache.get(key);

  try {
    const url = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(key)}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 6500);
    if (!res.ok) return null;
    const data = await res.json();
    const entries = data?.data || [];
    if (!entries.length) {
      jishoCache.set(key, null);
      return null;
    }

    // Prefer exact word or reading match
    const best =
      entries.find((e) =>
        (e.japanese || []).some((j) => j.word === key || j.reading === key)
      ) || entries[0];

    const jp = best.japanese?.[0] || {};
    const reading = jp.reading || (isPureKana(key) ? katakanaToHiragana(key) : '');
    const word = jp.word || best.slug || key;

    const senses = (best.senses || [])
      .filter((s) => Array.isArray(s.english_definitions) && s.english_definitions.length > 0)
      .slice(0, 4)
      .map((s) => ({
        definitions: s.english_definitions.slice(0, 5),
        pos: (s.parts_of_speech || []).filter((p) => p !== 'Wikipedia definition').slice(0, 2),
        tags: [...(s.tags || []), ...(s.info || [])].slice(0, 3),
      }));

    const result = {
      word,
      reading,
      romaji: reading ? hiraganaToRomaji(reading) : '',
      isCommon: Boolean(best.is_common),
      jlpt: (best.jlpt || [])[0]?.replace('jlpt-', '').toUpperCase() || null,
      senses,
      source: 'Jisho',
    };

    if (jishoCache.size > 500) {
      jishoCache.delete(jishoCache.keys().next().value);
    }
    jishoCache.set(key, result);
    return result;
  } catch {
    return null;
  }
}

async function analyzeJapaneseLyrics(plainLyrics) {
  const tokenizer = await getKuromojiTokenizer();
  const rawLines = String(plainLyrics || '').replace(/\r\n/g, '\n').split('\n');

  // First pass: tokenize every line and merge unknown kanji + trailing suffix (e.g., 騒 + めく -> 騒めく)
  const parsedLines = rawLines.map((line) => {
    if (!line.trim()) return { raw: '', rawTokens: [] };
    const rawTokens = tokenizer.tokenize(line);
    const merged = [];

    for (let i = 0; i < rawTokens.length; i++) {
      const tk = rawTokens[i];
      const next = rawTokens[i + 1];

      // Merge unknown single/multi kanji followed by non-independent verb/suffix like めく or びる
      if (
        (!tk.reading || tk.basic_form === '*') &&
        hasKanji(tk.surface_form) &&
        next &&
        (next.pos_detail_1 === '非自立' || next.pos_detail_1 === '接尾') &&
        isPureKana(next.surface_form)
      ) {
        merged.push({
          ...tk,
          surface_form: tk.surface_form + next.surface_form,
          basic_form: tk.surface_form + (next.basic_form !== '*' ? next.basic_form : next.surface_form),
          reading: null,
          pos: next.pos || tk.pos,
        });
        i += 1;
        continue;
      }
      merged.push(tk);
    }
    return { raw: line, rawTokens: merged };
  });

  // Collect up to 5 distinct unknown kanji words lacking readings and look them up on Jisho in parallel
  const missingReadings = new Set();
  for (const pl of parsedLines) {
    for (const tk of pl.rawTokens) {
      if (!tk.reading && hasKanji(tk.surface_form)) {
        missingReadings.add(tk.surface_form);
        if (missingReadings.size >= 5) break;
      }
    }
    if (missingReadings.size >= 5) break;
  }

  const resolvedReadings = new Map();
  await Promise.all(
    [...missingReadings].map(async (word) => {
      const hit = await queryJisho(word);
      if (hit?.reading) {
        resolvedReadings.set(word, hit.reading);
      }
    })
  );

  // Build final line & token structures
  const lines = parsedLines.map(({ raw, rawTokens }) => {
    if (!raw.trim()) {
      return { raw: '', readingLine: '', tokens: [] };
    }

    const tokens = [];
    const romajiParts = [];

    for (const tk of rawTokens) {
      const surface = tk.surface_form;
      const isSpace = /^\s+$/.test(surface);
      const isPunct = tk.pos === '記号' && !hasKanji(surface) && !isPureKana(surface);

      if (isSpace) {
        tokens.push({ surface, clickable: false, isSpace: true });
        continue;
      }

      if (isPunct) {
        tokens.push({ surface, clickable: false, isPunct: true });
        if (/[、。,.!?！？]/.test(surface)) {
          romajiParts.push(surface === '、' ? ',' : surface === '。' ? '.' : surface);
        }
        continue;
      }

      const rawReading = tk.reading
        ? katakanaToHiragana(tk.reading)
        : resolvedReadings.get(surface) || (isPureKana(surface) ? katakanaToHiragana(surface) : '');

      const base = tk.basic_form && tk.basic_form !== '*' ? tk.basic_form : surface;
      const romaji = rawReading ? hiraganaToRomaji(rawReading, tk.pos) : surface;
      const ruby = buildRubySegments(surface, rawReading);
      const posEn = JP_POS_MAP[tk.pos] || tk.pos;

      // Keep spaces sensible in romaji line
      if (romaji) {
        romajiParts.push(romaji);
      }

      tokens.push({
        surface,
        base,
        reading: rawReading,
        romaji,
        pos: posEn,
        posRaw: tk.pos,
        posDetail: tk.pos_detail_1 || '',
        clickable: true,
        ruby,
      });
    }

    const readingLine = romajiParts
      .join(' ')
      .replace(/\s+([,.!?！？])/g, '$1')
      .trim();

    return { raw, readingLine, tokens };
  });

  return {
    languageCode: 'ja',
    supportsReading: true,
    readingModes: ['furigana', 'romaji'],
    lines,
  };
}

function analyzeKoreanLyrics(plainLyrics) {
  const seg = new Intl.Segmenter('ko', { granularity: 'word' });
  const rawLines = String(plainLyrics || '').replace(/\r\n/g, '\n').split('\n');

  const lines = rawLines.map((line) => {
    if (!line.trim()) return { raw: '', readingLine: '', tokens: [] };

    const tokens = [];
    for (const part of seg.segment(line)) {
      const surface = part.segment;
      if (/^\s+$/.test(surface)) {
        tokens.push({ surface, clickable: false, isSpace: true });
        continue;
      }
      if (!part.isWordLike) {
        tokens.push({ surface, clickable: false, isPunct: true });
        continue;
      }
      const isKr = hasHangul(surface);
      const romaji = isKr ? romanizeKorean(surface) : '';
      tokens.push({
        surface,
        base: surface,
        reading: romaji,
        romaji,
        clickable: true,
        isForeign: isKr,
      });
    }

    // Whole-line Revised Romanization (preserves cross-syllable liaison naturally)
    const readingLine = hasHangul(line) ? romanizeKorean(line) : '';

    return { raw: line, readingLine, tokens };
  });

  return {
    languageCode: 'ko',
    supportsReading: true,
    readingModes: ['romanization'],
    lines,
  };
}

function analyzeChineseLyrics(plainLyrics, languageCode) {
  const seg = new Intl.Segmenter('zh', { granularity: 'word' });
  const rawLines = String(plainLyrics || '').replace(/\r\n/g, '\n').split('\n');

  const lines = rawLines.map((line) => {
    if (!line.trim()) return { raw: '', readingLine: '', tokens: [] };

    const tokens = [];
    const wordPinyins = [];

    for (const part of seg.segment(line)) {
      const surface = part.segment;
      if (/^\s+$/.test(surface)) {
        tokens.push({ surface, clickable: false, isSpace: true });
        continue;
      }
      if (!part.isWordLike) {
        tokens.push({ surface, clickable: false, isPunct: true });
        continue;
      }

      if (hasHan(surface)) {
        const pyArr = pinyin(surface, { type: 'array' });
        const chars = [...surface];
        const ruby = chars.map((ch, idx) => ({
          text: ch,
          rt: hasHan(ch) ? pyArr[idx] || null : null,
        }));
        const joinedPy = pyArr.join('');
        wordPinyins.push(joinedPy);

        tokens.push({
          surface,
          base: surface,
          reading: pyArr.join(' '),
          romaji: joinedPy,
          clickable: true,
          ruby,
        });
      } else {
        wordPinyins.push(surface);
        tokens.push({
          surface,
          base: surface,
          reading: '',
          romaji: '',
          clickable: true,
        });
      }
    }

    const readingLine = wordPinyins.join(' ').trim();
    return { raw: line, readingLine, tokens };
  });

  return {
    languageCode: languageCode || 'zh-CN',
    supportsReading: true,
    readingModes: ['pinyin-ruby', 'pinyin-line'],
    lines,
  };
}

function analyzeGenericLyrics(plainLyrics, languageCode) {
  const locale = /^[a-z]{2}/i.test(languageCode || '') ? languageCode.slice(0, 2) : 'en';
  const seg = new Intl.Segmenter(locale, { granularity: 'word' });
  const rawLines = String(plainLyrics || '').replace(/\r\n/g, '\n').split('\n');

  const lines = rawLines.map((line) => {
    if (!line.trim()) return { raw: '', readingLine: '', tokens: [] };
    const tokens = [];
    for (const part of seg.segment(line)) {
      const surface = part.segment;
      if (/^\s+$/.test(surface)) {
        tokens.push({ surface, clickable: false, isSpace: true });
      } else if (!part.isWordLike) {
        tokens.push({ surface, clickable: false, isPunct: true });
      } else {
        tokens.push({
          surface,
          base: surface,
          reading: '',
          romaji: '',
          clickable: true,
        });
      }
    }
    return { raw: line, readingLine: '', tokens };
  });

  return {
    languageCode: languageCode || 'en',
    supportsReading: false,
    readingModes: [],
    lines,
  };
}

export async function analyzeLyrics(plainLyrics, languageCode) {
  if (!plainLyrics || !plainLyrics.trim()) {
    return { languageCode: languageCode || null, supportsReading: false, readingModes: [], lines: [] };
  }
  if (languageCode === 'ja') {
    return await analyzeJapaneseLyrics(plainLyrics);
  }
  if (languageCode === 'ko') {
    return analyzeKoreanLyrics(plainLyrics);
  }
  if (languageCode && languageCode.startsWith('zh')) {
    return analyzeChineseLyrics(plainLyrics, languageCode);
  }
  return analyzeGenericLyrics(plainLyrics, languageCode);
}

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s*\(Classifier:[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function queryWiktionary(word, langCode) {
  try {
    const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'SpotifyLyricHelper/1.0' } }, 5500);
    if (!res.ok) return null;
    const data = await res.json();

    const shortLang = (langCode || 'en').split('-')[0].toLowerCase();
    const entries = data?.[shortLang] || data?.other || [];
    if (!Array.isArray(entries) || entries.length === 0) return null;

    const senses = [];
    for (const block of entries.slice(0, 3)) {
      const pos = block.partOfSpeech || '';
      const defs = (block.definitions || [])
        .map((d) => stripHtmlTags(d.definition))
        .filter((d) => d && d.length < 180)
        .slice(0, 3);
      if (defs.length) {
        senses.push({ pos: pos ? [pos] : [], definitions: defs, tags: [] });
      }
    }
    return senses.length ? { senses, source: 'Wiktionary' } : null;
  } catch {
    return null;
  }
}

async function queryGoogleDict(word, sourceLang = 'auto') {
  try {
    const sl = sourceLang || 'auto';
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=en&dt=t&dt=bd&dt=rm&q=${encodeURIComponent(word)}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 6500);
    if (!res.ok) return null;
    const data = await res.json();

    const primary = Array.isArray(data?.[0])
      ? data[0]
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim()
      : '';

    const roman = Array.isArray(data?.[0])
      ? data[0].find((seg) => Array.isArray(seg) && typeof seg[3] === 'string' && seg[3])?.[3] || ''
      : '';

    const senses = [];
    if (Array.isArray(data?.[1])) {
      for (const dictGroup of data[1].slice(0, 3)) {
        const pos = typeof dictGroup[0] === 'string' ? dictGroup[0] : '';
        const terms = Array.isArray(dictGroup[1]) ? dictGroup[1].slice(0, 5) : [];
        if (terms.length) {
          senses.push({
            pos: pos ? [pos.charAt(0).toUpperCase() + pos.slice(1)] : [],
            definitions: terms,
            tags: [],
          });
        }
      }
    }

    if (!senses.length && primary) {
      senses.push({ pos: [], definitions: [primary], tags: [] });
    }

    return {
      primary,
      roman,
      senses,
      source: 'Dictionary',
    };
  } catch {
    return null;
  }
}

export async function lookupWordDefinition({ word, base, lang, posHint, readingHint }) {
  const cleanWord = String(word || '').trim();
  const lookupTerm = String(base || cleanWord).trim();
  const langCode = String(lang || 'auto').trim();
  if (!cleanWord) return null;

  const cacheKey = `${langCode}:${lookupTerm}:${cleanWord}`;
  if (definitionCache.has(cacheKey)) {
    return definitionCache.get(cacheKey);
  }

  let result = null;

  if (langCode === 'ja') {
    const jisho = (await queryJisho(lookupTerm)) || (lookupTerm !== cleanWord ? await queryJisho(cleanWord) : null);
    if (jisho && jisho.senses.length) {
      result = {
        word: cleanWord,
        base: lookupTerm,
        reading: jisho.reading || readingHint || '',
        romaji: jisho.romaji || (readingHint ? hiraganaToRomaji(readingHint) : ''),
        jlpt: jisho.jlpt,
        isCommon: jisho.isCommon,
        senses: jisho.senses,
        source: 'Jisho',
      };
    } else {
      const gd = await queryGoogleDict(lookupTerm, 'ja');
      result = {
        word: cleanWord,
        base: lookupTerm,
        reading: readingHint || '',
        romaji: readingHint ? hiraganaToRomaji(readingHint) : gd?.roman || '',
        jlpt: null,
        isCommon: false,
        senses: gd?.senses || [],
        source: gd?.source || 'Dictionary',
      };
    }
  } else if (langCode.startsWith('zh')) {
    const [wikt, gd] = await Promise.all([
      queryWiktionary(cleanWord, 'zh'),
      queryGoogleDict(cleanWord, 'zh-CN'),
    ]);
    const py = hasHan(cleanWord) ? pinyin(cleanWord) : readingHint || '';
    const senses = wikt?.senses?.length ? wikt.senses : gd?.senses || [];
    result = {
      word: cleanWord,
      base: cleanWord,
      reading: py,
      romaji: py,
      jlpt: null,
      isCommon: false,
      senses,
      source: wikt?.senses?.length ? 'Wiktionary' : gd?.source || 'Dictionary',
    };
  } else if (langCode === 'ko') {
    const [gd, wikt] = await Promise.all([
      queryGoogleDict(cleanWord, 'ko'),
      queryWiktionary(cleanWord, 'ko'),
    ]);
    const rom = hasHangul(cleanWord) ? romanizeKorean(cleanWord) : readingHint || '';
    // Prefer Wiktionary if exact match, else Google Dict (handles conjugated Korean forms well!)
    const senses =
      gd?.senses?.length
        ? gd.senses
        : wikt?.senses?.length
        ? wikt.senses
        : [];
    result = {
      word: cleanWord,
      base: cleanWord,
      reading: rom,
      romaji: rom,
      jlpt: null,
      isCommon: false,
      senses,
      source: gd?.senses?.length ? 'Dictionary' : wikt?.source || 'Dictionary',
    };
  } else {
    const [wikt, gd] = await Promise.all([
      queryWiktionary(cleanWord, langCode === 'auto' ? 'en' : langCode),
      langCode !== 'en' ? queryGoogleDict(cleanWord, langCode) : Promise.resolve(null),
    ]);
    const senses = wikt?.senses?.length ? wikt.senses : gd?.senses || [];
    result = {
      word: cleanWord,
      base: lookupTerm,
      reading: readingHint || '',
      romaji: gd?.roman || '',
      jlpt: null,
      isCommon: false,
      senses,
      source: wikt?.senses?.length ? 'Wiktionary' : gd?.source || 'Dictionary',
    };
  }

  if (posHint && result && result.senses.length && !result.senses[0].pos?.length) {
    result.senses[0].pos = [posHint];
  }

  if (definitionCache.size > 500) {
    definitionCache.delete(definitionCache.keys().next().value);
  }
  definitionCache.set(cacheKey, result);
  return result;
}
