(() => {
  'use strict';

  const FEED_PUBLIC_URL = 'https://kafka2306.github.io/nlm/feed.xml';
  const PAGE_PUBLIC_URL = 'https://kafka2306.github.io/nlm/';
  const STORAGE_PROGRESS_KEY = 'kafka_nlm_progress_v1';
  const STORAGE_PREFS_KEY = 'kafka_nlm_prefs_v1';
  const PAGE_SIZE = 24;

  const FORMAT_META = {
    debate: { label: '対話 Debate', angle: '賛否と対立軸を比較' },
    critique: { label: '批評 Critique', angle: '前提と検証境界を吟味' },
    deep_dive: { label: '深掘り Deep Dive', angle: '構造と仕組みを体系化' },
    brief: { label: '要点 Brief', angle: '短時間で要点を把握' },
  };

  const state = {
    episodes: [],
    filtered: [],
    heroId: null,
    curatedIds: [],
    selectedId: null,
    playingId: null,
    seriesFilter: 'structured', // 'structured' | 'all'
    formatFilter: 'all', // 'all' | 'debate' | 'critique' | 'deep_dive' | 'brief'
    shortOnly: false,
    searchQuery: '',
    visibleLimit: PAGE_SIZE,
    qrMode: 'rss', // 'rss' | 'episode'
    lastQrTrigger: null,
    progressMap: loadJsonStorage(STORAGE_PROGRESS_KEY, {}),
    prefs: loadJsonStorage(STORAGE_PREFS_KEY, {
      speed: 1,
      volume: 1,
      muted: false,
      autoNext: false,
      lastEpisodeId: null,
    }),
    isSeeking: false,
    lastSavedTime: 0,
    audioUnavailable: false,
    toastTimer: null,
  };

  const dom = {};

  document.addEventListener('DOMContentLoaded', init);

  function cacheDom() {
    const ids = [
      'live-toast',
      'metric-total',
      'metric-structured',
      'metric-latest-date',
      'feed-status-state',
      'hero-section',
      'hero-format-badge',
      'hero-date',
      'hero-duration',
      'hero-source-count',
      'hero-heading',
      'hero-thesis',
      'hero-hook',
      'hero-play-btn',
      'hero-play-label',
      'hero-notes-btn',
      'hero-share-btn',
      'hero-resume-note',
      'curated',
      'curated-grid',
      'episode-detail',
      'detail-series-badge',
      'detail-format-badge',
      'detail-date',
      'detail-duration',
      'detail-size',
      'detail-title',
      'detail-play-btn',
      'detail-play-label',
      'detail-copy-link',
      'detail-open-qr',
      'detail-permalink-line',
      'detail-body',
      'catalog',
      'catalog-count',
      'tab-series-structured',
      'tab-series-all',
      'catalog-search',
      'filter-short-btn',
      'filter-reset-btn',
      'catalog-empty',
      'empty-reset-btn',
      'empty-all-btn',
      'catalog-list',
      'catalog-pagination',
      'load-more-btn',
      'header-copy-rss',
      'rail-copy-rss',
      'rail-open-qr',
      'sub-copy-rss',
      'sub-open-qr',
      'sticky-player',
      'audio-el',
      'player-status-badge',
      'player-title-btn',
      'player-title',
      'player-back-15',
      'player-play-toggle',
      'player-play-icon',
      'player-play-text',
      'player-fwd-30',
      'player-current',
      'player-seek',
      'player-total',
      'player-speed',
      'player-autonext',
      'player-mute',
      'player-volume',
      'player-error-bar',
      'player-error-msg',
      'player-retry-btn',
      'player-direct-audio',
      'qr-backdrop',
      'qr-dialog',
      'qr-tab-rss',
      'qr-tab-episode',
      'qr-svg-container',
      'qr-target-url',
      'qr-copy-url',
      'qr-close-btn',
    ];
    for (const id of ids) {
      dom[id] = document.getElementById(id);
    }
  }

  async function init() {
    cacheDom();
    bindEvents();
    applyAudioPreferences();
    await loadAndRender();
  }

  function bindEvents() {
    // Copy RSS triggers
    for (const btn of [dom['header-copy-rss'], dom['rail-copy-rss'], dom['sub-copy-rss']]) {
      btn?.addEventListener('click', () => copyText(FEED_PUBLIC_URL, 'RSS Feed URLをコピーしました'));
    }

    // QR triggers
    dom['rail-open-qr']?.addEventListener('click', (e) => openQrDialog('rss', e.currentTarget));
    dom['sub-open-qr']?.addEventListener('click', (e) => openQrDialog('rss', e.currentTarget));
    dom['detail-open-qr']?.addEventListener('click', (e) => openQrDialog('episode', e.currentTarget));
    dom['qr-close-btn']?.addEventListener('click', closeQrDialog);
    dom['qr-backdrop']?.addEventListener('click', closeQrDialog);
    dom['qr-tab-rss']?.addEventListener('click', () => setQrMode('rss'));
    dom['qr-tab-episode']?.addEventListener('click', () => setQrMode('episode'));
    dom['qr-copy-url']?.addEventListener('click', () => {
      const targetUrl = getQrTargetUrl();
      copyText(targetUrl, 'URLをコピーしました');
    });

    // Hero buttons
    dom['hero-play-btn']?.addEventListener('click', () => {
      if (!state.heroId) return;
      toggleOrPlayEpisode(state.heroId);
    });
    dom['hero-notes-btn']?.addEventListener('click', () => {
      if (!state.heroId) return;
      selectEpisode(state.heroId, { scroll: true, updateUrl: true });
    });
    dom['hero-share-btn']?.addEventListener('click', () => {
      if (!state.heroId) return;
      copyText(buildEpisodePermalink(state.heroId), 'エピソードURLをコピーしました');
    });

    // Detail buttons
    dom['detail-play-btn']?.addEventListener('click', () => {
      if (!state.selectedId) return;
      toggleOrPlayEpisode(state.selectedId);
    });
    dom['detail-copy-link']?.addEventListener('click', () => {
      if (!state.selectedId) return;
      copyText(buildEpisodePermalink(state.selectedId), '共有URLをコピーしました');
    });

    // Catalog filters
    dom['tab-series-structured']?.addEventListener('click', () => setSeriesFilter('structured'));
    dom['tab-series-all']?.addEventListener('click', () => setSeriesFilter('all'));

    document.querySelectorAll('[data-format]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.formatFilter = btn.dataset.format || 'all';
        state.visibleLimit = PAGE_SIZE;
        updateFilterControls();
        applyFiltersAndRender();
      });
    });

    dom['filter-short-btn']?.addEventListener('click', () => {
      state.shortOnly = !state.shortOnly;
      state.visibleLimit = PAGE_SIZE;
      updateFilterControls();
      applyFiltersAndRender();
    });

    dom['catalog-search']?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value || '';
      state.visibleLimit = PAGE_SIZE;
      updateFilterControls();
      applyFiltersAndRender();
    });

    dom['filter-reset-btn']?.addEventListener('click', resetFilters);
    dom['empty-reset-btn']?.addEventListener('click', resetFilters);
    dom['empty-all-btn']?.addEventListener('click', () => {
      state.seriesFilter = 'all';
      state.formatFilter = 'all';
      state.shortOnly = false;
      state.visibleLimit = PAGE_SIZE;
      updateFilterControls();
      applyFiltersAndRender();
    });

    dom['load-more-btn']?.addEventListener('click', () => {
      state.visibleLimit += PAGE_SIZE;
      renderCatalogList();
    });

    // Sticky Audio Player events
    const audio = dom['audio-el'];
    dom['player-play-toggle']?.addEventListener('click', () => {
      if (!state.playingId) {
        const fallbackId = state.selectedId || state.heroId || state.episodes[0]?.id;
        if (fallbackId) playEpisode(fallbackId);
        return;
      }
      togglePlayPause();
    });

    dom['player-title-btn']?.addEventListener('click', () => {
      if (!state.playingId) return;
      selectEpisode(state.playingId, { scroll: true, updateUrl: true });
    });

    dom['player-back-15']?.addEventListener('click', () => seekBy(-15));
    dom['player-fwd-30']?.addEventListener('click', () => seekBy(30));

    dom['player-speed']?.addEventListener('change', (e) => {
      const rate = Number(e.target.value) || 1;
      state.prefs.speed = rate;
      if (audio) audio.playbackRate = rate;
      savePrefs();
      showToast(`再生速度を ${rate}x に変更しました`);
    });

    dom['player-autonext']?.addEventListener('click', () => {
      state.prefs.autoNext = !state.prefs.autoNext;
      savePrefs();
      updatePlayerChrome();
      showToast(state.prefs.autoNext ? '連続再生をONにしました' : '連続再生をOFFにしました');
    });

    dom['player-mute']?.addEventListener('click', () => {
      if (!audio) return;
      audio.muted = !audio.muted;
      state.prefs.muted = audio.muted;
      savePrefs();
      updatePlayerChrome();
    });

    dom['player-volume']?.addEventListener('input', (e) => {
      if (!audio) return;
      const vol = clamp(Number(e.target.value), 0, 1);
      audio.volume = vol;
      audio.muted = vol === 0;
      state.prefs.volume = vol;
      state.prefs.muted = audio.muted;
      savePrefs();
      updatePlayerChrome();
    });

    const seek = dom['player-seek'];
    seek?.addEventListener('pointerdown', () => { state.isSeeking = true; });
    seek?.addEventListener('pointerup', () => { state.isSeeking = false; });
    seek?.addEventListener('input', () => {
      if (!seek) return;
      state.isSeeking = true;
      dom['player-current'].textContent = formatDuration(Number(seek.value) || 0);
    });
    seek?.addEventListener('change', () => {
      state.isSeeking = false;
      if (!audio || !seek) return;
      const nextTime = Number(seek.value) || 0;
      audio.currentTime = nextTime;
      persistProgress(state.playingId, nextTime, getActiveDuration());
    });

    dom['player-retry-btn']?.addEventListener('click', () => {
      if (!state.playingId) return;
      playEpisode(state.playingId, { forceReload: true });
    });

    if (audio) {
      audio.addEventListener('loadstart', () => {
        state.audioUnavailable = false;
        updatePlayerChrome();
      });
      audio.addEventListener('loadedmetadata', () => {
        state.audioUnavailable = false;
        const ep = getEpisodeById(state.playingId);
        if (ep) {
          const saved = getSavedProgress(ep.id);
          const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : ep.durationSec;
          if (saved && saved.time > 5 && (!dur || saved.time < dur - 5) && audio.currentTime < 1) {
            try {
              audio.currentTime = saved.time;
            } catch (_) {
              // Ignore seek errors before stream allows seeking
            }
          }
        }
        audio.playbackRate = Number(state.prefs.speed) || 1;
        updatePlayerTimeline();
        updatePlayerChrome();
      });
      audio.addEventListener('timeupdate', () => {
        if (!state.isSeeking) updatePlayerTimeline();
        const now = Date.now();
        if (state.playingId && now - state.lastSavedTime > 2000) {
          state.lastSavedTime = now;
          persistProgress(state.playingId, audio.currentTime, getActiveDuration());
        }
      });
      audio.addEventListener('play', () => {
        state.audioUnavailable = false;
        updatePlayerChrome();
        updatePlayButtons();
        updateMediaSessionPlaybackState();
      });
      audio.addEventListener('pause', () => {
        if (state.playingId) {
          persistProgress(state.playingId, audio.currentTime, getActiveDuration());
        }
        updatePlayerChrome();
        updatePlayButtons();
        updateMediaSessionPlaybackState();
      });
      audio.addEventListener('ended', handleAudioEnded);
      audio.addEventListener('error', () => {
        state.audioUnavailable = true;
        updatePlayerChrome();
        updatePlayButtons();
      });
    }

    // Global keyboard shortcuts + modal Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dom['qr-dialog']?.hidden) {
        e.preventDefault();
        closeQrDialog();
        return;
      }

      const active = document.activeElement;
      const tag = active?.tagName || '';
      const isTextControl =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        active?.isContentEditable;

      if (isTextControl) return;

      if (e.key === ' ' || e.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'A') return;
        if (!state.episodes.length) return;
        e.preventDefault();
        if (!state.playingId) {
          const fallbackId = state.selectedId || state.heroId || state.episodes[0]?.id;
          if (fallbackId) playEpisode(fallbackId);
        } else {
          togglePlayPause();
        }
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (state.playingId) {
          e.preventDefault();
          seekBy(-15);
        }
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (state.playingId) {
          e.preventDefault();
          seekBy(30);
        }
      }
    });

    window.addEventListener('pagehide', () => {
      if (state.playingId && audio && audio.currentTime > 5) {
        persistProgress(state.playingId, audio.currentTime, getActiveDuration());
      }
    });
  }

  async function loadAndRender() {
    renderLoadingState();

    const [episodesRes, showNotesRes, feedRes] = await Promise.allSettled([
      fetchJson('./episodes.json', true),
      fetchJson('./show-notes.json', false),
      fetchText('./feed.xml'),
    ]);

    const episodesPayload = episodesRes.status === 'fulfilled' ? episodesRes.value : null;
    const showNotesPayload = showNotesRes.status === 'fulfilled' ? showNotesRes.value : null;
    const feedXmlText = feedRes.status === 'fulfilled' ? feedRes.value : null;

    if (!episodesPayload && !feedXmlText) {
      renderLoadErrorState();
      return;
    }

    try {
      const feedItemsById = feedXmlText ? parseFeedXml(feedXmlText) : new Map();
      const showNotesById = showNotesPayload ? normalizeShowNotesMap(showNotesPayload) : new Map();

      state.episodes = buildMergedCatalog(episodesPayload, feedItemsById, showNotesById);
      if (!state.episodes.length) {
        renderLoadErrorState('エピソードデータが空でした。RSSフィードから直接ご確認ください。');
        return;
      }

      const structuredEpisodes = state.episodes.filter((ep) => ep.hasShowNotes);
      const heroEp = structuredEpisodes[0] || state.episodes[0];
      state.heroId = heroEp.id;
      state.curatedIds = pickCuratedEpisodes(structuredEpisodes, heroEp.id).map((ep) => ep.id);

      const urlEpId = new URLSearchParams(window.location.search).get('ep');
      const requestedEp = urlEpId ? getEpisodeById(urlEpId) : null;
      const resumedEp = !requestedEp && state.prefs.lastEpisodeId ? getEpisodeById(state.prefs.lastEpisodeId) : null;

      state.selectedId = (requestedEp || heroEp).id;
      const initialPlayerEp = requestedEp || resumedEp || heroEp;
      if (initialPlayerEp) {
        loadEpisodeIntoPlayer(initialPlayerEp, { autoplay: false });
      }

      // If no structured Show Notes exist at all, default catalog to all
      if (structuredEpisodes.length === 0) {
        state.seriesFilter = 'all';
      }

      hideStatusCard();
      renderSummaryMetrics(structuredEpisodes);
      renderHero();
      renderCuratedSection();
      renderEpisodeDetail();
      updateFilterControls();
      applyFiltersAndRender();

      dom['hero-section'].hidden = false;
      dom['curated'].hidden = state.curatedIds.length === 0;
      dom['episode-detail'].hidden = false;
      dom['catalog'].hidden = false;
      dom['sticky-player'].hidden = false;

      if (requestedEp) {
        document.title = `${requestedEp.title} | KAFKA探究室`;
        requestAnimationFrame(() => {
          dom['episode-detail']?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        });
      }
    } catch (err) {
      renderLoadErrorState(`配信データの解析に失敗しました（${err?.message || 'unknown error'}）。`);
    }
  }

  async function fetchJson(url, required) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      if (!required) return null;
      throw new Error(`HTTP ${res.status} (${url})`);
    }
    return res.json();
  }

  async function fetchText(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${url})`);
    }
    return res.text();
  }

  function normalizeShowNotesMap(payload) {
    const map = new Map();
    if (!payload) return map;

    const addEntry = (idHint, raw) => {
      if (!raw || typeof raw !== 'object') return;
      const id = String(raw.episode_id || raw.id || raw.guid || idHint || '').trim();
      if (id) map.set(id, raw);
    };

    if (Array.isArray(payload)) {
      payload.forEach((item) => addEntry('', item));
    } else if (typeof payload === 'object') {
      if (Array.isArray(payload.episodes)) {
        payload.episodes.forEach((item) => addEntry('', item));
      } else if (payload.episodes && typeof payload.episodes === 'object') {
        Object.entries(payload.episodes).forEach(([k, v]) => addEntry(k, v));
      } else if (payload.items && typeof payload.items === 'object') {
        Object.entries(payload.items).forEach(([k, v]) => addEntry(k, v));
      } else if (payload.show_notes && typeof payload.show_notes === 'object') {
        Object.entries(payload.show_notes).forEach(([k, v]) => addEntry(k, v));
      } else {
        Object.entries(payload).forEach(([k, v]) => addEntry(k, v));
      }
    }
    return map;
  }

  function parseFeedXml(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('XML parse error');
    }

    const items = Array.from(doc.getElementsByTagName('item'));
    const byId = new Map();

    items.forEach((item, index) => {
      const guid = getChildText(item, 'guid');
      const title = getChildText(item, 'title');
      const description = getChildText(item, 'description');
      const pubDate = getChildText(item, 'pubDate');
      const contentEncodedEl =
        item.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/', 'encoded')[0] ||
        item.getElementsByTagName('content:encoded')[0];
      const contentEncoded = contentEncodedEl ? (contentEncodedEl.textContent || '').trim() : '';

      const durationEl =
        item.getElementsByTagNameNS('http://www.itunes.com/dtds/podcast-1.0.dtd', 'duration')[0] ||
        item.getElementsByTagName('itunes:duration')[0];
      const durationText = durationEl ? (durationEl.textContent || '').trim() : '';

      const enclosureEl = item.getElementsByTagName('enclosure')[0];
      const audioUrl = enclosureEl ? (enclosureEl.getAttribute('url') || '').trim() : '';
      const mimeType = enclosureEl ? (enclosureEl.getAttribute('type') || 'audio/mp4').trim() : 'audio/mp4';
      const bytes = enclosureEl ? Number(enclosureEl.getAttribute('length') || 0) : 0;

      const id = guid || `rss_${index}`;
      byId.set(id, {
        id,
        title,
        description,
        contentEncoded,
        pubDate,
        durationText,
        durationSec: parseDurationSeconds(durationText),
        audioUrl,
        mimeType,
        bytes,
      });
    });

    return byId;
  }

  function getChildText(parent, tagName) {
    const el = parent.getElementsByTagName(tagName)[0];
    return el ? (el.textContent || '').trim() : '';
  }

  function buildMergedCatalog(episodesPayload, feedItemsById, showNotesById) {
    const rawList = Array.isArray(episodesPayload?.episodes) ? episodesPayload.episodes : [];
    const seen = new Set();
    const merged = [];

    for (const raw of rawList) {
      const id = String(raw.episode_id || raw.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const feedItem = feedItemsById.get(id) || null;
      const snItem = showNotesById.get(id) || null;
      merged.push(normalizeEpisode(raw, feedItem, snItem));
    }

    // Include any items present in feed.xml that aren't in episodes.json yet
    for (const [id, feedItem] of feedItemsById.entries()) {
      if (seen.has(id)) continue;
      seen.add(id);
      const snItem = showNotesById.get(id) || null;
      merged.push(normalizeEpisode(null, feedItem, snItem));
    }

    return merged;
  }

  function normalizeEpisode(raw, feedItem, snItem) {
    const id = String(raw?.episode_id || raw?.id || feedItem?.id || '').trim();
    const title = String(snItem?.title || raw?.title || feedItem?.title || '無題のエピソード').trim();
    const publishedDate = formatIsoDate(raw?.published_at || feedItem?.pubDate || id.slice(0, 8));
    const audioUrl = String(raw?.audio_url || feedItem?.audioUrl || '').trim();
    const mimeType = String(raw?.mime_type || feedItem?.mimeType || 'audio/mp4').trim();
    const bytes = Number(raw?.bytes || feedItem?.bytes || 0);
    const durationSec = Number(raw?.duration_sec || feedItem?.durationSec || 0);
    const rawSummary = String(feedItem?.description || raw?.summary || '').trim();
    const contentEncoded = String(snItem?.show_notes_html || feedItem?.contentEncoded || '').trim();

    const parsed = parseShowNotesContent({
      snItem,
      contentEncoded,
      description: rawSummary,
    });

    const isAutoSummary = /^Automatic summary for\b/i.test(rawSummary);
    const isNewsDigest = /^最新テック＆AIニュース/.test(title) || /最新外部ニュース・技術論文・OSSリリース特集/.test(rawSummary);
    const hasShowNotes = Boolean(parsed.thesis || parsed.keyPoints.length > 0);

    let seriesType = 'legacy_summary';
    let seriesLabel = '初期アーカイブ';
    if (hasShowNotes) {
      seriesType = 'show_notes';
      seriesLabel = 'Show Notes付き新シリーズ';
    } else if (isNewsDigest) {
      seriesType = 'news_archive';
      seriesLabel = 'ニュース特集アーカイブ';
    } else if (isAutoSummary || !rawSummary || rawSummary === title) {
      seriesType = 'legacy_auto';
      seriesLabel = '初期アーカイブ（自動要約）';
    }

    const explicitFormat = String(snItem?.nlm_format || snItem?.format || raw?.nlm_format || '').trim().toLowerCase();
    const format = hasShowNotes
      ? (FORMAT_META[explicitFormat] ? explicitFormat : inferShowNotesFormat(parsed, durationSec))
      : null;

    const newsDetails = isNewsDigest ? parseNewsDigest(rawSummary) : null;

    const searchCorpus = [
      id,
      title,
      rawSummary,
      parsed.thesis,
      parsed.hook,
      parsed.questionOfTheDay,
      ...parsed.keyPoints.flatMap((kp) => [kp.heading, kp.summary, kp.evidence]),
      ...parsed.sources.flatMap((src) => [src.title, src.meta, src.url]),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return {
      id,
      title,
      publishedDate,
      audioUrl,
      mimeType,
      bytes,
      durationSec,
      durationFormatted: formatDuration(durationSec),
      rawSummary,
      hasShowNotes,
      seriesType,
      seriesLabel,
      format,
      formatLabel: format ? FORMAT_META[format].label : '',
      thesis: parsed.thesis,
      hook: parsed.hook,
      keyPoints: parsed.keyPoints,
      questionOfTheDay: parsed.questionOfTheDay,
      sources: parsed.sources,
      newsDetails,
      searchCorpus,
    };
  }

  function parseShowNotesContent({ snItem, contentEncoded, description }) {
    const out = {
      thesis: '',
      hook: '',
      keyPoints: [],
      questionOfTheDay: '',
      sources: [],
    };

    if (snItem && typeof snItem === 'object') {
      const nested = snItem.show_notes && typeof snItem.show_notes === 'object' ? snItem.show_notes : snItem;
      if (typeof snItem.thesis === 'string' && snItem.thesis.trim()) out.thesis = snItem.thesis.trim();
      if (typeof nested.hook === 'string' && nested.hook.trim()) out.hook = nested.hook.trim();
      if (typeof nested.question_of_the_day === 'string' && nested.question_of_the_day.trim()) {
        out.questionOfTheDay = nested.question_of_the_day.trim();
      }
      if (Array.isArray(nested.key_points)) {
        out.keyPoints = nested.key_points
          .map((kp) => ({
            heading: String(kp?.heading || '').trim(),
            summary: String(kp?.summary || '').trim(),
            evidence: String(kp?.tension_or_evidence || kp?.evidence || '').trim(),
          }))
          .filter((kp) => kp.heading || kp.summary);
      }
      if (Array.isArray(snItem.sources)) {
        out.sources = snItem.sources
          .map((src) => ({
            title: String(src?.title || src?.url || '').trim(),
            url: sanitizeHttpUrl(src?.url),
            meta: [src?.source_name, src?.published_label].filter(Boolean).join(', '),
          }))
          .filter((src) => src.url || src.title);
      }
    }

    if (contentEncoded) {
      parseHtmlShowNotes(contentEncoded, out);
    }

    if (description) {
      parsePlainShowNotes(description, out);
    }

    return out;
  }

  function parseHtmlShowNotes(htmlString, out) {
    const doc = new DOMParser().parseFromString(htmlString, 'text/html');
    const nodes = Array.from(doc.body.children);
    let currentSection = '';

    for (const el of nodes) {
      const tag = el.tagName;
      if (tag === 'H3') {
        currentSection = (el.textContent || '').trim();
        continue;
      }

      if (tag === 'P') {
        const text = (el.textContent || '').trim();
        if (!text) continue;
        if (/^今日のテーゼ[:：]/.test(text)) {
          if (!out.thesis) out.thesis = text.replace(/^今日のテーゼ[:：]\s*/, '').trim();
        } else if (/^今日の1問[:：]/.test(text)) {
          if (!out.questionOfTheDay) out.questionOfTheDay = text.replace(/^今日の1問[:：]\s*/, '').trim();
        } else if (!currentSection && !out.hook) {
          out.hook = text;
        }
      } else if (tag === 'UL') {
        const listItems = Array.from(el.querySelectorAll('li'));
        if (currentSection.includes('論点') && out.keyPoints.length === 0) {
          for (const li of listItems) {
            const strong = li.querySelector('strong');
            const em = li.querySelector('em');
            const heading = strong ? (strong.textContent || '').trim() : '';
            let evidence = em ? (em.textContent || '').trim() : '';
            evidence = evidence.replace(/^[（(]\s*論点・根拠[:：]\s*/, '').replace(/[）)]\s*$/, '').trim();

            const clone = li.cloneNode(true);
            clone.querySelectorAll('strong, em').forEach((n) => n.remove());
            const summary = (clone.textContent || '').replace(/^\s*[:：]\s*/, '').trim();

            if (heading || summary) {
              out.keyPoints.push({ heading, summary, evidence });
            }
          }
        } else if (currentSection.includes('一次出典') && out.sources.length === 0) {
          for (const li of listItems) {
            const anchor = li.querySelector('a');
            const url = sanitizeHttpUrl(anchor?.getAttribute('href') || '');
            const title = anchor ? (anchor.textContent || '').trim() : (li.textContent || '').trim();
            const clone = li.cloneNode(true);
            clone.querySelectorAll('a').forEach((n) => n.remove());
            const meta = (clone.textContent || '').trim().replace(/^[（(]\s*/, '').replace(/[）)]\s*$/, '').trim();
            if (url || title) {
              out.sources.push({ title: title || url, url, meta });
            }
          }
        }
      }
    }
  }

  function parsePlainShowNotes(text, out) {
    if (!text) return;

    if (!out.thesis) {
      const m = text.match(/【今日のテーゼ】([^\n]+)/);
      if (m) out.thesis = m[1].trim();
    }

    if (!out.hook && out.thesis) {
      const afterThesis = text.split(/【今日のテーゼ】[^\n]+\s*/)[1] || '';
      const beforePoints = afterThesis.split(/【本日の論点】/)[0]?.trim() || '';
      if (beforePoints) out.hook = beforePoints;
    }

    if (out.keyPoints.length === 0) {
      const pointsMatch = text.match(/【本日の論点】([\s\S]*?)(?:【今日の1問】|【一次出典】|$)/);
      if (pointsMatch) {
        const lines = pointsMatch[1].split('\n').map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          const stripped = line.replace(/^\d+\.\s*/, '');
          const colonIdx = stripped.search(/[:：]/);
          const heading = colonIdx > 0 ? stripped.slice(0, colonIdx).trim() : '';
          let rest = colonIdx > 0 ? stripped.slice(colonIdx + 1).trim() : stripped;
          let evidence = '';
          const evMatch = rest.match(/[（(]論点・根拠[:：]\s*([\s\S]+?)[）)]\s*$/);
          if (evMatch) {
            evidence = evMatch[1].trim();
            rest = rest.slice(0, evMatch.index).trim();
          }
          if (heading || rest) {
            out.keyPoints.push({ heading, summary: rest, evidence });
          }
        }
      }
    }

    if (!out.questionOfTheDay) {
      const qMatch = text.match(/【今日の1問】([^\n]+)/);
      if (qMatch) out.questionOfTheDay = qMatch[1].trim();
    }

    if (out.sources.length === 0) {
      const srcMatch = text.match(/【一次出典】([\s\S]*)$/);
      if (srcMatch) {
        const lines = srcMatch[1].split('\n').map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          const clean = line.replace(/^-\s*/, '');
          const parts = clean.split(/\s+—\s+/);
          const url = sanitizeHttpUrl(parts[1] || '');
          const label = (parts[0] || clean).trim();
          const pipeParts = label.split('｜');
          if (pipeParts.length >= 2) {
            out.sources.push({
              title: pipeParts.slice(1).join('｜').trim(),
              url,
              meta: pipeParts[0].trim(),
            });
          } else {
            out.sources.push({ title: label, url, meta: '' });
          }
        }
      }
    }
  }

  function parseNewsDigest(text) {
    const fields = {};
    const fieldMatch = text.match(/分野:\s*([^\n。]+)/);
    const sourceMatch = text.match(/主な出典:\s*([^\n。]+)/);
    const topicMatch = text.match(/注目トピック:\s*([^\n。]+)/);
    if (fieldMatch) fields.categories = fieldMatch[1].trim();
    if (sourceMatch) fields.sources = sourceMatch[1].trim();
    if (topicMatch) fields.topics = topicMatch[1].trim();
    return Object.keys(fields).length ? fields : null;
  }

  function inferShowNotesFormat(parsed, durationSec) {
    if (durationSec > 0 && durationSec <= 300) return 'brief';
    const primary = [parsed.thesis, parsed.hook].filter(Boolean).join(' ');
    const pointsText = parsed.keyPoints.map((kp) => `${kp.heading} ${kp.summary} ${kp.evidence}`).join(' ');
    if (/どちら|評価が割れる|異なる感想|比較します|賛否|対立/.test(`${primary} ${pointsText}`)) return 'debate';
    if (/採点|検証ギャップ|限界|疑惑|誤り|立証できない/.test(primary) || /採点方法|検証ギャップ|混同せず|意図的な手抜き/.test(pointsText)) {
      return 'critique';
    }
    return 'deep_dive';
  }

  function pickCuratedEpisodes(structuredEpisodes, heroId) {
    const pool = structuredEpisodes.filter((ep) => ep.id !== heroId);
    if (!pool.length) return [];

    const picks = [];
    const pickedIds = new Set();
    const take = (predicate) => {
      const found = pool.find((ep) => !pickedIds.has(ep.id) && predicate(ep));
      if (found) {
        picks.push(found);
        pickedIds.add(found.id);
      }
    };

    take((ep) => ep.format === 'debate');
    take((ep) => ep.format === 'deep_dive');
    take((ep) => ep.durationSec > 0 && ep.durationSec <= 600);
    take((ep) => ep.format === 'critique');

    while (picks.length < 3) {
      const next = pool.find((ep) => !pickedIds.has(ep.id));
      if (!next) break;
      picks.push(next);
      pickedIds.add(next.id);
    }

    return picks.slice(0, 3);
  }

  function renderLoadingState() {
    const card = dom['feed-status-state'];
    if (!card) return;
    card.hidden = false;
    delete card.dataset.tone;
  }

  function renderLoadErrorState(customMsg) {
    const card = dom['feed-status-state'];
    if (!card) return;
    card.hidden = false;
    card.dataset.tone = 'error';
    card.replaceChildren(
      el('p', { className: 'state-title', textContent: '配信データを読み込めませんでした' }),
      el('p', {
        className: 'state-desc',
        textContent: customMsg || 'ネットワークまたはデータファイルの取得に失敗しました。再試行するか、RSS XMLを直接開いてください。',
      }),
      el('div', { className: 'state-actions' }, [
        el('button', {
          className: 'k-button touch-btn',
          type: 'button',
          textContent: '再読み込み',
          onClick: () => loadAndRender(),
        }),
        el('a', {
          className: 'k-button k-button-secondary touch-btn',
          href: 'feed.xml',
          textContent: 'RSS XML (feed.xml) を直接開く',
        }),
      ]),
    );
  }

  function hideStatusCard() {
    if (dom['feed-status-state']) dom['feed-status-state'].hidden = true;
  }

  function renderSummaryMetrics(structuredEpisodes) {
    dom['metric-total'].textContent = String(state.episodes.length);
    dom['metric-structured'].textContent = String(structuredEpisodes.length);
    dom['metric-latest-date'].textContent = state.episodes[0]?.publishedDate || '--';
    dom['tab-series-structured'].textContent = `Show Notes付き新シリーズ (${structuredEpisodes.length})`;
    dom['tab-series-all'].textContent = `全エピソード (${state.episodes.length})`;
  }

  function renderHero() {
    const ep = getEpisodeById(state.heroId);
    if (!ep) return;

    const badge = dom['hero-format-badge'];
    if (ep.formatLabel) {
      badge.textContent = ep.formatLabel;
      badge.hidden = false;
    } else {
      badge.textContent = ep.seriesLabel;
      badge.hidden = false;
    }

    dom['hero-date'].textContent = ep.publishedDate;
    dom['hero-date'].setAttribute('datetime', ep.publishedDate);
    dom['hero-duration'].textContent = ep.durationFormatted;
    dom['hero-source-count'].textContent = ep.sources.length ? `一次出典 ${ep.sources.length}件` : ep.seriesLabel;
    dom['hero-heading'].textContent = ep.title;
    dom['hero-thesis'].textContent = ep.thesis || ep.rawSummary;
    dom['hero-hook'].textContent = ep.hook || '';
    dom['hero-hook'].hidden = !ep.hook;

    updatePlayButtons();
  }

  function renderCuratedSection() {
    const grid = dom['curated-grid'];
    if (!grid) return;
    grid.replaceChildren();

    for (const id of state.curatedIds) {
      const ep = getEpisodeById(id);
      if (!ep) continue;
      const angle = FORMAT_META[ep.format]?.angle || 'おすすめ回';
      const isPlaying = state.playingId === ep.id && !dom['audio-el']?.paused;

      const card = el('article', {
        className: 'curated-card',
        dataset: { active: String(state.selectedId === ep.id) },
      }, [
        el('div', { className: 'curated-top' }, [
          el('span', { className: 'badge badge-accent', textContent: angle }),
          ep.formatLabel ? el('span', { className: 'badge badge-outline', textContent: ep.formatLabel }) : null,
          el('span', { className: 'mono meta-text', textContent: ep.durationFormatted }),
        ]),
        el('h3', { className: 'curated-title', textContent: ep.title }),
        el('p', { className: 'curated-thesis', textContent: truncateText(ep.thesis || ep.rawSummary, 130) }),
        el('div', { className: 'card-actions' }, [
          el('button', {
            className: 'k-button touch-btn',
            type: 'button',
            dataset: { playEpisode: ep.id },
            textContent: isPlaying ? '⏸ 一時停止' : '▶ 聴く',
            onClick: () => toggleOrPlayEpisode(ep.id),
          }),
          el('button', {
            className: 'k-button k-button-secondary touch-btn',
            type: 'button',
            textContent: 'Show Notes',
            onClick: () => selectEpisode(ep.id, { scroll: true, updateUrl: true }),
          }),
        ]),
      ]);

      grid.appendChild(card);
    }
  }

  function renderEpisodeDetail() {
    const ep = getEpisodeById(state.selectedId);
    if (!ep) return;

    const seriesBadge = dom['detail-series-badge'];
    seriesBadge.textContent = ep.seriesLabel;
    seriesBadge.className = ep.hasShowNotes ? 'badge badge-accent' : 'badge badge-muted';

    const formatBadge = dom['detail-format-badge'];
    if (ep.formatLabel) {
      formatBadge.textContent = ep.formatLabel;
      formatBadge.hidden = false;
    } else {
      formatBadge.hidden = true;
    }

    dom['detail-date'].textContent = ep.publishedDate;
    dom['detail-date'].setAttribute('datetime', ep.publishedDate);
    dom['detail-duration'].textContent = ep.durationFormatted;

    if (ep.bytes > 0) {
      dom['detail-size'].textContent = `${(ep.bytes / (1024 * 1024)).toFixed(1)} MB`;
      dom['detail-size'].hidden = false;
    } else {
      dom['detail-size'].hidden = true;
    }

    dom['detail-title'].textContent = ep.title;
    dom['detail-permalink-line'].textContent = `Permalink: ${buildEpisodePermalink(ep.id)}`;

    const body = dom['detail-body'];
    body.replaceChildren();

    if (ep.hasShowNotes) {
      const mainCol = el('div', { className: 'detail-main-col' });
      const sideCol = el('div', { className: 'detail-side-col' });

      if (ep.thesis) {
        mainCol.appendChild(
          el('div', { className: 'thesis-box' }, [
            el('span', { className: 'thesis-label mono', textContent: '今日のテーゼ' }),
            el('p', { className: 'thesis-text', textContent: ep.thesis }),
          ]),
        );
      }

      if (ep.hook) {
        mainCol.appendChild(el('p', { className: 'detail-hook', textContent: ep.hook }));
      }

      if (ep.keyPoints.length > 0) {
        mainCol.appendChild(el('h4', { className: 'detail-section-heading', textContent: '本日の論点' }));
        const ol = el('ol', { className: 'points-list' });
        ep.keyPoints.forEach((kp, idx) => {
          ol.appendChild(
            el('li', { className: 'point-card' }, [
              el('div', { className: 'point-header' }, [
                el('span', { className: 'point-num mono', textContent: String(idx + 1).padStart(2, '0') }),
                el('h5', { className: 'point-heading', textContent: kp.heading || `論点 ${idx + 1}` }),
              ]),
              kp.summary ? el('p', { className: 'point-summary', textContent: kp.summary }) : null,
              kp.evidence ? el('p', { className: 'point-evidence', textContent: `論点・根拠: ${kp.evidence}` }) : null,
            ]),
          );
        });
        mainCol.appendChild(ol);
      }

      if (ep.questionOfTheDay) {
        const permalink = buildEpisodePermalink(ep.id);
        const shareText = `【今日の1問】${ep.questionOfTheDay}\n\n${ep.title} — KAFKA探究室\n#KAFKA探究室`;
        const xIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(permalink)}`;

        const copyQBtn = el('button', {
          className: 'k-button k-button-secondary touch-btn',
          type: 'button',
          textContent: '問いとURLをコピー',
          onClick: () => {
            const payload = `${ep.title}\n【今日の1問】${ep.questionOfTheDay}\n${permalink}`;
            copyText(payload, '「今日の1問」とURLをコピーしました');
            copyQBtn.textContent = 'コピーしました';
            setTimeout(() => { copyQBtn.textContent = '問いとURLをコピー'; }, 2200);
          },
        });

        sideCol.appendChild(
          el('section', { className: 'qotd-card', ariaLabel: '今日の1問' }, [
            el('span', { className: 'thesis-label mono', textContent: '今日の1問' }),
            el('p', { className: 'qotd-text', textContent: ep.questionOfTheDay }),
            el('div', { className: 'qotd-actions' }, [
              el('a', {
                className: 'k-button touch-btn',
                href: xIntentUrl,
                target: '_blank',
                rel: 'noopener noreferrer',
                textContent: 'Xで考察をシェア',
              }),
              copyQBtn,
            ]),
          ]),
        );
      }

      const sourcesPanel = el('section', { className: 'sources-panel', ariaLabel: '一次出典' }, [
        el('h4', { className: 'detail-section-heading', textContent: '一次出典' }),
      ]);
      if (ep.sources.length > 0) {
        const ul = el('ul', { className: 'sources-list' });
        for (const src of ep.sources) {
          ul.appendChild(
            el('li', { className: 'source-item' }, [
              src.url
                ? el('a', {
                  className: 'source-link',
                  href: src.url,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  textContent: src.title || src.url,
                })
                : el('span', { textContent: src.title }),
              src.meta ? el('span', { className: 'source-meta', textContent: src.meta }) : null,
            ]),
          );
        }
        sourcesPanel.appendChild(ul);
      } else {
        sourcesPanel.appendChild(
          el('p', { className: 'state-desc', textContent: 'この回の一次出典リンクは未登録です。' }),
        );
      }
      sideCol.appendChild(sourcesPanel);

      body.appendChild(el('div', { className: 'detail-layout' }, [mainCol, sideCol]));
    } else {
      const notice = el('div', { className: 'archive-notice' });
      if (ep.seriesType === 'legacy_auto') {
        notice.appendChild(
          el('p', {
            textContent: 'この回は初期アーカイブです。構造化Show Notes（今日のテーゼ・論点・一次出典）は付与されておらず、自動生成メタデータのみ保持しています。音声再生とURL共有はそのまま利用できます。',
          }),
        );
        notice.appendChild(el('p', { className: 'meta-text mono', textContent: ep.rawSummary }));
      } else if (ep.seriesType === 'news_archive' && ep.newsDetails) {
        notice.appendChild(el('p', { textContent: ep.rawSummary }));
        if (ep.newsDetails.categories) {
          notice.appendChild(el('p', { className: 'meta-text', textContent: `分野: ${ep.newsDetails.categories}` }));
        }
        if (ep.newsDetails.sources) {
          notice.appendChild(el('p', { className: 'meta-text', textContent: `主な出典: ${ep.newsDetails.sources}` }));
        }
        if (ep.newsDetails.topics) {
          notice.appendChild(el('p', { className: 'meta-text', textContent: `注目トピック: ${ep.newsDetails.topics}` }));
        }
      } else {
        notice.appendChild(
          el('p', {
            textContent: '初期アーカイブのエピソードです。構造化Show Notes導入前の回のため、タイトルと配信概要のみ表示しています。',
          }),
        );
        if (ep.rawSummary && ep.rawSummary !== ep.title) {
          notice.appendChild(el('p', { textContent: ep.rawSummary }));
        }
      }
      body.appendChild(notice);
    }

    updatePlayButtons();
  }

  function setSeriesFilter(series) {
    state.seriesFilter = series;
    if (series === 'structured' && state.formatFilter !== 'all') {
      // keep format filter
    }
    state.visibleLimit = PAGE_SIZE;
    updateFilterControls();
    applyFiltersAndRender();
  }

  function resetFilters() {
    state.formatFilter = 'all';
    state.shortOnly = false;
    state.searchQuery = '';
    if (dom['catalog-search']) dom['catalog-search'].value = '';
    state.visibleLimit = PAGE_SIZE;
    updateFilterControls();
    applyFiltersAndRender();
  }

  function updateFilterControls() {
    const isStructured = state.seriesFilter === 'structured';
    dom['tab-series-structured']?.setAttribute('aria-selected', String(isStructured));
    dom['tab-series-all']?.setAttribute('aria-selected', String(!isStructured));
    if (dom['tab-series-structured']) {
      if (isStructured) dom['tab-series-structured'].dataset.active = 'true';
      else delete dom['tab-series-structured'].dataset.active;
    }
    if (dom['tab-series-all']) {
      if (!isStructured) dom['tab-series-all'].dataset.active = 'true';
      else delete dom['tab-series-all'].dataset.active;
    }

    document.querySelectorAll('[data-format]').forEach((btn) => {
      const active = (btn.dataset.format || 'all') === state.formatFilter;
      btn.setAttribute('aria-pressed', String(active));
    });

    dom['filter-short-btn']?.setAttribute('aria-pressed', String(state.shortOnly));

    const hasActiveFilters =
      state.formatFilter !== 'all' || state.shortOnly || state.searchQuery.trim() !== '';
    if (dom['filter-reset-btn']) dom['filter-reset-btn'].hidden = !hasActiveFilters;
  }

  function applyFiltersAndRender() {
    const queryTerms = state.searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);

    state.filtered = state.episodes.filter((ep) => {
      if (state.seriesFilter === 'structured' && !ep.hasShowNotes) return false;
      if (state.formatFilter !== 'all' && ep.format !== state.formatFilter) return false;
      if (state.shortOnly && !(ep.durationSec > 0 && ep.durationSec <= 600)) return false;
      if (queryTerms.length > 0 && !queryTerms.every((term) => ep.searchCorpus.includes(term))) {
        return false;
      }
      return true;
    });

    const totalScope = state.seriesFilter === 'structured'
      ? state.episodes.filter((e) => e.hasShowNotes).length
      : state.episodes.length;
    dom['catalog-count'].textContent = `${state.filtered.length} / ${totalScope} 件`;

    renderCatalogList();
  }

  function renderCatalogList() {
    const list = dom['catalog-list'];
    const emptyBox = dom['catalog-empty'];
    const pagination = dom['catalog-pagination'];
    if (!list || !emptyBox || !pagination) return;

    list.replaceChildren();

    if (state.filtered.length === 0) {
      emptyBox.hidden = false;
      pagination.hidden = true;
      return;
    }

    emptyBox.hidden = true;
    const slice = state.filtered.slice(0, state.visibleLimit);

    for (const ep of slice) {
      const saved = getSavedProgress(ep.id);
      const isPlaying = state.playingId === ep.id && !dom['audio-el']?.paused;
      const isSelected = state.selectedId === ep.id;

      let summaryPreview = '';
      if (ep.hasShowNotes) {
        summaryPreview = truncateText(ep.thesis || ep.hook, 145);
      } else if (ep.seriesType === 'legacy_auto') {
        summaryPreview = '初期アーカイブ（自動要約メタデータ）— 音声のみそのまま再生できます。';
      } else {
        summaryPreview = truncateText(ep.rawSummary, 145);
      }

      const card = el('article', {
        className: 'episode-card',
        dataset: {
          episodeId: ep.id,
          selected: String(isSelected),
          playing: String(state.playingId === ep.id),
        },
      }, [
        el('div', { className: 'episode-card-top' }, [
          el('span', {
            className: ep.hasShowNotes ? 'badge badge-accent' : 'badge badge-muted',
            textContent: ep.hasShowNotes ? (ep.formatLabel || ep.seriesLabel) : ep.seriesLabel,
          }),
          el('time', { className: 'mono meta-text', dateTime: ep.publishedDate, textContent: ep.publishedDate }),
          el('span', { className: 'mono meta-text', textContent: ep.durationFormatted }),
          saved && saved.time > 5
            ? el('span', { className: 'badge badge-primary mono', textContent: `続き ${formatDuration(saved.time)}` })
            : null,
        ]),
        el('h3', { className: 'episode-card-title' }, [
          el('button', {
            className: 'episode-title-link',
            type: 'button',
            textContent: ep.title,
            onClick: () => selectEpisode(ep.id, { scroll: true, updateUrl: true }),
          }),
        ]),
        el('p', { className: 'episode-card-summary', textContent: summaryPreview }),
        el('div', { className: 'card-actions' }, [
          el('button', {
            className: 'k-button touch-btn',
            type: 'button',
            dataset: { playEpisode: ep.id },
            textContent: isPlaying ? '⏸ 一時停止' : (saved && saved.time > 5 ? '▶ 続きから聴く' : '▶ 聴く'),
            onClick: () => toggleOrPlayEpisode(ep.id),
          }),
          el('button', {
            className: 'k-button k-button-secondary touch-btn',
            type: 'button',
            textContent: ep.hasShowNotes ? 'Show Notes' : '詳細・URL',
            onClick: () => selectEpisode(ep.id, { scroll: true, updateUrl: true }),
          }),
        ]),
      ]);

      list.appendChild(card);
    }

    const remaining = state.filtered.length - slice.length;
    if (remaining > 0) {
      pagination.hidden = false;
      dom['load-more-btn'].textContent = `さらに表示（残り ${remaining} 件）`;
    } else {
      pagination.hidden = true;
    }
  }

  function selectEpisode(id, { scroll = false, updateUrl = true } = {}) {
    const ep = getEpisodeById(id);
    if (!ep) return;
    state.selectedId = ep.id;

    if (updateUrl) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('ep', ep.id);
      history.replaceState(null, '', nextUrl.toString());
    }
    document.title = `${ep.title} | KAFKA探究室`;

    renderCuratedSection();
    renderEpisodeDetail();
    renderCatalogList();

    if (scroll) {
      dom['episode-detail']?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }

  function toggleOrPlayEpisode(id) {
    const audio = dom['audio-el'];
    if (state.playingId === id && audio && !state.audioUnavailable) {
      togglePlayPause();
      return;
    }
    playEpisode(id);
  }

  function loadEpisodeIntoPlayer(ep, { autoplay = false } = {}) {
    const audio = dom['audio-el'];
    if (!audio || !ep) return;

    state.playingId = ep.id;
    state.prefs.lastEpisodeId = ep.id;
    savePrefs();

    dom['player-title'].textContent = ep.title;
    dom['player-total'].textContent = ep.durationFormatted;

    const saved = getSavedProgress(ep.id);
    const startSec = saved && saved.time > 5 && (!ep.durationSec || saved.time < ep.durationSec - 5)
      ? saved.time
      : 0;
    dom['player-current'].textContent = formatDuration(startSec);
    if (dom['player-seek']) {
      dom['player-seek'].max = String(ep.durationSec || 100);
      dom['player-seek'].value = String(Math.floor(startSec));
    }

    if (!ep.audioUrl) {
      state.audioUnavailable = true;
      audio.removeAttribute('src');
      dom['player-direct-audio'].hidden = true;
      updatePlayerChrome();
      updatePlayButtons();
      return;
    }

    state.audioUnavailable = false;
    dom['player-direct-audio'].hidden = false;
    dom['player-direct-audio'].href = ep.audioUrl;

    const canPreload =
      autoplay ||
      (typeof audio.canPlayType === 'function' && audio.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '');

    if (canPreload && (audio.src !== ep.audioUrl || autoplay)) {
      audio.src = ep.audioUrl;
      audio.playbackRate = Number(state.prefs.speed) || 1;
    } else if (!canPreload) {
      audio.removeAttribute('src');
    }

    updateMediaSessionMetadata(ep);
    updatePlayerChrome();
    updatePlayButtons();

    if (autoplay) {
      if (audio.src !== ep.audioUrl) {
        audio.src = ep.audioUrl;
        audio.playbackRate = Number(state.prefs.speed) || 1;
      }
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          if (err && err.name === 'NotAllowedError') {
            showToast('再生ボタンを押して再生を開始してください');
          } else {
            state.audioUnavailable = true;
          }
          updatePlayerChrome();
          updatePlayButtons();
        });
      }
    }
  }

  function playEpisode(id, { forceReload = false } = {}) {
    const ep = getEpisodeById(id);
    if (!ep) return;

    selectEpisode(ep.id, { scroll: false, updateUrl: true });
    if (forceReload && dom['audio-el']) {
      dom['audio-el'].removeAttribute('src');
    }
    loadEpisodeIntoPlayer(ep, { autoplay: true });
  }

  function togglePlayPause() {
    const audio = dom['audio-el'];
    if (!audio) return;
    if (!audio.src && state.playingId) {
      playEpisode(state.playingId);
      return;
    }
    if (audio.paused) {
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err && err.name !== 'NotAllowedError') {
            state.audioUnavailable = true;
          }
          updatePlayerChrome();
          updatePlayButtons();
        });
      }
    } else {
      audio.pause();
    }
  }

  function seekBy(deltaSec) {
    const audio = dom['audio-el'];
    if (!audio || !state.playingId || state.audioUnavailable) return;
    const dur = getActiveDuration();
    const base = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const target = dur > 0 ? clamp(base + deltaSec, 0, dur) : Math.max(0, base + deltaSec);
    audio.currentTime = target;
    updatePlayerTimeline();
    persistProgress(state.playingId, target, dur);
  }

  function handleAudioEnded() {
    if (state.playingId) {
      persistProgress(state.playingId, 0, getActiveDuration());
    }
    updatePlayerChrome();
    updatePlayButtons();

    if (!state.prefs.autoNext) return;
    const queue = state.filtered.length > 0 ? state.filtered : state.episodes;
    const idx = queue.findIndex((ep) => ep.id === state.playingId);
    const nextEp = idx >= 0 && idx + 1 < queue.length ? queue[idx + 1] : null;
    if (nextEp) {
      playEpisode(nextEp.id);
      showToast(`次の回を再生: ${nextEp.title}`);
    } else {
      showToast('プレイリストの最後まで再生しました');
    }
  }

  function applyAudioPreferences() {
    const audio = dom['audio-el'];
    const speed = Number(state.prefs.speed) || 1;
    const volume = typeof state.prefs.volume === 'number' ? clamp(state.prefs.volume, 0, 1) : 1;
    const muted = Boolean(state.prefs.muted);

    if (dom['player-speed']) dom['player-speed'].value = String(speed);
    if (dom['player-volume']) dom['player-volume'].value = String(volume);
    if (audio) {
      audio.playbackRate = speed;
      audio.volume = volume;
      audio.muted = muted;
    }
    updatePlayerChrome();
  }

  function updatePlayerTimeline() {
    const audio = dom['audio-el'];
    if (!audio) return;
    const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const dur = getActiveDuration();
    if (dom['player-current']) dom['player-current'].textContent = formatDuration(cur);
    if (dom['player-total']) dom['player-total'].textContent = formatDuration(dur);
    if (dom['player-seek']) {
      dom['player-seek'].max = String(Math.max(1, Math.floor(dur)));
      dom['player-seek'].value = String(Math.floor(cur));
      dom['player-seek'].setAttribute('aria-valuetext', `${formatDuration(cur)} / ${formatDuration(dur)}`);
    }
  }

  function updatePlayerChrome() {
    const audio = dom['audio-el'];
    const isPlaying = Boolean(audio && !audio.paused && !audio.ended && !state.audioUnavailable);

    if (dom['player-play-icon']) dom['player-play-icon'].textContent = isPlaying ? '⏸' : '▶';
    if (dom['player-play-text']) dom['player-play-text'].textContent = isPlaying ? '停止' : '再生';
    dom['player-play-toggle']?.setAttribute('aria-label', isPlaying ? '一時停止' : '再生');

    if (dom['player-status-badge']) {
      if (state.audioUnavailable) {
        dom['player-status-badge'].textContent = '音声利用不可';
      } else if (isPlaying) {
        dom['player-status-badge'].textContent = '再生中';
      } else if (state.playingId && audio && audio.currentTime > 1) {
        dom['player-status-badge'].textContent = '一時停止';
      } else {
        dom['player-status-badge'].textContent = '再生準備完了';
      }
    }

    if (dom['player-error-bar']) {
      dom['player-error-bar'].hidden = !state.audioUnavailable;
    }

    if (dom['player-autonext']) {
      dom['player-autonext'].setAttribute('aria-pressed', String(Boolean(state.prefs.autoNext)));
      dom['player-autonext'].textContent = state.prefs.autoNext ? '連続再生: ON' : '連続再生: OFF';
    }

    if (dom['player-mute']) {
      const muted = Boolean(audio?.muted || audio?.volume === 0);
      dom['player-mute'].setAttribute('aria-pressed', String(muted));
      dom['player-mute'].textContent = muted ? '消音中' : '音量';
    }
  }

  function updatePlayButtons() {
    const audio = dom['audio-el'];
    const isAudioPlaying = Boolean(audio && !audio.paused && !audio.ended && !state.audioUnavailable);

    // Hero button
    const heroEp = getEpisodeById(state.heroId);
    if (heroEp && dom['hero-play-label']) {
      const heroSaved = getSavedProgress(heroEp.id);
      if (state.playingId === heroEp.id && isAudioPlaying) {
        dom['hero-play-label'].textContent = '一時停止';
      } else if (heroSaved && heroSaved.time > 5) {
        dom['hero-play-label'].textContent = `続きから聴く (${formatDuration(heroSaved.time)})`;
      } else {
        dom['hero-play-label'].textContent = '今すぐ聴く';
      }
      if (dom['hero-resume-note']) {
        if (heroSaved && heroSaved.time > 5) {
          dom['hero-resume-note'].textContent = `前回の再生位置: ${formatDuration(heroSaved.time)} / ${heroEp.durationFormatted}`;
          dom['hero-resume-note'].hidden = false;
        } else {
          dom['hero-resume-note'].hidden = true;
        }
      }
    }

    // Detail button
    const selEp = getEpisodeById(state.selectedId);
    if (selEp && dom['detail-play-label']) {
      const selSaved = getSavedProgress(selEp.id);
      if (state.playingId === selEp.id && isAudioPlaying) {
        dom['detail-play-label'].textContent = '一時停止';
      } else if (selSaved && selSaved.time > 5) {
        dom['detail-play-label'].textContent = `続きから再生 (${formatDuration(selSaved.time)})`;
      } else {
        dom['detail-play-label'].textContent = 'この回を再生';
      }
    }

    // Card play buttons
    document.querySelectorAll('[data-play-episode]').forEach((btn) => {
      const id = btn.dataset.playEpisode;
      const saved = getSavedProgress(id);
      if (state.playingId === id && isAudioPlaying) {
        btn.textContent = '⏸ 一時停止';
      } else if (saved && saved.time > 5) {
        btn.textContent = '▶ 続きから聴く';
      } else {
        btn.textContent = '▶ 聴く';
      }
    });
  }

  function updateMediaSessionMetadata(ep) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    try {
      const artworkUrl = new URL('artwork.png', window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: ep.title,
        artist: 'KAFKA',
        album: 'KAFKA探究室',
        artwork: [{ src: artworkUrl, sizes: '512x512', type: 'image/png' }],
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('seekbackward', () => seekBy(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => seekBy(30));
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (dom['audio-el'] && typeof details.seekTime === 'number') {
          dom['audio-el'].currentTime = details.seekTime;
        }
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        const queue = state.filtered.length > 0 ? state.filtered : state.episodes;
        const idx = queue.findIndex((item) => item.id === state.playingId);
        if (idx >= 0 && idx + 1 < queue.length) playEpisode(queue[idx + 1].id);
      });
    } catch (_) {
      // Ignore MediaSession errors on unsupported platforms
    }
  }

  function updateMediaSessionPlaybackState() {
    if (!('mediaSession' in navigator)) return;
    const audio = dom['audio-el'];
    if (!audio) return;
    try {
      navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
    } catch (_) {
      // Ignore
    }
  }

  // QR Dialog
  function openQrDialog(mode, triggerEl) {
    state.lastQrTrigger = triggerEl || document.activeElement;
    state.qrMode = mode || 'rss';
    dom['qr-backdrop'].hidden = false;
    dom['qr-dialog'].hidden = false;
    state.lastQrTrigger?.setAttribute?.('aria-expanded', 'true');
    setQrMode(state.qrMode);
    dom['qr-close-btn']?.focus();
  }

  function closeQrDialog() {
    dom['qr-backdrop'].hidden = true;
    dom['qr-dialog'].hidden = true;
    state.lastQrTrigger?.setAttribute?.('aria-expanded', 'false');
    if (state.lastQrTrigger && typeof state.lastQrTrigger.focus === 'function') {
      state.lastQrTrigger.focus();
    }
  }

  function setQrMode(mode) {
    state.qrMode = mode;
    const isRss = mode === 'rss';
    dom['qr-tab-rss']?.setAttribute('aria-selected', String(isRss));
    dom['qr-tab-episode']?.setAttribute('aria-selected', String(!isRss));
    if (isRss) {
      dom['qr-tab-rss'].dataset.active = 'true';
      delete dom['qr-tab-episode'].dataset.active;
    } else {
      dom['qr-tab-episode'].dataset.active = 'true';
      delete dom['qr-tab-rss'].dataset.active;
    }

    const url = getQrTargetUrl();
    dom['qr-target-url'].textContent = url;
    try {
      const svg = renderQrSvgElement(url);
      dom['qr-svg-container'].replaceChildren(svg);
    } catch (_) {
      dom['qr-svg-container'].replaceChildren(
        el('p', { className: 'state-desc', textContent: 'URLが長すぎるためQR生成を省略しました。下のURLをコピーしてください。' }),
      );
    }
  }

  function getQrTargetUrl() {
    if (state.qrMode === 'episode' && state.selectedId) {
      return buildEpisodePermalink(state.selectedId);
    }
    return FEED_PUBLIC_URL;
  }

  // Helpers
  function getEpisodeById(id) {
    return state.episodes.find((ep) => ep.id === id) || null;
  }

  function getActiveDuration() {
    const audio = dom['audio-el'];
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return getEpisodeById(state.playingId)?.durationSec || 0;
  }

  function buildEpisodePermalink(id) {
    return `${PAGE_PUBLIC_URL}?ep=${encodeURIComponent(id)}`;
  }

  function sanitizeHttpUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch (_) {
      return '';
    }
  }

  function parseDurationSeconds(str) {
    if (!str) return 0;
    const parts = String(str).trim().split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] || 0;
  }

  function formatDuration(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function formatIsoDate(value) {
    const s = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
    return '--';
  }

  function truncateText(str, maxLen) {
    const clean = String(str || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, maxLen - 1)}…`;
  }

  function prefersReducedMotion() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
  }

  async function copyText(text, successMsg) {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (_) {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {
        copied = false;
      }
    }
    showToast(copied ? successMsg : `コピー用テキスト: ${text}`);
  }

  function showToast(msg) {
    const toast = dom['live-toast'];
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 3200);
  }

  function loadJsonStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function savePrefs() {
    try {
      window.localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(state.prefs));
    } catch (_) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function getSavedProgress(id) {
    const item = state.progressMap?.[id];
    return item && typeof item.time === 'number' ? item : null;
  }

  function persistProgress(id, time, duration) {
    if (!id) return;
    const latest = loadJsonStorage(STORAGE_PROGRESS_KEY, {});
    const merged = { ...latest, ...state.progressMap };
    const cleanTime = Math.floor(Number(time) || 0);
    if (cleanTime <= 5 || (duration > 0 && cleanTime >= duration - 5)) {
      delete merged[id];
    } else {
      merged[id] = { time: cleanTime, duration: Math.floor(duration || 0), updatedAt: Date.now() };
    }
    state.progressMap = merged;
    try {
      window.localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(merged));
    } catch (_) {
      // Ignore
    }
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dateTime') node.setAttribute('datetime', v);
      else node.setAttribute(k, String(v));
    }
    for (const child of children) {
      if (child !== null && child !== undefined) {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  // =========================================================================
  // Pure-JS Offline QR Code Generator (ISO/IEC 18004 Byte mode, EC Level M)
  // Supports Versions 1-8 (up to 152 UTF-8 bytes) with zero external APIs.
  // =========================================================================
  const QR_VERSIONS_M = [
    null,
    { size: 21, total: 26, blocks: [[1, 16]], ecPerBlock: 10, rem: 0, align: [] },
    { size: 25, total: 44, blocks: [[1, 28]], ecPerBlock: 16, rem: 7, align: [6, 18] },
    { size: 29, total: 70, blocks: [[1, 44]], ecPerBlock: 26, rem: 7, align: [6, 22] },
    { size: 33, total: 100, blocks: [[2, 32]], ecPerBlock: 18, rem: 7, align: [6, 26] },
    { size: 37, total: 134, blocks: [[2, 43]], ecPerBlock: 24, rem: 7, align: [6, 30] },
    { size: 41, total: 172, blocks: [[4, 27]], ecPerBlock: 16, rem: 7, align: [6, 34] },
    { size: 45, total: 196, blocks: [[4, 31]], ecPerBlock: 18, rem: 0, align: [6, 22, 38] },
    { size: 49, total: 242, blocks: [[2, 38], [2, 39]], ecPerBlock: 22, rem: 0, align: [6, 24, 42] },
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function encodeQrMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    let version = 1;
    for (; version < QR_VERSIONS_M.length; version++) {
      const spec = QR_VERSIONS_M[version];
      const dataBytes = spec.blocks.reduce((acc, [c, n]) => acc + c * n, 0);
      if (bytes.length + 2 <= dataBytes) break;
    }
    if (version >= QR_VERSIONS_M.length) {
      throw new Error('QR payload too long');
    }

    const spec = QR_VERSIONS_M[version];
    const dataCap = spec.blocks.reduce((acc, [c, n]) => acc + c * n, 0);

    // Byte mode bit stream
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8); // Char count (8 bits for V1-V9)
    for (const b of bytes) pushBits(b, 8);

    const totalDataBits = dataCap * 8;
    const termLen = Math.min(4, totalDataBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
      codewords.push(byte);
    }
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < dataCap) {
      codewords.push(padBytes[padIdx % 2]);
      padIdx++;
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, len] of spec.blocks) {
      for (let i = 0; i < count; i++) {
        const block = Uint8Array.from(codewords.slice(offset, offset + len));
        offset += len;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, spec.ecPerBlock));
      }
    }

    const interleaved = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of dataBlocks) if (i < b.length) interleaved.push(b[i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (const b of ecBlocks) interleaved.push(b[i]);
    }

    const streamBits = [];
    for (const cw of interleaved) {
      for (let i = 7; i >= 0; i--) streamBits.push((cw >> i) & 1);
    }
    for (let i = 0; i < spec.rem; i++) streamBits.push(0);

    const n = spec.size;
    const buildGrid = () => Array.from({ length: n }, () => new Int8Array(n).fill(-1));
    const isFunc = Array.from({ length: n }, () => new Uint8Array(n));
    const base = buildGrid();

    const setFunc = (r, c, val) => {
      if (r >= 0 && r < n && c >= 0 && c < n) {
        base[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
      }
    };

    const drawFinder = (tr, tc) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const border = r === 0 || r === 6 || c === 0 || c === 6;
          const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFunc(tr + r, tc + c, inBox && (border || center));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    // Alignment patterns
    for (const ar of spec.align) {
      for (const ac of spec.align) {
        if (isFunc[ar][ac]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(ar + dr, ac + dc, on);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info
    setFunc(n - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][n - 1 - i]) setFunc(8, n - 1 - i, false);
      if (!isFunc[n - 1 - i][8]) setFunc(n - 1 - i, 8, false);
    }

    // Version info for V7+
    if (version >= 7) {
      let vBits = version << 12;
      let rem = vBits;
      const gen = 0x1f25;
      for (let i = 17; i >= 12; i--) {
        if ((rem >> i) & 1) rem ^= gen << (i - 12);
      }
      const verInfo = vBits | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((verInfo >> i) & 1) === 1;
        const r = Math.floor(i / 3);
        const c = n - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    // Place data bits zig-zag
    let bitIdx = 0;
    let dir = -1;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < n; step++) {
        const r = dir === -1 ? n - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (!isFunc[r][c]) {
            base[r][c] = bitIdx < streamBits.length ? streamBits[bitIdx++] : 0;
          }
        }
      }
      dir = -dir;
    }

    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
      (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
      (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0,
    ];

    let bestMatrix = null;
    let bestPenalty = Infinity;

    for (let m = 0; m < 8; m++) {
      const mat = base.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : v ^ (maskFns[m](r, c) ? 1 : 0))));
      applyFormatBits(mat, m);
      const pen = scoreQrPenalty(mat);
      if (pen < bestPenalty) {
        bestPenalty = pen;
        bestMatrix = mat;
      }
    }

    return bestMatrix;
  }

  function applyFormatBits(mat, maskPattern) {
    const n = mat.length;
    // EC level M = 0b00
    const data = (0b00 << 3) | maskPattern;
    let rem = data << 10;
    const gen = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= gen << (i - 10);
    }
    const format = ((data << 10) | rem) ^ 0x5412;

    for (let i = 0; i < 15; i++) {
      const bit = (format >> i) & 1;
      // Vertical / horizontal around top-left
      if (i < 6) mat[i][8] = bit;
      else if (i < 8) mat[i + 1][8] = bit;
      else mat[n - 15 + i][8] = bit;

      if (i < 8) mat[8][n - 1 - i] = bit;
      else if (i < 9) mat[8][15 - i] = bit;
      else mat[8][14 - i] = bit;
    }
  }

  function scoreQrPenalty(mat) {
    const n = mat.length;
    let penalty = 0;
    // Rule 1: consecutive modules
    for (let r = 0; r < n; r++) {
      let runCol = 1;
      let runRow = 1;
      for (let c = 1; c < n; c++) {
        if (mat[r][c] === mat[r][c - 1]) runRow++;
        else {
          if (runRow >= 5) penalty += 3 + (runRow - 5);
          runRow = 1;
        }
        if (mat[c][r] === mat[c - 1][r]) runCol++;
        else {
          if (runCol >= 5) penalty += 3 + (runCol - 5);
          runCol = 1;
        }
      }
      if (runRow >= 5) penalty += 3 + (runRow - 5);
      if (runCol >= 5) penalty += 3 + (runCol - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) penalty += 3;
      }
    }
    // Rule 4: dark ratio
    let dark = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) dark += mat[r][c];
    }
    const pct = (dark * 100) / (n * n);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return penalty;
  }

  function renderQrSvgElement(url) {
    const NS = 'http://www.w3.org/2000/svg';
    const matrix = encodeQrMatrix(url);
    const n = matrix.length;
    const quiet = 2;
    const total = n + quiet * 2;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${url} のQRコード`);

    let pathD = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c] === 1) {
          pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', pathD);
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
  }
})();
