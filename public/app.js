const COPY_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CHECK_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

const RECENT_STORAGE_KEY = 'spotify-helper-recent-v1';
const THEME_STORAGE_KEY = 'spotify-helper-theme';
const VOCAB_STORAGE_KEY = 'spotify-helper-vocab-v1';
const MAX_RECENT = 5;

const state = {
  currentTrack: null,
  currentLinks: null,
  currentLyrics: null,
  currentContext: null, // { wikiContext, poeticNotes }
  mode: 'original', // 'original' | 'translated' | 'bilingual' | 'stacked'
  targetLang: 'en',
  translationStyle: 'poetic', // 'poetic' | 'standard'
  showRuby: false, // Furigana (JP) or Pinyin above (ZH)
  showReadingLine: false, // Romaji (JP), Romanization (KR), Pinyin line (ZH)
  translations: new Map(), // key: `${trackId}:${targetLang}:${style}`
  definitions: new Map(), // key: `${lang}:${base}:${word}`
  pendingTranslationKey: null,
  lookupController: null,
  activeWordEl: null,
  activePopoverData: null, // { word, base, reading, romaji, meaning, lineText, lang }
  toastTimer: null,
};

const els = {
  searchSection: document.getElementById('search-section'),
  lookupForm: document.getElementById('lookup-form'),
  urlInput: document.getElementById('spotify-url-input'),
  clearBtn: document.getElementById('clear-input-btn'),
  pasteBtn: document.getElementById('paste-btn'),
  lookupBtn: document.getElementById('lookup-btn'),
  btnLabel: document.querySelector('#lookup-btn .btn-label'),
  btnSpinner: document.querySelector('#lookup-btn .btn-spinner'),
  errorBanner: document.getElementById('error-banner'),
  recentRow: document.getElementById('recent-row'),
  recentList: document.getElementById('recent-list'),
  skeleton: document.getElementById('loading-skeleton'),
  resultSheet: document.getElementById('result-sheet'),
  coverImg: document.getElementById('track-cover'),
  previewBtn: document.getElementById('preview-toggle-btn'),
  previewRing: document.getElementById('preview-ring-progress'),
  previewAudio: document.getElementById('preview-audio'),
  songCopyField: document.getElementById('song-copy-field'),
  artistCopyField: document.getElementById('artist-copy-field'),
  trackTitle: document.getElementById('track-title'),
  trackArtist: document.getElementById('track-artist'),
  copyTitleBtn: document.getElementById('copy-title-btn'),
  copyArtistBtn: document.getElementById('copy-artist-btn'),
  altCopyRow: document.getElementById('alt-copy-row'),
  copyBothBtn: document.getElementById('copy-both-btn'),
  copyAlbumBtn: document.getElementById('copy-album-btn'),
  metaAlbum: document.getElementById('meta-album'),
  metaYear: document.getElementById('meta-year'),
  metaDuration: document.getElementById('meta-duration'),
  metaExplicit: document.getElementById('meta-explicit'),
  // Minimal platform links
  platformLinks: document.getElementById('platform-links'),
  linkSpotify: document.getElementById('link-spotify'),
  linkYoutube: document.getElementById('link-youtube'),
  linkYtmusic: document.getElementById('link-ytmusic'),
  linkApple: document.getElementById('link-apple'),
  linkGenius: document.getElementById('link-genius'),
  // Lyrics toolbar
  lyricsLangBadge: document.getElementById('lyrics-lang-badge'),
  lyricsSourceNote: document.getElementById('lyrics-source-note'),
  lyricsControls: document.getElementById('lyrics-controls'),
  modeOriginalBtn: document.getElementById('mode-original-btn'),
  modeTranslatedBtn: document.getElementById('mode-translated-btn'),
  modeBilingualBtn: document.getElementById('mode-bilingual-btn'),
  modeStackedBtn: document.getElementById('mode-stacked-btn'),
  targetLangSelect: document.getElementById('target-lang-select'),
  copyLyricsBtn: document.getElementById('copy-lyrics-btn'),
  // Reading & Style sub-bar
  lyricsSubbar: document.getElementById('lyrics-subbar'),
  readingToggles: document.getElementById('reading-toggles'),
  toggleRubyBtn: document.getElementById('toggle-ruby-btn'),
  toggleReadingLineBtn: document.getElementById('toggle-reading-line-btn'),
  styleToggles: document.getElementById('style-toggles'),
  stylePoeticBtn: document.getElementById('style-poetic-btn'),
  styleStandardBtn: document.getElementById('style-standard-btn'),
  // Context & Poetic Notes
  contextPanel: document.getElementById('context-panel'),
  contextToggleBtn: document.getElementById('context-toggle-btn'),
  contextPreviewChips: document.getElementById('context-preview-chips'),
  contextBody: document.getElementById('context-body'),
  contextWikiBlock: document.getElementById('context-wiki-block'),
  contextWikiHeading: document.getElementById('context-wiki-heading'),
  contextWikiText: document.getElementById('context-wiki-text'),
  contextWikiLink: document.getElementById('context-wiki-link'),
  contextNotesBlock: document.getElementById('context-notes-block'),
  poeticNotesGrid: document.getElementById('poetic-notes-grid'),
  // Lyrics reader
  translationHintBar: document.getElementById('translation-hint-bar'),
  translationHintText: document.getElementById('translation-hint-text'),
  quickSwitchTranslateBtn: document.getElementById('quick-switch-translate-btn'),
  lyricsBody: document.getElementById('lyrics-body'),
  lyricsEmpty: document.getElementById('lyrics-empty'),
  lyricsEmptyTitle: document.getElementById('lyrics-empty-title'),
  lyricsEmptyDesc: document.getElementById('lyrics-empty-desc'),
  lyricsFallbackLinks: document.getElementById('lyrics-fallback-links'),
  lyricsFooterTip: document.getElementById('lyrics-footer-tip'),
  // Word popover
  wordPopover: document.getElementById('word-popover'),
  popoverWord: document.getElementById('popover-word'),
  popoverReading: document.getElementById('popover-reading'),
  popoverMeta: document.getElementById('popover-meta'),
  popoverBody: document.getElementById('popover-body'),
  popoverCloseBtn: document.getElementById('popover-close-btn'),
  popoverSaveBtn: document.getElementById('popover-save-btn'),
  popoverCopyWordBtn: document.getElementById('popover-copy-word-btn'),
  popoverCopyLineBtn: document.getElementById('popover-copy-line-btn'),
  // Vocab drawer
  vocabDrawerBtn: document.getElementById('vocab-drawer-btn'),
  vocabCountBadge: document.getElementById('vocab-count-badge'),
  vocabBackdrop: document.getElementById('vocab-backdrop'),
  vocabDrawer: document.getElementById('vocab-drawer'),
  vocabDrawerSub: document.getElementById('vocab-drawer-sub'),
  vocabCloseBtn: document.getElementById('vocab-close-btn'),
  vocabList: document.getElementById('vocab-list'),
  exportAnkiBtn: document.getElementById('export-anki-btn'),
  exportCsvBtn: document.getElementById('export-csv-btn'),
  clearVocabBtn: document.getElementById('clear-vocab-btn'),
  // Chrome
  toast: document.getElementById('toast'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  brandHome: document.getElementById('brand-home'),
};

function init() {
  els.searchSection.classList.add('is-empty');
  initCopyIcons();
  renderRecent();
  updateVocabBadge();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const initialTrack = params.get('track') || params.get('url');
  if (initialTrack) {
    const url = /^[A-Za-z0-9]{22}$/.test(initialTrack)
      ? `https://open.spotify.com/track/${initialTrack}`
      : initialTrack;
    els.urlInput.value = url;
    syncClearButton();
    lookupTrack(url, { updateHistory: false });
  }
}

function initCopyIcons() {
  document.querySelectorAll('.copy-btn .copy-btn-icon').forEach((iconEl) => {
    iconEl.innerHTML = COPY_ICON_SVG;
  });
}

function bindEvents() {
  // Theme toggle
  els.themeToggleBtn.addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const next = isDark ? 'light' : 'dark';
    if (next === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  });

  // Brand click resets view cleanly
  els.brandHome.addEventListener('click', (e) => {
    e.preventDefault();
    stopPreview();
    closeWordPopover();
    state.currentTrack = null;
    state.currentLinks = null;
    state.currentLyrics = null;
    state.currentContext = null;
    els.urlInput.value = '';
    syncClearButton();
    hideError();
    els.resultSheet.classList.add('hidden');
    els.skeleton.classList.add('hidden');
    els.searchSection.classList.add('is-empty');
    document.body.classList.remove('has-result');
    window.history.replaceState({}, '', '/');
    els.urlInput.focus();
  });

  // Form submit & input helpers
  els.lookupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    lookupTrack(els.urlInput.value);
  });

  els.urlInput.addEventListener('input', () => {
    syncClearButton();
    hideError();
  });

  els.urlInput.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (looksLikeSpotifyLink(pasted)) {
      setTimeout(() => {
        syncClearButton();
        lookupTrack(els.urlInput.value);
      }, 20);
    }
  });

  els.clearBtn.addEventListener('click', () => {
    els.urlInput.value = '';
    syncClearButton();
    hideError();
    els.urlInput.focus();
  });

  els.pasteBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        showToast('Clipboard is empty');
        return;
      }
      els.urlInput.value = text.trim();
      syncClearButton();
      hideError();
      if (looksLikeSpotifyLink(text)) {
        lookupTrack(text.trim());
      } else {
        els.urlInput.focus();
      }
    } catch {
      showToast('Press Ctrl+V / Cmd+V to paste your link');
      els.urlInput.focus();
    }
  });

  // Sample track chips
  document.querySelectorAll('.sample-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const url = chip.getAttribute('data-url');
      els.urlInput.value = url;
      syncClearButton();
      lookupTrack(url);
    });
  });

  // Copy song / artist rows
  const bindFieldCopy = (fieldEl, btnEl, getValue, label) => {
    const triggerCopy = async (e) => {
      const selection = window.getSelection()?.toString();
      if (e.target !== btnEl && !btnEl.contains(e.target) && selection) return;
      const val = getValue();
      if (!val) return;
      await copyText(val, label);
      flashCopyButton(btnEl);
    };
    fieldEl.addEventListener('click', triggerCopy);
    fieldEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerCopy(e);
      }
    });
  };

  bindFieldCopy(els.songCopyField, els.copyTitleBtn, () => state.currentTrack?.title, 'song title');
  bindFieldCopy(els.artistCopyField, els.copyArtistBtn, () => state.currentTrack?.artistText, 'artist');

  els.copyBothBtn.addEventListener('click', async () => {
    if (!state.currentTrack) return;
    const text = `${state.currentTrack.title} — ${state.currentTrack.artistText}`;
    await copyText(text, 'song & artist');
    flashSubtleButton(els.copyBothBtn, 'Copied');
  });

  els.copyAlbumBtn.addEventListener('click', async () => {
    if (!state.currentTrack?.album) return;
    await copyText(state.currentTrack.album, 'album');
    flashSubtleButton(els.copyAlbumBtn, 'Copied');
  });

  // Lyrics mode switcher
  [els.modeOriginalBtn, els.modeTranslatedBtn, els.modeBilingualBtn, els.modeStackedBtn].forEach((btn) => {
    btn.addEventListener('click', () => {
      setLyricsMode(btn.getAttribute('data-mode'));
    });
  });

  els.quickSwitchTranslateBtn.addEventListener('click', () => {
    setLyricsMode('translated');
  });

  // Target language selector
  els.targetLangSelect.addEventListener('change', () => {
    state.targetLang = els.targetLangSelect.value;
    if (state.mode === 'original') {
      setLyricsMode('translated');
    } else {
      ensureTranslationAndRender();
    }
  });

  // Reading Guide toggles (Idea 1)
  els.toggleRubyBtn.addEventListener('click', () => {
    state.showRuby = !state.showRuby;
    updateSubbarUI();
    rerenderCurrentLyricsView();
  });

  els.toggleReadingLineBtn.addEventListener('click', () => {
    state.showReadingLine = !state.showReadingLine;
    updateSubbarUI();
    rerenderCurrentLyricsView();
  });

  // Translation style toggles (Idea 2: Poetic vs Literal)
  [els.stylePoeticBtn, els.styleStandardBtn].forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-style');
      if (state.translationStyle === nextStyle) return;
      state.translationStyle = nextStyle;
      updateSubbarUI();
      if (state.mode !== 'original') {
        ensureTranslationAndRender();
      }
    });
  });

  // Song context & poetic notes accordion
  els.contextToggleBtn.addEventListener('click', () => {
    const expanded = els.contextToggleBtn.getAttribute('aria-expanded') === 'true';
    els.contextToggleBtn.setAttribute('aria-expanded', String(!expanded));
    els.contextBody.classList.toggle('hidden', expanded);
  });

  // Copy active lyrics
  els.copyLyricsBtn.addEventListener('click', async () => {
    const text = getActiveLyricsTextForCopy();
    if (!text) return;
    const label =
      state.mode === 'original'
        ? 'original lyrics'
        : state.mode === 'translated'
        ? 'translated lyrics'
        : state.mode === 'stacked'
        ? 'stacked lyrics'
        : 'bilingual lyrics';
    await copyText(text, label);
    flashSubtleButton(els.copyLyricsBtn, 'Copied');
  });

  // Word Popover interactions (Idea 3)
  els.popoverCloseBtn.addEventListener('click', closeWordPopover);

  els.popoverCopyWordBtn.addEventListener('click', async () => {
    const d = state.activePopoverData;
    if (!d) return;
    await copyText(d.base || d.word, 'word');
  });

  els.popoverCopyLineBtn.addEventListener('click', async () => {
    const d = state.activePopoverData;
    if (!d?.lineText) return;
    await copyText(d.lineText, 'lyric line');
  });

  els.popoverSaveBtn.addEventListener('click', () => {
    const d = state.activePopoverData;
    if (!d) return;
    toggleSaveVocabWord({
      word: d.base || d.word,
      reading: d.reading || d.romaji || '',
      romaji: d.romaji || '',
      meaning: d.meaning || '',
      lang: d.lang || state.currentLyrics?.languageCode || '',
      songTitle: state.currentTrack?.title || '',
      artist: state.currentTrack?.artistText || '',
    });
    refreshPopoverSaveButton();
    renderPoeticNotesCards();
  });

  // Click outside popover dismisses it
  document.addEventListener('click', (e) => {
    if (els.wordPopover.classList.contains('hidden')) return;
    if (els.wordPopover.contains(e.target)) return;
    if (e.target.closest('.lyric-word')) return;
    closeWordPopover();
  });

  // Vocab Deck Drawer interactions
  els.vocabDrawerBtn.addEventListener('click', openVocabDrawer);
  els.vocabCloseBtn.addEventListener('click', closeVocabDrawer);
  els.vocabBackdrop.addEventListener('click', closeVocabDrawer);
  els.exportAnkiBtn.addEventListener('click', () => exportVocab('tsv'));
  els.exportCsvBtn.addEventListener('click', () => exportVocab('csv'));
  els.clearVocabBtn.addEventListener('click', () => {
    if (!loadVocab().length) return;
    saveVocabList([]);
    renderVocabDrawer();
    updateVocabBadge();
    renderPoeticNotesCards();
    refreshPopoverSaveButton();
    showToast('Cleared vocabulary deck');
  });

  // Audio preview controls
  els.previewBtn.addEventListener('click', togglePreview);
  els.previewAudio.addEventListener('timeupdate', updatePreviewRing);
  els.previewAudio.addEventListener('ended', () => {
    els.previewBtn.classList.remove('is-playing');
    els.previewBtn.setAttribute('aria-label', 'Play 30 second preview');
    setRingProgress(0);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeWordPopover();
      closeVocabDrawer();
      return;
    }
    if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      els.urlInput.focus();
      els.urlInput.select();
    }
  });
}

function looksLikeSpotifyLink(str) {
  return /(?:open\.spotify\.com|spotify\.link|spoti\.fi|spotify:track:)/i.test(str || '');
}

function syncClearButton() {
  els.clearBtn.classList.toggle('hidden', !els.urlInput.value.trim());
}

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove('hidden');
}

function hideError() {
  els.errorBanner.classList.add('hidden');
  els.errorBanner.textContent = '';
}

function setLoading(isLoading) {
  els.lookupBtn.disabled = isLoading;
  els.btnLabel.textContent = isLoading ? 'Loading' : 'Extract';
  els.btnSpinner.classList.toggle('hidden', !isLoading);

  if (isLoading) {
    els.skeleton.classList.remove('hidden');
    els.resultSheet.classList.add('hidden');
  } else {
    els.skeleton.classList.add('hidden');
  }
}

function extractDirectTrackId(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9]{22}$/.test(s)) return s;
  const uriMatch = s.match(/spotify:track:([A-Za-z0-9]{22})/i);
  if (uriMatch) return uriMatch[1];
  const urlMatch = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})/i);
  if (urlMatch) return urlMatch[1];
  return null;
}

async function parseJsonSafe(res) {
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return await res.json();
  }
  const text = await res.text();
  return { error: text?.trim() || `Request failed (HTTP ${res.status}).` };
}

async function lookupTrack(rawUrl, { updateHistory = true } = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    showError('Paste a Spotify song link first (e.g. https://open.spotify.com/track/...).');
    els.urlInput.focus();
    return;
  }

  hideError();
  stopPreview();
  closeWordPopover();

  if (state.lookupController) {
    state.lookupController.abort();
  }
  state.lookupController = new AbortController();

  setLoading(true);

  try {
    const directId = extractDirectTrackId(trimmed);
    const endpoint = directId
      ? `/api/tracks/${encodeURIComponent(directId)}`
      : `/api/track?url=${encodeURIComponent(trimmed)}`;

    const res = await fetch(endpoint, { signal: state.lookupController.signal });
    const data = await parseJsonSafe(res);
    if (!res.ok) {
      throw new Error(data.error || `Could not look up that Spotify track (HTTP ${res.status}).`);
    }

    state.currentTrack = data.track;
    state.currentLinks = data.links || null;
    state.currentLyrics = data.lyrics;
    state.currentContext = null;
    state.mode = 'original';
    state.translationStyle = 'poetic';

    // Default reading toggles cleanly: keep initial reading line off, enable Furigana for Japanese if desired?
    // Keep clean defaults (Furigana off initially, 1-click toggle right above lyrics) so first impression stays calm.
    state.showRuby = false;
    state.showReadingLine = false;

    state.targetLang = data.lyrics?.languageCode === 'en' ? 'ja' : 'en';
    els.targetLangSelect.value = state.targetLang;

    renderTrack(data.track, data.links);
    renderLyricsSection(data.track, data.lyrics);
    resetContextPanel();

    els.searchSection.classList.remove('is-empty');
    document.body.classList.add('has-result');
    els.resultSheet.classList.remove('hidden');

    saveRecent(data.track);
    renderRecent();

    if (updateHistory) {
      window.history.replaceState({}, '', `/?track=${encodeURIComponent(data.track.id)}`);
    }

    // Load song context + poetic notes asynchronously, and prefetch poetic English translation
    if (data.lyrics?.plain) {
      fetchTrackContextAsync(data.track.id);
      if (data.lyrics.isNonEnglish) {
        prefetchTranslation(data.track.id, data.lyrics.plain, 'en', 'poetic');
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    showError(err.message || 'Something went wrong while fetching this track.');
    if (state.currentTrack) {
      els.resultSheet.classList.remove('hidden');
    }
  } finally {
    setLoading(false);
  }
}

function renderTrack(track, links) {
  if (track.dominantColor) {
    const { r, g, b } = track.dominantColor;
    els.resultSheet.style.setProperty('--ambient-r', r);
    els.resultSheet.style.setProperty('--ambient-g', g);
    els.resultSheet.style.setProperty('--ambient-b', b);
  }

  if (track.coverUrl) {
    els.coverImg.src = track.coverUrl;
    els.coverImg.alt = `${track.title} album cover`;
  } else {
    els.coverImg.removeAttribute('src');
    els.coverImg.alt = '';
  }

  if (track.audioPreviewUrl) {
    els.previewAudio.src = track.audioPreviewUrl;
    els.previewBtn.classList.remove('hidden');
    setRingProgress(0);
  } else {
    els.previewBtn.classList.add('hidden');
    els.previewAudio.removeAttribute('src');
  }

  els.trackTitle.textContent = track.title;
  els.trackArtist.textContent = track.artistText;

  // Native script & individual artist copy chips
  els.altCopyRow.innerHTML = '';
  const altChips = [];
  if (track.nativeTitle && track.nativeTitle !== track.title) {
    altChips.push({ prefix: 'Native title', value: track.nativeTitle });
  }
  if (track.nativeArtistText && track.nativeArtistText !== track.artistText) {
    altChips.push({ prefix: 'Native artist', value: track.nativeArtistText });
  }
  if (track.artists.length > 1) {
    track.artists.forEach((artist) => {
      altChips.push({ prefix: 'Artist', value: artist.name });
    });
  }

  if (altChips.length > 0) {
    altChips.forEach((item) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'alt-copy-chip';
      chip.innerHTML = `<span class="chip-prefix">${escapeHtml(item.prefix)}</span><span>${escapeHtml(
        item.value
      )}</span>`;
      chip.addEventListener('click', async () => {
        await copyText(item.value, item.prefix.toLowerCase());
        chip.classList.add('is-copied');
        setTimeout(() => chip.classList.remove('is-copied'), 1400);
      });
      els.altCopyRow.appendChild(chip);
    });
    els.altCopyRow.classList.remove('hidden');
  } else {
    els.altCopyRow.classList.add('hidden');
  }

  if (track.album) {
    els.copyAlbumBtn.classList.remove('hidden');
    els.metaAlbum.textContent = track.album;
  } else {
    els.copyAlbumBtn.classList.add('hidden');
    els.metaAlbum.textContent = '';
  }

  els.metaYear.textContent = track.releaseYear || '';
  els.metaDuration.textContent = track.durationSec ? formatDuration(track.durationSec) : '';
  els.metaExplicit.classList.toggle('hidden', !track.isExplicit);

  // Minimal cross-platform links (Idea 6)
  if (links) {
    els.linkSpotify.href = links.spotify || track.url;
    els.linkYoutube.href = links.youtube;
    els.linkYtmusic.href = links.youtubeMusic;
    els.linkApple.href = links.appleMusic;
    els.linkGenius.href = links.genius;
    els.platformLinks.classList.remove('hidden');
  } else {
    els.linkSpotify.href = track.url;
    els.platformLinks.classList.add('hidden');
  }
}

/* ==========================================================================
   Song Context & Poetic Notes (Idea 2)
   ========================================================================== */

function resetContextPanel() {
  els.contextPanel.classList.add('hidden');
  els.contextToggleBtn.setAttribute('aria-expanded', 'false');
  els.contextBody.classList.add('hidden');
  els.contextPreviewChips.innerHTML = '';
  els.contextWikiBlock.classList.add('hidden');
  els.contextNotesBlock.classList.add('hidden');
  els.poeticNotesGrid.innerHTML = '';
}

async function fetchTrackContextAsync(trackId) {
  try {
    const res = await fetch(`/api/tracks/${encodeURIComponent(trackId)}/context`);
    if (!res.ok) return;
    const data = await parseJsonSafe(res);
    if (state.currentTrack?.id !== trackId) return;
    state.currentContext = data;
    renderContextPanel(data);
    // Re-render lyrics so poetic words get subtle dotted underline cues
    rerenderCurrentLyricsView();
  } catch {
    // Non-critical background enrichment
  }
}

function renderContextPanel(ctx) {
  const hasWiki = Boolean(ctx?.wikiContext?.summary);
  const notes = ctx?.poeticNotes || [];
  if (!hasWiki && notes.length === 0) {
    els.contextPanel.classList.add('hidden');
    return;
  }

  // Build compact preview pills in the collapsed summary bar
  els.contextPreviewChips.innerHTML = '';
  notes.slice(0, 4).forEach((note) => {
    const span = document.createElement('span');
    span.className = 'context-preview-pill';
    span.textContent = note.romaji ? `${note.word} · ${note.romaji}` : note.word;
    els.contextPreviewChips.appendChild(span);
  });
  if (!notes.length && hasWiki) {
    const span = document.createElement('span');
    span.className = 'context-preview-pill';
    span.textContent = ctx.wikiContext.heading;
    els.contextPreviewChips.appendChild(span);
  }

  if (hasWiki) {
    els.contextWikiHeading.textContent = ctx.wikiContext.heading;
    els.contextWikiText.textContent = ctx.wikiContext.summary;
    els.contextWikiLink.href = ctx.wikiContext.url;
    els.contextWikiBlock.classList.remove('hidden');
  } else {
    els.contextWikiBlock.classList.add('hidden');
  }

  if (notes.length > 0) {
    renderPoeticNotesCards();
    els.contextNotesBlock.classList.remove('hidden');
  } else {
    els.contextNotesBlock.classList.add('hidden');
  }

  els.contextPanel.classList.remove('hidden');
}

function renderPoeticNotesCards() {
  const notes = state.currentContext?.poeticNotes || [];
  els.poeticNotesGrid.innerHTML = '';
  notes.forEach((note) => {
    const saved = isWordInVocab(note.word);
    const card = document.createElement('div');
    card.className = 'poetic-note-card';
    const readingDisplay =
      note.reading && note.romaji && note.reading !== note.romaji
        ? `${note.reading} (${note.romaji})`
        : note.reading || note.romaji || '';

    const tagText = note.jlpt ? `JLPT ${note.jlpt}` : note.tags?.[0] || 'Nuance';

    card.innerHTML = `
      <div class="poetic-note-top">
        <span class="poetic-note-word">${escapeHtml(note.word)}</span>
        <span class="poetic-note-reading">${escapeHtml(readingDisplay)}</span>
      </div>
      <p class="poetic-note-meaning">${escapeHtml(note.meaning)}</p>
      <div class="poetic-note-footer">
        <span class="poetic-tag">${escapeHtml(tagText)}</span>
        <button type="button" class="poetic-save-btn ${saved ? 'is-saved' : ''}">
          ${saved ? 'Saved ✓' : '+ Save'}
        </button>
      </div>
    `;

    card.querySelector('.poetic-save-btn').addEventListener('click', () => {
      toggleSaveVocabWord({
        word: note.word,
        reading: note.reading || note.romaji || '',
        romaji: note.romaji || '',
        meaning: note.meaning || '',
        lang: state.currentLyrics?.languageCode || '',
        songTitle: state.currentTrack?.title || '',
        artist: state.currentTrack?.artistText || '',
      });
      renderPoeticNotesCards();
      refreshPopoverSaveButton();
    });

    els.poeticNotesGrid.appendChild(card);
  });
}

/* ==========================================================================
   Lyrics Rendering, Reading Guides & Translation Modes
   ========================================================================== */

function renderLyricsSection(track, lyrics) {
  updateModeTabState();

  const hasLyrics = Boolean(lyrics?.plain && lyrics.plain.trim());

  if (hasLyrics && lyrics.languageName) {
    els.lyricsLangBadge.textContent = lyrics.languageName;
    els.lyricsLangBadge.classList.remove('hidden');
  } else {
    els.lyricsLangBadge.classList.add('hidden');
  }

  if (hasLyrics && lyrics.source) {
    els.lyricsSourceNote.textContent = `via ${lyrics.source}`;
    els.lyricsSourceNote.classList.remove('hidden');
  } else {
    els.lyricsSourceNote.classList.add('hidden');
  }

  els.modeOriginalBtn.textContent =
    hasLyrics && lyrics.languageName ? `Original (${lyrics.languageName})` : 'Original';

  if (!hasLyrics) {
    els.lyricsControls.classList.add('hidden');
    els.lyricsSubbar.classList.add('hidden');
    els.translationHintBar.classList.add('hidden');
    els.lyricsBody.innerHTML = '';
    els.lyricsFooterTip.classList.add('hidden');
    els.lyricsEmpty.classList.remove('hidden');

    if (lyrics?.instrumental) {
      els.lyricsEmptyTitle.textContent = 'Instrumental track';
      els.lyricsEmptyDesc.textContent =
        'This song is listed as instrumental, so there are no lyrics to display.';
      els.lyricsFallbackLinks.innerHTML = '';
    } else {
      els.lyricsEmptyTitle.textContent = 'Lyrics not available in open databases';
      els.lyricsEmptyDesc.textContent =
        'You can still copy the song and artist names above, or look up the lyrics directly:';
      const query = encodeURIComponent(`${track.title} ${track.artistText} lyrics`);
      els.lyricsFallbackLinks.innerHTML = `
        <a href="https://genius.com/search?q=${query}" target="_blank" rel="noopener noreferrer">Search Genius &#8599;</a>
        <a href="https://www.google.com/search?q=${query}" target="_blank" rel="noopener noreferrer">Search Google &#8599;</a>
      `;
    }
    return;
  }

  els.lyricsControls.classList.remove('hidden');
  els.lyricsEmpty.classList.add('hidden');
  els.lyricsFooterTip.classList.remove('hidden');

  updateSubbarUI();
  updateTranslationHintBar();
  renderOriginalLyrics();
}

function updateSubbarUI() {
  const analysis = state.currentLyrics?.analysis;
  const lang = state.currentLyrics?.languageCode || '';
  const supportsReading = Boolean(analysis?.supportsReading);
  const showReadingControls = supportsReading && state.mode !== 'translated';
  const showStyleControls = state.mode !== 'original';

  // Configure language-specific reading pill labels
  if (showReadingControls) {
    if (lang === 'ja') {
      els.toggleRubyBtn.textContent = 'Furigana';
      els.toggleRubyBtn.classList.remove('hidden');
      els.toggleReadingLineBtn.textContent = 'Romaji';
      els.toggleReadingLineBtn.classList.remove('hidden');
    } else if (lang === 'ko') {
      els.toggleRubyBtn.classList.add('hidden');
      els.toggleReadingLineBtn.textContent = 'Romanization';
      els.toggleReadingLineBtn.classList.remove('hidden');
    } else if (lang.startsWith('zh')) {
      els.toggleRubyBtn.textContent = 'Pinyin above';
      els.toggleRubyBtn.classList.remove('hidden');
      els.toggleReadingLineBtn.textContent = 'Pinyin line';
      els.toggleReadingLineBtn.classList.remove('hidden');
    }

    els.toggleRubyBtn.classList.toggle('is-active', state.showRuby);
    els.toggleRubyBtn.setAttribute('aria-pressed', String(state.showRuby));

    const effectiveReadingLine = state.showReadingLine || state.mode === 'stacked';
    els.toggleReadingLineBtn.classList.toggle('is-active', effectiveReadingLine);
    els.toggleReadingLineBtn.setAttribute('aria-pressed', String(effectiveReadingLine));

    els.readingToggles.classList.remove('hidden');
  } else {
    els.readingToggles.classList.add('hidden');
  }

  if (showStyleControls) {
    els.stylePoeticBtn.classList.toggle('active', state.translationStyle === 'poetic');
    els.styleStandardBtn.classList.toggle('active', state.translationStyle === 'standard');
    els.styleToggles.classList.remove('hidden');
  } else {
    els.styleToggles.classList.add('hidden');
  }

  els.lyricsSubbar.classList.toggle('hidden', !showReadingControls && !showStyleControls);
}

function updateTranslationHintBar() {
  const lyrics = state.currentLyrics;
  if (!lyrics?.plain || !lyrics.isNonEnglish || state.mode !== 'original') {
    els.translationHintBar.classList.add('hidden');
    return;
  }
  const targetLabel = els.targetLangSelect.options[els.targetLangSelect.selectedIndex]?.text || 'English';
  els.translationHintText.textContent = `${lyrics.languageName} lyrics detected — switch to poetic translation or toggle reading guides anytime.`;
  els.quickSwitchTranslateBtn.textContent = `Switch to ${targetLabel} →`;
  els.translationHintBar.classList.remove('hidden');
}

function updateModeTabState() {
  const tabs = [
    { el: els.modeOriginalBtn, mode: 'original' },
    { el: els.modeTranslatedBtn, mode: 'translated' },
    { el: els.modeBilingualBtn, mode: 'bilingual' },
    { el: els.modeStackedBtn, mode: 'stacked' },
  ];
  tabs.forEach(({ el, mode }) => {
    const active = state.mode === mode;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', String(active));
  });
}

function setLyricsMode(nextMode) {
  if (!state.currentLyrics?.plain) return;
  closeWordPopover();
  state.mode = nextMode;
  updateModeTabState();
  updateSubbarUI();
  updateTranslationHintBar();

  if (nextMode === 'original') {
    renderOriginalLyrics();
    return;
  }
  ensureTranslationAndRender();
}

function rerenderCurrentLyricsView() {
  if (!state.currentLyrics?.plain) return;
  if (state.mode === 'original') {
    renderOriginalLyrics();
    return;
  }
  const key = `${state.currentTrack?.id}:${state.targetLang}:${state.translationStyle}`;
  const cached = state.translations.get(key);
  if (cached) {
    renderTranslatedView(cached);
  }
}

async function prefetchTranslation(trackId, text, targetLang, style = 'poetic') {
  const key = `${trackId}:${targetLang}:${style}`;
  if (state.translations.has(key)) return;
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackId, text, targetLang, style }),
    });
    if (!res.ok) return;
    const data = await parseJsonSafe(res);
    if (!data?.translatedText) return;
    state.translations.set(key, data);
    if (
      state.currentTrack?.id === trackId &&
      state.targetLang === targetLang &&
      state.translationStyle === style &&
      state.mode !== 'original'
    ) {
      renderTranslatedView(data);
    }
  } catch {}
}

async function ensureTranslationAndRender() {
  const track = state.currentTrack;
  const lyrics = state.currentLyrics;
  if (!track || !lyrics?.plain) return;

  const targetLang = state.targetLang;
  const style = state.translationStyle;
  const key = `${track.id}:${targetLang}:${style}`;

  if (state.translations.has(key)) {
    renderTranslatedView(state.translations.get(key));
    return;
  }

  const targetLabel = els.targetLangSelect.options[els.targetLangSelect.selectedIndex]?.text || targetLang;
  state.pendingTranslationKey = key;
  els.lyricsBody.classList.remove('has-ruby');
  els.lyricsBody.innerHTML = `
    <div class="lyrics-translating">
      <div class="translating-label">
        <span class="btn-spinner" aria-hidden="true"></span>
        Translating lyrics into ${escapeHtml(targetLabel)} (${style === 'poetic' ? 'poetic' : 'literal'})...
      </div>
      <div class="skeleton-box skeleton-line w-75"></div>
      <div class="skeleton-box skeleton-line w-60"></div>
      <div class="skeleton-box skeleton-line w-80"></div>
      <div class="skeleton-box skeleton-line w-55"></div>
    </div>
  `;

  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackId: track.id,
        text: lyrics.plain,
        targetLang,
        style,
      }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok) {
      throw new Error(data.error || `Translation failed (HTTP ${res.status}).`);
    }
    state.translations.set(key, data);

    if (state.pendingTranslationKey === key && state.currentTrack?.id === track.id && state.mode !== 'original') {
      renderTranslatedView(data);
    }
  } catch (err) {
    if (state.pendingTranslationKey !== key) return;
    els.lyricsBody.innerHTML = `
      <div class="lyrics-empty">
        <p class="empty-title">Could not translate lyrics right now</p>
        <p class="empty-desc">${escapeHtml(err.message || 'Please try again in a moment.')}</p>
        <button type="button" id="retry-translate-btn" class="subtle-action-btn">Try again</button>
      </div>
    `;
    document.getElementById('retry-translate-btn')?.addEventListener('click', ensureTranslationAndRender);
  }
}

function getPoeticWordSet() {
  const notes = state.currentContext?.poeticNotes || [];
  return new Set(notes.map((n) => n.word));
}

/**
 * Render a single tokenized original lyric line with interactive clickable words
 * and optional ruby (Furigana / Pinyin above) annotations.
 */
function buildInteractiveLineFragment(analyzedLine, rawFallback, poeticWordSet) {
  const frag = document.createDocumentFragment();
  const tokens = analyzedLine?.tokens;

  if (!tokens || !tokens.length) {
    frag.appendChild(document.createTextNode(rawFallback || ''));
    return frag;
  }

  const lineText = analyzedLine.raw || rawFallback || '';

  tokens.forEach((tk) => {
    if (!tk.clickable) {
      frag.appendChild(document.createTextNode(tk.surface));
      return;
    }

    const span = document.createElement('span');
    span.className = 'lyric-word';
    if (poeticWordSet.has(tk.base) || poeticWordSet.has(tk.surface)) {
      span.classList.add('is-poetic-word');
    }

    if (state.showRuby && Array.isArray(tk.ruby) && tk.ruby.some((seg) => seg.rt)) {
      tk.ruby.forEach((seg) => {
        if (seg.rt) {
          const ruby = document.createElement('ruby');
          ruby.textContent = seg.text;
          const rt = document.createElement('rt');
          rt.textContent = seg.rt;
          ruby.appendChild(rt);
          span.appendChild(ruby);
        } else {
          span.appendChild(document.createTextNode(seg.text));
        }
      });
    } else {
      span.textContent = tk.surface;
    }

    span.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.getSelection()?.toString()) return;
      openWordPopover(span, tk, lineText);
    });

    frag.appendChild(span);
  });

  return frag;
}

function renderOriginalLyrics() {
  const analysis = state.currentLyrics?.analysis;
  const origLines = (state.currentLyrics?.plain || '').replace(/\r\n/g, '\n').split('\n');
  const analyzedLines = analysis?.lines || [];
  const poeticWords = getPoeticWordSet();

  els.lyricsBody.classList.toggle('has-ruby', state.showRuby && Boolean(analysis?.supportsReading));

  const frag = document.createDocumentFragment();
  let stanzaEl = document.createElement('div');
  stanzaEl.className = 'lyric-stanza';

  origLines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (stanzaEl.childElementCount > 0) {
        frag.appendChild(stanzaEl);
        stanzaEl = document.createElement('div');
        stanzaEl.className = 'lyric-stanza';
      }
      return;
    }

    const aLine = analyzedLines[idx];
    const lineWrap = document.createElement('div');
    lineWrap.className = 'lyric-line-wrap';

    const mainLine = document.createElement('div');
    mainLine.appendChild(buildInteractiveLineFragment(aLine, trimmed, poeticWords));
    lineWrap.appendChild(mainLine);

    if (state.showReadingLine && aLine?.readingLine) {
      const sub = document.createElement('span');
      sub.className = 'reading-subline';
      sub.textContent = aLine.readingLine;
      lineWrap.appendChild(sub);
    }

    stanzaEl.appendChild(lineWrap);
  });

  if (stanzaEl.childElementCount > 0) {
    frag.appendChild(stanzaEl);
  }

  els.lyricsBody.innerHTML = '';
  els.lyricsBody.appendChild(frag);
}

function renderTranslatedView(translationData) {
  if (state.mode === 'translated') {
    els.lyricsBody.classList.remove('has-ruby');
    renderTranslatedSingleColumn(translationData);
  } else if (state.mode === 'bilingual') {
    renderBilingualLyrics(translationData);
  } else if (state.mode === 'stacked') {
    renderStackedLyrics(translationData);
  }
}

function renderTranslatedSingleColumn(translationData) {
  const transLines = (translationData.translatedText || '').replace(/\r\n/g, '\n').split('\n');
  const lineNotes = state.translationStyle === 'poetic' ? translationData.lineNotes || {} : {};
  const frag = document.createDocumentFragment();
  let stanzaEl = document.createElement('div');
  stanzaEl.className = 'lyric-stanza';

  transLines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (stanzaEl.childElementCount > 0) {
        frag.appendChild(stanzaEl);
        stanzaEl = document.createElement('div');
        stanzaEl.className = 'lyric-stanza';
      }
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'lyric-line-wrap';
    wrap.title = 'Click to copy line';

    const textEl = document.createElement('div');
    textEl.textContent = trimmed;
    wrap.appendChild(textEl);

    if (lineNotes[idx]?.length) {
      const n = lineNotes[idx][0];
      const noteEl = document.createElement('span');
      noteEl.className = 'line-nuance-note';
      noteEl.innerHTML = `<strong>${escapeHtml(n.word)}</strong> ${escapeHtml(
        n.meaning.split(';')[0]
      )}`;
      wrap.appendChild(noteEl);
    }

    wrap.addEventListener('click', async () => {
      if (window.getSelection()?.toString()) return;
      await copyText(trimmed, 'lyric line');
      wrap.classList.add('is-line-copied');
      setTimeout(() => wrap.classList.remove('is-line-copied'), 900);
    });

    stanzaEl.appendChild(wrap);
  });

  if (stanzaEl.childElementCount > 0) {
    frag.appendChild(stanzaEl);
  }

  els.lyricsBody.innerHTML = '';
  els.lyricsBody.appendChild(frag);
}

function renderBilingualLyrics(translationData) {
  const analysis = state.currentLyrics?.analysis;
  const analyzedLines = analysis?.lines || [];
  const origLines = (state.currentLyrics?.plain || '').replace(/\r\n/g, '\n').split('\n');
  const transLines = (translationData.translatedText || '').replace(/\r\n/g, '\n').split('\n');
  const poeticWords = getPoeticWordSet();
  const count = Math.max(origLines.length, transLines.length);

  els.lyricsBody.classList.toggle('has-ruby', state.showRuby && Boolean(analysis?.supportsReading));

  const frag = document.createDocumentFragment();
  const header = document.createElement('div');
  header.className = 'bilingual-header';
  const origLabel = state.currentLyrics?.languageName || 'Original';
  const transLabel = `${translationData.targetLangName || 'Translated'}${
    state.translationStyle === 'poetic' ? ' · Poetic' : ' · Literal'
  }`;
  header.innerHTML = `<span>${escapeHtml(origLabel)}</span><span>${escapeHtml(transLabel)}</span>`;
  frag.appendChild(header);

  let currentStanza = document.createElement('div');
  currentStanza.className = 'lyric-stanza';

  for (let i = 0; i < count; i++) {
    const orig = (origLines[i] || '').trim();
    const trans = (transLines[i] || '').trim();

    if (!orig && !trans) {
      if (currentStanza.childElementCount > 0) {
        frag.appendChild(currentStanza);
        currentStanza = document.createElement('div');
        currentStanza.className = 'lyric-stanza';
      }
      continue;
    }

    const row = document.createElement('div');
    row.className = 'bilingual-pair';

    const origCol = document.createElement('div');
    origCol.className = 'bilingual-orig';
    const aLine = analyzedLines[i];
    origCol.appendChild(buildInteractiveLineFragment(aLine, orig, poeticWords));
    if (state.showReadingLine && aLine?.readingLine) {
      const sub = document.createElement('span');
      sub.className = 'reading-subline';
      sub.textContent = aLine.readingLine;
      origCol.appendChild(sub);
    }

    const transCol = document.createElement('div');
    transCol.className = 'bilingual-trans';
    transCol.textContent = trans;
    transCol.title = 'Click to copy line pair';
    transCol.addEventListener('click', async () => {
      if (window.getSelection()?.toString()) return;
      const combined = orig && trans && orig !== trans ? `${orig}\n${trans}` : orig || trans;
      await copyText(combined, 'lyric line');
      row.classList.add('is-line-copied');
      setTimeout(() => row.classList.remove('is-line-copied'), 900);
    });

    row.appendChild(origCol);
    row.appendChild(transCol);
    currentStanza.appendChild(row);
  }

  if (currentStanza.childElementCount > 0) {
    frag.appendChild(currentStanza);
  }

  els.lyricsBody.innerHTML = '';
  els.lyricsBody.appendChild(frag);
}

function renderStackedLyrics(translationData) {
  const analysis = state.currentLyrics?.analysis;
  const analyzedLines = analysis?.lines || [];
  const origLines = (state.currentLyrics?.plain || '').replace(/\r\n/g, '\n').split('\n');
  const transLines = (translationData.translatedText || '').replace(/\r\n/g, '\n').split('\n');
  const poeticWords = getPoeticWordSet();
  const count = Math.max(origLines.length, transLines.length);

  els.lyricsBody.classList.toggle('has-ruby', state.showRuby && Boolean(analysis?.supportsReading));

  const frag = document.createDocumentFragment();
  let currentStanza = document.createElement('div');
  currentStanza.className = 'lyric-stanza';

  for (let i = 0; i < count; i++) {
    const orig = (origLines[i] || '').trim();
    const trans = (transLines[i] || '').trim();
    const aLine = analyzedLines[i];

    if (!orig && !trans) {
      if (currentStanza.childElementCount > 0) {
        frag.appendChild(currentStanza);
        currentStanza = document.createElement('div');
        currentStanza.className = 'lyric-stanza';
      }
      continue;
    }

    const block = document.createElement('div');
    block.className = 'stacked-block';

    const origEl = document.createElement('div');
    origEl.className = 'stacked-orig';
    origEl.appendChild(buildInteractiveLineFragment(aLine, orig, poeticWords));
    block.appendChild(origEl);

    if (aLine?.readingLine) {
      const readEl = document.createElement('div');
      readEl.className = 'stacked-reading';
      readEl.textContent = aLine.readingLine;
      block.appendChild(readEl);
    }

    if (trans) {
      const transEl = document.createElement('div');
      transEl.className = 'stacked-trans';
      transEl.textContent = trans;
      block.appendChild(transEl);
    }

    currentStanza.appendChild(block);
  }

  if (currentStanza.childElementCount > 0) {
    frag.appendChild(currentStanza);
  }

  els.lyricsBody.innerHTML = '';
  els.lyricsBody.appendChild(frag);
}

function getActiveLyricsTextForCopy() {
  if (!state.currentLyrics?.plain) return '';
  if (state.mode === 'original') {
    if (!state.showReadingLine || !state.currentLyrics.analysis?.lines?.length) {
      return state.currentLyrics.plain;
    }
    return state.currentLyrics.analysis.lines
      .map((l) => (l.raw ? (l.readingLine ? `${l.raw}\n${l.readingLine}` : l.raw) : ''))
      .join('\n');
  }

  const key = `${state.currentTrack?.id}:${state.targetLang}:${state.translationStyle}`;
  const translation = state.translations.get(key);
  if (!translation) return state.currentLyrics.plain;

  if (state.mode === 'translated') {
    return translation.translatedText;
  }

  const origLines = state.currentLyrics.plain.replace(/\r\n/g, '\n').split('\n');
  const transLines = translation.translatedText.replace(/\r\n/g, '\n').split('\n');
  const analyzedLines = state.currentLyrics.analysis?.lines || [];
  const out = [];
  const count = Math.max(origLines.length, transLines.length);

  for (let i = 0; i < count; i++) {
    const o = (origLines[i] || '').trim();
    const r = (analyzedLines[i]?.readingLine || '').trim();
    const t = (transLines[i] || '').trim();
    if (!o && !t) {
      out.push('');
    } else {
      const parts = [];
      if (o) parts.push(o);
      if ((state.mode === 'stacked' || state.showReadingLine) && r) parts.push(r);
      if (t && t !== o) parts.push(t);
      out.push(parts.join('\n'));
    }
  }
  return out.join('\n').trim();
}

/* ==========================================================================
   Word Tap-to-Define Popover (Idea 3)
   ========================================================================== */

async function openWordPopover(wordEl, token, lineText) {
  if (state.activeWordEl) {
    state.activeWordEl.classList.remove('is-active-word');
  }
  state.activeWordEl = wordEl;
  wordEl.classList.add('is-active-word');

  const lang = state.currentLyrics?.languageCode || 'auto';
  const word = token.surface;
  const base = token.base || word;
  const reading = token.reading || '';
  const romaji = token.romaji || '';

  state.activePopoverData = {
    word,
    base,
    reading,
    romaji,
    meaning: '',
    lineText,
    lang,
  };

  els.popoverWord.textContent = base !== word ? `${word} → ${base}` : word;
  els.popoverReading.textContent =
    reading && romaji && reading !== romaji ? `${reading} · ${romaji}` : reading || romaji || '';
  els.popoverMeta.innerHTML = token.pos
    ? `<span class="popover-badge">${escapeHtml(token.pos)}</span>`
    : '';
  els.popoverBody.innerHTML = `<span class="translating-label"><span class="btn-spinner"></span> Looking up definition...</span>`;

  els.popoverSaveBtn.disabled = true;
  refreshPopoverSaveButton();
  positionPopover(wordEl);
  els.wordPopover.classList.remove('hidden');

  const cacheKey = `${lang}:${base}:${word}`;
  let def = state.definitions.get(cacheKey);
  if (!def) {
    try {
      const params = new URLSearchParams({
        word,
        base,
        lang,
        pos: token.pos || '',
        reading,
      });
      const res = await fetch(`/api/define?${params.toString()}`);
      def = await parseJsonSafe(res);
      if (res.ok && def) {
        state.definitions.set(cacheKey, def);
      }
    } catch {
      def = null;
    }
  }

  // Ensure user hasn't clicked a different word while fetching
  if (state.activeWordEl !== wordEl) return;

  els.popoverSaveBtn.disabled = false;

  if (!def || !def.senses?.length) {
    els.popoverBody.innerHTML = `<p style="margin:0;color:var(--ink-muted)">No dictionary entry found for this token.</p>`;
    return;
  }

  const bestReading = def.reading || reading;
  const bestRomaji = def.romaji || romaji;
  const primaryMeaning = def.senses[0].definitions.slice(0, 3).join('; ');

  state.activePopoverData.reading = bestReading;
  state.activePopoverData.romaji = bestRomaji;
  state.activePopoverData.meaning = primaryMeaning;

  els.popoverReading.textContent =
    bestReading && bestRomaji && bestReading !== bestRomaji
      ? `${bestReading} · ${bestRomaji}`
      : bestReading || bestRomaji || '';

  const badges = [];
  if (def.jlpt) badges.push(`<span class="popover-badge is-accent">JLPT ${escapeHtml(def.jlpt)}</span>`);
  if (def.isCommon) badges.push(`<span class="popover-badge">Common</span>`);
  if (def.source) badges.push(`<span class="popover-badge">${escapeHtml(def.source)}</span>`);
  els.popoverMeta.innerHTML = badges.join('');

  els.popoverBody.innerHTML = def.senses
    .slice(0, 3)
    .map((sense) => {
      const posLabel = sense.pos?.length ? `<span class="popover-pos">${escapeHtml(sense.pos[0])}</span>` : '';
      return `<div class="popover-sense">${posLabel}<span class="popover-defs">${escapeHtml(
        sense.definitions.join('; ')
      )}</span></div>`;
    })
    .join('');

  refreshPopoverSaveButton();
  positionPopover(wordEl);
}

function positionPopover(anchorEl) {
  if (window.innerWidth <= 680) return; // Mobile uses bottom sheet styling via CSS
  const rect = anchorEl.getBoundingClientRect();
  const popWidth = 330;
  const margin = 12;

  let left = rect.left;
  if (left + popWidth > window.innerWidth - margin) {
    left = window.innerWidth - popWidth - margin;
  }
  if (left < margin) left = margin;

  // Prefer below word; flip above if near bottom
  const approxHeight = els.wordPopover.offsetHeight || 220;
  let top = rect.bottom + 8;
  if (top + approxHeight > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - approxHeight - 8);
  }

  els.wordPopover.style.left = `${Math.round(left)}px`;
  els.wordPopover.style.top = `${Math.round(top)}px`;
}

function closeWordPopover() {
  els.wordPopover.classList.add('hidden');
  if (state.activeWordEl) {
    state.activeWordEl.classList.remove('is-active-word');
    state.activeWordEl = null;
  }
  state.activePopoverData = null;
}

function refreshPopoverSaveButton() {
  const d = state.activePopoverData;
  if (!d) return;
  const saved = isWordInVocab(d.base || d.word);
  els.popoverSaveBtn.textContent = saved ? 'Saved in Vocab ✓' : '+ Save to Vocab';
  els.popoverSaveBtn.classList.toggle('is-saved', saved);
}

/* ==========================================================================
   Vocabulary Deck (localStorage + Anki TSV / CSV Export)
   ========================================================================== */

function loadVocab() {
  try {
    const raw = localStorage.getItem(VOCAB_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveVocabList(list) {
  try {
    localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(list));
  } catch {}
}

function isWordInVocab(word) {
  return loadVocab().some((item) => item.word === word);
}

function toggleSaveVocabWord(entry) {
  const list = loadVocab();
  const idx = list.findIndex((item) => item.word === entry.word);
  if (idx >= 0) {
    list.splice(idx, 1);
    saveVocabList(list);
    updateVocabBadge();
    renderVocabDrawer();
    showToast(`Removed "${entry.word}" from Vocab`);
    return false;
  }
  list.unshift({
    ...entry,
    savedAt: Date.now(),
  });
  saveVocabList(list);
  updateVocabBadge();
  renderVocabDrawer();
  showToast(`Saved "${entry.word}" to Vocab`);
  return true;
}

function updateVocabBadge() {
  const count = loadVocab().length;
  els.vocabCountBadge.textContent = String(count);
  els.vocabCountBadge.classList.toggle('hidden', count === 0);
}

function openVocabDrawer() {
  renderVocabDrawer();
  els.vocabBackdrop.classList.remove('hidden');
  els.vocabDrawer.classList.remove('hidden');
}

function closeVocabDrawer() {
  els.vocabBackdrop.classList.add('hidden');
  els.vocabDrawer.classList.add('hidden');
}

function renderVocabDrawer() {
  const items = loadVocab();
  els.vocabDrawerSub.textContent = `${items.length} saved ${items.length === 1 ? 'word' : 'words'}`;

  if (!items.length) {
    els.vocabList.innerHTML = `
      <div class="vocab-empty-state">
        No words saved yet.<br />
        Click any word in the lyrics or Poetic Notes to see its definition and save it here for Anki/CSV export.
      </div>
    `;
    return;
  }

  els.vocabList.innerHTML = '';
  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'vocab-item';
    const readingText =
      item.reading && item.romaji && item.reading !== item.romaji
        ? `${item.reading} (${item.romaji})`
        : item.reading || item.romaji || '';

    row.innerHTML = `
      <div class="vocab-item-top">
        <div>
          <span class="vocab-item-word">${escapeHtml(item.word)}</span>
          <span class="vocab-item-reading">${escapeHtml(readingText)}</span>
        </div>
        <button type="button" class="vocab-remove-btn" aria-label="Remove ${escapeHtml(item.word)}">Remove</button>
      </div>
      <div class="vocab-item-meaning">${escapeHtml(item.meaning || '—')}</div>
      ${
        item.songTitle
          ? `<div class="vocab-item-song">From ${escapeHtml(item.songTitle)}${
              item.artist ? ` · ${escapeHtml(item.artist)}` : ''
            }</div>`
          : ''
      }
    `;

    row.querySelector('.vocab-remove-btn').addEventListener('click', () => {
      const next = loadVocab().filter((x) => x.word !== item.word);
      saveVocabList(next);
      updateVocabBadge();
      renderVocabDrawer();
      renderPoeticNotesCards();
      refreshPopoverSaveButton();
    });

    els.vocabList.appendChild(row);
  });
}

function exportVocab(format) {
  const items = loadVocab();
  if (!items.length) {
    showToast('Save some words first to export');
    return;
  }

  let content = '';
  let filename = '';
  let mime = '';

  if (format === 'tsv') {
    // Anki-ready tab-separated: Front (Word) \t Back (Reading + Meaning) \t Tags
    const cleanTsv = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
    content = items
      .map((item) => {
        const reading =
          item.reading && item.romaji && item.reading !== item.romaji
            ? `${item.reading} (${item.romaji})`
            : item.reading || item.romaji || '';
        const back = reading ? `${reading} — ${item.meaning}` : item.meaning;
        const tag = ['spotify-lyrics', item.lang || 'music'].filter(Boolean).join(' ');
        return `${cleanTsv(item.word)}\t${cleanTsv(back)}\t${cleanTsv(tag)}`;
      })
      .join('\n');
    filename = 'spotify-vocab-anki.tsv';
    mime = 'text/tab-separated-values;charset=utf-8';
  } else {
    const csvEscape = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    const header = ['Word', 'Reading', 'Romaji', 'Meaning', 'Language', 'Song', 'Artist'].join(',');
    const rows = items.map((i) =>
      [i.word, i.reading, i.romaji, i.meaning, i.lang, i.songTitle, i.artist].map(csvEscape).join(',')
    );
    content = [header, ...rows].join('\n');
    filename = 'spotify-vocab.csv';
    mime = 'text/csv;charset=utf-8';
  }

  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Exported ${items.length} words (${format.toUpperCase()})`);
}

/* ==========================================================================
   Clipboard & Visual Confirmation
   ========================================================================== */

async function copyText(text, label = 'text') {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopyText(text);
    }
    const preview = text.length > 36 ? `${text.slice(0, 36)}…` : text;
    showToast(text.includes('\n') ? `Copied ${label}` : `Copied "${preview}"`);
  } catch {
    fallbackCopyText(text);
    showToast(`Copied ${label}`);
  }
}

function fallbackCopyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(ta);
  }
}

function flashCopyButton(btnEl) {
  const iconEl = btnEl.querySelector('.copy-btn-icon');
  const labelEl = btnEl.querySelector('.copy-btn-label');
  btnEl.classList.add('is-copied');
  if (iconEl) iconEl.innerHTML = CHECK_ICON_SVG;
  if (labelEl) labelEl.textContent = 'Copied';

  clearTimeout(btnEl._copyTimer);
  btnEl._copyTimer = setTimeout(() => {
    btnEl.classList.remove('is-copied');
    if (iconEl) iconEl.innerHTML = COPY_ICON_SVG;
    if (labelEl) labelEl.textContent = 'Copy';
  }, 1600);
}

function flashSubtleButton(btnEl, copiedLabel) {
  if (!btnEl.dataset.origLabel) {
    btnEl.dataset.origLabel = btnEl.textContent;
  }
  btnEl.classList.add('is-copied');
  btnEl.textContent = copiedLabel;

  clearTimeout(btnEl._copyTimer);
  btnEl._copyTimer = setTimeout(() => {
    btnEl.classList.remove('is-copied');
    btnEl.textContent = btnEl.dataset.origLabel;
  }, 1600);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 2100);
}

/* ==========================================================================
   Audio Preview
   ========================================================================== */

function togglePreview() {
  if (!els.previewAudio.src) return;
  if (els.previewAudio.paused) {
    els.previewAudio
      .play()
      .then(() => {
        els.previewBtn.classList.add('is-playing');
        els.previewBtn.setAttribute('aria-label', 'Pause preview');
      })
      .catch(() => {
        showToast('Could not play audio preview');
      });
  } else {
    els.previewAudio.pause();
    els.previewBtn.classList.remove('is-playing');
    els.previewBtn.setAttribute('aria-label', 'Play 30 second preview');
  }
}

function stopPreview() {
  els.previewAudio.pause();
  els.previewAudio.currentTime = 0;
  els.previewBtn.classList.remove('is-playing');
  els.previewBtn.setAttribute('aria-label', 'Play 30 second preview');
  setRingProgress(0);
}

function updatePreviewRing() {
  const { currentTime, duration } = els.previewAudio;
  if (!duration || !Number.isFinite(duration)) return;
  setRingProgress(currentTime / duration);
}

function setRingProgress(fraction) {
  const circumference = 2 * Math.PI * 15.5;
  const clamped = Math.max(0, Math.min(1, fraction));
  els.previewRing.style.strokeDashoffset = String(circumference * (1 - clamped));
}

/* ==========================================================================
   Recent History
   ========================================================================== */

function loadRecent() {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecent(track) {
  try {
    const list = loadRecent().filter((item) => item.id !== track.id);
    list.unshift({
      id: track.id,
      title: track.title,
      artistText: track.artistText,
      url: track.url,
      coverUrl: track.coverUrl,
    });
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {}
}

function renderRecent() {
  const items = loadRecent();
  if (!items.length) {
    els.recentRow.classList.add('hidden');
    return;
  }
  els.recentList.innerHTML = '';
  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-chip';
    btn.innerHTML = `${
      item.coverUrl ? `<img src="${escapeHtml(item.coverUrl)}" alt="" loading="lazy" />` : ''
    }<span>${escapeHtml(item.title)} · ${escapeHtml(item.artistText)}</span>`;
    btn.addEventListener('click', () => {
      els.urlInput.value = item.url;
      syncClearButton();
      lookupTrack(item.url);
    });
    els.recentList.appendChild(btn);
  });
  els.recentRow.classList.remove('hidden');
}

function formatDuration(totalSec) {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

init();
