/* My English Radio & Coach — Modular ES Frontend Controller (v3: P0+P1+P2 Complete Upgrade) */

import {
  logDiag,
  markSwitchStart,
  markTrackEnded,
  markPlayingStarted,
  markUnexpectedInterruption,
  exportDiagnosticsJson,
} from "./modules/diagnostics.js";
import {
  apiGet as modApiGet,
  apiPost as modApiPost,
  fetchWithFullTimeout,
  buildApiHeaders,
} from "./modules/api.js";
import {
  detectIOS,
  playerMachine,
  createManagedObjectUrl,
  revokeManagedObjectUrl,
  revokeTrackResources,
  pruneQueueObjectUrls,
  beginPlaybackIntent,
  invalidatePlaybackSession,
  isSessionActive,
  grantVisibilityGrace,
  speakWordSafe,
} from "./modules/player.js";
import {
  WAKE_WORD_REGEX,
  tryInstantLocalControl,
  disposeMediaStream,
  voiceMachine,
} from "./modules/voice.js";
import {
  OFFLINE_CACHE_NAME,
  loadOfflineBundles,
  deleteOfflineBundle,
  clearAllOfflineBundles,
  cacheTracksBundle,
  importPcOfflinePack,
} from "./modules/offline.js";

const state = {
  settings: {
    geminiKey: localStorage.getItem("er_gemini_key") || "",
    voice: localStorage.getItem("er_voice") || "en-US-AndrewNeural",
    speed: parseFloat(localStorage.getItem("er_speed") || "0.95"),
    autoPronounce: localStorage.getItem("er_auto_pronounce") !== "false",
    enOnlyMode: localStorage.getItem("er_vocab_en_only") === "true",
    keepScreenOn: localStorage.getItem("er_keep_screen_on") !== "false",
    continuousMicGuard: localStorage.getItem("er_continuous_mic_guard") === "true",
    bibleNarrator: localStorage.getItem("er_bible_narrator") || "souer",
    volume: parseFloat(localStorage.getItem("er_volume") || "0.85"),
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
  talksSource: "college_bound",
  scenarios: [],
  activeScenarioId: "school_parent",
  chatHistory: [],
  chatContext: null,
  queue: [],
  queueIndex: -1,
  sleepTimerEnd: null,
  sleepStopAfterTrack: false,
  sleepIntervalId: null,
  offlineItems: JSON.parse(localStorage.getItem("er_offline_items") || "[]"),
  vocab: JSON.parse(localStorage.getItem("er_vocab_list") || "[]"),
  vocabFilter: "all",
  flashcards: [],
  flashcardIdx: 0,
  mediaRecorder: null,
  audioChunks: [],
  isRecording: false,
  directorRecorder: null,
  directorChunks: [],
  isDirectorRecording: false,
  vadCleanup: null,
  liveReaderCollapsed: false,
  activeSubSegments: [],
  activeSubIndex: -1,
  sleepGuardEnabled: false,
  sleepGuardIdleMinutes: 20,
  lastUserActivity: Date.now(),
  sleepGuardCheckId: null,
  sleepGuardCountdownId: null,
  sleepGuardPromptOpen: false,
  sleepGuardMicStop: null,
  continuousMicStop: null,
  wakeLockSentinel: null,
  wakeLockManual: false,
  serverHasGeminiKey: false,
  playRequestId: 0,
  syncOffsetSec: 0,
  handsFreeOn: false,
  handsFreeRec: null,
  wakeWordArmedUntil: 0,
  bookProgress: JSON.parse(localStorage.getItem("er_book_progress") || "{}"),
  curatedBooks: [],
  bookGroupFilter: "all",
  apiCache: new Map(),
  lastAudioTime: 0,
  lastAudioProgressAt: 0,
  stallRecoverCount: 0,
  isRecoveringStall: false,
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
  return safe.replace(/\b([A-Za-z][A-Za-z'-]{1,})\b/g, '<span class="tap-word">$1</span>');
}

function apiHeaders(url = "", extra = {}) {
  return buildApiHeaders(url, state.settings.geminiKey, extra);
}

async function apiGet(url, opts = {}) {
  return modApiGet(url, state.settings.geminiKey, opts);
}

async function apiPost(url, body, opts = {}) {
  return modApiPost(url, body, state.settings.geminiKey, opts);
}

function setSwitchingStatus(msg, { showResumeBtn = false } = {}) {
  const bar = document.getElementById("switch-loading-bar");
  const txt = document.getElementById("switch-loading-text");
  const resumeBtn = document.getElementById("btn-tap-resume-audio");
  const panel = document.getElementById("live-reader-panel");
  if (panel) panel.classList.remove("hidden");
  if (bar && txt) {
    txt.textContent = msg;
    bar.classList.remove("hidden");
  }
  if (resumeBtn) resumeBtn.classList.toggle("hidden", !showResumeBtn);
  const miniMeta = document.getElementById("mini-meta");
  if (miniMeta) miniMeta.textContent = showResumeBtn ? `▶ ${msg}` : `⏳ ${msg}`;
}

function clearSwitchingStatus() {
  const bar = document.getElementById("switch-loading-bar");
  const resumeBtn = document.getElementById("btn-tap-resume-audio");
  if (bar) bar.classList.add("hidden");
  if (resumeBtn) resumeBtn.classList.add("hidden");
}

function speedToEdgeRate() {
  return "+0%";
}

async function fetchTtsBlob(text, voice, signal = null) {
  return fetchWithFullTimeout(
    "/api/tts/raw",
    {
      method: "POST",
      headers: buildApiHeaders("/api/tts/raw", state.settings.geminiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        text,
        voice: voice || state.settings.voice,
        rate: speedToEdgeRate(),
      }),
    },
    { timeoutMs: 24000, mode: "blob", externalSignal: signal }
  );
}

function base64ToAudioBlob(b64, mime = "audio/mpeg") {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function splitTextIntoPages(text, maxChars = 1500, firstPageChars = 900) {
  const clean = (text || "").trim();
  if (!clean) return [];
  if (clean.length <= firstPageChars) return [clean];
  const sentences = clean
    .split(/(?<=[.!?。！？])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const pages = [];
  let buf = "";
  for (const s of sentences) {
    const limit = pages.length === 0 ? firstPageChars : maxChars;
    if (buf && buf.length + s.length + 1 > limit) {
      pages.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf.trim()) pages.push(buf.trim());
  return pages.length ? pages : [clean.slice(0, maxChars)];
}

async function fetchTtsTimed(text, voice, signal = null) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const data = await apiPost(
        "/api/tts/timed",
        {
          text,
          voice: voice || state.settings.voice,
          rate: speedToEdgeRate(),
        },
        { timeoutMs: 24000, signal }
      );
      const blob = base64ToAudioBlob(data.audio_base64, "audio/mpeg");
      return { blob, segments: data.segments || [] };
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }
  }
  throw lastErr || new Error("语音合成超时，请重试");
}

async function resolveTrackAudioUrl(track, signal = null) {
  if (track.cachedUrl) return track.cachedUrl;
  if (track.audioUrl) return track.audioUrl;
  if (track._resolvePromise) return track._resolvePromise;
  const spoken = track.ttsText || track.text;
  if (!spoken) throw new Error("该条目没有可朗读的文本");
  track._resolvePromise = fetchTtsTimed(spoken, track.voice || state.settings.voice, signal)
    .then(({ blob, segments }) => {
      if (track._objectUrl) revokeManagedObjectUrl(track._objectUrl);
      const objUrl = createManagedObjectUrl(blob);
      track._blob = blob;
      track._objectUrl = objUrl;
      track.audioUrl = objUrl;
      if (segments.length) {
        track.segments = segments;
        track.segmentKind = "tts_native";
      }
      return objUrl;
    })
    .catch((err) => {
      track._resolvePromise = null;
      throw err;
    });
  return track._resolvePromise;
}

async function speakWordAloud(word) {
  await speakWordSafe(word, fetchTtsBlob, !audioEl.paused);
}

function hasAiKey() {
  return Boolean(state.settings.geminiKey || state.serverHasGeminiKey);
}

function updateAiStatusIndicator(verified = null) {
  const dot = document.getElementById("ai-status-dot");
  if (!dot) return;
  const ok = verified === true || (verified === null && hasAiKey());
  dot.classList.toggle("ok", ok);
  updateCoachKeyWarning();
}

// ==================== API Key Live Verification ====================

async function testGeminiKey(keyOverride = null, showResultEl = false) {
  const key = (keyOverride !== null ? keyOverride : state.settings.geminiKey).trim();
  const resEl = document.getElementById("api-key-test-result");
  if (!key && !state.serverHasGeminiKey) {
    if (showResultEl && resEl) resEl.textContent = "❌ 还没有填入 API Key";
    showToast("请先在「⚙️ 设置」里填入 Google AI Studio API Key（或配置到 Vercel 环境变量永久生效）", 3800);
    openSettingsModal();
    return false;
  }

  if (showResultEl && resEl) resEl.textContent = "正在连接 Google AI 测试...";
  showToast("🧪 正在测试 Google AI 连接...");
  try {
    const headers = {};
    if (key) headers["X-Gemini-Key"] = key;
    const resp = await fetch("/api/ai/test", {
      method: "POST",
      headers,
    });
    const rawText = await resp.text();
    let data = {};
    try {
      data = JSON.parse(rawText);
    } catch (e) {}
    if (!resp.ok) {
      throw new Error(data.detail || `HTTP ${resp.status}: ${rawText.slice(0, 140)}`);
    }
    if (key) {
      state.settings.geminiKey = key;
      localStorage.setItem("er_gemini_key", key);
    }
    updateAiStatusIndicator(true);
    if (showResultEl && resEl) resEl.textContent = `✅ 管用！${data.greeting || "连接成功"}`;
    showToast(`✅ Google AI 正常管用！${data.greeting || ""}`, 4000);
    return true;
  } catch (err) {
    updateAiStatusIndicator(false);
    const msg = `❌ 未连通：${err.message}`;
    if (showResultEl && resEl) resEl.textContent = msg;
    showToast(msg, 4500);
    return false;
  }
}

// ==================== Homepage AI Radio Director ====================

function renderDirectorReply(userText, replyEn, replyZh) {
  const box = document.getElementById("director-reply");
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="hint-text" style="margin-bottom:4px">你：${escapeHtml(userText)}</div>
    ${replyEn ? `<div class="dr-en">${renderInteractiveEnglish(replyEn)}</div>` : ""}
    ${replyZh ? `<div class="dr-zh">${escapeHtml(replyZh)}</div>` : ""}
  `;
}

async function sendDirectorCommand({ message = "", audioBase64 = null, audioMime = null, expectedCmdSeq = null }) {
  const sendBtn = document.getElementById("btn-director-send");
  const cur = state.queue[state.queueIndex];
  sendBtn.disabled = true;
  sendBtn.textContent = "理解中...";

  try {
    const res = await apiPost("/api/ai/command", {
      message,
      audio_base64: audioBase64,
      audio_mime: audioMime,
      current_title: cur ? cur.title : "",
      current_text: cur ? (cur.text || "").slice(0, 1200) : "",
      is_playing: !audioEl.paused,
      voice: state.settings.voice,
    });
    // Drop stale AI commands if a newer voice command (e.g. "停止") already superseded it! (Codex BUG 22)
    if (expectedCmdSeq !== null && expectedCmdSeq !== voiceMachine.cmdSeq) {
      logDiag("voice_cmd_superseded", { expectedCmdSeq, currentCmdSeq: voiceMachine.cmdSeq });
      return false;
    }
    renderDirectorReply(res.user_transcript || message || "(语音)", res.reply_en, res.reply_zh);
    await executeDirectorAction(res);
    return true;
  } catch (err) {
    showToast(err.message, 4000);
    return false;
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "发送";
  }
}

function setAppVolume(level, announce = true) {
  const clamped = Math.min(1, Math.max(0, Number(level)));
  state.settings.volume = clamped;
  localStorage.setItem("er_volume", String(clamped));
  const before = audioEl.volume;
  audioEl.volume = clamped;
  const pct = Math.round(clamped * 100);
  const slider = document.getElementById("player-volume");
  const pctEl = document.getElementById("volume-pct");
  if (slider) slider.value = String(pct);
  if (pctEl) pctEl.textContent = `${pct}%`;

  if (announce) {
    // Detect iOS Safari read-only volume lock honestly so user knows why iPhone side buttons/Siri control hardware volume
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS && Math.abs(audioEl.volume - clamped) > 0.05 && before === 1) {
      showToast(`🔊 网页目标音量 ${pct}%（注：苹果 iOS 禁止网页改手机硬件音量，请用侧边键或叫「嘿 Siri 声音小点」）`, 4500);
    } else {
      showToast(pct === 0 ? "🔇 已静音" : `🔊 音量已调至 ${pct}%`);
    }
  }
}

async function executeDirectorAction(res) {
  const action = res.action;
  const p = res.params || {};

  if (action === "volume_down") {
    const step = parseFloat(p.step || 0.2);
    setAppVolume((state.settings.volume ?? 0.85) - step, true);
  } else if (action === "volume_up") {
    const step = parseFloat(p.step || 0.2);
    setAppVolume((state.settings.volume ?? 0.85) + step, true);
  } else if (action === "set_volume") {
    setAppVolume(parseFloat(p.level ?? 0.5), true);
  } else if (action === "pause") {
    audioEl.pause();
    showToast("⏸ 已暂停播放");
  } else if (action === "resume") {
    if (audioEl.src) audioEl.play().catch(() => {});
    else showToast("当前没有正在播放的节目，请先点播一个频道");
  } else if (action === "stop") {
    stopAudioImmediately();
    setSleepTimer(0);
    document.getElementById("sleep-timer-select").value = "0";
    showToast("⏹ 已关闭播放");
  } else if (action === "next") {
    await playNextInQueue();
  } else if (action === "prev") {
    await playPrevInQueue();
  } else if (action === "set_speed") {
    const spd = Math.min(1.25, Math.max(0.75, parseFloat(p.speed || 0.95)));
    state.settings.speed = spd;
    audioEl.playbackRate = spd;
    document.getElementById("player-speed").value = String(spd);
    showToast(`语速已调整为 ${spd}x`);
  } else if (action === "set_timer") {
    const mins = parseInt(p.minutes ?? 15, 10);
    const sel = document.getElementById("sleep-timer-select");
    if (sel) {
      if (![...sel.options].some((o) => o.value === String(mins))) {
        const opt = document.createElement("option");
        opt.value = String(mins);
        opt.textContent = `${mins} 分钟后停`;
        sel.appendChild(opt);
      }
      sel.value = String(mins);
    }
    setSleepTimer(mins);
  } else if (action === "start_bedtime") {
    await startBedtimeRadio(parseInt(p.minutes || 30, 10));
  } else if (action === "play_news") {
    const cat = p.category || "all";
    switchTab("news");
    document.querySelectorAll("#news-chips .chip").forEach((x) => {
      x.classList.toggle("active", x.dataset.cat === cat);
    });
    await loadNews(cat);
    if (state.newsItems.length) {
      await playQueue(state.newsItems.slice(0, 5).map(newsToTrack), 0);
    }
  } else if (action === "play_bible") {
    switchTab("bible");
    const book = (p.book || state.bibleState.book || "GEN").toUpperCase();
    const chapter = parseInt(p.chapter || 0, 10) || state.bibleState.chapter || 1;
    state.bibleState.book = book;
    state.bibleState.chapter = chapter;
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    const bookSel = document.getElementById("bible-book");
    if (bookSel) {
      bookSel.value = book;
      populateChapterSelect();
      document.getElementById("bible-chapter").value = String(chapter);
    }
    const data = await loadBibleChapter(state.bibleState.translation, book, chapter);
    if (data) {
      if (p.bedtime_story && hasAiKey()) {
        document.getElementById("btn-bible-bedtime").click();
      } else {
        await playBibleCurrent(data);
      }
    }
  } else if (action === "play_book") {
    const q = p.query || "Great Gatsby";
    const ch = Math.max(1, parseInt(p.chapter || 1, 10));
    switchTab("novels");
    setSwitchingStatus(`正在为你切换《${q}》第 ${ch} 章...`);
    showToast(`📚 正在为你加载《${q}》第 ${ch} 章...`);
    // Try precision millisecond-synced Gutenberg chapter first, fallback to LibriVox human tracks
    try {
      const tocCheck = await apiGet(`/api/books/toc?title=${encodeURIComponent(q)}`, { cacheTtlMs: 900000 });
      if (tocCheck.found && tocCheck.total_chapters > 0) {
        await playPrecisionSyncedNovelChapter(q, tocCheck.book_title || q, Math.min(ch, tocCheck.total_chapters));
        return;
      }
      const searchRes = await apiGet(`/api/audiobooks/search?q=${encodeURIComponent(q)}`);
      if (searchRes.books && searchRes.books.length) {
        const best = searchRes.books.find((x) => x.url_rss) || searchRes.books[0];
        const tracksRes = await apiGet(`/api/audiobooks/tracks?rss_url=${encodeURIComponent(best.url_rss)}`);
        if (tracksRes.tracks && tracksRes.tracks.length) {
          const queueTracks = tracksRes.tracks.map((t) => ({
            id: `lv_${best.id}_${t.index}`,
            title: `${best.title} — ${t.title}`,
            source: `LibriVox · ${best.author || ""}`,
            badge: "英文小说",
            text: best.description || "",
            audioUrl: t.audio_url,
            isOriginalAudio: true,
            bookTitle: best.title,
            chapterIndex: t.index,
          }));
          await playQueue(queueTracks, Math.min(ch - 1, queueTracks.length - 1));
          showToast(`🎧 开始播放：${best.title} 第 ${ch} 节`);
        }
      } else {
        showToast(`未在免费库中找到 "${q}"，已打开小说页供你筛选`);
      }
    } catch (err) {
      showToast(`加载小说失败：${err.message}`, 3500);
    }
  } else if (action === "play_talks") {
    const src = p.source || "college_bound";
    switchTab("radio");
    document.querySelectorAll("#tab-radio [data-source]").forEach((x) => {
      x.classList.toggle("active", x.dataset.source === src);
    });
    const tracks = await loadTalks(src);
    if (tracks && tracks.length) {
      await playQueue(tracks, 0);
    }
  } else if (action === "open_coach") {
    switchTab("coach");
    selectScenario(p.scenario_id || "doctor");
  } else if (action === "open_vocab") {
    switchTab("vocab");
    renderVocabList();
  } else if (action === "define_word" && p.word) {
    await lookupAndShowWord(p.word, "");
  } else if (action === "chat_reply" && res.audio_url) {
    await playSingleTrack({
      id: `ai_dir_${Date.now()}`,
      title: `🤖 AI 回复：${(res.user_transcript || "").slice(0, 36)}`,
      source: "AI 电台助手",
      badge: "AI 对话",
      text: `${res.reply_en}\n\n${res.reply_zh || ""}`,
      audioUrl: res.audio_url,
    });
  }
}

// ==================== Hands-Free Voice (Auto-Send on Silence) & iOS Audio Unlock ====================

function unlockAudioElement() {
  // Unlock <audio> on iOS Safari during user tap so async playback after AI responds starts automatically!
  try {
    if (!audioEl.src) {
      audioEl.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      audioEl.volume = 0;
      const p = audioEl.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          audioEl.pause();
          audioEl.volume = 1;
        }).catch(() => {
          audioEl.volume = 1;
        });
      }
    }
  } catch (e) {}
}

async function startSmartVoiceRecorder({ btn, labelEl, idleLabel, onAudioReady, onCancel = () => {} }) {
  unlockAudioElement();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("当前浏览器不支持麦克风权限，请直接打字或在 HTTPS 网页中使用", 4000);
    return null;
  }

  audioEl.pause();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let audioCtx = null;
  let vadTimer = null;
  let maxTimer = null;
  let rec = null;

  try {
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac"];
    const chosenMime =
      candidates.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || "";

    const chunks = [];
    rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);

    let speechDetected = false;
    let silentFrames = 0;
    let stopped = false;

    const disposeAll = () => {
      clearInterval(vadTimer);
      clearTimeout(maxTimer);
      disposeMediaStream(stream, audioCtx);
      audioCtx = null;
    };

    const stopRecordingCleanly = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(vadTimer);
      clearTimeout(maxTimer);
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      btn.classList.remove("recording");
      labelEl.textContent = "识别中...";
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch (e) {
          disposeAll();
          labelEl.textContent = idleLabel;
          onCancel();
        }
      } else {
        disposeAll();
        labelEl.textContent = idleLabel;
        onCancel();
      }
    };

    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    rec.onstop = () => {
      disposeAll();
      const blob = new Blob(chunks, { type: rec.mimeType || chosenMime || "audio/mp4" });
      if (blob.size < 400) {
        labelEl.textContent = idleLabel;
        showToast("没有听到声音，请重试");
        onCancel();
        return;
      }
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = String(reader.result || "").split(",")[1];
        labelEl.textContent = idleLabel;
        if (base64) {
          await onAudioReady(base64, blob.type || "audio/mp4");
        } else {
          onCancel();
        }
      };
      reader.onerror = () => {
        labelEl.textContent = idleLabel;
        onCancel();
      };
      reader.readAsDataURL(blob);
    };

    // Auto-detect silence (1.5s after you stop speaking -> auto-send with zero second click!)
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        let speechFrames = 0;

        vadTimer = setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);

          if (rms > 0.018) {
            speechFrames += 1;
            silentFrames = 0;
            if (speechFrames >= 2) {
              speechDetected = true;
              labelEl.textContent = "在听（说完自动发）";
            }
          } else if (speechDetected) {
            silentFrames += 1;
            if (silentFrames >= 15) {
              stopRecordingCleanly();
            }
          }
        }, 100);
      }
    } catch (e) {}

    maxTimer = setTimeout(() => stopRecordingCleanly(), 12000);
    rec.start();
    btn.classList.add("recording");
    labelEl.textContent = "请说话（说完自动发）";
    return { stop: stopRecordingCleanly };
  } catch (err) {
    clearInterval(vadTimer);
    clearTimeout(maxTimer);
    disposeMediaStream(stream, audioCtx);
    throw err;
  }
}

// ==================== Always-On Hands-Free Wake-Word Voice Assistant ====================

// ==================== Foreground Continuous Voice Control (Modular + 9s Follow-Up Window) ====================

function updateHandsFreeStatusUi(text) {
  const el = document.getElementById("handsfree-status-text");
  if (el) el.textContent = text;
}

async function handleHandsFreeTranscript(rawText) {
  const text = (rawText || "").trim();
  if (!text) return;

  const isArmed = Date.now() < state.wakeWordArmedUntil;
  const wakeMatch = text.match(WAKE_WORD_REGEX);
  if (!wakeMatch && !isArmed) return;

  let commandText = text;
  if (wakeMatch) {
    const cutIdx = wakeMatch.index + wakeMatch[0].length;
    commandText = text.slice(cutIdx).replace(/^[\s,，。、：:！!？?]+/, "").trim();
  }

  // Wake word alone -> open 9s listening window
  if (!commandText) {
    state.wakeWordArmedUntil = Date.now() + 9000;
    if (!audioEl.paused && !detectIOS()) audioEl.volume = Math.min(audioEl.volume, 0.25);
    updateHandsFreeStatusUi("👂 我在听！请直接说出指令（9 秒内无需再叫唤醒词）...");
    showToast("👂 我在听！请直接说出指令", 2200);
    setTimeout(() => {
      if (Date.now() >= state.wakeWordArmedUntil && !state.sleepGuardPromptOpen) {
        if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
        if (state.handsFreeOn && voiceMachine.state === "LISTENING") {
          updateHandsFreeStatusUi("🟢 前台语音监听中：叫「小英」或「你好小英」+指令（如“小英，音量小点 / 切到路加福音第三章 / 暂停”）");
        }
      }
    }, 9200);
    return;
  }

  // Serialize voice commands with cmdSeq — stop/pause immediately supersedes any older in-flight AI command!
  const mySeq = ++voiceMachine.cmdSeq;
  if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
  updateHandsFreeStatusUi(`🎙️ 收到指令：「${commandText}」正在执行...`);

  const instant = tryInstantLocalControl(commandText, state.settings.speed);
  if (instant) {
    if (instant.priority === "high") {
      invalidatePlaybackSession({ reason: `voice_${instant.action}`, audioEl });
    }
    renderDirectorReply(commandText, "", instant.reply_zh);
    await executeDirectorAction(instant);
  } else {
    voiceMachine.state = "PROCESSING";
    await sendDirectorCommand({ message: commandText, expectedCmdSeq: mySeq });
  }

  // Keep a 9-second follow-up window AFTER completing a command so user can say "再小一点" / "下一章" immediately!
  if (state.handsFreeOn && mySeq === voiceMachine.cmdSeq) {
    state.wakeWordArmedUntil = Date.now() + 9000;
    voiceMachine.state = "LISTENING";
    updateHandsFreeStatusUi(`✅ 已执行「${commandText}」· 9 秒内可直接继续下达下一条指令（无需再叫唤醒词）`);
  }
}

function stopHandsFreeWakeWord() {
  state.handsFreeOn = false;
  state.wakeWordArmedUntil = 0;
  voiceMachine.state = "OFF";
  voiceMachine.consecutiveErrors = 0;
  if (state.handsFreeRec) {
    try {
      state.handsFreeRec.onend = null;
      state.handsFreeRec.onstart = null;
      state.handsFreeRec.onerror = null;
      state.handsFreeRec.stop();
    } catch (e) {}
    state.handsFreeRec = null;
  }
  const btn = document.getElementById("btn-handsfree-wake");
  const banner = document.getElementById("handsfree-banner");
  if (btn) {
    btn.classList.remove("guard-on");
    btn.textContent = "🎙️ 前台语音控制: 关";
  }
  if (banner) banner.classList.add("hidden");
}

function toggleHandsFreeWakeWord(forceVal = null) {
  const next = forceVal !== null ? !!forceVal : !state.handsFreeOn;
  if (!next) {
    stopHandsFreeWakeWord();
    showToast("已关闭前台语音控制");
    return;
  }

  unlockAudioElement();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast("当前浏览器不支持前台语音控制，请用 Chrome / Edge 或点左侧「🎙️ 说话点播」", 4500);
    return;
  }

  const startRec = () => {
    if (!state.handsFreeOn) return;
    voiceMachine.state = "STARTING";
    const rec = new SR();
    rec.lang = "zh-CN";
    rec.continuous = true;
    rec.interimResults = false;

    rec.onstart = () => {
      voiceMachine.state = "LISTENING";
      voiceMachine.consecutiveErrors = 0;
      const iosHint = detectIOS() ? "（注：iPhone 锁屏后会暂停监听，锁屏请用耳机按键）" : "";
      updateHandsFreeStatusUi(`🟢 前台语音监听中：叫「小英」或「你好小英」+指令${iosHint}`);
    };

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r && r.isFinal && r[0]?.transcript) {
          handleHandsFreeTranscript(r[0].transcript);
        }
      }
    };

    rec.onerror = (e) => {
      voiceMachine.consecutiveErrors += 1;
      logDiag("voice_rec_error", { error: e.error, count: voiceMachine.consecutiveErrors });
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        stopHandsFreeWakeWord();
        showToast("麦克风权限未开启，请在浏览器地址栏允许麦克风后重试", 4000);
        return;
      }
      if (voiceMachine.consecutiveErrors >= 5) {
        voiceMachine.state = "ERROR";
        updateHandsFreeStatusUi("⚠️ 语音监听连续出错已暂停，请重新点击「前台语音控制」恢复");
        state.handsFreeOn = false;
        const btn = document.getElementById("btn-handsfree-wake");
        if (btn) {
          btn.classList.remove("guard-on");
          btn.textContent = "🎙️ 前台语音控制: 关";
        }
      }
    };

    rec.onend = () => {
      if (state.handsFreeOn && voiceMachine.state !== "ERROR") {
        voiceMachine.state = "RESTARTING";
        const delay = Math.min(2500, 350 * Math.pow(1.5, Math.min(voiceMachine.consecutiveErrors, 4)));
        setTimeout(() => {
          if (state.handsFreeOn && !state.isDirectorRecording && !state.isRecording && document.visibilityState === "visible") {
            startRec();
          }
        }, delay);
      }
    };

    try {
      rec.start();
      state.handsFreeRec = rec;
    } catch (e) {
      voiceMachine.state = "ERROR";
      updateHandsFreeStatusUi("⚠️ 启动监听失败，请重试");
    }
  };

  state._restartHandsFreeRec = startRec;
  state.handsFreeOn = true;
  voiceMachine.consecutiveErrors = 0;
  const btn = document.getElementById("btn-handsfree-wake");
  const banner = document.getElementById("handsfree-banner");
  if (btn) {
    btn.classList.add("guard-on");
    btn.textContent = "🎙️ 前台语音控制: 开";
  }
  if (banner) banner.classList.remove("hidden");
  updateHandsFreeStatusUi("⏳ 正在启动麦克风语音监听...");
  startRec();
  showToast(
    detectIOS()
      ? "🎙️ 已开启前台语音控制（亮屏前台叫「小英」控台；iPhone 锁屏无法后台监听，睡前请用稳定定时）"
      : "🟢 前台语音控制已开启！叫「小英，音量小点 / 切到路加福音第三章 / 五分钟后关机」即可",
    4500
  );
}

async function toggleDirectorMic() {
  const btn = document.getElementById("btn-director-mic");
  const label = document.getElementById("director-mic-label");

  if (state.isDirectorRecording && state.directorRecorder) {
    state.isDirectorRecording = false;
    state.directorRecorder.stop();
    state.directorRecorder = null;
    return;
  }

  try {
    const hadHandsFree = state.handsFreeOn;
    if (hadHandsFree && state.handsFreeRec) {
      try {
        state.handsFreeRec.stop();
      } catch (e) {}
    }
    state.isDirectorRecording = true;
    state.directorRecorder = await startSmartVoiceRecorder({
      btn,
      labelEl: label,
      idleLabel: "说话点播",
      onCancel: () => {
        state.isDirectorRecording = false;
        state.directorRecorder = null;
        if (state.handsFreeOn && state._restartHandsFreeRec) {
          setTimeout(() => {
            if (state.handsFreeOn && !state.isDirectorRecording && !state.isRecording) state._restartHandsFreeRec();
          }, 400);
        }
      },
      onAudioReady: async (base64, mime) => {
        state.isDirectorRecording = false;
        state.directorRecorder = null;
        await sendDirectorCommand({ audioBase64: base64, audioMime: mime });
        if (state.handsFreeOn && state._restartHandsFreeRec) {
          setTimeout(() => {
            if (state.handsFreeOn && !state.isDirectorRecording && !state.isRecording) {
              state._restartHandsFreeRec();
            }
          }, 400);
        }
      },
    });
    if (!state.directorRecorder) state.isDirectorRecording = false;
  } catch (err) {
    state.isDirectorRecording = false;
    state.directorRecorder = null;
    btn.classList.remove("recording");
    label.textContent = "说话点播";
    showToast(`无法开启麦克风：${err.message}`, 3500);
  }
}

// ==================== Global Audio Player & Synced Subtitles ====================

function estimateSpeechWeight(text, isFirstLine = false) {
  const clean = (text || "").trim();
  if (!clean) return 10;
  const baseChars = clean.length;
  const sentenceEnds = (clean.match(/[.!?。！？]/g) || []).length;
  const midPauses = (clean.match(/[,;:—–]/g) || []).length;
  // Account for realistic human pauses after sentences, commas, and opening title
  let weight = baseChars + sentenceEnds * 16 + midPauses * 6 + 14;
  if (isFirstLine && baseChars < 45) {
    weight += 38; // e.g. "Luke, Chapter 2." has a dramatic pause after it
  }
  return weight;
}

function buildSubtitleSegments(track) {
  if (Array.isArray(track.segments) && track.segments.length) {
    // Guarantee each segment never switches BEFORE the previous segment finishes speaking (+0.10s pause buffer)
    return track.segments.map((s, idx, arr) => {
      const prevEnd = idx > 0 && typeof arr[idx - 1].end === "number" ? arr[idx - 1].end : null;
      const switchAt =
        idx === 0
          ? 0
          : prevEnd !== null
          ? Math.max(s.start, prevEnd) + 0.08
          : s.start + 0.12;
      return { start: s.start, end: s.end ?? null, switchAt, text: s.text, timed: true };
    });
  }
  const raw = (track.text || "").trim();
  if (!raw) return [];
  // Prefer paragraph/verse blocks when separated by blank lines (e.g. Bible verses), otherwise split sentences
  let pieces = raw
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (pieces.length < 3) {
    pieces = raw
      .split(/(?<=[.!?。！？])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  const weights = pieces.map((s, idx) => estimateSpeechWeight(s, idx === 0));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  let running = 0;
  return pieces.map((text, idx) => {
    const ratioStart = running / totalWeight;
    running += weights[idx];
    const ratioEnd = running / totalWeight;
    return { text, ratioStart, ratioEnd, timed: false };
  });
}

function renderSyncedSubtitles(track) {
  const segs = buildSubtitleSegments(track);
  state.activeSubSegments = segs;
  state.activeSubIndex = -1;

  const html = segs.length
    ? segs
        .map((seg, idx) => {
          const timeBadge = seg.timed
            ? `<span class="seg-time" data-seek-sec="${seg.start}">${formatTime(seg.start)}</span>`
            : `<span class="seg-time" data-seek-ratio="${seg.ratioStart.toFixed(4)}">♪ ${idx + 1}</span>`;
          return `<div class="sub-seg" data-sub-idx="${idx}">${timeBadge}${renderInteractiveEnglish(seg.text)}</div>`;
        })
        .join("")
    : '<p class="hint-text">正在准备字幕中…（支持 iPhone 锁屏与蓝牙播放，也可点右上角「✨ AI 生成同步字幕」）</p>';

  document.getElementById("lr-text").innerHTML = html;
  document.getElementById("sheet-transcript").innerHTML = html;

  [document.getElementById("lr-text"), document.getElementById("sheet-transcript")].forEach((box) => {
    box.querySelectorAll(".seg-time").forEach((badge) => {
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        if (badge.dataset.seekSec !== undefined) {
          audioEl.currentTime = parseFloat(badge.dataset.seekSec);
        } else if (badge.dataset.seekRatio !== undefined && audioEl.duration) {
          audioEl.currentTime = parseFloat(badge.dataset.seekRatio) * audioEl.duration;
        }
        audioEl.play().catch(() => {});
      });
    });
  });
}

function syncActiveSubtitle(curTime, dur) {
  const segs = state.activeSubSegments;
  if (!segs.length) return;

  const adjustedTime = Math.max(0, curTime + (state.syncOffsetSec || 0));
  let activeIdx = 0;

  if (segs[0].timed) {
    // Binary search over monotonic sentence timestamps (O(log N))
    let lo = 0;
    let hi = segs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const threshold = typeof segs[mid].switchAt === "number" ? segs[mid].switchAt : segs[mid].start + 0.1;
      if (adjustedTime >= threshold) {
        activeIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
  } else if (dur > 0) {
    const curTrack = state.queue[state.queueIndex];
    let intro = 0;
    let outro = 0;
    if (curTrack && curTrack.bookTitle && curTrack.isOriginalAudio && dur > 60) {
      intro = 18;
      outro = 8;
    } else if (curTrack && curTrack.type === "bible" && curTrack.isOriginalAudio && dur > 30) {
      intro = 2.2;
      outro = 4.5;
    }
    const effectiveDur = Math.max(1, dur - intro - outro);
    const delayedTime = adjustedTime - intro - 0.45;
    const ratio = Math.min(0.9999, Math.max(0, delayedTime / effectiveDur));
    let lo = 0;
    let hi = segs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ratio >= segs[mid].ratioStart) {
        activeIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
  }

  if (activeIdx === state.activeSubIndex || activeIdx < 0) return;
  state.activeSubIndex = activeIdx;

  const curTrack = state.queue[state.queueIndex];
  const pct = segs.length > 0 ? Math.round(((activeIdx + 1) / segs.length) * 100) : 0;
  const progEl = document.getElementById("lr-progress-label");
  if (progEl) {
    // Honest 3-tier subtitle precision label (fixes Codex Illusion #4)
    const kind = curTrack?.segmentKind || (segs[0].timed ? "tts_native" : "estimated");
    const modeTag =
      kind === "tts_native"
        ? "🎯 原生句级同步"
        : kind === "ai_estimated"
        ? "🤖 AI 估算对齐"
        : "📖 比例估算跟随";
    const offTag = state.syncOffsetSec ? ` (${state.syncOffsetSec > 0 ? "+" : ""}${state.syncOffsetSec}s)` : "";
    progEl.textContent = `${modeTag}${offTag}：第 ${activeIdx + 1} / ${segs.length} 句（${pct}%）`;
  }

  const sheetVisible = !document.getElementById("player-sheet").classList.contains("hidden");
  const boxes = sheetVisible
    ? [document.getElementById("lr-text"), document.getElementById("sheet-transcript")]
    : [document.getElementById("lr-text")];

  boxes.forEach((box) => {
    if (!box) return;
    box.querySelectorAll(".sub-seg.active").forEach((el) => el.classList.remove("active"));
    const target = box.querySelector(`.sub-seg[data-sub-idx="${activeIdx}"]`);
    if (target) {
      target.classList.add("active");
      const container = box.closest(".live-reader-body") || box.closest(".sheet-body");
      if (container && container.clientHeight > 0) {
        const cRect = container.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const delta = tRect.top - cRect.top;
        const nextTop = container.scrollTop + delta - container.clientHeight * 0.3;
        container.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
      }
    }
  });
}

async function generateAiSubtitlesForTrack(track, silent = false) {
  if (!track || !track.audioUrl || !/^https?:\/\//i.test(track.audioUrl)) {
    if (!silent) showToast("当前节目已有完整同步文字");
    return;
  }
  if (!hasAiKey()) {
    if (!silent) {
      showToast("需要配置免费 Google API Key 才能自动转录原声播客字幕");
      openSettingsModal();
    }
    return;
  }

  const statusEl = document.getElementById("lr-status");
  const btn = document.getElementById("btn-lr-transcribe");
  statusEl.textContent = "✨ 正在用 Google AI 为本期原声自动生成同步英文字幕（约 5-10 秒）...";
  statusEl.classList.remove("hidden");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "生成字幕中...";
  }

  try {
    const res = await apiPost("/api/ai/transcribe", {
      audio_url: track.audioUrl,
      title: track.title,
    });
    if (res.segments && res.segments.length) {
      track.segments = res.segments;
      track.segmentKind = "ai_estimated";
      track.text = res.text || track.text;
      // Only repaint if this track is still the current playing track
      if (state.queue[state.queueIndex] === track) {
        if (res.truncated && res.segments.length) {
          const lastStart = res.segments[res.segments.length - 1].start || 0;
          res.segments.push({
            start: lastStart + 15,
            text: "[提示：本期原声播客较长，以上为前 ~10 分钟的 AI 同步英文字幕，后续音频将继续正常播放。]",
          });
        }
        renderSyncedSubtitles(track);
        state.activeSubIndex = -1;
        syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
        statusEl.textContent = res.truncated
          ? "✅ 已生成前 ~10 分钟同步英文字幕（长播客后半段继续纯听），点时间戳可回听"
          : "✅ 已自动生成完整同步英文字幕，点时间戳可回听，点单词可查双语词典";
      }
    } else {
      statusEl.classList.add("hidden");
    }
  } catch (err) {
    statusEl.textContent = `字幕生成提示：${err.message}`;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✨ AI 生成同步字幕";
    }
  }
}

async function loadGutenbergChapterForTrack(track, chapterNum) {
  const statusEl = document.getElementById("lr-status");
  statusEl.textContent = `📖 正在加载《${track.bookTitle}》第 ${chapterNum} 章原版英文文字...`;
  statusEl.classList.remove("hidden");
  try {
    const res = await apiGet(
      `/api/books/text?title=${encodeURIComponent(track.bookTitle)}&chapter=${chapterNum}`
    );
    if (res.found && res.text && state.queue[state.queueIndex] === track) {
      track.gutenbergChapter = res.chapter;
      track.gutenbergTotal = res.total_chapters;
      track.text = res.text;
      track.segments = null;
      renderSyncedSubtitles(track);
      document.getElementById("lr-body").scrollTop = 0;
      document.getElementById("btn-lr-prev-ch").classList.remove("hidden");
      document.getElementById("btn-lr-next-ch").classList.remove("hidden");
      statusEl.textContent = `✅ 已载入《${res.book_title}》第 ${res.chapter}/${res.total_chapters} 章原版文字（自动跟随语音高亮翻页；如果音频和文字章号差一节，可点下方「上一章/下一章文字」微调）`;
      return true;
    }
  } catch (e) {}
  return false;
}

async function autoLoadSubtitlesIfNeeded(track, sessionId) {
  const statusEl = document.getElementById("lr-status");
  const btn = document.getElementById("btn-lr-transcribe");
  statusEl.classList.add("hidden");
  btn.classList.toggle("hidden", !track.isOriginalAudio);
  // Only show manual chapter-text shift buttons on original LibriVox human audiobooks — NEVER on precision TTS novels! (Codex BUG 11)
  const allowManualTextShift = Boolean(track.bookTitle && track.isOriginalAudio);
  document.getElementById("btn-lr-prev-ch").classList.toggle("hidden", !allowManualTextShift);
  document.getElementById("btn-lr-next-ch").classList.toggle("hidden", !allowManualTextShift);

  if (!track.isOriginalAudio || (track.segments && track.segments.length)) return;
  if (track.skipAutoTranscribe) {
    // Never silently align mismatched Bible translations (e.g. WEB text vs BSB audio — Codex BUG 09)!
    if (track.audioMatchesText === false) {
      statusEl.textContent = "🎙️ 真人音频为 BSB 译本，与当前显示译本略有差异（采用比例跟随，如需逐字对齐可切换 BSB 译本或 AI 精准读）";
      statusEl.classList.remove("hidden");
      return;
    }
    if (hasAiKey() && track.audioUrl && state.activeSubSegments.length > 1 && state.activeSubSegments.length <= 120) {
      statusEl.textContent = "🎙️ 真人深情朗读中 · 正在用 AI 估算每节经文时间戳（约 5 秒）...";
      statusEl.classList.remove("hidden");
      try {
        const blocks = state.activeSubSegments.map((s) => s.text);
        const res = await apiPost(
          "/api/ai/align",
          { audio_url: track.audioUrl, blocks },
          { signal: playerMachine.controller?.signal }
        );
        if (!isSessionActive(sessionId)) return;
        if (res.aligned && res.segments && res.segments.length && state.queue[state.queueIndex] === track) {
          const dur = audioEl.duration || 0;
          const lastStart = res.segments[res.segments.length - 1].start || 0;
          if (dur > 30 && lastStart < dur * 0.65) {
            statusEl.textContent = "🎙️ 真人专业朗读中：浅蓝色块按比例跟随当前段落（可点「延后2s / 提前2s」微调）";
            statusEl.classList.remove("hidden");
            return;
          }
          track.segments = res.segments;
          track.segmentKind = "ai_estimated";
          renderSyncedSubtitles(track);
          state.activeSubIndex = -1;
          syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
          statusEl.textContent = "✅ 已完成 AI 估算对齐（浅蓝块会在每节停顿处平稳切到下一节，可随时微调）";
          return;
        }
      } catch (e) {}
    }
    statusEl.textContent = "🎙️ 真人专业朗读中：浅蓝色块按比例跟随当前段落（可点「延后2s / 提前2s」微调）";
    statusEl.classList.remove("hidden");
    return;
  }

  if (track.bookTitle) {
    const ok = await loadGutenbergChapterForTrack(track, track.gutenbergChapter || track.chapterIndex || 1);
    if (!isSessionActive(sessionId)) return;
    if (ok) return;
  }

  if (hasAiKey()) {
    await generateAiSubtitlesForTrack(track, true);
  } else {
    statusEl.textContent = "💡 提示：配置好免费的 Google API Key 后，原声播客会自动生成同步英文字幕";
    statusEl.classList.remove("hidden");
  }
}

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
  } catch (e) {}
}

function updateLiveReaderPanel(track) {
  const panel = document.getElementById("live-reader-panel");
  if (!track) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  document.getElementById("lr-badge").textContent = track.badge || "正在朗读";
  document.getElementById("lr-title").textContent = track.title;
  renderSyncedSubtitles(track);
  document.getElementById("lr-body").classList.toggle("hidden", state.liveReaderCollapsed);
  document.getElementById("btn-lr-toggle").textContent = state.liveReaderCollapsed ? "展开字幕" : "收起字幕";
}

async function playQueue(tracks, startIndex = 0, existingSession = null) {
  if (!tracks || !tracks.length) return;
  // Release Object URLs from any previous queue cleanly before replacing! (Claude P0-1 & Codex BUG 18)
  if (state.queue && state.queue !== tracks) {
    state.queue.forEach((oldTr) => revokeTrackResources(oldTr, ""));
  }
  state.queue = tracks;
  state.queueIndex = startIndex;
  await playCurrentTrack(existingSession);
}

async function playSingleTrack(track) {
  await playQueue([track], 0);
}

function stopAudioImmediately({ invalidate = true, lockSleep = false, reason = "stop" } = {}) {
  clearInterval(fadeOutAndPause._id);
  if (invalidate) {
    invalidatePlaybackSession({ reason, lockSleep, audioEl });
  }
  const prevSrc = audioEl.src;
  audioEl.pause();
  audioEl.removeAttribute("src");
  audioEl.load();
  if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
  syncPlayButtons(false);
  clearSwitchingStatus();
  if (invalidate && prevSrc && prevSrc.startsWith("blob:")) {
    // Allow current queue to release unused blobs
    pruneQueueObjectUrls(state.queue, -10, "");
  }
}

async function prefetchNextQueueTrack(ahead = 2, sessionId = playerMachine.sessionId) {
  for (let offset = 1; offset <= ahead; offset++) {
    if (!isSessionActive(sessionId)) return;
    const next = state.queue[state.queueIndex + offset];
    if (!next || next.audioUrl || next.cachedUrl || !next.text) continue;
    try {
      await resolveTrackAudioUrl(next, playerMachine.controller?.signal);
    } catch (e) {}
  }
}

async function recoverStalledAudio(reason = "网络卡顿") {
  const track = state.queue[state.queueIndex];
  const sessionId = playerMachine.sessionId;
  if (!track || !playerMachine.desiredPlaying || playerMachine.sleepLocked) return;
  if (playerMachine.isRecovering) return;
  if (Date.now() < playerMachine.visibilityGraceUntil) {
    playerMachine.lastProgressAt = Date.now();
    return;
  }

  playerMachine.isRecovering = true;
  playerMachine.status = "RECOVERING";
  playerMachine.retryCount += 1;
  markUnexpectedInterruption();
  clearTimeout(playerMachine.recoveryTimer);
  playerMachine.recoveryTimer = null;

  const resumeTime = Math.max(0, (audioEl.currentTime || 0) - 0.5);
  logDiag("recover_start", { sessionId, reason, retryCount: playerMachine.retryCount, resumeTime }, audioEl);
  setSwitchingStatus(`🔄 检测到${reason}，正在自动续接（第 ${playerMachine.retryCount}/3 次）...`);

  let scheduledRetry = false;
  try {
    // 1. For local Blob TTS tracks, ALWAYS try simple audioEl.play() first before touching src! (Claude P0-2 & Codex P0-2)
    if (!track.isOriginalAudio && track.audioUrl && playerMachine.retryCount === 1) {
      audioEl.playbackRate = state.settings.speed;
      if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
      await audioEl.play();
      if (!isSessionActive(sessionId)) return;
      playerMachine.lastProgressAt = Date.now();
      playerMachine.status = "PLAYING";
      clearSwitchingStatus();
      showToast("✅ 已自动恢复播放！", 2000);
      return;
    }

    // 2. For local TTS track whose blob actually errored on attempt >= 2, re-synthesize cleanly & revoke old URL
    if (!track.isOriginalAudio && track.text) {
      revokeTrackResources(track, "");
      track.audioUrl = null;
      track._resolvePromise = null;
      const freshUrl = await resolveTrackAudioUrl(track, playerMachine.controller?.signal);
      if (!isSessionActive(sessionId)) return;
      audioEl.src = freshUrl;
    } else if (track.cachedUrl || track.audioUrl) {
      // 3. Remote MP3 / cached track: reload cleanly at exact resume position with AbortController-bound listener!
      const baseSrc = track.cachedUrl || track.audioUrl;
      audioEl.src = baseSrc;
      audioEl.load();
    }

    audioEl.playbackRate = state.settings.speed;
    if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
    if (resumeTime > 2) {
      const sig = playerMachine.controller?.signal;
      audioEl.addEventListener(
        "loadedmetadata",
        () => {
          if (!isSessionActive(sessionId)) return;
          if (audioEl.duration && resumeTime < audioEl.duration - 1) {
            try {
              audioEl.currentTime = resumeTime;
            } catch (e) {}
          }
        },
        { once: true, signal: sig }
      );
    }

    await audioEl.play();
    if (!isSessionActive(sessionId)) return;
    playerMachine.lastProgressAt = Date.now();
    playerMachine.status = "PLAYING";
    clearSwitchingStatus();
    showToast("✅ 已自动恢复播放！", 2000);
  } catch (err) {
    if (!isSessionActive(sessionId) || err?.name === "AbortError") return;
    logDiag("recover_err", { sessionId, errName: err?.name, errMsg: err?.message, retryCount: playerMachine.retryCount }, audioEl);

    // NEVER auto-skip pages or retry-loop on Safari NotAllowedError! Ask user for 1 tap instead (Codex BUG 06)
    if (err && err.name === "NotAllowedError") {
      playerMachine.status = "PAUSED";
      syncPlayButtons(false);
      setSwitchingStatus("浏览器暂停了自动续播，请点右侧按钮继续播放", { showResumeBtn: true });
      return;
    }

    if (playerMachine.retryCount < 3) {
      scheduledRetry = true;
      playerMachine.recoveryTimer = setTimeout(() => {
        playerMachine.isRecovering = false;
        if (isSessionActive(sessionId) && playerMachine.desiredPlaying) {
          recoverStalledAudio("重新连接");
        }
      }, 1800 * playerMachine.retryCount);
      return;
    }

    // Never silently read podcast description or restart chapter at Page 0! Report clearly and preserve exact progress!
    playerMachine.status = "ERROR";
    syncPlayButtons(false);
    setSwitchingStatus("网络中断无法自动恢复，已保留当前位置，请点右侧重试", { showResumeBtn: true });
    showToast("网络暂时中断，已为你保留当前位置，点播放键即可续播", 4000);
  } finally {
    if (!scheduledRetry) {
      playerMachine.isRecovering = false;
    }
  }
}

async function playCurrentTrack(existingSession = null) {
  const track = state.queue[state.queueIndex];
  if (!track) return;

  // Create or reuse authoritative playback session BEFORE any await! (Fixes Codex BUG 01 & 02)
  const session = existingSession || beginPlaybackIntent(`play_${track.id || "track"}`, audioEl);
  const { sessionId, signal } = session;
  markSwitchStart();
  state.syncOffsetSec = 0;

  // Flush old audio buffer WITHOUT invalidating our brand-new session!
  stopAudioImmediately({ invalidate: false });
  // Enforce sliding Object URL memory window (prev + current + next 2) so iPhone RAM never leaks!
  pruneQueueObjectUrls(state.queue, state.queueIndex, track.audioUrl || "");

  document.getElementById("mini-player").classList.remove("hidden");
  document.getElementById("mini-title").textContent = track.title;
  const loadMsg = track.cachedUrl
    ? `正在加载离线音频：${track.title}`
    : track.audioUrl
    ? `正在缓冲真人音频：${track.title}`
    : `正在准备语音与同步字幕：${track.title}`;
  setSwitchingStatus(loadMsg);
  document.getElementById("mini-progress-fill").style.width = "0%";
  document.getElementById("seek-slider").value = 0;
  document.getElementById("player-source-badge").textContent = track.badge || "电台";
  document.getElementById("sheet-source").textContent = track.source || track.badge || "电台";
  document.getElementById("sheet-title").textContent = track.title;
  document.getElementById("lr-progress-label").textContent = "正在加载同步字幕...";
  document.getElementById("lr-body").scrollTop = 0;
  document.getElementById("btn-lr-sync-minus").classList.toggle("hidden", !track.isOriginalAudio);
  document.getElementById("btn-lr-sync-plus").classList.toggle("hidden", !track.isOriginalAudio);
  updateLiveReaderPanel(track);
  renderQueueList();

  try {
    const url = await resolveTrackAudioUrl(track, signal);
    if (!isSessionActive(sessionId)) return;
    if (track.segments && track.segments.length) {
      renderSyncedSubtitles(track);
    }
    audioEl.src = url;
    audioEl.playbackRate = state.settings.speed;
    if (!detectIOS()) audioEl.volume = state.settings.volume ?? 0.85;
    playerMachine.status = "READY";
    await audioEl.play();
    if (!isSessionActive(sessionId)) return;

    playerMachine.status = "PLAYING";
    playerMachine.lastProgressAt = Date.now();
    markPlayingStarted();
    clearSwitchingStatus();
    document.getElementById("mini-meta").textContent = `${track.source || "个人英文电台"} · 点击展开全屏字幕`;
    updateMediaSession(track);
    syncPlayButtons(true);
    state.activeSubIndex = -1;
    syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);

    // Save reading bookmark ONLY after playback actually starts (safely wrapped, no heavy shelf redraw on other tabs!)
    if (track.type === "novel" && track.bookTitle) {
      saveBookProgress(
        track.bookTitle,
        track.zhTitle || track.bookTitle,
        track.chapterNum || 1,
        track.pageNum || 1,
        track.totalChapters || 0
      );
    }

    autoLoadSubtitlesIfNeeded(track, sessionId);
    prefetchNextQueueTrack(2, sessionId);
  } catch (err) {
    if (!isSessionActive(sessionId) || err?.name === "AbortError") return;
    logDiag("play_err", { sessionId, errName: err?.name, errMsg: err?.message }, audioEl);

    if (err && err.name === "NotAllowedError") {
      playerMachine.status = "PAUSED";
      syncPlayButtons(false);
      setSwitchingStatus("需要你轻点一下恢复声音播放（Safari 自动播放限制）", { showResumeBtn: true });
      return;
    }

    playerMachine.status = "ERROR";
    syncPlayButtons(false);
    setSwitchingStatus(`加载受阻：${err.message || "网络超时"}，请点右侧重试`, { showResumeBtn: true });
    showToast(`播放提示：${err.message}`, 3500);
  }
}

async function playNextInQueue() {
  if (playerMachine.sleepLocked) return;
  if (state.queueIndex + 1 < state.queue.length) {
    state.queueIndex += 1;
    await playCurrentTrack();
    return;
  }
  const current = state.queue[state.queueIndex];
  const autoNext = document.getElementById("bible-auto-next")?.checked;
  if (current && current.type === "bible" && autoNext && current.nextChapter) {
    const session = beginPlaybackIntent(`bible_auto_next_${current.nextChapter}`, audioEl);
    setSwitchingStatus(`正在自动续播下一章：第 ${current.nextChapter} 章...`);
    showToast(`自动续播下一章：第 ${current.nextChapter} 章`);
    state.bibleState.chapter = current.nextChapter;
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    const data = await loadBibleChapter(
      state.bibleState.translation,
      state.bibleState.book,
      state.bibleState.chapter,
      session.signal
    );
    if (data && isSessionActive(session.sessionId)) {
      await playQueue(bibleDataToTracks(data), 0, session);
    }
    return;
  }
  if (
    current &&
    current.type === "novel" &&
    current.bookTitle &&
    current.chapterNum &&
    (!current.totalChapters || current.chapterNum < current.totalChapters)
  ) {
    const nextCh = current.chapterNum + 1;
    showToast(`📖 本章已读完，自动续播《${current.zhTitle || current.bookTitle}》第 ${nextCh} 章...`, 3000);
    await playPrecisionSyncedNovelChapter(current.bookTitle, current.zhTitle, nextCh);
    return;
  }
  clearSwitchingStatus();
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

let syncHeartbeatId = null;

function startSyncHeartbeat() {
  clearInterval(syncHeartbeatId);
  playerMachine.lastProgressAt = Date.now();
  playerMachine.lastTime = audioEl.currentTime || 0;
  syncHeartbeatId = setInterval(() => {
    if (!audioEl.paused && !audioEl.ended && playerMachine.desiredPlaying) {
      const cur = audioEl.currentTime || 0;
      syncActiveSubtitle(cur, audioEl.duration || 0);
      if (Math.abs(cur - playerMachine.lastTime) > 0.05) {
        playerMachine.lastTime = cur;
        playerMachine.lastProgressAt = Date.now();
        if (playerMachine.status === "BUFFERING") {
          playerMachine.status = "PLAYING";
          clearSwitchingStatus();
        }
      } else if (
        document.visibilityState === "visible" &&
        !audioEl.seeking &&
        !playerMachine.isRecovering &&
        Date.now() >= playerMachine.visibilityGraceUntil &&
        Date.now() - playerMachine.lastProgressAt > 9000
      ) {
        playerMachine.lastProgressAt = Date.now();
        recoverStalledAudio("声音停顿超过 9 秒");
      }
    }
  }, 250);
}

function stopSyncHeartbeat() {
  clearInterval(syncHeartbeatId);
  syncHeartbeatId = null;
}

audioEl.addEventListener("loadedmetadata", () => {
  state.activeSubIndex = -1;
  syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
});

audioEl.addEventListener("seeked", () => {
  state.activeSubIndex = -1;
  playerMachine.lastTime = audioEl.currentTime || 0;
  playerMachine.lastProgressAt = Date.now();
  syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
});

audioEl.addEventListener("playing", () => {
  playerMachine.status = "PLAYING";
  playerMachine.retryCount = 0;
  syncPlayButtons(true);
  clearSwitchingStatus();
  playerMachine.lastProgressAt = Date.now();
  playerMachine.lastTime = audioEl.currentTime || 0;
  logDiag("audio_playing", { sessionId: playerMachine.sessionId }, audioEl);
  startSyncHeartbeat();
  syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
});

audioEl.addEventListener("waiting", () => {
  if (!audioEl.paused && state.queue[state.queueIndex] && playerMachine.desiredPlaying) {
    playerMachine.status = "BUFFERING";
    setSwitchingStatus("⏳ 网络正在缓冲音频，请稍候...");
  }
});

audioEl.addEventListener("stalled", () => {
  if (
    !audioEl.paused &&
    playerMachine.desiredPlaying &&
    state.queue[state.queueIndex] &&
    !playerMachine.isRecovering &&
    document.visibilityState === "visible"
  ) {
    const stalledAt = audioEl.currentTime || 0;
    const snapId = playerMachine.sessionId;
    logDiag("audio_stalled", { sessionId: snapId, stalledAt }, audioEl);
    setSwitchingStatus("🔄 音频流短暂卡顿，正在观察并自动续接...");
    clearTimeout(playerMachine.recoveryTimer);
    playerMachine.recoveryTimer = setTimeout(() => {
      if (
        isSessionActive(snapId) &&
        playerMachine.desiredPlaying &&
        !audioEl.paused &&
        !audioEl.ended &&
        Math.abs((audioEl.currentTime || 0) - stalledAt) < 0.05
      ) {
        recoverStalledAudio("音频流中断");
      }
    }, 6500);
  }
});

audioEl.addEventListener("error", () => {
  if (state.queue[state.queueIndex] && audioEl.src && playerMachine.desiredPlaying && !playerMachine.isRecovering) {
    logDiag("audio_error", { sessionId: playerMachine.sessionId }, audioEl);
    recoverStalledAudio("音频加载出错");
  }
});

audioEl.addEventListener("play", () => {
  syncPlayButtons(true);
  startSyncHeartbeat();
  if (state.settings.keepScreenOn || state.wakeLockManual) {
    requestWakeLock(true);
  }
});
audioEl.addEventListener("pause", () => {
  syncPlayButtons(false);
  stopSyncHeartbeat();
  if (!state.wakeLockManual) {
    releaseWakeLock();
  }
});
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
  syncActiveSubtitle(cur, dur);
});
audioEl.addEventListener("ended", () => {
  markTrackEnded();
  if (playerMachine.sleepLocked) return;
  if (state.sleepStopAfterTrack) {
    state.sleepStopAfterTrack = false;
    document.getElementById("sleep-timer-select").value = "0";
    updateSleepTimerDisplay();
    invalidatePlaybackSession({ reason: "sleep_end_of_track", lockSleep: true, audioEl });
    showToast("🌙 本条已播完，晚安！");
    return;
  }
  playNextInQueue();
});

// ==================== Screen Wake Lock (Keep iPhone/iPad/PC Screen Awake for Subtitles) ====================

function updateWakeLockButton() {
  const btn = document.getElementById("btn-wake-lock");
  if (!btn) return;
  const active = !!state.wakeLockSentinel;
  btn.classList.toggle("guard-on", active || state.wakeLockManual);
  if (state.wakeLockManual) {
    btn.textContent = active ? "☀️ 屏幕常亮: 常开" : "☀️ 屏幕常亮: 开";
  } else if (active) {
    btn.textContent = "☀️ 屏幕常亮: 运行中";
  } else {
    btn.textContent = state.settings.keepScreenOn ? "☀️ 屏幕常亮: 自动" : "☀️ 屏幕常亮: 关";
  }
}

async function requestWakeLock(silent = false) {
  if (!("wakeLock" in navigator)) {
    if (!silent) showToast("当前浏览器不支持屏幕常亮接口，请在 iPhone/iPad Safari 16.4+ 或 Chrome 使用", 3800);
    return false;
  }
  if (state.wakeLockSentinel) {
    updateWakeLockButton();
    return true;
  }
  try {
    state.wakeLockSentinel = await navigator.wakeLock.request("screen");
    state.wakeLockSentinel.addEventListener("release", () => {
      state.wakeLockSentinel = null;
      updateWakeLockButton();
    });
    updateWakeLockButton();
    if (!silent) showToast("☀️ 已开启屏幕常亮：看字幕不会自动黑屏（睡着停播后会自动允许息屏）", 3500);
    return true;
  } catch (err) {
    if (!silent) showToast(`屏幕常亮暂未激活：${err.message}`, 3200);
    updateWakeLockButton();
    return false;
  }
}

async function releaseWakeLock() {
  if (state.wakeLockSentinel) {
    try {
      await state.wakeLockSentinel.release();
    } catch (e) {}
    state.wakeLockSentinel = null;
  }
  updateWakeLockButton();
}

async function toggleWakeLockManual() {
  state.wakeLockManual = !state.wakeLockManual;
  if (state.wakeLockManual) {
    await requestWakeLock(false);
  } else {
    if (audioEl.paused) {
      await releaseWakeLock();
    }
    updateWakeLockButton();
    showToast("已切回自动模式（仅在播放音频时保持亮屏）");
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    // 1. Grant 6s watchdog grace so waking iPhone from lock screen NEVER triggers a false stall reload! (Claude P0-2)
    grantVisibilityGrace(6000);
    // 2. Check absolute wall-clock sleep timer deadline immediately upon waking! (Codex P0-3)
    if (state.sleepTimerEnd && Date.now() >= state.sleepTimerEnd) {
      clearInterval(state.sleepIntervalId);
      state.sleepTimerEnd = null;
      document.getElementById("sleep-timer-select").value = "0";
      updateSleepTimerDisplay();
      fadeOutAndPause("🌙 睡眠定时已到期，已停止播放，晚安！");
      return;
    }
    if (state.wakeLockManual || (!audioEl.paused && state.settings.keepScreenOn)) {
      requestWakeLock(true);
    }
    state.activeSubIndex = -1;
    syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
  }
});

// ==================== Sleep Timer & Optional Idle Prompt ====================

function fadeOutAndPause(reasonMsg = "🌙 已到点停播，晚安！") {
  clearInterval(fadeOutAndPause._id);
  stopSleepGuardPromptMic();
  stopContinuousMicGuard();
  stopHandsFreeWakeWord();
  // Highest-priority sleep lock: invalidates ALL in-flight TTS & prevents ended-event resurrection! (Codex BUG 02)
  invalidatePlaybackSession({ reason: "sleep_shutdown", lockSleep: true, audioEl });
  state.wakeLockManual = false;
  const savedVol = state.settings.volume ?? 0.85;

  if (audioEl.paused || detectIOS()) {
    // On iPhone/iPad Safari, audioEl.volume is OS read-only (no-op fade) -> pause reliably and immediately! (Claude Illusion #2)
    audioEl.pause();
    if (!detectIOS()) audioEl.volume = savedVol;
    releaseWakeLock();
    showToast(reasonMsg, 4500);
    return;
  }
  const steps = 16;
  const startVol = audioEl.volume || savedVol;
  let step = 0;
  fadeOutAndPause._id = setInterval(() => {
    step += 1;
    audioEl.volume = Math.max(0, startVol * (1 - step / steps));
    if (step >= steps) {
      clearInterval(fadeOutAndPause._id);
      audioEl.pause();
      audioEl.volume = savedVol;
      releaseWakeLock();
      showToast(reasonMsg, 4500);
    }
  }, 300);
}

function recordUserActivity() {
  state.lastUserActivity = Date.now();
  if (state.sleepGuardPromptOpen) {
    confirmStillAwake("✋ 检测到你触碰屏幕，继续为你播放，20 分钟后再检查");
  }
}

function stopSleepGuardPromptMic() {
  if (state.sleepGuardMicStop) {
    try {
      state.sleepGuardMicStop();
    } catch (e) {}
    state.sleepGuardMicStop = null;
  }
}

function stopContinuousMicGuard() {
  if (state.continuousMicStop) {
    try {
      state.continuousMicStop();
    } catch (e) {}
    state.continuousMicStop = null;
  }
}

async function startMicEnergyMonitor({ threshold, requiredTicks, onDetected }) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
  });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    return null;
  }
  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let activeTicks = 0;
  let closed = false;

  const timer = setInterval(() => {
    if (closed) return;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    if (rms >= threshold) {
      activeTicks += 1;
      if (activeTicks >= requiredTicks) {
        activeTicks = 0;
        onDetected(rms);
      }
    } else {
      activeTicks = Math.max(0, activeTicks - 1);
    }
  }, 100);

  return () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    audioCtx.close().catch(() => {});
    stream.getTracks().forEach((t) => t.stop());
  };
}

async function startContinuousMicGuard() {
  stopContinuousMicGuard();
  if (!state.sleepGuardEnabled || !state.settings.continuousMicGuard) return;
  try {
    state.continuousMicStop = await startMicEnergyMonitor({
      threshold: 0.045,
      requiredTicks: 3,
      onDetected: () => {
        if (!state.sleepGuardPromptOpen) {
          state.lastUserActivity = Date.now();
        }
      },
    });
  } catch (e) {}
}

function toggleSleepGuard(forceVal = null, silent = false) {
  state.sleepGuardEnabled = forceVal !== null ? !!forceVal : !state.sleepGuardEnabled;
  const btn = document.getElementById("btn-sleep-guard");
  btn.classList.toggle("guard-on", state.sleepGuardEnabled);
  btn.textContent = state.sleepGuardEnabled ? "⏰ 无操作询问: 开" : "⏰ 无操作询问: 关";
  state.lastUserActivity = Date.now();

  clearInterval(state.sleepGuardCheckId);
  if (state.sleepGuardEnabled) {
    if (state.settings.continuousMicGuard) {
      startContinuousMicGuard();
    }
    if (!silent) {
      showToast("⏰ 已开启 20 分钟无操作询问（若长时间未碰屏会弹窗询问是否继续，无人回应则停播）", 4500);
    }
    state.sleepGuardCheckId = setInterval(() => {
      if (!state.sleepGuardEnabled || audioEl.paused || state.sleepGuardPromptOpen) return;
      const idleMs = Date.now() - state.lastUserActivity;
      if (idleMs >= state.sleepGuardIdleMinutes * 60 * 1000) {
        triggerSleepGuardPrompt();
      }
    }, 10000);
  } else {
    stopContinuousMicGuard();
    dismissSleepGuardPrompt(false);
    if (!silent) showToast("已关闭无操作询问");
  }
}

async function triggerSleepGuardPrompt() {
  state.sleepGuardPromptOpen = true;
  audioEl.volume = 0.18;
  const modal = document.getElementById("sleep-guard-modal");
  const countEl = document.getElementById("sg-countdown");
  const micHint = document.getElementById("sg-mic-hint");
  modal.classList.remove("hidden");

  // Open mic during the 20s quiet window so user can simply speak ("继续"/"没睡"/"yes") without touching screen!
  stopContinuousMicGuard();
  stopSleepGuardPromptMic();
  try {
    state.sleepGuardMicStop = await startMicEnergyMonitor({
      threshold: 0.032,
      requiredTicks: 3,
      onDetected: () => {
        if (state.sleepGuardPromptOpen) {
          confirmStillAwake("🎙️ 听到你说话啦！已恢复音量继续播放，20 分钟后再检查");
        }
      },
    });
    if (micHint) {
      micHint.textContent = state.sleepGuardMicStop
        ? "🎙️ 麦克风已开启聆听：直接说一声“继续/没睡”或碰屏幕即可继续听"
        : "💡 碰一下屏幕即可继续听（未开启麦克风权限）";
    }
  } catch (e) {
    if (micHint) micHint.textContent = "💡 轻碰屏幕即可继续听，无操作将自动淡出停播";
  }

  let rem = 20;
  countEl.textContent = String(rem);
  clearInterval(state.sleepGuardCountdownId);
  state.sleepGuardCountdownId = setInterval(() => {
    rem -= 1;
    countEl.textContent = String(Math.max(0, rem));
    if (rem <= 0) {
      clearInterval(state.sleepGuardCountdownId);
      stopSleepGuardPromptMic();
      modal.classList.add("hidden");
      state.sleepGuardPromptOpen = false;
      fadeOutAndPause("🌙 20 秒无声回应，已柔和淡出停播并允许屏幕熄灭，祝好梦！");
    }
  }, 1000);
}

function confirmStillAwake(msg = "✋ 好的，继续为你播放，20 分钟后再检查") {
  clearInterval(state.sleepGuardCountdownId);
  stopSleepGuardPromptMic();
  state.sleepGuardPromptOpen = false;
  document.getElementById("sleep-guard-modal").classList.add("hidden");
  audioEl.volume = state.settings.volume ?? 0.85;
  state.lastUserActivity = Date.now();
  if (state.settings.continuousMicGuard && state.sleepGuardEnabled) {
    startContinuousMicGuard();
  }
  showToast(msg, 3200);
}

function dismissSleepGuardPrompt(shouldStop) {
  clearInterval(state.sleepGuardCountdownId);
  stopSleepGuardPromptMic();
  state.sleepGuardPromptOpen = false;
  document.getElementById("sleep-guard-modal").classList.add("hidden");
  if (shouldStop) {
    fadeOutAndPause("🌙 晚安！已为你停止播放并允许屏幕熄灭");
  } else {
    audioEl.volume = 1;
  }
}

function setSleepTimer(minutes) {
  clearInterval(state.sleepIntervalId);
  state.sleepTimerEnd = null;
  state.sleepStopAfterTrack = false;

  if (minutes === -1) {
    state.sleepStopAfterTrack = true;
    showToast("🌙 已设置：播完当前这条后自动停止");
  } else if (minutes > 0) {
    state.sleepTimerEnd = Date.now() + minutes * 60 * 1000;
    showToast(`🌙 睡眠定时已开启：${minutes} 分钟后柔和淡出停播`);
    state.sleepIntervalId = setInterval(() => {
      const rem = state.sleepTimerEnd - Date.now();
      if (rem <= 0) {
        clearInterval(state.sleepIntervalId);
        state.sleepTimerEnd = null;
        document.getElementById("sleep-timer-select").value = "0";
        updateSleepTimerDisplay();
        fadeOutAndPause("🌙 定时时间到，已柔和淡出停播，晚安！");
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

// ==================== Full-Chapter Offline Bundles + PC Pack Import ====================

function setOfflineProgress(msg) {
  const bar = document.getElementById("offline-progress-bar");
  const txt = document.getElementById("offline-progress-text");
  if (!bar || !txt) return;
  if (msg) {
    txt.textContent = msg;
    bar.classList.remove("hidden");
  } else {
    bar.classList.add("hidden");
  }
}

async function refreshOfflineHubFromDb() {
  state.offlineItems = await loadOfflineBundles();
  renderOfflineHub();
}

async function cacheTracksOfflineBundle(tracks, meta = {}) {
  if (!tracks || !tracks.length) return;
  const first = tracks[0];
  const title = meta.title || first.title;
  const bundleId = meta.id || first.id || `bundle_${Date.now()}`;
  showToast(`✈️ 开始完整离线保存《${title}》（共 ${tracks.length} 页 + 同步字幕）...`, 3500);
  try {
    const bundle = await cacheTracksBundle({
      bundleId,
      title,
      source: meta.source || first.source || "离线收听包",
      badge: meta.badge || first.badge || "离线整章",
      tracks,
      fetchTtsTimedFn: fetchTtsTimed,
      voice: state.settings.voice,
      onProgress: (m) => setOfflineProgress(m),
    });
    setOfflineProgress("");
    await refreshOfflineHubFromDb();
    showToast(
      `✅ 已完整离线保存（${bundle.pageCount} 页 · ${bundle.sizeMB} MB${bundle.hasSyncedSubtitles ? " · 含精准同步字幕" : ""}），飞行模式也能听和拖进度！`,
      4500
    );
  } catch (err) {
    setOfflineProgress("");
    showToast(`离线缓存失败：${err.message}`, 4000);
  }
}

async function cacheTrackOffline(track) {
  if (!track) return;
  await cacheTracksOfflineBundle([track], {
    id: track.id,
    title: track.title,
    source: track.source,
    badge: track.badge,
  });
}

function renderOfflineHub() {
  const badge = document.getElementById("offline-badge");
  badge.textContent = state.offlineItems.length;
  badge.classList.toggle("hidden", state.offlineItems.length === 0);

  const container = document.getElementById("offline-list");
  if (!state.offlineItems.length) {
    container.innerHTML =
      '<div class="empty-box">还没有离线收听包。去圣经/新闻点「✈️ 离线缓存」即可整章打包（含同步字幕），或点右上角「📦 导入电脑预生成包」导入用家里电脑提前做好的零延迟整书包！</div>';
    return;
  }

  container.innerHTML = state.offlineItems
    .map(
      (b, idx) => `
      <article class="item-card">
        <div>
          <div class="item-meta">
            <span class="tag amber">${escapeHtml(b.badge || "离线整章")}</span>
            <span>${b.pageCount || 1} 段 · ${b.sizeMB || 0} MB · ${escapeHtml(b.savedAt || "")}</span>
          </div>
          <h3 class="item-title" style="margin-top:8px">${escapeHtml(b.title)}</h3>
          <p class="item-desc">${escapeHtml(b.source || "")}${b.hasSyncedSubtitles ? " · 🎯 含离线原生同步字幕" : ""}</p>
        </div>
        <div class="item-actions">
          <button class="btn-primary small" data-off-play="${idx}">▶ 离线连播</button>
          <button class="btn-ghost small" data-off-del="${idx}">删除</button>
        </div>
      </article>`
    )
    .join("");

  container.querySelectorAll("[data-off-play]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bundle = state.offlineItems[parseInt(btn.dataset.offPlay, 10)];
      if (bundle?.tracks?.length) playQueue(bundle.tracks, 0);
    });
  });

  container.querySelectorAll("[data-off-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.dataset.offDel, 10);
      const removed = state.offlineItems[idx];
      if (removed) await deleteOfflineBundle(removed);
      await refreshOfflineHubFromDb();
      showToast("已删除该离线收听包");
    });
  });
}

// ==================== Bilingual Dictionary & Auto Vocabulary Notebook ====================

let currentPopupWord = "";

function saveVocabStore() {
  localStorage.setItem("er_vocab_list", JSON.stringify(state.vocab));
  renderVocabList();
}

function addOrUpdateVocabEntry(res, context = "") {
  const key = (res.word || "").trim().toLowerCase();
  if (!key) return;
  const now = new Date().toLocaleString("zh-CN");
  const existingIdx = state.vocab.findIndex((v) => v.word.toLowerCase() === key);
  if (existingIdx >= 0) {
    const old = state.vocab[existingIdx];
    const updated = {
      ...old,
      phonetic: res.phonetic || old.phonetic || "",
      en_def: res.en_def || old.en_def || "",
      zh: res.zh || old.zh || "",
      example: res.example || old.example || "",
      example_zh: res.example_zh || old.example_zh || "",
      context: context || old.context || "",
      lookupCount: (old.lookupCount || 1) + 1,
      updatedAt: now,
    };
    state.vocab.splice(existingIdx, 1);
    state.vocab.unshift(updated);
  } else {
    state.vocab.unshift({
      word: res.word.trim(),
      phonetic: res.phonetic || "",
      en_def: res.en_def || "",
      zh: res.zh || "",
      example: res.example || "",
      example_zh: res.example_zh || "",
      context: context || "",
      lookupCount: 1,
      mastered: false,
      updatedAt: now,
    });
  }
  saveVocabStore();
}

async function lookupAndShowWord(word, context = "") {
  const clean = (word || "").trim();
  if (!clean || clean.length < 2) return;

  currentPopupWord = clean;
  const popup = document.getElementById("word-popup");
  popup.classList.remove("hidden");
  document.getElementById("wp-word").textContent = clean;
  document.getElementById("wp-phonetic").textContent = "";
  document.getElementById("wp-en").textContent = "正在查询英汉双解词典...";
  document.getElementById("wp-zh").textContent = "";
  document.getElementById("wp-zh").classList.remove("hidden");
  document.getElementById("wp-peek-zh").classList.add("hidden");
  document.getElementById("wp-example").textContent = "";
  document.getElementById("wp-saved-badge").textContent = "正在收录到单词簿...";

  if (state.settings.autoPronounce) {
    speakWordAloud(clean);
  }

  try {
    const res = await apiGet(
      `/api/define?word=${encodeURIComponent(clean)}&context=${encodeURIComponent(context)}`
    );
    document.getElementById("wp-phonetic").textContent = res.phonetic || "";
    document.getElementById("wp-en").textContent = res.en_def ? `🇬🇧 ${res.en_def}` : "";
    document.getElementById("wp-zh").textContent = `🇨🇳 ${res.zh || "暂无中文释义"}`;

    if (state.settings.enOnlyMode) {
      document.getElementById("wp-zh").classList.add("hidden");
      document.getElementById("wp-peek-zh").classList.remove("hidden");
    }

    const exParts = [];
    if (res.example) exParts.push(`例句: ${res.example}`);
    if (res.example_zh && !state.settings.enOnlyMode) exParts.push(res.example_zh);
    document.getElementById("wp-example").textContent = exParts.join(" — ");

    addOrUpdateVocabEntry(res, context);
    const saved = state.vocab.find((v) => v.word.toLowerCase() === res.word.toLowerCase());
    document.getElementById("wp-saved-badge").textContent =
      `✅ 已自动存入「📒 单词簿」（累计查询 ${saved?.lookupCount || 1} 次）`;
  } catch (err) {
    document.getElementById("wp-en").textContent = "查询失败，请稍后重试";
    document.getElementById("wp-saved-badge").textContent = "";
  }
}

function renderVocabList() {
  const badge = document.getElementById("vocab-badge");
  const learningCount = state.vocab.filter((v) => !v.mastered).length;
  badge.textContent = state.vocab.length;
  badge.classList.toggle("hidden", state.vocab.length === 0);

  const list = document.getElementById("vocab-list");
  const filtered = state.vocab.filter((v) => {
    if (state.vocabFilter === "learning") return !v.mastered;
    if (state.vocabFilter === "mastered") return !!v.mastered;
    return true;
  });

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-box">${
      state.vocab.length === 0
        ? "单词簿还是空的！在新闻、圣经或字幕里点击任意英文单词，就会自动收藏到这里（带英汉双解+发音）。"
        : `当前筛选下没有单词（待复习 ${learningCount} 词，总计 ${state.vocab.length} 词）。`
    }</div>`;
    return;
  }

  const enOnly = state.settings.enOnlyMode;
  list.innerHTML = filtered
    .map((v) => {
      const realIdx = state.vocab.indexOf(v);
      return `
      <article class="item-card">
        <div>
          <div class="vocab-word-head">
            <h3>${escapeHtml(v.word)} <span class="hint-text" style="font-weight:400">${escapeHtml(v.phonetic || "")}</span></h3>
            <span class="tag ${v.mastered ? "" : "amber"}">${v.mastered ? "✅ 已掌握" : `🔁 查过 ${v.lookupCount || 1} 次`}</span>
          </div>
          <div class="vocab-en-def">🇬🇧 ${escapeHtml(v.en_def || "No English definition yet")}</div>
          <div class="vocab-zh-def ${enOnly ? "hidden" : ""}" id="vzh-${realIdx}">🇨🇳 ${escapeHtml(v.zh || "")}</div>
          ${
            enOnly
              ? `<button class="btn-ghost small" data-v-peek="${realIdx}">👀 偷看中文</button>`
              : ""
          }
          ${v.example ? `<div class="vocab-example">💬 ${escapeHtml(v.example)}</div>` : ""}
        </div>
        <div class="item-actions">
          <button class="btn-primary small" data-v-speak="${realIdx}">🔊 发音</button>
          <button class="btn-ghost small" data-v-toggle="${realIdx}">${v.mastered ? "标为待复习" : "✅ 标为已掌握"}</button>
          <button class="btn-ghost small" data-v-del="${realIdx}">删除</button>
        </div>
      </article>`;
    })
    .join("");

  list.querySelectorAll("[data-v-peek]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const el = document.getElementById(`vzh-${btn.dataset.vPeek}`);
      if (el) el.classList.remove("hidden");
      btn.classList.add("hidden");
    });
  });

  list.querySelectorAll("[data-v-speak]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = state.vocab[parseInt(btn.dataset.vSpeak, 10)];
      if (!v) return;
      const script = v.example ? `${v.word}. ${v.en_def || ""}. For example: ${v.example}` : `${v.word}. ${v.en_def || ""}`;
      playSingleTrack({
        id: `vocab_${v.word.toLowerCase()}`,
        title: `📒 单词复习：${v.word}`,
        source: "我的单词簿",
        badge: "单词簿",
        text: `${v.word} ${v.phonetic || ""}\n\nEnglish: ${v.en_def || ""}\n中文: ${v.zh || ""}${v.example ? `\n\nExample: ${v.example}` : ""}`,
        ttsText: script,
        voice: "en-US-AvaNeural",
      });
    });
  });

  list.querySelectorAll("[data-v-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.dataset.vToggle, 10);
      state.vocab[idx].mastered = !state.vocab[idx].mastered;
      saveVocabStore();
    });
  });

  list.querySelectorAll("[data-v-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.vocab.splice(parseInt(btn.dataset.vDel, 10), 1);
      saveVocabStore();
      showToast("已从单词簿移除");
    });
  });
}

function startVocabAudioReview() {
  const pool = state.vocab.filter((v) => !v.mastered);
  const targets = pool.length ? pool : state.vocab;
  if (!targets.length) {
    showToast("单词簿里还没有单词，先在新闻或圣经里点几个生词吧！");
    return;
  }
  const tracks = targets.slice(0, 20).map((v) => ({
    id: `vrev_${v.word.toLowerCase()}`,
    title: `📒 复习单词：${v.word}`,
    source: "单词簿磨耳朵复习",
    badge: "单词复习",
    text: `${v.word}. ${v.word}. ${v.en_def || ""}${v.example ? `. Example: ${v.example}` : ""}`,
    voice: "en-US-AvaNeural",
  }));
  showToast(`🎧 开始磨耳朵连播复习 ${tracks.length} 个单词`);
  playQueue(tracks, 0);
}

function startFlashcards() {
  const pool = state.vocab.filter((v) => !v.mastered);
  state.flashcards = pool.length ? [...pool] : [...state.vocab];
  if (!state.flashcards.length) {
    showToast("单词簿还是空的，先去查几个词吧！");
    return;
  }
  state.flashcardIdx = 0;
  document.getElementById("flashcard-box").classList.remove("hidden");
  renderCurrentFlashcard();
}

function renderCurrentFlashcard() {
  const card = state.flashcards[state.flashcardIdx];
  if (!card) {
    document.getElementById("flashcard-box").classList.add("hidden");
    showToast("🎉 本轮闪卡抽查全部完成！");
    return;
  }
  document.getElementById("fc-progress").textContent = `第 ${state.flashcardIdx + 1} / ${state.flashcards.length} 词`;
  document.getElementById("fc-word").textContent = card.word;
  document.getElementById("fc-phonetic").textContent = card.phonetic || "";
  document.getElementById("fc-en-def").textContent = `🇬🇧 ${card.en_def || "No English definition"}`;
  document.getElementById("fc-zh-def").textContent = `🇨🇳 ${card.zh || ""}`;
  document.getElementById("fc-example").textContent = card.example ? `💬 ${card.example}` : "";
  document.getElementById("fc-answer").classList.add("hidden");

  const enOnly = state.settings.enOnlyMode;
  document.getElementById("fc-zh-def").classList.toggle("hidden", enOnly);
  document.getElementById("btn-fc-peek-zh").classList.toggle("hidden", !enOnly);
  speakWordAloud(card.word);
}

function exportVocabCsv() {
  if (!state.vocab.length) {
    showToast("单词簿里还没有单词可导出");
    return;
  }
  const rows = [["Word", "Phonetic", "English Definition", "Chinese Meaning", "Example", "Lookup Count", "Mastered"]];
  state.vocab.forEach((v) => {
    rows.push([
      v.word,
      v.phonetic || "",
      v.en_def || "",
      v.zh || "",
      v.example || "",
      String(v.lookupCount || 1),
      v.mastered ? "Yes" : "No",
    ]);
  });
  const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const csvUrl = createManagedObjectUrl(blob);
  const a = document.createElement("a");
  a.href = csvUrl;
  a.download = `my-english-vocab-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => revokeManagedObjectUrl(csvUrl), 5000);
  showToast("✅ 已导出单词簿 CSV 文件");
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
            ${!item.is_podcast ? `<button class="btn-accent small" data-news-ai="${idx}">✨ AI 简明美语</button>` : ""}
            <button class="btn-ghost small" data-news-ask="${idx}">🗣️ 聊这条</button>
            <button class="btn-ghost small" data-news-cache="${idx}">✈️</button>
          </div>
        </article>`;
      })
      .join("");

    list.querySelectorAll("[data-news-play]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.newsPlay, 10);
        playQueue(state.newsItems.slice(idx, idx + 8).map(newsToTrack), 0);
      });
    });

    list.querySelectorAll("[data-news-ai]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = state.newsItems[parseInt(btn.dataset.newsAi, 10)];
        if (!hasAiKey()) {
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
            segments: res.segments || null,
            audioUrl: res.audio_url,
          });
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
        cacheTrackOffline(newsToTrack(state.newsItems[parseInt(btn.dataset.newsCache, 10)]));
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
    isOriginalAudio: !!item.is_podcast,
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
      .map((b) => `<option value="${b.id}">${b.testament === "OT" ? "旧约" : "新约"} · ${b.zh} (${b.en})</option>`)
      .join("");
    bookSel.value = state.bibleState.book || "GEN";

    populateChapterSelect();
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter || 1);

    const curatedEl = document.getElementById("bible-curated");
    curatedEl.innerHTML = data.curated
      .map((c, i) => `<button class="chip" data-bcur="${i}">🌙 ${escapeHtml(c.title)}</button>`)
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

    renderBibleTocGrid();
    await loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  } catch (err) {
    document.getElementById("bible-verses").textContent = `加载圣经目录失败：${err.message}`;
  }
}

function renderBibleTocGrid() {
  const otEl = document.getElementById("bible-toc-ot");
  const ntEl = document.getElementById("bible-toc-nt");
  if (!otEl || !ntEl) return;

  const renderGroup = (container, list) => {
    container.innerHTML = list
      .map(
        (b) =>
          `<button class="toc-book-btn ${b.id === state.bibleState.book ? "active" : ""}" data-tbook="${b.id}">${escapeHtml(b.zh)} <span class="hint-text">(${b.chapters}章)</span></button>`
      )
      .join("");
    container.querySelectorAll("[data-tbook]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const book = state.bibleBooks.find((x) => x.id === btn.dataset.tbook);
        if (!book) return;
        document.querySelectorAll(".toc-book-btn").forEach((x) => x.classList.remove("active"));
        btn.classList.add("active");
        const chWrap = document.getElementById("bible-toc-chapters-wrap");
        const chTitle = document.getElementById("bible-toc-ch-title");
        const chGrid = document.getElementById("bible-toc-chapters");
        chWrap.classList.remove("hidden");
        chTitle.textContent = `📖 ${book.zh} (${book.en}) · 请点选章节（共 ${book.chapters} 章）`;
        let btns = "";
        for (let i = 1; i <= book.chapters; i++) {
          const isCur = book.id === state.bibleState.book && i === state.bibleState.chapter;
          btns += `<button class="toc-ch-btn ${isCur ? "active" : ""}" data-tch="${i}">${i}</button>`;
        }
        chGrid.innerHTML = btns;
        chGrid.querySelectorAll("[data-tch]").forEach((cbtn) => {
          cbtn.addEventListener("click", () => {
            const chNum = parseInt(cbtn.dataset.tch, 10);
            state.bibleState.book = book.id;
            state.bibleState.chapter = chNum;
            document.getElementById("bible-book").value = book.id;
            populateChapterSelect();
            document.getElementById("bible-chapter").value = String(chNum);
            localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
            document.getElementById("bible-toc-panel").classList.add("hidden");
            document.getElementById("btn-bible-toc-toggle").textContent = "📑 展开 66 卷目录";
            const session = beginPlaybackIntent(`bible_toc_${book.id}_${chNum}`, audioEl);
            setSwitchingStatus(`正在切换圣经：${book.zh} 第 ${chNum} 章...`);
            stopAudioImmediately({ invalidate: false });
            loadBibleChapter(state.bibleState.translation, book.id, chNum, session.signal).then((data) => {
              if (data && isSessionActive(session.sessionId)) {
                playQueue(bibleDataToTracks(data), 0, session);
              } else if (isSessionActive(session.sessionId)) {
                clearSwitchingStatus();
              }
            });
          });
        });
      });
    });
  };

  renderGroup(otEl, state.bibleBooks.filter((b) => b.testament === "OT"));
  renderGroup(ntEl, state.bibleBooks.filter((b) => b.testament === "NT"));
}

function populateChapterSelect() {
  const bookId = document.getElementById("bible-book").value;
  const book = state.bibleBooks.find((b) => b.id === bookId) || state.bibleBooks[0];
  if (!book) return;
  const chSel = document.getElementById("bible-chapter");
  let opts = "";
  for (let i = 1; i <= book.chapters; i++) opts += `<option value="${i}">第 ${i} 章</option>`;
  chSel.innerHTML = opts;
}

async function loadBibleChapter(translation, book, chapter, signal = null) {
  const versesEl = document.getElementById("bible-verses");
  document.getElementById("bible-ai-story-box").classList.add("hidden");
  versesEl.innerHTML = '<div class="loading-box">正在加载现代英语圣经章节...</div>';
  try {
    const data = await apiGet(
      `/api/bible/chapter?translation=${encodeURIComponent(translation)}&book=${encodeURIComponent(book)}&chapter=${chapter}`,
      { cacheTtlMs: 600000, signal }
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

function bibleDataToTracks(data) {
  const narrator = state.settings.bibleNarrator || "souer";
  const audioLinks = data.audio_links || {};
  const humanUrl =
    narrator !== "ai_sync"
      ? audioLinks[narrator] || audioLinks.souer || audioLinks.hays || audioLinks.david || null
      : null;

  if (humanUrl) {
    const narratorLabels = {
      souer: "Bob Souer 真人深情朗读",
      hays: "Barry Hays 真人朗读",
      david: "David 真人朗读",
    };
    return [
      {
        id: `bible_human_${narrator}_${data.book.id}_${data.chapter}`,
        type: "bible",
        title: `${data.book.en} Chapter ${data.chapter} (${data.book.zh})`,
        source: `现代英语圣经 · ${narratorLabels[narrator] || "真人朗读"}`,
        badge: "真人圣经",
        text: data.full_text,
        audioUrl: humanUrl,
        isOriginalAudio: true,
        skipAutoTranscribe: true,
        audioMatchesText: data.audio_matches_text !== false,
        nextChapter: data.next_chapter,
      },
    ];
  }

  const pages = splitTextIntoPages(data.full_text, 1500, 900);
  return pages.map((pageText, idx) => ({
    id: `bible_${data.translation}_${data.book.id}_${data.chapter}_p${idx + 1}`,
    type: "bible",
    title:
      pages.length > 1
        ? `${data.book.en} Ch.${data.chapter} (${data.book.zh} · 第 ${idx + 1}/${pages.length} 页)`
        : `${data.book.en} Chapter ${data.chapter} (${data.book.zh})`,
    source: `现代英语圣经 · ${data.translation}`,
    badge: "现代圣经",
    text: pageText,
    nextChapter: idx === pages.length - 1 ? data.next_chapter : null,
    voice: "en-US-AndrewNeural",
  }));
}

function bibleDataToTrack(data) {
  return bibleDataToTracks(data)[0];
}

async function playBibleCurrent(data = state.currentBibleData) {
  if (!data) return;
  await playQueue(bibleDataToTracks(data), 0);
}

// ==================== Tab 3: Novels, Biographies & Literature (Bookmarks + TOC + Precision Sync!) ====================

function saveBookProgress(bookKey, zhTitle, chapterNum, pageNum = 1, totalChapters = 0) {
  const k = (bookKey || "").trim().toLowerCase();
  if (!k) return;
  state.bookProgress[k] = {
    query: bookKey,
    zhTitle: zhTitle || bookKey,
    chapter: Math.max(1, parseInt(chapterNum || 1, 10)),
    page: Math.max(1, parseInt(pageNum || 1, 10)),
    totalChapters: parseInt(totalChapters || 0, 10),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem("er_book_progress", JSON.stringify(state.bookProgress));
  } catch (e) {}
  // Only re-render book shelf DOM when Novels tab is currently visible! (Codex BUG 08)
  if (document.getElementById("tab-novels")?.classList.contains("active")) {
    renderCuratedBooksShelf();
  }
}

function getBookProgress(bookKey) {
  return state.bookProgress[(bookKey || "").trim().toLowerCase()] || null;
}

async function playPrecisionSyncedNovelChapter(bookTitle, zhTitle, chapterNum, startPage = 1) {
  const label = zhTitle || bookTitle;
  // Claim authoritative sessionId BEFORE any network await so rapid chapter clicks NEVER race! (Codex BUG 01)
  const session = beginPlaybackIntent(`novel_${bookTitle}_c${chapterNum}`, audioEl);
  setSwitchingStatus(`正在切换：《${label}》第 ${chapterNum} 章原版文字与语音...`);
  showToast(`🎯 正在加载《${label}》第 ${chapterNum} 章...`);
  try {
    const res = await apiGet(
      `/api/books/text?title=${encodeURIComponent(bookTitle)}&chapter=${chapterNum}`,
      { cacheTtlMs: 900000, signal: session.signal }
    );
    if (!isSessionActive(session.sessionId)) return;
    if (!res.found || !res.text) {
      clearSwitchingStatus();
      showToast("未找到该章原版文字，请试试听真人有声书");
      return;
    }
    const pages = splitTextIntoPages(res.text, 1500, 900);
    const tracks = pages.map((pageText, idx) => ({
      id: `novel_sync_${bookTitle.replace(/\W+/g, "_")}_c${chapterNum}_p${idx + 1}`,
      type: "novel",
      bookTitle,
      zhTitle: zhTitle || res.book_title,
      chapterNum: res.chapter || chapterNum,
      totalChapters: res.total_chapters || 0,
      pageNum: idx + 1,
      title: `${zhTitle || res.book_title} · 第 ${res.chapter || chapterNum} 章 (第 ${idx + 1}/${pages.length} 页)`,
      source: `${res.book_title} · 🎯 原生句级同步朗读`,
      badge: `第${res.chapter || chapterNum}章·P${idx + 1}`,
      text: pageText,
      voice: state.settings.voice || "en-US-AndrewNeural",
    }));
    document.getElementById("book-tracks-modal").classList.add("hidden");
    const startIdx = Math.min(Math.max(0, startPage - 1), tracks.length - 1);
    await playQueue(tracks, startIdx, session);
  } catch (err) {
    if (!isSessionActive(session.sessionId) || err?.name === "AbortError") return;
    clearSwitchingStatus();
    showToast(`加载失败：${err.message}`, 3500);
  }
}

let tocOpenToken = 0;

async function openBookTableOfContents(bookCard) {
  const myToken = ++tocOpenToken;
  const modal = document.getElementById("book-tracks-modal");
  const titleEl = document.getElementById("tracks-modal-title");
  const subEl = document.getElementById("tracks-modal-sub");
  const bodyEl = document.getElementById("tracks-modal-body");
  modal.classList.remove("hidden");
  titleEl.textContent = `📑 ${bookCard.zh_title} — 目录`;
  subEl.textContent = "正在秒速加载全书章节目录...";
  bodyEl.innerHTML = '<div class="loading-box">正在加载全书目录...</div>';

  const savedProg = getBookProgress(bookCard.query);

  // 1. Kick off Gutenberg TOC & LibriVox search in parallel, but render Gutenberg TOC IMMEDIATELY (never blocked by slow LibriVox! Codex BUG 07)
  const lvPromise = apiGet(`/api/audiobooks/search?q=${encodeURIComponent(bookCard.query)}`, { cacheTtlMs: 900000 })
    .then(async (lvSearch) => {
      if (!lvSearch?.books?.length) return null;
      const lvBook = lvSearch.books.find((x) => x.url_rss) || lvSearch.books[0];
      const tr = await apiGet(`/api/audiobooks/tracks?rss_url=${encodeURIComponent(lvBook.url_rss)}`, { cacheTtlMs: 900000 });
      return { lvBook, lvTracks: tr.tracks || [] };
    })
    .catch(() => null);

  let toc = null;
  try {
    const tocData = await apiGet(`/api/books/toc?title=${encodeURIComponent(bookCard.query)}`, { cacheTtlMs: 900000 });
    if (tocData?.found && tocData.chapters?.length) toc = tocData;
  } catch (e) {}

  if (myToken !== tocOpenToken) return;

  if (toc) {
    subEl.textContent = `共 ${toc.total_chapters} 章${savedProg ? ` · 🔖 上次读到第 ${savedProg.chapter} 章` : ""} · 点「🎯 精准同步读」立刻开听（真人版按钮后台自动补全）`;
    bodyEl.innerHTML = toc.chapters
      .map((ch, idx) => {
        const isLast = savedProg && savedProg.chapter === ch.index;
        return `
        <div class="track-row" style="${isLast ? "border-color:rgba(245,176,65,0.7);background:rgba(245,176,65,0.08)" : ""}">
          <div style="min-width:0;flex:1">
            <div class="track-row-title">${isLast ? "🔖 " : ""}第 ${ch.index} 章 · ${escapeHtml(ch.title)}</div>
            <div class="hint-text" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(ch.preview || "")}</div>
          </div>
          <div class="bar-actions" style="flex:0 0 auto" data-toc-actions="${idx}">
            <button class="btn-primary small" data-toc-sync="${ch.index}">🎯 精准同步读</button>
          </div>
        </div>`;
      })
      .join("");

    bodyEl.querySelectorAll("[data-toc-sync]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playPrecisionSyncedNovelChapter(bookCard.query, bookCard.zh_title, parseInt(btn.dataset.tocSync, 10));
      });
    });

    // Asynchronously inject LibriVox human buttons once ready — zero blocking!
    lvPromise.then((lvRes) => {
      if (myToken !== tocOpenToken || !lvRes || !lvRes.lvTracks.length) return;
      const { lvBook, lvTracks } = lvRes;
      const lvQueue = lvTracks.map((t) => ({
        id: `lv_${lvBook.id || "b"}_${t.index}`,
        type: "novel",
        title: `${bookCard.zh_title} — ${t.title}`,
        source: `LibriVox 真人朗读 · ${bookCard.author || ""}`,
        badge: "真人有声书",
        text: "",
        audioUrl: t.audio_url,
        isOriginalAudio: true,
        bookTitle: bookCard.query,
        zhTitle: bookCard.zh_title,
        chapterIndex: t.index,
        chapterNum: t.index,
      }));
      bodyEl.querySelectorAll("[data-toc-actions]").forEach((wrap) => {
        const idx = parseInt(wrap.dataset.tocActions, 10);
        if (idx < lvQueue.length) {
          const b = document.createElement("button");
          b.className = "btn-ghost small";
          b.textContent = "🎧 真人版";
          b.addEventListener("click", () => {
            playQueue(lvQueue, idx);
            modal.classList.add("hidden");
          });
          wrap.appendChild(b);
        }
      });
    });
    return;
  }

  // Fallback if Gutenberg TOC unavailable
  const lvRes = await lvPromise;
  if (myToken !== tocOpenToken) return;
  if (lvRes?.lvBook) {
    await openAudiobookTracks(lvRes.lvBook);
  } else {
    bodyEl.innerHTML = '<div class="empty-box">暂时未能拉取该书目录，请稍后重试。</div>';
  }
}

function renderCuratedBooksShelf() {
  const books = state.curatedBooks || [];
  const grid = document.getElementById("curated-books-grid");
  const indexEl = document.getElementById("curated-books-index");
  const contShelf = document.getElementById("books-continue-shelf");
  const contList = document.getElementById("books-continue-list");
  if (!grid || !books.length) return;

  // 1. Render "🔖 最近在读" quick-resume strip for rotating across multiple books!
  const recentEntries = Object.values(state.bookProgress || {})
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 6);
  if (contShelf && contList) {
    if (recentEntries.length) {
      contShelf.classList.remove("hidden");
      contList.innerHTML = recentEntries
        .map(
          (p, i) =>
            `<button class="chip continue-pill" data-resume-idx="${i}">▶ ${escapeHtml(p.zhTitle)} · 第${p.chapter}章${p.page > 1 ? `P${p.page}` : ""}</button>`
        )
        .join("");
      contList.querySelectorAll("[data-resume-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = recentEntries[parseInt(btn.dataset.resumeIdx, 10)];
          if (p) playPrecisionSyncedNovelChapter(p.query, p.zhTitle, p.chapter, p.page || 1);
        });
      });
    } else {
      contShelf.classList.add("hidden");
    }
  }

  // 2. Filter by selected category group
  const filtered =
    state.bookGroupFilter === "all"
      ? books
      : books.filter((b) => (b.group || "american_novels") === state.bookGroupFilter);

  // 3. Render scannable quick directory index of ALL visible books at the top
  if (indexEl) {
    indexEl.innerHTML = filtered
      .map((b, i) => {
        const prog = getBookProgress(b.query);
        const shortName = b.zh_title.replace(/（.*?）/g, "");
        return `<button class="book-index-pill ${prog ? "in-progress" : ""}" data-bidx="${i}" title="点击直接打开《${escapeHtml(b.zh_title)}》目录">${i + 1}. ${escapeHtml(shortName)}${prog ? ` · 第${prog.chapter}章` : ""}</button>`;
      })
      .join("");
    indexEl.querySelectorAll("[data-bidx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const b = filtered[parseInt(btn.dataset.bidx, 10)];
        if (b) openBookTableOfContents(b);
      });
    });
  }

  // 4. Render detailed cards with 1-tap Start/Resume + Full TOC
  grid.innerHTML = filtered
    .map((b, idx) => {
      const prog = getBookProgress(b.query);
      const startBtnLabel = prog ? `▶ 接着读第 ${prog.chapter} 章` : "▶ 直接读第 1 章";
      return `
      <article class="item-card">
        <div>
          <div class="item-meta">
            <span class="tag amber">${escapeHtml(b.category)}</span>
            <span>${escapeHtml(b.author)}</span>
          </div>
          <h3 class="item-title" style="margin-top:8px">${escapeHtml(b.zh_title)}</h3>
          <p class="hint-text">${escapeHtml(b.en_title)}</p>
          ${prog ? `<div class="book-progress-badge">🔖 已读到第 ${prog.chapter} 章${prog.totalChapters ? ` / 共 ${prog.totalChapters} 章` : ""}</div>` : ""}
          <p class="item-desc" style="margin-top:6px">${escapeHtml(b.note)}</p>
        </div>
        <div class="item-actions">
          <button class="btn-primary small" data-curbook-quick="${idx}">${startBtnLabel}</button>
          <button class="btn-accent small" data-curbook-toc="${idx}">📑 目录选章</button>
          <button class="btn-ghost small" data-curbook-lv="${idx}">🎧 真人版</button>
        </div>
      </article>`;
    })
    .join("");

  grid.querySelectorAll("[data-curbook-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const b = filtered[parseInt(btn.dataset.curbookQuick, 10)];
      if (!b) return;
      const prog = getBookProgress(b.query);
      playPrecisionSyncedNovelChapter(b.query, b.zh_title, prog ? prog.chapter : 1, prog ? prog.page : 1);
    });
  });

  grid.querySelectorAll("[data-curbook-toc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openBookTableOfContents(filtered[parseInt(btn.dataset.curbookToc, 10)]);
    });
  });

  grid.querySelectorAll("[data-curbook-lv]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const b = filtered[parseInt(btn.dataset.curbookLv, 10)];
      btn.disabled = true;
      btn.textContent = "检索中...";
      try {
        const res = await apiGet(`/api/audiobooks/search?q=${encodeURIComponent(b.query)}`, { cacheTtlMs: 900000 });
        if (res.books && res.books.length) {
          const best = res.books.find((x) => x.url_rss) || res.books[0];
          await openAudiobookTracks(best);
        } else {
          showToast("LibriVox 暂时未返回该书，可点「目录选章」精准同步读");
        }
      } catch (err) {
        showToast(`查询失败：${err.message}`, 3500);
      } finally {
        btn.disabled = false;
        btn.textContent = "🎧 真人版";
      }
    });
  });
}

async function initCuratedBooks() {
  const grid = document.getElementById("curated-books-grid");
  try {
    state.curatedBooks = await apiGet("/api/audiobooks/curated", { cacheTtlMs: 900000 });
    renderCuratedBooksShelf();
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
      text: book.description || "",
      audioUrl: t.audio_url,
      isOriginalAudio: true,
      bookTitle: book.title,
      chapterIndex: t.index,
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
        playQueue(queueTracks, parseInt(btn.dataset.trPlay, 10));
        modal.classList.add("hidden");
      });
    });

    bodyEl.querySelectorAll("[data-tr-cache]").forEach((btn) => {
      btn.addEventListener("click", () => cacheTrackOffline(queueTracks[parseInt(btn.dataset.trCache, 10)]));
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
      return [];
    }

    const tracks = items.map((it) => ({
      id: `talk_${it.id}`,
      title: it.title,
      source: data.name,
      badge: "演讲/播客",
      text: it.summary || "",
      audioUrl: it.audio_url,
      isOriginalAudio: true,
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
      btn.addEventListener("click", () => playQueue(tracks, parseInt(btn.dataset.talkPlay, 10)));
    });

    list.querySelectorAll("[data-talk-cache]").forEach((btn) => {
      btn.addEventListener("click", () => cacheTrackOffline(tracks[parseInt(btn.dataset.talkCache, 10)]));
    });
    return tracks;
  } catch (err) {
    list.innerHTML = `<div class="empty-box">加载失败：${escapeHtml(err.message)}</div>`;
    return [];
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
  document.getElementById("coach-key-warning").classList.toggle("hidden", hasAiKey());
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
      playSingleTrack({ title: p.en, source: sc.zh, badge: "高频句", text: p.en });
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
  appendChatMessage("ai", { reply_en: sc.starter_en, reply_zh: sc.starter_zh, coaching: "" });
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
  if (!hasAiKey()) {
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
    state.isRecording = false;
    state.mediaRecorder.stop();
    state.mediaRecorder = null;
    return;
  }

  try {
    if (state.handsFreeOn && state.handsFreeRec) {
      try {
        state.handsFreeRec.stop();
      } catch (e) {}
    }
    state.isRecording = true;
    state.mediaRecorder = await startSmartVoiceRecorder({
      btn,
      labelEl: label,
      idleLabel: "点我说话",
      onCancel: () => {
        state.isRecording = false;
        state.mediaRecorder = null;
        if (state.handsFreeOn && state._restartHandsFreeRec) {
          setTimeout(() => {
            if (state.handsFreeOn && !state.isDirectorRecording && !state.isRecording) state._restartHandsFreeRec();
          }, 400);
        }
      },
      onAudioReady: async (base64, mime) => {
        state.isRecording = false;
        state.mediaRecorder = null;
        await sendCoachTurn({ audioBase64: base64, audioMime: mime });
        if (state.handsFreeOn && state._restartHandsFreeRec) {
          setTimeout(() => {
            if (state.handsFreeOn && !state.isDirectorRecording && !state.isRecording) state._restartHandsFreeRec();
          }, 400);
        }
      },
    });
    if (!state.mediaRecorder) state.isRecording = false;
  } catch (err) {
    state.isRecording = false;
    state.mediaRecorder = null;
    btn.classList.remove("recording");
    label.textContent = "点我说话";
    showToast(`无法开启麦克风：${err.message}`, 3500);
  }
}

// ==================== Stable Bedtime Mode (Reliable Timer, Zero Mic Interference, Never Killed at 20m!) ====================

async function startBedtimeRadio(minutes = 30) {
  const session = beginPlaybackIntent(`bedtime_${minutes}`, audioEl);
  setSwitchingStatus(`🌙 正在启动稳定睡前连播（${minutes} 分钟准时停播，不开麦、不被 20 分钟检测打断）...`);
  const queue = [];

  // Fetch news resiliently — if news fails, still play Bible! (Codex BUG 07)
  try {
    const newsData = await apiGet("/api/news?category=all", { cacheTtlMs: 300000, signal: session.signal });
    const articleNews = (newsData.items || []).filter((n) => !n.is_podcast);
    articleNews.slice(0, 3).forEach((n) => queue.push(newsToTrack(n)));
  } catch (e) {}

  if (!isSessionActive(session.sessionId)) return;

  if (!state.currentBibleData) {
    await loadBibleChapter(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter, session.signal);
  }
  if (!isSessionActive(session.sessionId)) return;

  if (state.currentBibleData) {
    queue.push(...bibleDataToTracks(state.currentBibleData));
  }

  if (!queue.length) {
    clearSwitchingStatus();
    showToast("未能拉取到内容，请检查网络");
    return;
  }

  state.settings.speed = 0.85;
  document.getElementById("player-speed").value = "0.85";
  const timerSel = document.getElementById("sleep-timer-select");
  if (timerSel) {
    if (![...timerSel.options].some((o) => o.value === String(minutes))) {
      const opt = document.createElement("option");
      opt.value = String(minutes);
      opt.textContent = `${minutes} 分钟后停`;
      timerSel.appendChild(opt);
    }
    timerSel.value = String(minutes);
  }
  setSleepTimer(minutes);
  // Explicitly turn OFF 20-minute idle guard & hands-free mic so 30-min bedtime listening is NEVER interrupted! (Codex Illusion #7 & P0-3)
  toggleSleepGuard(false, true);
  stopHandsFreeWakeWord();

  const iosTip = detectIOS()
    ? "（提示：iPhone 锁屏可顺手在自带「时钟 → 计时器 → 启用停止播放」加一层系统双保险）"
    : "";
  showToast(`🌙 稳定睡前连播已开启：${minutes} 分钟后准时停播${iosTip}`, 5000);
  await playQueue(queue, 0, session);
}

// ==================== Global Click-to-Define Listener ====================

document.addEventListener("click", (e) => {
  const wordEl = e.target.closest(".tap-word");
  if (!wordEl) return;
  const word = wordEl.textContent.trim();
  const context = (wordEl.parentElement?.textContent || "").slice(0, 220);
  lookupAndShowWord(word, context);
});

// ==================== Navigation, Modals & Event Bindings ====================

function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  if (tabName === "novels") {
    renderCuratedBooksShelf();
  }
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
  document.getElementById("setting-auto-pronounce").checked = state.settings.autoPronounce;
  document.getElementById("setting-keep-screen-on").checked = state.settings.keepScreenOn;
  document.getElementById("setting-continuous-mic-guard").checked = state.settings.continuousMicGuard;
  document.getElementById("api-key-test-result").textContent = "";
  document.getElementById("settings-modal").classList.remove("hidden");
}

function syncEnOnlyCheckboxes(val) {
  state.settings.enOnlyMode = val;
  localStorage.setItem("er_vocab_en_only", String(val));
  document.getElementById("vocab-en-only").checked = val;
  document.getElementById("lr-en-only").checked = val;
  renderVocabList();
}

function bindEvents() {
  // Main tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Homepage AI Director
  document.getElementById("btn-director-send").addEventListener("click", () => {
    const input = document.getElementById("director-input");
    const msg = input.value.trim();
    if (!msg) return;
    input.value = "";
    sendDirectorCommand({ message: msg });
  });
  document.getElementById("director-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      document.getElementById("btn-director-send").click();
    }
  });
  document.getElementById("btn-director-mic").addEventListener("click", toggleDirectorMic);
  document.getElementById("btn-handsfree-wake")?.addEventListener("click", () => toggleHandsFreeWakeWord());
  document.querySelectorAll(".director-quick-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => sendDirectorCommand({ message: chip.dataset.cmd }));
  });
  document.getElementById("btn-test-ai-quick").addEventListener("click", () => testGeminiKey(null, false));

  // Live Reader controls
  document.getElementById("btn-lr-toggle").addEventListener("click", () => {
    state.liveReaderCollapsed = !state.liveReaderCollapsed;
    document.getElementById("lr-body").classList.toggle("hidden", state.liveReaderCollapsed);
    document.getElementById("btn-lr-toggle").textContent = state.liveReaderCollapsed ? "展开字幕" : "收起字幕";
  });
  document.getElementById("btn-lr-transcribe").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur) generateAiSubtitlesForTrack(cur, false);
  });
  document.getElementById("btn-lr-prev-ch").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur && cur.bookTitle) {
      const nextCh = Math.max(1, (cur.gutenbergChapter || cur.chapterIndex || 1) - 1);
      loadGutenbergChapterForTrack(cur, nextCh);
    }
  });
  document.getElementById("btn-lr-next-ch").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur && cur.bookTitle) {
      const nextCh = (cur.gutenbergChapter || cur.chapterIndex || 1) + 1;
      loadGutenbergChapterForTrack(cur, nextCh);
    }
  });
  document.getElementById("btn-lr-page-up").addEventListener("click", () => {
    const box = document.getElementById("lr-body");
    box.scrollBy({ top: -Math.max(180, box.clientHeight * 0.8), behavior: "smooth" });
  });
  document.getElementById("btn-lr-page-down").addEventListener("click", () => {
    const box = document.getElementById("lr-body");
    box.scrollBy({ top: Math.max(180, box.clientHeight * 0.8), behavior: "smooth" });
  });
  document.getElementById("btn-lr-sync-minus").addEventListener("click", () => {
    state.syncOffsetSec = (state.syncOffsetSec || 0) - 2;
    state.activeSubIndex = -1;
    syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
    showToast(`字幕已延后 2 秒（当前偏移：${state.syncOffsetSec > 0 ? "+" : ""}${state.syncOffsetSec}s）`);
  });
  document.getElementById("btn-lr-sync-plus").addEventListener("click", () => {
    state.syncOffsetSec = (state.syncOffsetSec || 0) + 2;
    state.activeSubIndex = -1;
    syncActiveSubtitle(audioEl.currentTime || 0, audioEl.duration || 0);
    showToast(`字幕已提前 2 秒（当前偏移：${state.syncOffsetSec > 0 ? "+" : ""}${state.syncOffsetSec}s）`);
  });
  document.getElementById("btn-bible-toc-toggle").addEventListener("click", () => {
    const p = document.getElementById("bible-toc-panel");
    const hidden = p.classList.toggle("hidden");
    document.getElementById("btn-bible-toc-toggle").textContent = hidden ? "📑 展开 66 卷目录" : "📑 收起圣经目录";
  });
  document.getElementById("btn-lr-ask").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur) jumpToCoachWithContext(cur.title, cur.text || cur.title, "news_chat");
  });
  document.getElementById("lr-en-only").addEventListener("change", (e) => syncEnOnlyCheckboxes(e.target.checked));

  // Header, Wake Lock, Sleep Guard & Settings
  document.getElementById("btn-bedtime-radio").addEventListener("click", () => startBedtimeRadio(30));
  document.getElementById("btn-wake-lock").addEventListener("click", toggleWakeLockManual);
  document.getElementById("btn-sleep-guard").addEventListener("click", () => toggleSleepGuard());
  document.getElementById("btn-sg-awake").addEventListener("click", () => confirmStillAwake());
  document.getElementById("btn-sg-sleep-now").addEventListener("click", () => dismissSleepGuardPrompt(true));
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => {
    document.addEventListener(ev, recordUserActivity, { passive: true });
  });
  document.getElementById("btn-settings").addEventListener("click", openSettingsModal);
  document.getElementById("btn-open-settings-from-coach").addEventListener("click", openSettingsModal);
  document.getElementById("close-settings").addEventListener("click", () =>
    document.getElementById("settings-modal").classList.add("hidden")
  );
  document.getElementById("btn-test-api-key").addEventListener("click", () => {
    const keyVal = document.getElementById("setting-gemini-key").value.trim();
    testGeminiKey(keyVal, true);
  });
  document.getElementById("btn-save-settings").addEventListener("click", () => {
    state.settings.geminiKey = document.getElementById("setting-gemini-key").value.trim();
    state.settings.voice = document.getElementById("setting-voice").value;
    state.settings.speed = parseFloat(document.getElementById("setting-speed").value);
    state.settings.autoPronounce = document.getElementById("setting-auto-pronounce").checked;
    state.settings.keepScreenOn = document.getElementById("setting-keep-screen-on").checked;
    state.settings.continuousMicGuard = document.getElementById("setting-continuous-mic-guard").checked;
    localStorage.setItem("er_gemini_key", state.settings.geminiKey);
    localStorage.setItem("er_voice", state.settings.voice);
    localStorage.setItem("er_speed", String(state.settings.speed));
    localStorage.setItem("er_auto_pronounce", String(state.settings.autoPronounce));
    localStorage.setItem("er_keep_screen_on", String(state.settings.keepScreenOn));
    localStorage.setItem("er_continuous_mic_guard", String(state.settings.continuousMicGuard));
    audioEl.playbackRate = state.settings.speed;
    document.getElementById("player-speed").value = String(state.settings.speed);
    if (!state.settings.keepScreenOn && !state.wakeLockManual) {
      releaseWakeLock();
    } else if (!audioEl.paused && state.settings.keepScreenOn) {
      requestWakeLock(true);
    }
    if (state.sleepGuardEnabled) {
      if (state.settings.continuousMicGuard) startContinuousMicGuard();
      else stopContinuousMicGuard();
    }
    updateWakeLockButton();
    updateAiStatusIndicator();
    document.getElementById("settings-modal").classList.add("hidden");
    showToast("✅ 设置已保存");
  });

  // Word popup controls
  document.getElementById("wp-close").addEventListener("click", () =>
    document.getElementById("word-popup").classList.add("hidden")
  );
  document.getElementById("wp-speak").addEventListener("click", () => speakWordAloud(currentPopupWord));
  document.getElementById("wp-peek-zh").addEventListener("click", () => {
    document.getElementById("wp-zh").classList.remove("hidden");
    document.getElementById("wp-peek-zh").classList.add("hidden");
  });

  // Vocab Notebook controls
  document.getElementById("vocab-en-only").addEventListener("change", (e) => syncEnOnlyCheckboxes(e.target.checked));
  document.querySelectorAll("#vocab-filter-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#vocab-filter-chips .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      state.vocabFilter = c.dataset.vf;
      renderVocabList();
    });
  });
  document.getElementById("vocab-lookup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("vocab-lookup-input");
    const w = inp.value.trim();
    if (!w) return;
    inp.value = "";
    lookupAndShowWord(w, "");
  });
  document.getElementById("btn-vocab-audio-review").addEventListener("click", startVocabAudioReview);
  document.getElementById("btn-vocab-flashcard").addEventListener("click", startFlashcards);
  document.getElementById("btn-vocab-export").addEventListener("click", exportVocabCsv);

  // Flashcards
  document.getElementById("btn-fc-close").addEventListener("click", () =>
    document.getElementById("flashcard-box").classList.add("hidden")
  );
  document.getElementById("btn-fc-speak").addEventListener("click", () => {
    const card = state.flashcards[state.flashcardIdx];
    if (card) speakWordAloud(card.word);
  });
  document.getElementById("btn-fc-reveal").addEventListener("click", () => {
    document.getElementById("fc-answer").classList.remove("hidden");
  });
  document.getElementById("btn-fc-peek-zh").addEventListener("click", () => {
    document.getElementById("fc-zh-def").classList.remove("hidden");
    document.getElementById("btn-fc-peek-zh").classList.add("hidden");
  });
  document.getElementById("btn-fc-again").addEventListener("click", () => {
    state.flashcardIdx += 1;
    renderCurrentFlashcard();
  });
  document.getElementById("btn-fc-know").addEventListener("click", () => {
    const card = state.flashcards[state.flashcardIdx];
    if (card) {
      const target = state.vocab.find((v) => v.word.toLowerCase() === card.word.toLowerCase());
      if (target) {
        target.mastered = true;
        saveVocabStore();
      }
    }
    state.flashcardIdx += 1;
    renderCurrentFlashcard();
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
    if (state.newsItems.length) playQueue(state.newsItems.slice(0, 5).map(newsToTrack), 0);
  });

  // Helper: switch Bible chapter cleanly — immediately claims sessionId so rapid switches NEVER race! (Codex BUG 01)
  const switchBibleChapterAndMaybePlay = async (translation, book, chapter) => {
    const cur = state.queue[state.queueIndex];
    const wasPlayingBible = (playerMachine.desiredPlaying || !audioEl.paused) && cur && cur.type === "bible";
    const bookObj = state.bibleBooks.find((x) => x.id === book);
    const session = wasPlayingBible ? beginPlaybackIntent(`bible_switch_${book}_${chapter}`, audioEl) : null;
    setSwitchingStatus(`正在切换圣经：${bookObj ? bookObj.zh : book} 第 ${chapter} 章...`);
    if (wasPlayingBible) {
      stopAudioImmediately({ invalidate: false });
    }
    const data = await loadBibleChapter(translation, book, chapter, session?.signal);
    if (data && wasPlayingBible && session && isSessionActive(session.sessionId)) {
      await playQueue(bibleDataToTracks(data), 0, session);
    } else {
      clearSwitchingStatus();
    }
  };

  // Bible controls
  const narratorSel = document.getElementById("bible-narrator");
  if (narratorSel) {
    narratorSel.value = state.settings.bibleNarrator || "souer";
    narratorSel.addEventListener("change", (e) => {
      state.settings.bibleNarrator = e.target.value;
      localStorage.setItem("er_bible_narrator", state.settings.bibleNarrator);
      const playBtn = document.getElementById("btn-bible-play");
      playBtn.textContent =
        state.settings.bibleNarrator === "ai_sync" ? "▶ AI 毫秒逐句朗读本章" : "▶ 真人深情朗读本章";
      const cur = state.queue[state.queueIndex];
      if (!audioEl.paused && cur && cur.type === "bible" && state.currentBibleData) {
        playBibleCurrent(state.currentBibleData);
      }
    });
  }
  document.getElementById("bible-translation").addEventListener("change", (e) => {
    state.bibleState.translation = e.target.value;
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    switchBibleChapterAndMaybePlay(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("bible-book").addEventListener("change", (e) => {
    state.bibleState.book = e.target.value;
    state.bibleState.chapter = 1;
    populateChapterSelect();
    document.getElementById("bible-chapter").value = "1";
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    switchBibleChapterAndMaybePlay(state.bibleState.translation, state.bibleState.book, 1);
  });
  document.getElementById("bible-chapter").addEventListener("change", (e) => {
    state.bibleState.chapter = parseInt(e.target.value, 10);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    switchBibleChapterAndMaybePlay(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-prev").addEventListener("click", () => {
    if (!state.currentBibleData?.prev_chapter) return;
    state.bibleState.chapter = state.currentBibleData.prev_chapter;
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    switchBibleChapterAndMaybePlay(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-next").addEventListener("click", () => {
    if (!state.currentBibleData?.next_chapter) return;
    state.bibleState.chapter = state.currentBibleData.next_chapter;
    document.getElementById("bible-chapter").value = String(state.bibleState.chapter);
    localStorage.setItem("er_bible_state", JSON.stringify(state.bibleState));
    switchBibleChapterAndMaybePlay(state.bibleState.translation, state.bibleState.book, state.bibleState.chapter);
  });
  document.getElementById("btn-bible-play").addEventListener("click", () => playBibleCurrent());
  document.getElementById("btn-bible-cache").addEventListener("click", () => {
    if (!state.currentBibleData) return;
    const d = state.currentBibleData;
    // Cache ALL pages of the chapter + native timestamps (never only [0]! Codex BUG 23 & 24)
    cacheTracksOfflineBundle(bibleDataToTracks(d), {
      id: `bible_${d.translation}_${d.book.id}_${d.chapter}`,
      title: `📖 ${d.book.zh} (${d.book.en}) 第 ${d.chapter} 章`,
      source: `现代英语圣经 · ${d.translation}`,
      badge: "圣经整章离线",
    });
  });
  document.getElementById("btn-bible-bedtime").addEventListener("click", async () => {
    if (!state.currentBibleData) return;
    if (!hasAiKey()) {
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
        segments: res.segments || null,
        audioUrl: res.audio_url,
      });
    } catch (err) {
      showToast(err.message, 3500);
    } finally {
      btn.disabled = false;
      btn.textContent = "🌙 AI 睡前现代故事版";
    }
  });

  // Novels & Biographies category group filter chips
  document.querySelectorAll("#book-group-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#book-group-chips .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      state.bookGroupFilter = c.dataset.bgroup || "all";
      renderCuratedBooksShelf();
    });
  });

  // Novels sub-tabs
  document.querySelectorAll("#novels-subtabs .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#novels-subtabs .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      document.querySelectorAll("#tab-novels .sub-panel").forEach((p) => p.classList.remove("active"));
      document.getElementById(`novels-sub-${c.dataset.nsub}`).classList.add("active");
    });
  });

  document.getElementById("librivox-search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = document.getElementById("librivox-query").value.trim();
    if (q) searchLibriVox(q);
  });

  document.getElementById("close-tracks-modal").addEventListener("click", () =>
    document.getElementById("book-tracks-modal").classList.add("hidden")
  );

  document.querySelectorAll("#tab-radio [data-source]").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#tab-radio [data-source]").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      loadTalks(c.dataset.source);
    });
  });

  // Copy Gemini Live Gem Prompt button
  document.getElementById("btn-copy-gem-prompt")?.addEventListener("click", async () => {
    const gemPrompt = `You are my personal American English Listening & Speaking Coach living in the US. I am a Chinese speaker who has lived in the US for 4+ years and wants to become confident and natural in everyday American English.

CORE RULES FOR EVERY CONVERSATION (INCLUDING GEMINI LIVE VOICE):
1. Speak clear, warm, natural everyday American English at a slightly relaxed pace (not too fast, not robotic). Use practical daily vocabulary—avoid overly academic words unless explaining them.
2. Keep each spoken turn concise (2 to 4 sentences) and end with a natural follow-up question so it feels like a real back-and-forth conversation.
3. If I make a grammar mistake, get stuck, or mix in Chinese words: FIRST respond naturally so the flow doesn't break, THEN briefly give 1 gentler, more native American way to say it (in English + a short Chinese tip if needed).
4. Whenever I say "slower", "repeat", or "中文解释", immediately slow down or explain clearly in simple English + Chinese.

MY FAVORITE PRACTICE SCENARIOS (switch whenever I ask):
- School, Parenting & US College Admissions: calling school to report a child's absence/early pickup, Parent-Teacher Conferences (grades, AP/Honors, GPA, teacher feedback), talking with high school counselors about US college admissions (Common App, Early Action/Decision, extracurriculars, FAFSA).
- US Automated Phone Menus (IVR) & Customer Service Calls: roleplay realistic clinic, hospital, bank, insurance, and utility phone calls—INCLUDING simulating the fast recorded intro ("If this is a medical emergency dial 911... menu options have changed... Press 1 for... Press 2 for...") and teaching me how to decode it, verify identity (DOB, ZIP code, spelling name), and ask for a live representative.
- Shopping & Checkout: mall shopping, trying on sizes, asking about sales/returns, and fast cashier checkout ("tap or insert?", "credit or debit?", "cash back?", "rewards number?", "receipt?").
- Restaurants & Dining: asking for a table/booth, ordering drinks & food, steak doneness, allergies/less salty/dressing on the side, mid-meal server check-ins, to-go boxes, and paying/tipping.
- Doctor & Pharmacy: describing symptoms, appointments, prescriptions, insurance, CVS/Walgreens pickup.
- Auto Repair & Everyday Errands: check engine light, brakes, oil change, estimates, airport & travel, neighbor small talk.
- Current News, Modern Bible, Biographies & History: discussing US politics, international affairs, China-US news, modern English Bible stories, famous biographies, and life reflections.

When we start, greet me warmly in clear American English and ask which scenario or topic I want to practice today!`;
    try {
      await navigator.clipboard.writeText(gemPrompt);
      showToast("✅ 已复制 Gemini Live 专属设定词！打开手机 Gemini App → Gems → 新建 Gem 粘贴即可", 4500);
    } catch (e) {
      prompt("请全选复制下方设定词粘贴到 Gemini Gem：", gemPrompt);
    }
  });

  // Custom TXT upload
  document.getElementById("custom-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById("custom-file-name").textContent = file.name;
    document.getElementById("custom-title").value = file.name.replace(/\.txt$/i, "");
    const text = await file.text();
    document.getElementById("custom-text").value = text.slice(0, 12000);
    if (text.length > 12000) showToast("文件较长，已自动载入前 12,000 字符供本次朗读", 3500);
  });

  const makeCustomTrack = () => {
    const text = document.getElementById("custom-text").value.trim();
    const title = document.getElementById("custom-title").value.trim() || "我的自导入英文朗读";
    if (!text) {
      showToast("请先粘贴英文内容或选择 .txt 文件");
      return null;
    }
    return { id: `custom_${Date.now()}`, title, source: "自导入英文文本", badge: "自导入", text };
  };

  document.getElementById("btn-custom-play").addEventListener("click", () => {
    const t = makeCustomTrack();
    if (!t) return;
    const pages = splitTextIntoPages(t.text, 2400);
    const tracks = pages.map((p, idx) => ({
      ...t,
      id: `${t.id}_p${idx + 1}`,
      title: pages.length > 1 ? `${t.title} (第 ${idx + 1}/${pages.length} 页)` : t.title,
      text: p,
    }));
    playQueue(tracks, 0);
  });
  document.getElementById("btn-custom-cache").addEventListener("click", () => {
    const t = makeCustomTrack();
    if (t) cacheTrackOffline(t);
  });

  // Coach chat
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

  // Diagnostics export & 1-tap resume button
  document.getElementById("btn-export-diag")?.addEventListener("click", () => {
    exportDiagnosticsJson();
    showToast("📋 已导出播放诊断日志 JSON（不含任何 Key 或隐私内容）");
  });
  document.getElementById("btn-tap-resume-audio")?.addEventListener("click", () => {
    if (audioEl.src) {
      playerMachine.desiredPlaying = true;
      playerMachine.sleepLocked = false;
      audioEl.play().then(() => clearSwitchingStatus()).catch(() => playCurrentTrack());
    } else if (state.queue[state.queueIndex]) {
      playCurrentTrack();
    }
  });

  // Offline PC pack import & clear
  document.getElementById("offline-pack-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const bundle = await importPcOfflinePack(file, (m) => setOfflineProgress(m));
      setOfflineProgress("");
      await refreshOfflineHubFromDb();
      showToast(`✅ 已导入《${bundle.title}》（${bundle.pageCount} 段 · ${bundle.sizeMB} MB），零网络零延迟离线播放！`, 4500);
    } catch (err) {
      setOfflineProgress("");
      showToast(`导入失败：${err.message}`, 4000);
    }
  });
  document.getElementById("btn-clear-offline").addEventListener("click", async () => {
    if (!state.offlineItems.length) return;
    await clearAllOfflineBundles();
    await refreshOfflineHubFromDb();
    showToast("已清空所有离线缓存");
  });

  // Player controls
  const togglePlay = () => {
    if (audioEl.paused) {
      if (!audioEl.src && state.queue[state.queueIndex]) {
        playCurrentTrack();
        return;
      }
      playerMachine.desiredPlaying = true;
      playerMachine.sleepLocked = false;
      audioEl.play().catch(() => playCurrentTrack());
    } else {
      playerMachine.desiredPlaying = false;
      playerMachine.status = "PAUSED";
      audioEl.pause();
    }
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
  document.getElementById("btn-mini-back15")?.addEventListener("click", () => {
    audioEl.currentTime = Math.max(0, (audioEl.currentTime || 0) - 15);
  });
  document.getElementById("btn-mini-fwd15")?.addEventListener("click", () => {
    audioEl.currentTime = Math.min(audioEl.duration || 0, (audioEl.currentTime || 0) + 15);
  });
  document.getElementById("seek-slider").addEventListener("input", (e) => {
    if (audioEl.duration) audioEl.currentTime = (parseFloat(e.target.value) / 100) * audioEl.duration;
  });
  document.getElementById("player-volume")?.addEventListener("input", (e) => {
    setAppVolume(parseInt(e.target.value, 10) / 100, false);
  });
  document.getElementById("player-speed").addEventListener("change", (e) => {
    state.settings.speed = parseFloat(e.target.value);
    localStorage.setItem("er_speed", String(state.settings.speed));
    audioEl.playbackRate = state.settings.speed;
  });
  document.getElementById("sleep-timer-select").addEventListener("change", (e) =>
    setSleepTimer(parseInt(e.target.value, 10))
  );
  document.getElementById("btn-expand-player").addEventListener("click", openPlayerSheet);
  document.getElementById("btn-expand-icon").addEventListener("click", openPlayerSheet);
  document.getElementById("btn-collapse-player").addEventListener("click", closePlayerSheet);
  document.getElementById("btn-cache-current").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (!cur) return;
    // If playing a multi-page chapter (novel or Bible), cache the whole chapter bundle!
    if ((cur.type === "novel" || cur.type === "bible") && state.queue.length > 1 && state.queue.length <= 25) {
      cacheTracksOfflineBundle(state.queue, {
        id: `q_${cur.id}`,
        title: cur.zhTitle ? `${cur.zhTitle} 第 ${cur.chapterNum || 1} 章` : cur.title,
        source: cur.source,
        badge: "整章离线包",
      });
    } else {
      cacheTrackOffline(cur);
    }
  });
  document.getElementById("btn-ask-ai-current").addEventListener("click", () => {
    const cur = state.queue[state.queueIndex];
    if (cur) jumpToCoachWithContext(cur.title, cur.text || cur.title, "news_chat");
  });
}

// ==================== Bootstrap ====================

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  bindEvents();
  document.getElementById("player-speed").value = String(state.settings.speed);
  setAppVolume(state.settings.volume, false);
  syncEnOnlyCheckboxes(state.settings.enOnlyMode);
  updateAiStatusIndicator();
  updateWakeLockButton();

  try {
    const h = await apiGet("/api/health");
    state.serverHasGeminiKey = !!h.server_ai_configured;
    state.voices = h.voices || [];
    document.getElementById("setting-voice").innerHTML = state.voices
      .map((v) => `<option value="${v.id}">${escapeHtml(v.name)}</option>`)
      .join("");
    updateAiStatusIndicator();
  } catch (e) {}

  await refreshOfflineHubFromDb();
  renderVocabList();
  await Promise.allSettled([loadNews("all"), initBible(), loadTalks("college_bound"), initCuratedBooks(), initCoach()]);
}

init();
