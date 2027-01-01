/* Voice & Microphone Controller — Low-Collision Wake Words, 9s Follow-Up Window & Serialized Command Queue */

// Low-collision wake words: removed bare "电台", "助手", "radio" to drastically reduce false triggers in family chatter!
export const WAKE_WORD_REGEX = /(?:你好\s*小英|小英电台|你好\s*电台|小英|hey\s*radio|ok\s*radio)/i;

export function parseCnNumber(str) {
  const m = String(str || "").match(/(\d+)/);
  if (m) return parseInt(m[1], 10);
  const map = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const m2 = String(str || "").match(/([一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])/);
  if (!m2) return 0;
  const t = m2[1];
  if (t === "十") return 10;
  if (t.includes("十")) {
    const [l, r] = t.split("十");
    return (l ? map[l] || 1 : 1) * 10 + (r ? map[r] || 0 : 0);
  }
  return map[t] || 0;
}

export function parseExplicitVolumePct(str) {
  if (/一半|50%|百分之五十/.test(str)) return 50;
  if (/最大|满格|100%|百分之百/.test(str)) return 100;
  const m1 = str.match(/(\d{1,3})\s*%/);
  if (m1) return Math.min(100, Math.max(0, parseInt(m1[1], 10)));
  const m2 = str.match(
    /(?:调到|调至|设为|放到|开到|百分之)\s*(\d{1,3}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])/
  );
  if (m2) {
    const val = parseCnNumber(m2[1]);
    if (val >= 0 && val <= 100) return val;
  }
  return -1;
}

export function tryInstantLocalControl(cmd, currentSpeed = 0.95) {
  const low = (cmd || "").trim().toLowerCase();
  if (!low) return null;

  // Highest priority: stop / pause
  if (/^(关闭|停止|关机|关掉|停播|别播了|stop)$/.test(low) || /关闭播放|停止播放|立刻关机/.test(low)) {
    return { action: "stop", params: {}, reply_zh: "已立即停止播放", priority: "high" };
  }
  if (/^(暂停|停一下|停|先停|pause)$/.test(low) || /暂停播放/.test(low)) {
    return { action: "pause", params: {}, reply_zh: "已暂停播放", priority: "high" };
  }

  // Bedtime combo MUST NOT be hijacked as timer-only! (Fixes Codex BUG 22)
  if (/睡前|连播|bedtime/.test(low)) {
    const mins = parseCnNumber(low) || 30;
    return { action: "start_bedtime", params: { minutes: mins }, reply_zh: `已开启稳定睡前模式（${mins} 分钟后准时停播）` };
  }

  // Volume
  if (/静音|mute/.test(low)) return { action: "set_volume", params: { level: 0 }, reply_zh: "已静音" };
  if (/音量|声音|声|小声|轻点|大声|响点|再小|再大|volume|quieter|louder/.test(low)) {
    const pct = parseExplicitVolumePct(low);
    if (pct >= 0 && pct <= 100) {
      return { action: "set_volume", params: { level: pct / 100 }, reply_zh: `音量已调到 ${pct}%` };
    }
    if (/小|低|轻|减|降|quieter|down|lower/.test(low)) {
      return { action: "volume_down", params: { step: 0.2 }, reply_zh: "音量已调小" };
    }
    if (/大|高|响|加|升|louder|up|higher/.test(low)) {
      return { action: "volume_up", params: { step: 0.2 }, reply_zh: "音量已调大" };
    }
  }

  // Sleep timer (without bedtime combo)
  if (/(分钟|定时|timer).*(关|停|睡)?|关机/.test(low) && parseCnNumber(low) > 0) {
    const mins = parseCnNumber(low);
    return { action: "set_timer", params: { minutes: mins }, reply_zh: `已设 ${mins} 分钟后准时停播` };
  }

  if (/^(继续|播放|继续播放|resume|play)$/.test(low)) {
    return { action: "resume", params: {}, reply_zh: "继续播放" };
  }
  if (/^(下一条|下一首|下一章|下一页|下一个|next)$/.test(low)) {
    return { action: "next", params: {}, reply_zh: "已切下一条" };
  }
  if (/^(上一条|上一首|上一章|上一页|上一个|prev)$/.test(low)) {
    return { action: "prev", params: {}, reply_zh: "已回上一条" };
  }
  if (/慢一点|慢点|放慢|再慢|slower/.test(low)) {
    return {
      action: "set_speed",
      params: { speed: Math.max(0.75, +(currentSpeed - 0.1).toFixed(2)) },
      reply_zh: "已放慢语速",
    };
  }
  if (/快一点|快点|加快|再快|faster/.test(low)) {
    return {
      action: "set_speed",
      params: { speed: Math.min(1.25, +(currentSpeed + 0.1).toFixed(2)) },
      reply_zh: "已加快语速",
    };
  }
  return null;
}

export function disposeMediaStream(stream, audioCtx = null) {
  try {
    if (stream) stream.getTracks().forEach((t) => t.stop());
  } catch (e) {}
  try {
    if (audioCtx && audioCtx.state !== "closed") audioCtx.close();
  } catch (e) {}
}

export const voiceMachine = {
  state: "OFF", // OFF | STARTING | LISTENING | RECORDING | PROCESSING | RESTARTING | ERROR
  cmdSeq: 0,
  consecutiveErrors: 0,
};
