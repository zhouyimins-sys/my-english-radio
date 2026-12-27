/* My English Radio & Coach — Frontend Controller (iPhone + Desktop Ready) */

const OFFLINE_CACHE_NAME = "english-radio-offline-audio-v1";

const state = {
  settings: {
    geminiKey: localStorage.getItem("er_gemini_key") || "",
    voice: localStorage.getItem("er_voice") || "en-US-AndrewNeural",
    speed: parseFloat(localStorage.getItem("er_speed") || "0.95"),
  },
  voices: [],
  newsCategory: "all",
  newsItems: [],
  bibleBooks: [],
  bibleCurated: [],
  bibleState: JSON.parse(
    localStorage.getItem("er_bible_state") || '{"translation":"BSB","book":"GEN","chapter":1}'
  ),
  currentBibleData: null,
  talksSource: "ted",
  scenarios: [],
  activeScenarioId: "doctor",
  chatHistory: [],
  chatContext: null,
  queue: [],
  queueIndex: -1,
  sleepTimerEnd: null,
  sleepStopAfterTrack: false,
  sleepIntervalId: null,
  offlineItems: JSON.parse(localStorage.getItem("er_offline_items") || "[]"),
  mediaRecorder: null,
  audioChunks: [],
  isRecording: false,
  voiceCmdActive: false,
  voiceRecognition: null,
};

const audioEl = document.getElementById("global-audio");

// ==================== Utilities ====================

function showToast(msg, duration = 2600) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), duration);
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function renderInteractiveEnglish(text = "") {
  const safe = escapeHtml(text);
  // Wrap English words so tapping any word looks up Chinese meaning
  return safe.replace(/\b([A-Za-z][A-Za-z'-]{1,})\b/g, '<span class="tap-word">$1</span>');
}

function apiHeaders(extra = {}) {
  const h = { ...extra };
  if (state.settings.geminiKey) {
    h["X-Gemini-Key"] = state.settings.geminiKey;
  }
  return h;
}

async function apiGet(url) {
  const resp = await fetch(url, { headers: apiHeaders() });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}

async function apiPost(url, body) {
  const resp = await fetch(url, {
    method: "POST",
    headers: apiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}

function speedToEdgeRate(speed) {
  // Keep TTS neutral and use <audio>.playbackRate for instant speed switching on iPhone!
  return "+0%";
}

async function fetchTtsBlob(text, voice) {
  const resp = await fetch("/api/tts/raw", {
    method: "POST",
    headers: apiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      text,
      voice: voice || state.settings.voice,
      rate: speedToEdgeRate(state.settings.speed),
    }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
    throw new Error(err.detail || `TTS 失败 HTTP ${resp.status}`);
  }
  return resp.blob();
}

async function resolveTrackAudioUrl(track) {
  if (track.cachedUrl) return track.cachedUrl;
  if (track.audioUrl) return track.audioUrl;
  if (!track.text) throw new Error("该条目没有可朗读的文本");
  const blob = await fetchTtsBlob(track.text, track.voice || state.settings.voice);
  track._blob = blob;
  track.audioUrl = URL.createObjectURL(blob);
  return track.audioUrl;
}

// ==================== Global Audio Player & iOS Media Session ====================

function updateMediaSession(track) {
  if (!("mediaSession" in navigator) || !track) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "My English Radio",
      artist: track.source || "个人英文电台",
      album: "My English Radio & Coach",
      artwork: [{ src: "/static/icon.svg", sizes: "512x512", type: "image/svg+xml" }],
    });
    navigator.mediaSession.setActionHandler("play", () => audioEl.play());
    navigator.mediaSession.setActionHandler("pause", () => audioEl.pause());
    navigator.mediaSession.setActionHandler("previoustrack", () => playPrevInQueue());
    navigator.mediaSession.setActionHandler("nexttrack", () => playNextInQueue());
    navigator.mediaSession.setActionHandler("seekbackward", () => {
      audioEl.currentTime = Math.max(0, audioEl.currentTime - 15);
    });
    navigator.mediaSession.setActionHandler("seekforward", () => {
      audioEl.currentTime = Math.min(audioEl.duration || 0, audioEl.currentTime + 15);
    });
  } catch (e) {
    // Ignore on browsers that partially implement MediaSession
  }
}

async function playQueue(tracks, startIndex = 0) {
  if (!tracks || !tracks.length) return;
  state.queue = tracks;
  state.queueIndex = startIndex;
  await playCurrentTrack();
}

async function playSingleTrack(track) {
  await playQueue([track], 0);
}

async function playCurrentTrack() {
  const track = state.queue[state.queueIndex];
  if (!track) return;

  document.getElementById("mini-player").classList.remove("hidden");
  document.getElementById("mini-title").textContent = track.title;
  document.getElementById("mini-meta").textContent = "正在加载美音音频...";
  document.getElementById("player-source-badge").textContent = track.badge || "电台";
  document.getElementById("sheet-source").textContent = track.source || track.badge || "电台";
  document.getElementById("sheet-title").textContent = track.title;
  document.getElementById("sheet-transcript").innerHTML = track.text
    ? renderInteractiveEnglish(track.text)
    : '<p class="hint-text">本节目为原声播客/有声书，音频播放中（支持 iPhone 锁屏与蓝牙控制）。</p>';
  renderQueueList();

  try {
    const url = await resolveTrackAudioUrl(track);
    audioEl.src = url;
    audioEl.playbackRate = state.settings.speed;
    await audioEl.play();
    document.getElementById("mini-meta").textContent =
      `${track.source || "个人英文电台"} · 点击展开同步字幕`;
    updateMediaSession(track);
    syncPlayButtons(true);
  } catch (err) {
    console.error(err);
    document.getElementById("mini-meta").textContent = "加载失败，请点击播放重试";
    showToast(`播放失败：${err.message}`, 3500);
    syncPlayButtons(false);
  }
}

async function playNextInQueue() {
  if (state.queueIndex + 1 < state.queue.length) {
    state.queueIndex += 1;
    await playCurrentTrack();
    return;
  }
  // If playing Bible and auto-next is enabled, fetch next chapter automatically!
  const current = state.queue[state.queueIndex];
  const autoNext = document.getElementById("bible-auto-next")?.checked;
  if (current && current.type === "bible" && autoNext && current.nextChapter) {
    showToast(`自动续播下一章：第 ${current.nextChapter} 章`);
    state.bibleState.chapter = current.nextChapter;
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    const data = await loadBibleChapter(
      state.bibleState.translation,
      state.bibleState.book,
      state.bibleState.chapter
    );
    if (data) {
      await playBibleCurrent(data);
    }
    return;
  }
  showToast("队列已全部播完");
}

async function playPrevInQueue() {
  if (audioEl.currentTime > 4) {
    audioEl.currentTime = 0;
    return;
  }
  if (state.queueIndex > 0) {
    state.queueIndex -= 1;
    await playCurrentTrack();
  }
}

function syncPlayButtons(isPlaying) {
  const icon = isPlaying ? "⏸" : "▶";
  document.getElementById("btn-play-pause").textContent = icon;
  document.getElementById("sheet-play-pause").textContent = icon;
}

function renderQueueList() {
  document.getElementById("queue-count").textContent = state.queue.length;
  const list = document.getElementById("queue-list");
  list.innerHTML = state.queue
    .map(
      (t, idx) => `
      <div class="queue-item ${idx === state.queueIndex ? "current" : ""}" data-qidx="${idx}">
        <span>${idx + 1}. ${escapeHtml(t.title)}</span>
        <span class="hint-text">${escapeHtml(t.badge || "")}</span>
      </div>`
    )
    .join("");
  list.querySelectorAll(".queue-item").forEach((el) => {
    el.addEventListener("click", () => {
      state.queueIndex = parseInt(el.dataset.qidx, 10);
      playCurrentTrack();
    });
  });
}

// Audio Element Events
audioEl.addEventListener("play", () => syncPlayButtons(true));
audioEl.addEventListener("pause", () => syncPlayButtons(false));
audioEl.addEventListener("timeupdate", () => {
  const cur = audioEl.currentTime || 0;
  const dur = audioEl.duration || 0;
  document.getElementById("time-current").textContent = formatTime(cur);
  document.getElementById("time-duration").textContent = formatTime(dur);
  if (dur > 0) {
    const pct = (cur / dur) * 100;
    document.getElementById("seek-slider").value = pct;
    document.getElementById("mini-progress-fill").style.width = `${pct}%`;
  }
});
audioEl.addEventListener("ended", () => {
  if (state.sleepStopAfterTrack) {
    state.sleepStopAfterTrack = false;
    document.getElementById("sleep-timer-select").value = "0";
    updateSleepTimerDisplay();
    showToast("🌙 本条已播完，晚安！");
    return;
  }
  playNextInQueue();
});

// ==================== Sleep Timer ====================

function setSleepTimer(minutes) {
  clearInterval(state.sleepIntervalId);
  state.sleepTimerEnd = null;
  state.sleepStopAfterTrack = false;

  if (minutes === -1) {
    state.sleepStopAfterTrack = true;
    showToast("🌙 已设置：播完当前这条后自动停止");
  } else if (minutes > 0) {
    state.sleepTimerEnd = Date.now() + minutes * 60 * 1000;
    showToast(`🌙 睡眠定时已开启：${minutes} 分钟后自动停播`);
    state.sleepIntervalId = setInterval(() => {
      const rem = state.sleepTimerEnd - Date.now();
      if (rem <= 0) {
        clearInterval(state.sleepIntervalId);
        state.sleepTimerEnd = null;
        audioEl.pause();
        document.getElementById("sleep-timer-select").value = "0";
        updateSleepTimerDisplay();
        showToast("🌙 定时时间到，已自动停止播放，晚安！");
      } else {
        updateSleepTimerDisplay();
      }
    }, 1000);
  }
  updateSleepTimerDisplay();
}

function updateSleepTimerDisplay() {
  const miniPill = document.getElementById("sleep-timer-badge");
  const sheetPill = document.getElementById("sheet-sleep-status");
  if (state.sleepStopAfterTrack) {
    miniPill.textContent = "🌙 播完停";
    sheetPill.textContent = "🌙 播完本条停";
    miniPill.classList.remove("hidden");
    sheetPill.classList.remove("hidden");
  } else if (state.sleepTimerEnd) {
    const sec = Math.max(0, Math.ceil((state.sleepTimerEnd - Date.now()) / 1000));
    const txt = `🌙 ${formatTime(sec)}`;
    miniPill.textContent = txt;
    sheetPill.textContent = txt;
    miniPill.classList.remove("hidden");
    sheetPill.classList.remove("hidden");
  } else {
    miniPill.classList.add("hidden");
    sheetPill.classList.add("hidden");
  }
}

// ==================== Offline Cache (Airport / Flight / Car) ====================

function saveOfflineRegistry() {
  localStorage.setItem("er_offline_items", JSON.stringify(state.offlineItems));
  renderOfflineHub();
}

async function cacheTrackOffline(track) {
  if (!("caches" in window)) {
    showToast("当前浏览器不支持离线缓存，请使用 Safari 或 Chrome");
    return;
  }
  showToast("✈️ 正在下载音频到本机离线缓存...");
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const id = track.id || `off_${Date.now()}`;
    let cacheTargetUrl = `/offline-audio/${encodeURIComponent(id)}.mp3`;
    let respToCache = null;

    if (track._blob) {
      respToCache = new Response(track._blob, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    } else if (!track.audioUrl && track.text) {
      const blob = await fetchTtsBlob(track.text, track.voice || state.settings.voice);
      track._blob = blob;
      respToCache = new Response(blob, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    } else {
      const url = track.cachedUrl || track.audioUrl;
      if (url.startsWith("data:") || url.startsWith("blob:")) {
        const fetched = await fetch(url);
        const blob = await fetched.blob();
        respToCache = new Response(blob, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg" },
        });
      } else {
        let fetchUrl = url;
        if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
          fetchUrl = `/api/proxy-audio?url=${encodeURIComponent(url)}`;
        }
        cacheTargetUrl = fetchUrl;
        const resp = await fetch(fetchUrl);
        if (!resp.ok) throw new Error(`下载失败 HTTP ${resp.status}`);
        respToCache = resp.clone();
      }
    }

    await cache.put(cacheTargetUrl, respToCache);

    const entry = {
      id,
      title: track.title,
      source: track.source || "离线内容",
      badge: track.badge || "离线",
      text: track.text || "",
      cachedUrl: cacheTargetUrl,
      savedAt: new Date().toLocaleString("zh-CN"),
    };
    state.offlineItems = [entry, ...state.offlineItems.filter((x) => x.cachedUrl !== cacheTargetUrl)];
    saveOfflineRegistry();
    showToast("✅ 已离线缓存！机场/飞机上没网也能直接播放");
  } catch (err) {
    showToast(`缓存失败：${err.message}`, 3500);
  }
}

function renderOfflineHub() {
  const badge = document.getElementById("offline-badge");
  badge.textContent = state.offlineItems.length;
  badge.classList.toggle("hidden", state.offlineItems.length === 0);

  const container = document.getElementById("offline-list");
  if (!state.offlineItems.length) {
    container.innerHTML =
      '<div class="empty-box">还没有离线缓存的内容。去新闻、现代圣经或有声书里点「✈️ 离线缓存」，出发坐飞机前就能打包好！</div>';
    return;
  }

  container.innerHTML = state.offlineItems
    .map(
      (item, idx) => `
      <article class="item-card">
        <div>
          <div class="item-meta">
            <span class="tag amber">${escapeHtml(item.badge)}</span>
            <span>${escapeHtml(item.savedAt)}</span>
          </div>
          <h3 class="item-title" style="margin-top:8px">${escapeHtml(item.title)}</h3>
          <p class="item-desc">${escapeHtml((item.text || item.source).slice(0, 140))}</p>
        </div>
        <div class="item-actions">
          <button class="btn-primary small" data-off-play="${idx}">▶ 离线播放</button>
          <button class="btn-ghost small" data-off-del="${idx}">删除</button>
        </div>
      </article>`
    )
    .join("");

  container.querySelectorAll("[data-off-play]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.dataset.offPlay, 10);
      playQueue(state.offlineItems, idx);
    });
  });

  container.querySelectorAll("[data-off-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.dataset.offDel, 10);
      const removed = state.offlineItems.splice(idx, 1)[0];
      if (removed && "caches" in window) {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        await cache.delete(removed.cachedUrl);
      }
      saveOfflineRegistry();
      showToast("已删除该条离线缓存");
    });
  });
}

// ==================== Tab 1: Daily News ====================

async function loadNews(category = state.newsCategory) {
  state.newsCategory = category;
  const list = document.getElementById("news-list");
  list.innerHTML = '<div class="loading-box">正在获取最新英文时事新闻...</div>';

  try {
    const data = await apiGet(`/api/news?category=${encodeURIComponent(category)}`);
    state.newsItems = data.items || [];
    if (!state.newsItems.length) {
      list.innerHTML = '<div class="empty-box">该分类暂时没有拉取到最新条目，请点刷新或切换其他分类。</div>';
      return;
    }

    list.innerHTML = state.newsItems
      .map((item, idx) => {
        const catLabel =
          item.category === "china"
            ? "🇨🇳 中国相关"
            : item.category === "us"
            ? "🇺🇸 美国政治"
            : item.category === "podcasts"
            ? "📻 原声播客"
            : "🌍 国际新闻";
        return `
        <article class="item-card">
          <div>
            <div class="item-meta">
              <span class="tag ${item.category === "china" ? "amber" : ""}">${catLabel}</span>
              <span>${escapeHtml(item.source)}</span>
            </div>
            <h3 class="item-title" style="margin-top:8px">${renderInteractiveEnglish(item.title)}</h3>
            <p class="item-desc" style="margin-top:6px">${renderInteractiveEnglish(item.summary || "")}</p>
          </div>
          <div class="item-actions">
            <button class="btn-primary small" data-news-play="${idx}">▶ ${item.is_podcast ? "播原声" : "美音朗读"}</button>
            ${
              !item.is_podcast
                ? `<button class="btn-accent small" data-news-ai="${idx}">✨ AI 简明美语</button>`
                : ""
            }
            <button class="btn-ghost small" data-news-ask="${idx}">🗣️ 聊这条</button>
            <button class="btn-ghost small" data-news-cache="${idx}">✈️</button>
          </div>
        </article>`;
      })
      .join("");

    list.querySelectorAll("[data-news-play]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.newsPlay, 10);
        const tracks = state.newsItems.slice(idx, idx + 8).map(newsToTrack);
        playQueue(tracks, 0);
      });
    });

    list.querySelectorAll("[data-news-ai]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = state.newsItems[parseInt(btn.dataset.newsAi, 10)];
        if (!state.settings.geminiKey) {
          showToast("请先在右上角「设置」中填入免费 Google AI Studio Key");
          openSettingsModal();
          return;
        }
        btn.disabled = true;
        btn.textContent = "生成中...";
        try {
          const res = await apiPost("/api/ai/rewrite", {
            title: item.title,
            text: item.text,
            mode: "easy_news",
            voice: state.settings.voice,
          });
          playSingleTrack({
            id: `ai_${item.id}`,
            title: `✨ ${item.title}`,
            source: "AI 简明美语快讯",
            badge: "AI 快讯",
            text: `${res.story_en}\n\n【中文要点】\n${res.summary_zh}`,
            audioUrl: res.audio_url,
          });
          openPlayerSheet();
        } catch (err) {
          showToast(err.message, 3500);
        } finally {
          btn.disabled = false;
          btn.textContent = "✨ AI 简明美语";
        }
      });
    });

    list.querySelectorAll("[data-news-ask]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = state.newsItems[parseInt(btn.dataset.newsAsk, 10)];
        jumpToCoachWithContext(`新闻：${item.title}`, item.text, "news_chat");
      });
    });

    list.querySelectorAll("[data-news-cache]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = state.newsItems[parseInt(btn.dataset.newsCache, 10)];
        cacheTrackOffline(newsToTrack(item));
      });
    });
  } catch (err) {
    list.innerHTML = `<div class="empty-box">新闻加载失败：${escapeHtml(err.message)}</div>`;
  }
}

function newsToTrack(item) {
  return {
    id: `news_${item.id}`,
    title: item.title,
    source: item.source,
    badge: item.is_podcast ? "新闻播客" : "每日新闻",
    text: item.text,
    audioUrl: item.audio_url || null,
    voice: "en-US-BrianNeural",
  };
}

// ==================== Tab 2: Modern English Bible ====================

async function initBible() {
  try {
    const data = await apiGet("/api/bible/books");
    state.bibleBooks = data.books;
    state.bibleCurated = data.curated;

    const transSel = document.getElementById("bible-translation");
    transSel.innerHTML = data.translations
      .map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`)
      .join("");
    transSel.value = state.bibleState.translation || "BSB";

    const bookSel = document.getElementById("bible-book");
    bookSel.innerHTML = data.books
      .map(
        (b) =>
          `<option value="${b.id}">${b.testament === "OT" ? "旧约" : "新约"} · ${b.zh} (${b.en})</option>`
      )
      .join("");
    bookSel.value = state.bibleState.book || "GEN";

    populateChapterSelect();
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter || 1);

    const curatedEl = document.getElementById("bible-curated");
    curatedEl.innerHTML = data.curated
      .map(
        (c, i) =>
          `<button class="chip" data-bcur="${i}">🌙 ${escapeHtml(c.title)}</button>`
      )
      .join("");
    curatedEl.querySelectorAll("[data-bcur]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = state.bibleCurated[parseInt(btn.dataset.bcur, 10)];
        state.bibleState.book = c.book;
        state.bibleState.chapter = c.chapter;
        document.getElementById("bible-book").value = c.book;
        populateChapterSelect();
        document.getElementById("bible-chapter").value = String(c.chapter);
        localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
        loadBibleChapter(state.bibleState.translation, c.book, c.chapter);
      });
    });

    await loadBibleChapter(
      state.bibleState.translation,
      state.bibleState.book,
      state.bibleState.chapter
    );
  } catch (err) {
    document.getElementById("bible-verses").textContent = `加载圣经目录失败：${err.message}`;
  }
}

function populateChapterSelect() {
  const bookId = document.getElementById("bible-book").value;
  const book = state.bibleBooks.find((b) => b.id === bookId) || state.bibleBooks[0];
  if (!book) return;
  const chSel = document.getElementById("bible-chapter");
  let opts = "";
  for (let i = 1; i <= book.chapters; i++) {
    opts += `<option value="${i}">第 ${i} 章</option>`;
  }
  chSel.innerHTML = opts;
}

async function loadBibleChapter(translation, book, chapter) {
  const versesEl = document.getElementById("bible-verses");
  document.getElementById("bible-ai-story-box").classList.add("hidden");
  versesEl.innerHTML = '<div class="loading-box">正在加载现代英语圣经章节...</div>';
  try {
    const data = await apiGet(
      `/api/bible/chapter?translation=${encodeURIComponent(translation)}&book=${encodeURIComponent(book)}&chapter=${chapter}`
    );
    state.currentBibleData = data;
    document.getElementById("bible-title").textContent =
      `${data.book.zh} ${data.book.en} · 第 ${data.chapter} 章 (${data.translation})`;
    document.getElementById("btn-bible-prev").disabled = !data.prev_chapter;
    document.getElementById("btn-bible-next").disabled = !data.next_chapter;

    versesEl.innerHTML = data.verses
      .map((v) => {
        if (v.heading) return `<div class="verse-heading">${escapeHtml(v.heading)}</div>`;
        return `<p class="verse-line"><span class="verse-num">${v.number || ""}</span>${renderInteractiveEnglish(v.text)}</p>`;
      })
      .join("");
    return data;
  } catch (err) {
    versesEl.innerHTML = `<div class="empty-box">章节加载失败：${escapeHtml(err.message)}</div>`;
    return null;
  }
}

function bibleDataToTrack(data) {
  return {
    id: `bible_${data.translation}_${data.book.id}_${data.chapter}`,
    type: "bible",
    title: `${data.book.en} Chapter ${data.chapter} (${data.book.zh})`,
    source: `现代英语圣经 · ${data.translation}`,
    badge: "现代圣经",
    text: data.full_text,
    nextChapter: data.next_chapter,
    voice: "en-US-EmmaNeural",
  };
}

async function playBibleCurrent(data = state.currentBibleData) {
  if (!data) return;
  await playSingleTrack(bibleDataToTrack(data));
}

// ==================== Tab 3: Audiobooks, Talks & Custom Text ====================

async function initCuratedBooks() {
  const grid = document.getElementById("curated-books-grid");
  try {
    const books = await apiGet("/api/audiobooks/curated");
    grid.innerHTML = books
      .map(
        (b, idx) => `
        <article class="item-card">
          <div>
            <div class="item-meta">
              <span class="tag amber">${escapeHtml(b.category)}</span>
              <span>${escapeHtml(b.author)}</span>
            </div>
            <h3 class="item-title" style="margin-top:8px">${escapeHtml(b.zh_title)}</h3>
            <p class="hint-text">${escapeHtml(b.en_title)}</p>
            <p class="item-desc" style="margin-top:6px">${escapeHtml(b.note)}</p>
          </div>
          <div class="item-actions">
            <button class="btn-primary small" data-curbook="${idx}">🎧 查看免费真人音频章节</button>
          </div>
        </article>`
      )
      .join("");

    grid.querySelectorAll("[data-curbook]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const b = books[parseInt(btn.dataset.curbook, 10)];
        btn.disabled = true;
        btn.textContent = "检索书库中...";
        try {
          const res = await apiGet(`/api/audiobooks/search?q=${encodeURIComponent(b.query)}`);
          if (res.books && res.books.length) {
            // Pick best match that has RSS URL
            const best = res.books.find((x) => x.url_rss) || res.books[0];
            await openAudiobookTracks(best);
          } else {
            showToast("LibriVox 暂时未返回该书，可试试手动搜索");
          }
        } catch (err) {
          showToast(`查询失败：${err.message}`, 3500);
        } finally {
          btn.disabled = false;
          btn.textContent = "🎧 查看免费真人音频章节";
        }
      });
    });
  } catch (err) {
    grid.innerHTML = `<div class="empty-box">书单加载失败：${escapeHtml(err.message)}</div>`;
  }
}

async function searchLibriVox(query) {
  const container = document.getElementById("librivox-results");
  container.innerHTML = '<div class="loading-box">正在搜索 LibriVox 免费真人有声书库...</div>';
  try {
    const res = await apiGet(`/api/audiobooks/search?q=${encodeURIComponent(query)}`);
    const books = res.books || [];
    if (!books.length) {
      container.innerHTML = '<div class="empty-box">未找到相关免费英文有声书，请尝试简短一点的英文关键词。</div>';
      return;
    }
    container.innerHTML = books
      .map(
        (b, idx) => `
        <article class="item-card">
          <div>
            <div class="item-meta">
              <span class="tag">LibriVox 真人朗读</span>
              <span>${escapeHtml(b.totaltime || `${b.num_sections} 节`)}</span>
            </div>
            <h3 class="item-title" style="margin-top:8px">${escapeHtml(b.title)}</h3>
            <p class="hint-text">作者：${escapeHtml(b.author)}</p>
            <p class="item-desc" style="margin-top:6px">${escapeHtml(b.description || "")}</p>
          </div>
          <div class="item-actions">
            <button class="btn-primary small" data-lv-open="${idx}">🎧 打开章节列表</button>
          </div>
        </article>`
      )
      .join("");

    container.querySelectorAll("[data-lv-open]").forEach((btn) => {
      btn.addEventListener("click", () => openAudiobookTracks(books[parseInt(btn.dataset.lvOpen, 10)]));
    });
  } catch (err) {
    container.innerHTML = `<div class="empty-box">搜索失败：${escapeHtml(err.message)}</div>`;
  }
}

async function openAudiobookTracks(book) {
  const modal = document.getElementById("book-tracks-modal");
  const titleEl = document.getElementById("tracks-modal-title");
  const subEl = document.getElementById("tracks-modal-sub");
  const bodyEl = document.getElementById("tracks-modal-body");
  modal.classList.remove("hidden");
  titleEl.textContent = book.title;
  subEl.textContent = `作者：${book.author || ""} · 正在加载章节 MP3...`;
  bodyEl.innerHTML = '<div class="loading-box">正在获取免费真人音频章节...</div>';

  try {
    const res = await apiGet(`/api/audiobooks/tracks?rss_url=${encodeURIComponent(book.url_rss)}`);
    const tracks = res.tracks || [];
    subEl.textContent = `共 ${tracks.length} 节 · 点击播放自动顺序续播，点 ✈️ 可离线保存到手机`;

    const queueTracks = tracks.map((t) => ({
      id: `lv_${book.id}_${t.index}`,
      title: `${book.title} — ${t.title}`,
      source: `LibriVox · ${book.author || ""}`,
      badge: "有声书",
      text: "",
      audioUrl: t.audio_url,
    }));

    bodyEl.innerHTML = tracks
      .map(
        (t, idx) => `
        <div class="track-row">
          <div>
            <div class="track-row-title">${t.index}. ${escapeHtml(t.title)}</div>
            <div class="hint-text">${escapeHtml(t.duration || "MP3 真人朗读")}</div>
          </div>
          <div class="bar-actions">
            <button class="btn-primary small" data-tr-play="${idx}">▶ 播放</button>
            <button class="btn-ghost small" data-tr-cache="${idx}">✈️ 离线</button>
          </div>
        </div>`
      )
      .join("");

    bodyEl.querySelectorAll("[data-tr-play]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.trPlay, 10);
        playQueue(queueTracks, idx);
        modal.classList.add("hidden");
      });
    });

    bodyEl.querySelectorAll("[data-tr-cache]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.trCache, 10);
        cacheTrackOffline(queueTracks[idx]);
      });
    });
  } catch (err) {
    bodyEl.innerHTML = `<div class="empty-box">章节加载失败：${escapeHtml(err.message)}</div>`;
  }
}

async function loadTalks(source = state.talksSource) {
  state.talksSource = source;
  const list = document.getElementById("talks-list");
  list.innerHTML = '<div class="loading-box">正在加载官方免费英文演讲/播客...</div>';
  try {
    const data = await apiGet(`/api/talks?source=${encodeURIComponent(source)}`);
    const items = data.items || [];
    if (!items.length) {
      list.innerHTML = '<div class="empty-box">该频道暂时未能拉取到音频，请切换其他频道。</div>';
      return;
    }

    const tracks = items.map((it) => ({
      id: `talk_${it.id}`,
      title: it.title,
      source: data.name,
      badge: "演讲/播客",
      text: it.summary || "",
      audioUrl: it.audio_url,
    }));

    list.innerHTML = items
      .map(
        (it, idx) => `
        <article class="item-card">
          <div>
            <div class="item-meta">
              <span class="tag">${escapeHtml(data.name.split(" ")[0])}</span>
              <span>${escapeHtml(it.duration || it.published.slice(0, 16))}</span>
            </div>
            <h3 class="item-title" style="margin-top:8px">${renderInteractiveEnglish(it.title)}</h3>
            <p class="item-desc" style="margin-top:6px">${renderInteractiveEnglish((it.summary || "").slice(0, 220))}</p>
          </div>
          <div class="item-actions">
            <button class="btn-primary small" data-talk-play="${idx}">▶ 播放原声</button>
            <button class="btn-ghost small" data-talk-cache="${idx}">✈️ 离线缓存</button>
          </div>
        </article>`
      )
      .join("");

    list.querySelectorAll("[data-talk-play]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playQueue(tracks, parseInt(btn.dataset.talkPlay, 10));
      });
    });

    list.querySelectorAll("[data-talk-cache]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cacheTrackOffline(tracks[parseInt(btn.dataset.talkCache, 10)]);
      });
    });
  } catch (err) {
    list.innerHTML = `<div class="empty-box">加载失败：${escapeHtml(err.message)}</div>`;
  }
}

// ==================== Tab 4: AI Speaking Coach & Voice Translator ====================

async function initCoach() {
  state.scenarios = await apiGet("/api/scenarios");
  renderScenarioList();
  selectScenario(state.activeScenarioId);
  updateCoachKeyWarning();
}

function updateCoachKeyWarning() {
  document.getElementById("coach-key-warning").classList.toggle("hidden", !!state.settings.geminiKey);
}

function renderScenarioList() {
  const el = document.getElementById("scenario-list");
  el.innerHTML = state.scenarios
    .map(
      (s) => `
      <button class="scenario-btn ${s.id === state.activeScenarioId ? "active" : ""}" data-sc="${s.id}">
        <span class="sc-icon">${s.icon}</span>
        <span>
          <span class="sc-zh">${escapeHtml(s.zh)}</span>
          <span class="sc-en">${escapeHtml(s.en)}</span>
        </span>
      </button>`
    )
    .join("");
  el.querySelectorAll("[data-sc]").forEach((btn) => {
    btn.addEventListener("click", () => selectScenario(btn.dataset.sc));
  });
}

function selectScenario(id, preserveContext = false) {
  state.activeScenarioId = id;
  if (!preserveContext) state.chatContext = null;
  state.chatHistory = [];
  renderScenarioList();
  renderContextPill();

  const sc = state.scenarios.find((s) => s.id === id) || state.scenarios[0];
  document.getElementById("chat-scenario-title").textContent = `${sc.icon} ${sc.zh}`;
  document.getElementById("chat-scenario-sub").textContent = sc.en;

  const phrasesEl = document.getElementById("scenario-phrases");
  phrasesEl.innerHTML = (sc.phrases || [])
    .map(
      (p, idx) => `
      <div class="phrase-item">
        <div>
          <div class="phrase-en">${renderInteractiveEnglish(p.en)}</div>
          <div class="phrase-zh">${escapeHtml(p.zh)}</div>
        </div>
        <div class="bar-actions">
          <button class="btn-ghost small" data-ph-speak="${idx}">🔊</button>
          <button class="btn-ghost small" data-ph-use="${idx}">填入</button>
        </div>
      </div>`
    )
    .join("");

  phrasesEl.querySelectorAll("[data-ph-speak]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = sc.phrases[parseInt(btn.dataset.phSpeak, 10)];
      playSingleTrack({
        title: p.en,
        source: sc.zh,
        badge: "高频句",
        text: p.en,
      });
    });
  });

  phrasesEl.querySelectorAll("[data-ph-use]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = sc.phrases[parseInt(btn.dataset.phUse, 10)];
      document.getElementById("chat-input").value = p.en;
      document.getElementById("chat-input").focus();
    });
  });

  const msgs = document.getElementById("chat-messages");
  msgs.innerHTML = "";
  appendChatMessage("ai", {
    reply_en: sc.starter_en,
    reply_zh: sc.starter_zh,
    coaching: "",
  });
}

function renderContextPill() {
  const pill = document.getElementById("chat-context-pill");
  if (state.chatContext) {
    document.getElementById("chat-context-label").textContent = `📌 正在讨论：${state.chatContext.label}`;
    pill.classList.remove("hidden");
  } else {
    pill.classList.add("hidden");
  }
}

function jumpToCoachWithContext(label, text, scenarioId = "news_chat") {
  switchTab("coach");
  closePlayerSheet();
  state.chatContext = { label, text };
  selectScenario(scenarioId, true);
  showToast("已载入该段内容，直接开口或打字提问即可！");
}

function appendChatMessage(role, data) {
  const msgs = document.getElementById("chat-messages");
  const showZh = document.getElementById("chat-show-zh").checked;
  const div = document.createElement("div");
  div.className = `msg ${role}`;

  if (role === "user") {
    div.innerHTML = `<div class="msg-en">${escapeHtml(data.text)}</div>`;
  } else {
    div.innerHTML = `
      <div class="msg-en">${renderInteractiveEnglish(data.reply_en || "")}</div>
      ${data.reply_zh ? `<div class="msg-zh ${showZh ? "" : "hidden"}">${escapeHtml(data.reply_zh)}</div>` : ""}
      ${data.coaching ? `<div class="msg-coach">💡 ${escapeHtml(data.coaching)}</div>` : ""}
      <div class="msg-actions">
        <button class="btn-ghost small msg-replay">🔊 朗读回复</button>
      </div>
    `;
    div.querySelector(".msg-replay").addEventListener("click", () => {
      playSingleTrack({
        title: (data.reply_en || "").slice(0, 60),
        source: "AI 口语教练",
        badge: "口语回复",
        text: data.reply_en,
        audioUrl: data.audio_url || null,
        voice: state.settings.voice,
      });
    });
  }
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
}

async function sendCoachTurn({ message = "", audioBase64 = null, audioMime = null }) {
  if (!state.settings.geminiKey) {
    showToast("请先在右上角「设置」中填入免费 Google AI Studio API Key", 3500);
    openSettingsModal();
    return;
  }

  const sendBtn = document.getElementById("btn-chat-send");
  sendBtn.disabled = true;
  sendBtn.textContent = "思考中...";

  try {
    const res = await apiPost("/api/ai/chat", {
      scenario_id: state.activeScenarioId,
      message,
      audio_base64: audioBase64,
      audio_mime: audioMime,
      history: state.chatHistory,
      context_text: state.chatContext ? state.chatContext.text : null,
      voice: state.settings.voice,
    });

    appendChatMessage("user", { text: res.user_transcript || message || "(语音)" });
    appendChatMessage("ai", res);

    state.chatHistory.push({ role: "user", text: res.user_transcript || message });
    state.chatHistory.push({ role: "model", text: res.reply_en });

    if (res.audio_url) {
      playSingleTrack({
        title: res.reply_en.slice(0, 60),
        source: "AI 口语教练",
        badge: "口语回复",
        text: res.reply_en,
        audioUrl: res.audio_url,
      });
    }
  } catch (err) {
    showToast(err.message, 4000);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "发送";
  }
}

async function toggleMicRecording() {
  const btn = document.getElementById("btn-mic-record");
  const label = document.getElementById("mic-btn-label");

  if (state.isRecording && state.mediaRecorder) {
    state.mediaRecorder.stop();
    state.isRecording = false;
    btn.classList.remove("recording");
    label.textContent = "处理中...";
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("当前浏览器或非 HTTPS 环境限制了麦克风权限，可先用打字或在 localhost/HTTPS 下使用语音", 4500);
    return;
  }

  try {
    audioEl.pause();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Pick iPhone Safari or Chrome/Edge supported MIME type cleanly
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac"];
    const chosenMime = candidates.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || "";

    state.audioChunks = [];
    const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
    state.mediaRecorder = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) state.audioChunks.push(e.data);
    };

    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(state.audioChunks, { type: recorder.mimeType || chosenMime || "audio/mp4" });
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = String(reader.result || "").split(",")[1];
        label.textContent = "点我说话";
        if (base64) {
          await sendCoachTurn({
            audioBase64: base64,
            audioMime: blob.type || "audio/mp4",
          });
        }
      };
      reader.readAsDataURL(blob);
    };

    recorder.start();
    state.isRecording = true;
    btn.classList.add("recording");
    label.textContent = "正在听 · 点我发送";
  } catch (err) {
    showToast(`无法开启麦克风：${err.message}`, 3500);
    label.textContent = "点我说话";
  }
}

// ==================== Hands-Free Voice Command Switcher ====================

function toggleVoiceCommands() {
  const btn = document.getElementById("btn-voice-cmd");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast("当前浏览器不支持免提语音指令（可在 Safari/Chrome 试试，或在口语页点麦克风说话）", 3800);
    return;
  }

  if (state.voiceCmdActive && state.voiceRecognition) {
    state.voiceCmdActive = false;
    state.voiceRecognition.stop();
    btn.classList.remove("listening");
    btn.textContent = "🎙️ 语音切台";
    showToast("已关闭免提语音切台");
    return;
  }

  const rec = new SR();
  rec.lang = "zh-CN";
  rec.continuous = true;
  rec.interimResults = false;

  rec.onresult = (event) => {
    const last = event.results[event.results.length - 1];
    if (!last || !last.isFinal) return;
    const cmd = last[0].transcript.trim().toLowerCase();
    showToast(`🎙️ 听到指令：${cmd}`, 2000);

    if (/下一|next|换一/.test(cmd)) {
      playNextInQueue();
    } else if (/上一|prev/.test(cmd)) {
      playPrevInQueue();
    } else if (/暂停|停|pause|stop/.test(cmd)) {
      audioEl.pause();
    } else if (/播放|继续|play/.test(cmd)) {
      audioEl.play();
    } else if (/慢|slower/.test(cmd)) {
      state.settings.speed = Math.max(0.75, +(state.settings.speed - 0.1).toFixed(2));
      audioEl.playbackRate = state.settings.speed;
      showToast(`语速已调慢至 ${state.settings.speed}x`);
    } else if (/快|faster/.test(cmd)) {
      state.settings.speed = Math.min(1.25, +(state.settings.speed + 0.1).toFixed(2));
      audioEl.playbackRate = state.settings.speed;
      showToast(`语速已调快至 ${state.settings.speed}x`);
    } else if (/圣经|bible/.test(cmd)) {
      switchTab("bible");
      playBibleCurrent();
    } else if (/新闻|news/.test(cmd)) {
      switchTab("news");
      if (state.newsItems.length) playQueue(state.newsItems.slice(0, 5).map(newsToTrack), 0);
    }
  };

  rec.onerror = () => {
    state.voiceCmdActive = false;
    btn.classList.remove("listening");
    btn.textContent = "🎙️ 语音切台";
  };

  rec.onend = () => {
    if (state.voiceCmdActive) {
      try {
        rec.start();
      } catch (e) {}
    }
  };

  try {
    rec.start();
    state.voiceRecognition = rec;
    state.voiceCmdActive = true;
    btn.classList.add("listening");
    btn.textContent = "🎙️ 监听中...";
    showToast("免提切台已开启：可说「下一条 / 暂停 / 播圣经 / 播新闻 / 慢一点」", 3500);
  } catch (err) {
    showToast(`语音切台启动失败：${err.message}`);
  }
}

// ==================== One-Tap Bedtime Auto-Radio ====================

async function startBedtimeRadio() {
  showToast("🌙 正在为你编排今晚睡前电台（新闻 + 现代英语圣经 + 30分钟定时）...");
  const queue = [];

  try {
    if (!state.newsItems.length) {
      const newsData = await apiGet("/api/news?category=all");
      state.newsItems = newsData.items || [];
    }
    state.newsItems.slice(0, 3).forEach((n) => queue.push(newsToTrack(n)));

    if (!state.currentBibleData) {
      await loadBibleChapter(
        state.bibleState.translation,
        state.bibleState.book,
        state.bibleState.chapter
      );
    }
    if (state.currentBibleData) {
      queue.push(bibleDataToTrack(state.currentBibleData));
    }

    if (!queue.length) {
      showToast("未能拉取到内容，请检查网络");
      return;
    }

    // Gentle bedtime speed & 30-minute timer
    state.settings.speed = 0.85;
    document.getElementById("player-speed").value = "0.85";
    document.getElementById("sleep-timer-select").value = "30";
    setSleepTimer(30);

    await playQueue(queue, 0);
    openPlayerSheet();
  } catch (err) {
    showToast(`编排睡前连播失败：${err.message}`, 3500);
  }
}

// ==================== Tap-to-Define Word Popup ====================

let currentPopupWord = "";

document.addEventListener("click", async (e) => {
  const wordEl = e.target.closest(".tap-word");
  if (!wordEl) return;

  const word = wordEl.textContent.trim();
  if (!word || word.length < 2) return;

  currentPopupWord = word;
  const popup = document.getElementById("word-popup");
  popup.classList.remove("hidden");
  document.getElementById("wp-word").textContent = word;
  document.getElementById("wp-phonetic").textContent = "";
  document.getElementById("wp-zh").textContent = "正在查询中文释义...";
  document.getElementById("wp-en").textContent = "";
  document.getElementById("wp-example").textContent = "";

  const context = (wordEl.parentElement?.textContent || "").slice(0, 200);
  try {
    const res = await apiGet(
      `/api/define?word=${encodeURIComponent(word)}&context=${encodeURIComponent(context)}`
    );
    document.getElementById("wp-phonetic").textContent = res.phonetic || "";
    document.getElementById("wp-zh").textContent = res.zh || "暂无中文释义";
    document.getElementById("wp-en").textContent = res.en_def || "";
    document.getElementById("wp-example").textContent = res.example ? `例句: ${res.example}` : "";
  } catch (err) {
    document.getElementById("wp-zh").textContent = "查询失败，请稍后重试";
  }
});

document.getElementById("wp-close").addEventListener("click", () => {
  document.getElementById("word-popup").classList.add("hidden");
});

document.getElementById("wp-speak").addEventListener("click", async () => {
  if (!currentPopupWord) return;
  try {
    const blob = await fetchTtsBlob(currentPopupWord, "en-US-AvaNeural");
    const quickAudio = new Audio(URL.createObjectURL(blob));
    quickAudio.play();
  } catch (e) {}
});

// ==================== Navigation, Modals & Event Bindings ====================

function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

function openPlayerSheet() {
  document.getElementById("player-sheet").classList.remove("hidden");
}

function closePlayerSheet() {
  document.getElementById("player-sheet").classList.add("hidden");
}

function openSettingsModal() {
  document.getElementById("setting-gemini-key").value = state.settings.geminiKey;
  document.getElementById("setting-voice").value = state.settings.voice;
  document.getElementById("setting-speed").value = String(state.settings.speed);
  document.getElementById("settings-modal").classList.remove("hidden");
}

function bindEvents() {
  // Main tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Top actions
  document.getElementById("btn-bedtime-radio").addEventListener("click", startBedtimeRadio);
  document.getElementById("btn-voice-cmd").addEventListener("click", toggleVoiceCommands);
  document.getElementById("btn-settings").addEventListener("click", openSettingsModal);
  document.getElementById("btn-open-settings-from-coach").addEventListener("click", openSettingsModal);
  document.getElementById("close-settings").addEventListener("click", () =>
    document.getElementById("settings-modal").classList.add("hidden")
  );
  document.getElementById("btn-save-settings").addEventListener("click", () => {
    state.settings.geminiKey = document.getElementById("setting-gemini-key").value.trim();
    state.settings.voice = document.getElementById("setting-voice").value;
    state.settings.speed = parseFloat(document.getElementById("setting-speed").value);
    localStorage.setItem("er_gemini_key", state.settings.geminiKey);
    localStorage.setItem("er_voice", state.settings.voice);
    localStorage.setItem("er_speed", String(state.settings.speed));
    audioEl.playbackRate = state.settings.speed;
    document.getElementById("player-speed").value = String(state.settings.speed);
    updateCoachKeyWarning();
    document.getElementById("settings-modal").classList.add("hidden");
    showToast("✅ 设置已保存");
  });

  // News chips
  document.querySelectorAll("#news-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#news-chips .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      loadNews(c.dataset.cat);
    });
  });
  document.getElementById("btn-refresh-news").addEventListener("click", () => loadNews(state.newsCategory));
  document.getElementById("btn-play-all-news").addEventListener("click", () => {
    if (!state.newsItems.length) return;
    playQueue(state.newsItems.slice(0, 5).map(newsToTrack), 0);
  });

  // Bible controls
  document.getElementById("bible-translation").addEventListener("change", (e) => {
    state.bibleState.translation = e.target.value;
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("bible-book").addEventListener("change", (e) => {
    state.bibleState.book = e.target.value;
    state.bibleState.chapter = 1;
    populateChapterSelect();
    document.getElementById("bible-chapter").value = "1";
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    loadBibleChapter(state.bibleState.translation, state.bibleState.book, 1);
  });
  document.getElementById("bible-chapter").addEventListener("change", (e) => {
    state.bibleState.chapter = parseInt(e.target.value, 10);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-prev").addEventListener("click", () => {
    if (!state.currentBibleData?.prev_chapter) return;
    state.bibleState.chapter = state.currentBibleData.prev_chapter;
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-next").addEventListener("click", () => {
    if (!state.currentBibleData?.next_chapter) return;
    state.bibleState.chapter = state.currentBibleData.next_chapter;
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-play").addEventListener("click", () => playBibleCurrent());
  document.getElementById("btn-bible-cache").addEventListener("click", () => {
    if (state.currentBibleData) cacheTrackOffline(bibleDataToTrack(state.currentBibleData));
  });
  document.getElementById("btn-bible-bedtime").addEventListener("click", async () => {
    if (!state.currentBibleData) return;
    if (!state.settings.geminiKey) {
      showToast("请先在右上角「设置」中填入免费 Google AI Studio Key");
      openSettingsModal();
      return;
    }
    const btn = document.getElementById("btn-bible-bedtime");
    btn.disabled = true;
    btn.textContent = "🌙 正在编写睡前故事版...";
    try {
      const res = await apiPost("/api/ai/rewrite", {
        title: `${state.currentBibleData.book.en} Chapter ${state.currentBibleData.chapter}`,
        text: state.currentBibleData.full_text,
        mode: "bedtime_story",
        voice: "en-US-EmmaNeural",
      });
      const box = document.getElementById("bible-ai-story-box");
      box.classList.remove("hidden");
      box.innerHTML = `
        <h4>🌙 现代美语睡前故事版</h4>
        <p class="hint-text" style="margin-bottom:8px">中文导读：${escapeHtml(res.summary_zh)}</p>
        <div class="verses-body">${renderInteractiveEnglish(res.story_en)}</div>
      `;
      playSingleTrack({
        id: `bible_story_${state.currentBibleData.book.id}_${state.currentBibleData.chapter}`,
        title: `🌙 ${state.currentBibleData.book.zh} 第${state.currentBibleData.chapter}章 · 睡前故事版`,
        source: "现代美语睡前圣经故事",
        badge: "睡前故事",
        text: res.story_en,
        audioUrl: res.audio_url,
      });
    } catch (err) {
      showToast(err.message, 3500);
    } finally {
      btn.disabled = false;
      btn.textContent = "🌙 AI 睡前现代故事版";
    }
  });

  // Books sub-tabs
  document.querySelectorAll("#books-subtabs .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#books-subtabs .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      document.querySelectorAll(".sub-panel").forEach((p) => p.classList.remove("active"));
      document.getElementById(`books-sub-${c.dataset.sub}`).classList.add("active");
      if (c.dataset.sub === "talks" && !document.getElementById("talks-list").children.length) {
        loadTalks(state.talksSource);
      }
    });
  });

  document.getElementById("librivox-search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = document.getElementById("librivox-query").value.trim();
    if (q) searchLibriVox(q);
  });

  document.getElementById("close-tracks-modal").addEventListener("click", () => {
    document.getElementById("book-tracks-modal").classList.add("hidden");
  });

  document.querySelectorAll("#talks-source-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#talks-source-chips .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      loadTalks(c.dataset.source);
    });
  });

  // Custom TXT upload & play
  document.getElementById("custom-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById("custom-file-name").textContent = file.name;
    document.getElementById("custom-title").value = file.name.replace(/\.txt$/i, "");
    const text = await file.text();
    document.getElementById("custom-text").value = text.slice(0, 12000);
    if (text.length > 12000) {
      showToast("文件较长，已自动载入前 12,000 字符供本次朗读", 3500);
    }
  });

  const makeCustomTrack = () => {
    const text = document.getElementById("custom-text").value.trim();
    const title = document.getElementById("custom-title").value.trim() || "我的自导入英文朗读";
    if (!text) {
      showToast("请先粘贴英文内容或选择 .txt 文件");
      return null;
    }
    return {
      id: `custom_${Date.now()}`,
      title,
      source: "自导入英文文本",
      badge: "自导入",
      text,
    };
  };

  document.getElementById("btn-custom-play").addEventListener("click", () => {
    const t = makeCustomTrack();
    if (t) {
      playSingleTrack(t);
      openPlayerSheet();
    }
  });

  document.getElementById("btn-custom-cache").addEventListener("click", () => {
    const t = makeCustomTrack();
    if (t) cacheTrackOffline(t);
  });

  // Coach chat events
  document.getElementById("btn-chat-send").addEventListener("click", () => {
    const input = document.getElementById("chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    input.value = "";
    sendCoachTurn({ message: msg });
  });
  document.getElementById("chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      document.getElementById("btn-chat-send").click();
    }
  });
  document.getElementById("btn-mic-record").addEventListener("click", toggleMicRecording);
  document.getElementById("btn-chat-reset").addEventListener("click", () => selectScenario(state.activeScenarioId));
  document.getElementById("btn-clear-context").addEventListener("click", () => {
    state.chatContext = null;
    renderContextPill();
  });
  document.getElementById("chat-show-zh").addEventListener("change", (e) => {
    document.querySelectorAll(".msg-zh").forEach((el) => el.classList.toggle("hidden", !e.target.checked));
  });

  // Offline clear
  document.getElementById("btn-clear-offline").addEventListener("click", async () => {
    if (!state.offlineItems.length) return;
    if ("caches" in window) await caches.delete(OFFLINE_CACHE_NAME);
    state.offlineItems = [];
    saveOfflineRegistry();
    showToast("已清空所有离线缓存");
  });

  // Player controls
  const togglePlay = () => {
    if (audioEl.paused) audioEl.play().catch(() => {});
    else audioEl.pause();
  };
  document.getElementById("btn-play-pause").addEventListener("click", togglePlay);
  document.getElementById("sheet-play-pause").addEventListener("click", togglePlay);
  document.getElementById("btn-next-track").addEventListener("click", playNextInQueue);
  document.getElementById("sheet-next").addEventListener("click", playNextInQueue);
  document.getElementById("btn-prev-track").addEventListener("click", playPrevInQueue);
  document.getElementById("sheet-prev").addEventListener("click", playPrevInQueue);
  document.getElementById("btn-seek-back").addEventListener("click", () => {
    audioEl.currentTime = Math.max(0, (audioEl.currentTime || 0) - 15);
  });
  document.getElementById("btn-seek-fwd").addEventListener("click", () => {
    audioEl.currentTime = Math.min(audioEl.duration || 0, (audioEl.currentTime || 0) + 15);
  });
  document.getElementById("seek-slider").addEventListener("input", (e) => {
    if (audioEl.duration) {
      audioEl.currentTime = (parseFloat(e.target.value) / 100) * audioEl.duration;
    }
  });
  document.getElementById("player-speed").addEventListener("change", (e) => {
    state.settings.speed = parseFloat(e.target.value);
    localStorage.setItem("er_speed", String(state.settings.speed));
    audioEl.playbackRate = state.settings.speed;
  });
  document.getElementById("sleep-timer-select").addEventListener("change", (e) => {
    setSleepTimer(parseInt(e.target.value, 10));
  });
  document.getElementById("btn-expand-player").addEventListener("click", openPlayerSheet);
  document.getElementById("btn-expand-icon").addEventListener("click", openPlayerSheet);
  document.getElementById("btn-collapse-player").addEventListener("click", closePlayerSheet);
  document.getElementById("btn-cache-current").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur) cacheTrackOffline(cur);
  });
  document.getElementById("btn-ask-ai-current").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (!cur) return;
    jumpToCoachWithContext(cur.title, cur.text || cur.title, "news_chat");
  });
}

// ==================== Bootstrap ====================

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  bindEvents();
  document.getElementById("player-speed").value = String(state.settings.speed);

  try {
    state.voices = await apiGet("/api/voices");
    document.getElementById("setting-voice").innerHTML = state.voices
      .map((v) => `<option value="${v.id}">${escapeHtml(v.name)}</option>`)
      .join("");
  } catch (e) {}

  renderOfflineHub();
  await Promise.allSettled([loadNews("all"), initBible(), initCuratedBooks(), initCoach()]);
}

init();
