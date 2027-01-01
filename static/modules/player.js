/* Unified Player State Machine, ObjectURL Lifecycle Manager & Non-Destructive Watchdog */

import { logDiag } from "./diagnostics.js";

export function detectIOS() {
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export const playerMachine = {
  sessionId: 0,
  status: "IDLE", // IDLE | LOADING | READY | PLAYING | PAUSED | BUFFERING | RECOVERING | STOPPED | ERROR
  desiredPlaying: false,
  sleepLocked: false,
  controller: null,
  recoveryTimer: null,
  isRecovering: false,
  retryCount: 0,
  lastTime: 0,
  lastProgressAt: 0,
  visibilityGraceUntil: 0,
  activeObjectUrls: new Set(),
};

export function createManagedObjectUrl(blob) {
  const url = URL.createObjectURL(blob);
  playerMachine.activeObjectUrls.add(url);
  return url;
}

export function revokeManagedObjectUrl(url) {
  if (!url || typeof url !== "string" || !url.startsWith("blob:")) return;
  try {
    URL.revokeObjectURL(url);
  } catch (e) {}
  playerMachine.activeObjectUrls.delete(url);
}

export function revokeTrackResources(track, currentAudioSrc = "") {
  if (!track) return;
  if (track._objectUrl && track._objectUrl !== currentAudioSrc) {
    revokeManagedObjectUrl(track._objectUrl);
    if (track.audioUrl === track._objectUrl) {
      track.audioUrl = null;
    }
    track._objectUrl = null;
    track._blob = null;
    track._resolvePromise = null;
  }
}

export function pruneQueueObjectUrls(queue, currentIndex, currentAudioSrc = "") {
  if (!Array.isArray(queue) || !queue.length) return;
  const keepMin = Math.max(0, currentIndex - 1);
  const keepMax = Math.min(queue.length - 1, currentIndex + 2);
  for (let i = 0; i < queue.length; i++) {
    if (i < keepMin || i > keepMax) {
      revokeTrackResources(queue[i], currentAudioSrc);
    }
  }
}

export function beginPlaybackIntent(reason = "user_action", audioEl = null) {
  playerMachine.sessionId += 1;
  playerMachine.desiredPlaying = true;
  playerMachine.sleepLocked = false;
  playerMachine.status = "LOADING";
  playerMachine.isRecovering = false;
  playerMachine.retryCount = 0;
  playerMachine.lastTime = 0;
  playerMachine.lastProgressAt = Date.now();
  clearTimeout(playerMachine.recoveryTimer);
  playerMachine.recoveryTimer = null;
  if (playerMachine.controller) {
    try {
      playerMachine.controller.abort();
    } catch (e) {}
  }
  playerMachine.controller = new AbortController();
  logDiag("intent_begin", { sessionId: playerMachine.sessionId, reason }, audioEl);
  return { sessionId: playerMachine.sessionId, signal: playerMachine.controller.signal };
}

export function invalidatePlaybackSession({ reason = "stop", lockSleep = false, audioEl = null } = {}) {
  playerMachine.sessionId += 1;
  playerMachine.desiredPlaying = false;
  playerMachine.sleepLocked = !!lockSleep;
  playerMachine.status = "STOPPED";
  playerMachine.isRecovering = false;
  playerMachine.retryCount = 0;
  clearTimeout(playerMachine.recoveryTimer);
  playerMachine.recoveryTimer = null;
  if (playerMachine.controller) {
    try {
      playerMachine.controller.abort();
    } catch (e) {}
    playerMachine.controller = null;
  }
  logDiag("session_invalidated", { sessionId: playerMachine.sessionId, reason, lockSleep }, audioEl);
  return playerMachine.sessionId;
}

export function isSessionActive(sessionId) {
  return sessionId === playerMachine.sessionId && !playerMachine.sleepLocked;
}

export function grantVisibilityGrace(ms = 6000) {
  const now = Date.now();
  playerMachine.lastProgressAt = now;
  playerMachine.visibilityGraceUntil = now + ms;
  logDiag("visibility_grace", { sessionId: playerMachine.sessionId, graceMs: ms });
}

export async function speakWordSafe(word, fetchTtsBlobFn, isMainAudioPlaying = false) {
  if (!word) return;
  // On iPhone/iPad Safari, creating a second <audio> pauses background radio playback!
  // Use lightweight system speechSynthesis when main audio is active on iOS so playback is never hijacked.
  if (detectIOS() && isMainAudioPlaying && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(word);
      utt.lang = "en-US";
      utt.rate = 0.92;
      window.speechSynthesis.speak(utt);
      return;
    } catch (e) {}
  }
  try {
    const blob = await fetchTtsBlobFn(word, "en-US-AvaNeural");
    const url = createManagedObjectUrl(blob);
    const quickAudio = new Audio(url);
    const cleanup = () => revokeManagedObjectUrl(url);
    quickAudio.addEventListener("ended", cleanup, { once: true });
    quickAudio.addEventListener("error", cleanup, { once: true });
    setTimeout(cleanup, 15000);
    await quickAudio.play().catch(cleanup);
  } catch (e) {}
}
