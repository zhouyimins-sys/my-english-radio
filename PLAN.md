# My English Radio — 3-Agent Council Revision Plan (`PLAN.md`)

> 本修订计划由 **3-Agent Review Council**（Antigravity/Gemini + Claude Code + OpenAI Codex）对当前 v12.2 源码进行联合「去幻想」严格审计后汇总制定。
> 完整原始评审报告见：`reviews/2027-01-01_0318_claude.md`、`reviews/2027-01-01_0318_codex.md`、`reviews/2027-01-01_0318_council_summary.md`。

---

## 核心原则（冻结新功能，先把核心听书体验做到“闭眼可用”）
1. **你让它播的时候能播，闭上眼睛之后能继续播，你让它停的时候一定停。**
2. **坚持零费用（$0）原则，同时彻底剔除对 iPhone Safari 平台能力的不实承诺。**

---

## P0 · 必须立刻修复（直接解决半夜卡死、复活播放、内存崩、白嫖安全隐患）

### P0-1. 统一播放状态机（消除旧请求抢播 & 停止后半夜复活）
- **问题根源（Codex BUG 01 & 02）**：
  - `playRequestId` 发放过晚（网络拉取章节之后才递增），快速连切会导致旧章节反盖新章节；
  - `stopAudioImmediately()` 没有递增 `playRequestId`，停止后仍在路上的 TTS 返回会**半夜突然重新开播**；
  - `fadeOutAndPause()` 淡出期间若本页恰好 `ended`，会触发下一页把淡出定时器冲掉。
- **修复方案**：
  - 建立唯一 `player` 状态机（`sessionId`、`desiredPlaying`、`status`、`AbortController`）；
  - 点击切换/语音指令 **第一时间** 递增 `sessionId` 并 `abort()` 旧请求；
  - `stopAudioImmediately()` / `fadeOutAndPause()` 置最高优先级停止状态，递增 `sessionId`，任何旧异步回调严格校验 `sessionId` 后直接丢弃。

### P0-2. 堵住 `URL.createObjectURL` 内存泄漏（消除 iPhone 长时间听书闪退）
- **问题根源（Claude P0-1 & Codex BUG 18）**：
  - `resolveTrackAudioUrl`、`speakWordAloud`、`exportVocabCsv` 创建的 Object URL 与 `_blob` 从未调用 `URL.revokeObjectURL()`，在 iPhone Safari 有限内存里越堆越高，一小时后页签被系统强杀。
- **修复方案**：
  - 队列维护滑动窗口（仅保留 `上一页 + 当前页 + 后两页` 的 Blob/Object URL），滑出窗口且不在播放的立即 `URL.revokeObjectURL()` 并清空 `_blob`；
  - `speakWordAloud` 播放完毕/出错时立即 `revokeObjectURL`，并在 iOS 上优先用系统 `speechSynthesis` 避免抢占 `<audio>` 音频会话打断背景听书（Claude 幻想③）。

### P0-3. 重写防卡死看门狗（不再误杀后台播放、不再乱跳页、不再从头重读）
- **问题根源（Claude 幻想⑥ & Codex BUG 03/04/05/06）**：
  - iOS 锁屏/亮屏时 `setInterval` 恢复，立刻误判“停顿 8 秒”强制重载；
  - `recoverStalledAudio()` 存在 `finally` 提前解锁导致多路恢复互殴；
  - 旧 `loadedmetadata` 监听器未清理，可能把下一章跳到上一章的 `currentTime`；
  - `NotAllowedError` 被当成加载失败连跳多页；3 次失败后把整章从第 0 页重启或朗读播客简介。
- **修复方案**：
  - `visibilitychange -> visible` 重置 `lastAudioProgressAt` 并给 5 秒宽限期；
  - 全局同一时刻只允许 1 个受控恢复任务，切换时用 `AbortController` 清除临时监听器；
  - 对本地 Blob 轨道优先尝试直接 `audioEl.play()` 续播，绝不轻率置空重合成；
  - 遇到 `NotAllowedError` 绝不自动跳页，原地弹出醒目「▶ 点一下继续」按钮；
  - 禁用“把播客简介当正文从第 0 页重读”的错误兜底。

### P0-4. 修正「睡前 30 分钟被 20 分钟入睡检测提前掐断」与 iPhone 假淡出
- **问题根源（Claude 幻想② & Codex 幻想⑦）**：
  - `startBedtimeRadio(30)` 同时开了 `toggleSleepGuard(true)`（20 分钟无碰屏就弹窗停播），导致设 30 分钟总在第 20 分钟被关掉！
  - iPhone 上 `audioEl.volume` 是只读的，`fadeOutAndPause` 的音量淡出和 `0.18` 压低音量全是空操作。
- **修复方案**：
  - **「🌙 睡前连播」默认变成「稳定睡前模式」**：只开精准定时停止（如 30 分钟），**默认关闭 20 分钟无操作检测和麦克风监听**（用户可手动单独开启“无操作询问”）；
  - 定时到期检查绝对墙钟时间（锁屏恢复后超时立刻停）；
  - iPhone 上如实标注“到点自动停播”，不假装能调系统音量淡出；并向用户推荐配合 iPhone 系统时钟「计时结束时 → 停止播放」作为锁屏双保险。

### P0-5. 修复后端安全边界、内存泄漏、缓存键与依赖锁定
- **问题根源（Claude 幻想④⑤/安全 & Codex BUG 09/10/13/14/15/16/安全）**：
  - `_MEM_CACHE` 永不删除过期条目且缓存整段 MP3 bytes 与整本电子书，长期运行易 OOM；
  - `CORS *` + 服务端 `GEMINI_API_KEY` 兜底 + 零限流 = 公开白嫖接口；`proxy_audio` 放行泛 CDN（`cloudfront.net`/`akamaized.net`）；
  - 前端每个非 AI 请求也把用户 `X-Gemini-Key` 发到后端，后端把 Key 放在 Google URL query param (`?key=`) 而不是 `x-goog-api-key` header；
  - `_hedged_tts_call` 4 路并发可能加速微软封禁，应收敛为**默认单路 + 最多 1 次 3 秒延迟对冲（max 2 workers）+ 同文本请求合并（in-flight dedup）**；
  - `requirements.txt` 锁定 `aiohttp>=3.10.0`、`edge-tts>=7.4.2`；
  - 修复 `ai_align` 缓存键加入文本哈希；修复圣经译本与真人音频不匹配时静默错配；删除 `/api/tts` + `/api/tts/file` 跨实例易 404 的死路径。

---

## P1 · 强烈建议优化（显著提升速度、离线可靠性与语音体验）

1. **目录秒开 & 不阻塞（Codex BUG 07 & 08）**：
   - `openBookTableOfContents` 收到 Gutenberg 目录后立刻渲染，LibriVox 真人版在后台异步补全按钮；
   - `saveBookProgress` 仅在播放成功后节流写入且包在 `try/catch` 内，不每次翻页重绘整个书架 DOM。
2. **修复离线缓存（Claude SW 坑 & Codex BUG 23/24/25）**：
   - 圣经离线缓存保存**整章所有页**（不再只取 `[0]`）；
   - 离线记录持久化保存 `segments` 时间轴与元数据；
   - `sw.js` 对离线音频实现规范的 `Range` / `206 Partial Content` 切片响应，确保 iPhone 离线可拖动进度条。
3. **修复免提语音唤醒的真实逻辑漏洞（Claude 幻想① & Codex BUG 20/21/22）**：
   - 明确标注为 **「🎙️ 前台连续语音控制（实验功能 · 电脑端最佳，iPhone 锁屏不可用）」**，删除“和家人说话绝不误触发”的过度承诺；
   - 唤醒词改为低碰撞词（如 `你好小英` / `小英电台` / `小英`），去掉日常易撞词 `电台` / `助手` / `radio`；
   - 命令执行完毕后保留 **8–10 秒连续对话跟随窗口**（不再第一句后立刻清零 `wakeWordArmedUntil`），解决“第二句话没反应”；
   - 所有语音命令串行化 + `停止/暂停` 最高优先级，防止旧 Gemini 指令晚到把刚停的电台又打开。
4. **字幕精度诚实分级 & 性能优化（Codex 幻想④ & BUG 12）**：
   - 界面明确区分：`🎯 原生句级同步` / `🤖 AI 估算对齐` / `📖 比例估算跟随`；
   - 精准同步小说隐藏会破坏时间戳的「上一章/下一章文字」按钮；
   - `syncActiveSubtitle` 改二分查找、只渲染当前可见字幕容器。

---

## P2 · 长期架构演进（继续保持零费用）

1. **拆分 `static/app.js`（~3900 行）为原生 ES Modules**（`player/`、`subtitles/`、`voice/`、`offline/`、`books/`），降低回归风险。
2. **精读学习模式 vs 连续收听模式分离**：精读用短分页 + 精准句级字幕，睡前/做饭用长音频 + 最小 JS 干预。
3. **Windows 电脑本地离线预生成长音频（Codex P2-1 & Claude P2-13）**：白天用家里的 Windows 电脑提前把常听的《盖茨比》/圣经书卷批量合成整章 MP3 + 时间轴 JSON，夜间 0 依赖微软在线 TTS，彻底根治云端合成延迟与封禁风险。
