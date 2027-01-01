/* Full-Chapter Offline Storage (IndexedDB Metadata + Synced Segments + Cache Storage MP3s + PC Pack Import) */

export const OFFLINE_CACHE_NAME = "english-radio-offline-audio-v1";
const DB_NAME = "english-radio-offline-db";
const DB_VERSION = 1;
const STORE_BUNDLES = "bundles";

function openDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BUNDLES)) {
        db.createObjectStore(STORE_BUNDLES, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

export async function loadOfflineBundles() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BUNDLES, "readonly");
      const req = tx.objectStore(STORE_BUNDLES).getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort((a, b) => (b.savedTs || 0) - (a.savedTs || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return [];
  }
}

export async function saveOfflineBundleMeta(bundle) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BUNDLES, "readwrite");
    tx.objectStore(STORE_BUNDLES).put(bundle);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOfflineBundle(bundle) {
  try {
    if ("caches" in window && bundle?.tracks?.length) {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      for (const t of bundle.tracks) {
        if (t.cachedUrl) await cache.delete(t.cachedUrl);
      }
    }
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BUNDLES, "readwrite");
      tx.objectStore(STORE_BUNDLES).delete(bundle.id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {}
}

export async function clearAllOfflineBundles() {
  if ("caches" in window) {
    await caches.delete(OFFLINE_CACHE_NAME);
  }
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BUNDLES, "readwrite");
      tx.objectStore(STORE_BUNDLES).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {}
}

function base64ToBlob(b64, mime = "audio/mpeg") {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Cache an entire multi-page chapter (or single track) with BOTH audio blobs AND native SentenceBoundary segments!
 */
export async function cacheTracksBundle({
  bundleId,
  title,
  source,
  badge,
  tracks,
  fetchTtsTimedFn,
  voice,
  onProgress = () => {},
}) {
  if (!("caches" in window)) {
    throw new Error("当前浏览器不支持离线缓存，请使用 Safari 或 Chrome");
  }
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const savedTracks = [];
  let totalBytes = 0;

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    onProgress(`✈️ 正在离线保存第 ${i + 1} / ${tracks.length} 页...`);
    const safeId = encodeURIComponent(`${bundleId}_p${i + 1}`);
    let cacheTargetUrl = `/offline-audio/${safeId}.mp3`;
    let segments = t.segments || null;
    let blob = null;

    if (t._blob) {
      blob = t._blob;
    } else if (!t.audioUrl && t.text) {
      const res = await fetchTtsTimedFn(t.ttsText || t.text, t.voice || voice);
      blob = res.blob;
      if (res.segments && res.segments.length) segments = res.segments;
    } else {
      const url = t.cachedUrl || t.audioUrl;
      if (url.startsWith("data:") || url.startsWith("blob:")) {
        const resp = await fetch(url);
        blob = await resp.blob();
      } else {
        const fetchUrl =
          /^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)
            ? `/api/proxy-audio?url=${encodeURIComponent(url)}`
            : url;
        const resp = await fetch(fetchUrl);
        if (!resp.ok) throw new Error(`音频下载失败 HTTP ${resp.status}`);
        // Consume directly as blob (no resp.clone() double-buffering!)
        blob = await resp.blob();
      }
    }

    if (!blob || blob.size < 256) {
      throw new Error(`第 ${i + 1} 页音频为空，取消保存`);
    }
    totalBytes += blob.size;
    await cache.put(
      cacheTargetUrl,
      new Response(blob, {
        status: 200,
        headers: {
          "Content-Type": blob.type || "audio/mpeg",
          "Content-Length": String(blob.size),
          "Accept-Ranges": "bytes",
        },
      })
    );

    savedTracks.push({
      id: t.id || `${bundleId}_p${i + 1}`,
      type: t.type || "offline",
      title: t.title || `${title} (第 ${i + 1}/${tracks.length} 页)`,
      source: t.source || source || "离线内容",
      badge: t.badge || badge || "离线",
      text: t.text || "",
      segments,
      segmentKind: segments && segments.length ? t.segmentKind || "tts_native" : "estimated",
      cachedUrl: cacheTargetUrl,
      isOriginalAudio: !!t.isOriginalAudio,
      bookTitle: t.bookTitle || "",
      zhTitle: t.zhTitle || "",
      chapterNum: t.chapterNum || 0,
      totalChapters: t.totalChapters || 0,
      pageNum: i + 1,
    });
  }

  const bundle = {
    id: bundleId,
    title,
    source: source || "离线收听包",
    badge: badge || "离线整章",
    pageCount: savedTracks.length,
    sizeMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    hasSyncedSubtitles: savedTracks.some((x) => x.segments && x.segments.length > 0),
    savedAt: new Date().toLocaleString("zh-CN"),
    savedTs: Date.now(),
    tracks: savedTracks,
  };
  await saveOfflineBundleMeta(bundle);
  return bundle;
}

/**
 * Import an offline audio pack (.erpack.json) pre-generated on the user's Windows PC!
 */
export async function importPcOfflinePack(file, onProgress = () => {}) {
  if (!("caches" in window)) throw new Error("当前浏览器不支持离线存储");
  onProgress("📦 正在读取电脑预生成的离线有声书包...");
  const text = await file.text();
  const pack = JSON.parse(text);
  if (!pack || !Array.isArray(pack.tracks) || !pack.tracks.length) {
    throw new Error("无效的离线包格式（缺少 tracks）");
  }

  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const bundleId = pack.id || `pcpack_${Date.now()}`;
  const savedTracks = [];
  let totalBytes = 0;

  for (let i = 0; i < pack.tracks.length; i++) {
    const tr = pack.tracks[i];
    onProgress(`📦 正在导入第 ${i + 1} / ${pack.tracks.length} 段音频与字幕...`);
    if (!tr.audio_base64) continue;
    const blob = base64ToBlob(tr.audio_base64, "audio/mpeg");
    totalBytes += blob.size;
    const cacheTargetUrl = `/offline-audio/${encodeURIComponent(`${bundleId}_${i + 1}`)}.mp3`;
    await cache.put(
      cacheTargetUrl,
      new Response(blob, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Length": String(blob.size),
          "Accept-Ranges": "bytes",
        },
      })
    );
    savedTracks.push({
      id: `${bundleId}_${i + 1}`,
      type: "offline_pack",
      title: tr.title || `${pack.title} · 第 ${i + 1} 段`,
      source: pack.source || "电脑离线预生成包",
      badge: "本地预生成",
      text: tr.text || "",
      segments: tr.segments || null,
      segmentKind: tr.segments && tr.segments.length ? "tts_native" : "estimated",
      cachedUrl: cacheTargetUrl,
      isOriginalAudio: false,
    });
  }

  if (!savedTracks.length) throw new Error("离线包中没有有效音频数据");

  const bundle = {
    id: bundleId,
    title: pack.title || file.name.replace(/\.erpack\.json$/i, ""),
    source: pack.source || "电脑预生成·零延迟离线包",
    badge: "电脑预生成包",
    pageCount: savedTracks.length,
    sizeMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    hasSyncedSubtitles: savedTracks.some((x) => x.segments && x.segments.length > 0),
    savedAt: new Date().toLocaleString("zh-CN"),
    savedTs: Date.now(),
    tracks: savedTracks,
  };
  await saveOfflineBundleMeta(bundle);
  return bundle;
}
