# 3-Agent Adversarial Code & Architecture Review — My English Radio

- Timestamp: 2027-01-01_0318
- Reviewers: Claude Code CLI (2.1.172) + OpenAI Codex CLI (0.180.0) + Antigravity (Gemini)

---
## Reviewer 1: CLAUDE CODE

# 《My English Radio》工程审计 · 不留幻想版

先说结论：**这是一个野心极大、单人能写出来很不容易的项目，但它的可靠性承诺大部分是"在我的 Windows Chrome 上测过能跑"级别的，而你真正的使用场景——半夜 iPhone 锁屏 + 蓝牙音箱 + 连播一小时——恰恰是这套代码最薄弱、甚至根本没被真机验证过的地方。** 你反馈的四个痛点（切换慢、播放卡死、字幕漂移、语音丢指令）不是偶发 bug，而是架构选择的必然结果。下面逐条拆。

---

## 1. 严格评分（满分 10，拒绝客套）

| 维度 | 分数 | 一句话理由 |
|---|---|---|
| 总体可用性与工程成熟度 | **5 / 10** | 功能面铺得很广、桌面端能用；但核心音频链路在 iOS 真机上是"能跑就算赢"，没有经得起一小时连播的压力验证 |
| iPhone Safari 音频播放与防卡死可靠性 | **3 / 10** | `URL.createObjectURL` 内存泄漏 + 后台定时器误判 watchdog + iOS 单音频会话冲突，三者叠加基本注定半夜崩给你看 |
| Vercel Serverless + 免费 TTS/外部源架构合理性 | **4 / 10** | 把有状态缓存写进无状态函数、用 4× 并发猛锤微软非官方 `edge-tts`、`/tmp` 跨实例失效、60s 函数里做音频代理 |
| 免提唤醒 / AI 对话 / 入睡检测真实可用度 | **2 / 10** | iOS Safari 锁屏后 `SpeechRecognition` 和 JS 定时器直接停摆，你最需要免提的睡前场景它恰好不工作；"压低音量"在 iPhone 上是空操作 |
| 代码可维护性、安全性与前端架构 | **4 / 10** | 单文件 ~3800 行无模块化；`CORS *` + 服务端 Key 回退 = 免费 Gemini/带宽代理被白嫖；无任何限流 |

**总体：这是一个 demo 成熟度的产品，不是一个能托付"入睡"的产品。**

---

## 2. 最危险的 7 个"过于乐观 / 名不副实"点（Eliminate Illusion）

### ① 免提常开语音唤醒在你的主力设备（iPhone 锁屏）上约等于不存在 —— 最大幻想
`toggleHandsFreeWakeWord` 依赖 `webkitSpeechRecognition`。真相是：
- **iOS Safari 的 `SpeechRecognition` 对 `continuous=true` 基本无视**，一句话后就 end，靠 `onend` + `setTimeout(...,350)` 重启；这 350ms 空窗 + 重启延迟，正是你"丢掉后续指令"的直接原因。
- **iOS 只有一个 audio session**：`<audio>` 正在放圣经时启动识别会打断/抢占播放；反过来 TTS 回复一播放，识别就被踢停。于是"电台，音量小点"说完、AI 回一句、你想再说"下一章"——此时识别还没重启完，指令掉进黑洞。
- **最致命**：屏幕一锁，Safari 挂起页面 JS，麦克风与识别全停。你"躺床上免提控台"的核心场景，它**物理上跑不了**。
- 唤醒词 `WAKE_WORD_REGEX` 里塞了裸词 `电台`、`助手`、`radio`，"和家人说话不误触发"是反的——这些词日常对话里随口就撞。

### ② "安静20分钟自动压低音量、柔和淡出"在 iPhone 上是空操作
iOS Safari **把 `HTMLMediaElement.volume` 当只读，永远是 1**。你代码里 `setAppVolume` 诚实地弹了 toast 承认这点（这点要表扬），**但 `triggerSleepGuardPrompt` 里 `audioEl.volume = 0.18` 和 `fadeOutAndPause` 的 20 步淡出用的是同一个 `audioEl.volume`** —— 在 iPhone 上这些全是 no-op。实际效果：入睡检测触发时音量**纹丝不动**，20 秒后直接 `pause()` 硬切。所谓"柔和淡出助眠"，在你真机上是"全音量怼到你脸上然后啪一声静音"。

### ③ 点一个单词听发音 = 掐断你的连播（iOS 单会话）
`speakWordAloud` / 高频句试听都用 `new Audio(URL.createObjectURL(blob)).play()`。在 iOS 上这会抢占 audio session，**把正在后台连播的圣经/小说暂停掉，而且经常不自动恢复**。做饭时想查个词，结果电台停了——这是"播放随机停止"的一个隐形来源。而且每个 `new Audio` 和其 objectURL 都不回收（见下条）。

### ④ 用 4× 并发猛锤微软非官方 `edge-tts`，是在求封
`_hedged_tts_call` 对**同一段文本**最多拉起 4 个独立 `edge_tts.Communicate` 连接去赛跑。问题：
- 微软对非官方 `edge-tts` 一直在收紧（Sec-MS-GEC token 校验、IP 限速）。**一旦它对你 Vercel 出口 IP 返回 403，4 个 worker 会一起 403**——对冲救不了系统性失败，反而把你被封的速度乘以 4。
- 这不是可靠性优化，是"用更高的请求量去掩盖偶发卡顿"，代价是更快触发封禁/限速，表现成你说的"切换慢"。

### ⑤ 把有状态缓存塞进无状态 Serverless —— `/tmp` 和 `_MEM_CACHE` 都不可信
- `/api/tts`（`_generate_tts_file`）把 MP3 写到 `/tmp` 再返回 `/api/tts/file/{name}`。Vercel 下一个请求**很可能落到另一个 lambda 实例**，`/tmp` 里没这文件 → 404。（好在主 UI 走的是 `/api/tts/raw`、`/api/tts/timed` 直接回 bytes，所以这套文件路径其实是**死代码**，但 `sw.js` 还在缓存 `/api/tts/file/`，留着误导。）
- `_MEM_CACHE` 更糟：`_generate_tts_timed` 和 `ai/align`、`ai/transcribe`、`_load_gutenberg_book_cached` **把整段 MP3 字节、整本书章节文本都塞进这个永不主动清理的 module-global dict**。warm 实例跑久了内存单调上涨 → 触发 Vercel OOM / 实例回收 → 表现成偶发 502 和"切换卡顿"。

### ⑥ 防卡死 watchdog 会误杀正常的后台播放
`startSyncHeartbeat` 里：`Date.now() - state.lastAudioProgressAt > 8000` 就调 `recoverStalledAudio`。但 iOS 锁屏/切后台时 `setInterval` 被节流甚至冻结，`lastAudioProgressAt` 变陈旧；**屏幕一亮、定时器恢复，立刻误判"停顿8秒"→ 重载音频**。对 TTS 轨道 `recoverStalledAudio` 会把 `audioUrl` 置空、**重新调 edge-tts 合成**（又是 4 个 worker），于是"本来好好的"被你自己的看门狗打断重来。3 次失败后甚至 `splitTextIntoPages` 重排从第 0 页播——**直接丢失进度跳回章节开头**。这就是"读着读着自己卡/自己跳"的元凶之一。

### ⑦ `ai_align` / TTS `SentenceBoundary` 的"毫秒精准"可能本就没产出时间戳
`_single_tts_worker` 里：
```python
boundary="SentenceBoundary" if with_boundaries else "SentenceBoundary",  # 两个分支完全一样！
```
这是明显的复制粘贴 bug。更要命的是 **edge-tts 默认发的是 `WordBoundary`，你只收 `ctype == "SentenceBoundary"`**。如果你当前 edge-tts 版本不发 SentenceBoundary，那么 `segments` 永远为空，`/api/tts/timed` 的"毫秒精准"会**静默退化**成前端 `estimateSpeechWeight` 的字符比例估算——也就是必然漂移。**请立刻在真机验证 `segments` 是否真的非空**；如果是空的，你主打的"精准逐句高亮"在 TTS 路径上名不副实。

---

## 3. 具体代码级 Bug、竞态、内存泄漏与安全漏洞

**内存泄漏（P0，直接对应"播放随机崩溃"）**
- `resolveTrackAudioUrl`：`track.audioUrl = URL.createObjectURL(blob)` **从不 `revokeObjectURL`**。一个睡前队列几十页 + 自动续章，objectURL 和背后的 Blob 在 iOS 有限内存里越堆越高 → Safari 杀页签 → 播放戛然而止。
- `recoverStalledAudio` 和 `stopAudioImmediately` 把 `audioUrl` 置空/移除 src 时，**同样没 revoke 旧 URL**，每次"恢复"都泄漏一份。
- `speakWordAloud`、`base64ToAudioBlob` 产出的 objectURL 也全程不回收。
- **修法**：给 track 记 `objectUrls`，切换/恢复/停止时统一 `URL.revokeObjectURL`；`new Audio` 播完 `onended` 里 revoke。

**竞态 / 逻辑**
- `_generate_tts_file` 并发同 digest：两个请求都 `not exists` → 都写**同名** `f"{digest}.tmp.mp3"` → `replace` 互踩，可能产出截断 MP3。tmp 名应带随机后缀/PID。
- `_hedged_tts_call` 的 `hedge_delays=[2.2,2.6,2.7]` 与注释"0/2.2/4.8/7.5s"要靠读者脑补累加，极难维护；且 `asyncio.wait(tasks,...)` 在 `tasks` 为空时的分支处理绕，易回归。
- `autoLoadSubtitlesIfNeeded` / `generateAiSubtitlesForTrack` 未被 await 且多处只部分校验 `playRequestId`，快速连切章时 `btn-lr-transcribe` 的 disabled/文案可能卡死。
- `bible/chapter` 备用译本失败后会对 BSB **重复抓取两次**（except 一次、audio_links 再一次路径判断），多一跳延迟。

**安全 / 成本（Free Hobby 尤其致命）**
- `CORSMiddleware(allow_origins=["*"])` + `_resolve_gemini_key` 会回退到服务端 `GEMINI_API_KEY` 环境变量：**任何网站都能拿你的部署当免费 Gemini 代理**，把你的 Key 额度刷爆/刷到限流。`/api/ai/*` 零限流。
- `proxy_audio` 的 allowlist 含 `cloudfront.net`、`akamaized.net`、`archive.org` 这类**共享 CDN/任意内容托管**——等于开了个**带宽中继**，别人可借你的函数代理任意大文件，吃光 Hobby 的 100GB 出口额度。
- `ai/transcribe` 拉 7.5MB、`ai/align` 拉 12MB 进内存再 base64（×1.33）再塞给 Gemini，并发几个就逼近函数内存上限 → OOM。
- `serve_tts_file` 的 `^[a-f0-9]{24}\.mp3$` 校验做得对（这个保留）。

**Service Worker 音频坑（对应 iOS 离线播放/拖动失效）**
- `sw.js` 对 `/api/proxy-audio`、`/api/tts/file/` 用 `cache.match(req, {ignoreVary:true})` **cache-first 返回完整 200**。iOS Safari 播音频会发 `Range` 请求期望 **206 Partial**；拿到整条 200 时**拖动进度条/seek 经常失效甚至播放失败**。离线缓存的音频在 iPhone 上大概率不能正常拖拽。

---

## 4. 真正做得不错、值得保留的设计

- **`playRequestId` 单调递增 + 每个 await 后校验**：防止旧章节音频"回魂"的模式是对的，保留并推广到所有异步播放分支。
- **`/api/tts/file` 用 `FileResponse`** 原生支持 Range 206 —— 思路正确（可惜被跨实例 /tmp 和 SW 整段缓存毁了）。
- **iOS 音量只读的诚实 toast**：难得没装，保留；但要把 sleep-guard 的淡出逻辑也对齐这个现实。
- **无 Key 时的 `_local_fallback_command` 本地意图解析 + 中文数字解析**：降级策略做得实在。
- **`ai/align` 拒绝幻觉/塌缩时间戳**（`stalled > 25%`、`max_start < 10s`、truncated 直接不对齐）：防御式，保留。
- **Gutenberg 多策略分章 + 砍 front-matter/TOC**：`_split_gutenberg_chapters` 这段很用心。
- **2 页预取 `prefetchNextQueueTrack` 顺序合成**（不 burst 并发）——方向对，比 `_hedged_tts_call` 的 4× 并发理智多了。

---

## 5. 按优先级排序的改造清单（坚持零费用约束）

### P0 · 立刻修（直接对应崩溃/卡死/名不副实）
1. **堵住 objectURL 泄漏**：集中管理并在切换/停止/恢复/单词试听结束时 `revokeObjectURL`。这是"半夜崩"的头号嫌疑。
2. **给 watchdog 加防误判闸**：`visibilitychange → visible` 时**重置 `lastAudioProgressAt` 且跳过一次检测**；`recoverStalledAudio` 对 TTS 轨道先尝试 `audioEl.play()` 续播，**不要一上来就置空重合成**；恢复时保留 `currentTime`，禁止回跳第 0 页。
3. **锁死 Serverless 缓存滥用**：`_MEM_CACHE` 改为**只缓存小元数据**（URL、segments、TOC 目录），**绝不缓存 MP3 字节/整本书正文**；加 LRU 上限 + 过期清理。删掉/下线 `/api/tts` + `/api/tts/file` 死路径，并从 `sw.js` 移除对应缓存规则。
4. **关闭免费代理白嫖**：给所有 `/api/ai/*` 和 `proxy_audio` 加**来源校验（只认自己域名的 Referer/Origin）+ 简单令牌 + 轻量限流**；`proxy_audio` 移除 `cloudfront.net`/`akamaized.net`/`archive.org` 这类泛 CDN，或只允许你 20 本书固化的精确 host。
5. **修 `SentenceBoundary` 并验证**：真机打印 `/api/tts/timed` 的 `segments` 长度；若为空，改收 `WordBoundary` 自行聚句，否则停止宣传"毫秒精准"。先修那行一模一样的三元表达式。

### P1 · 强烈建议
6. **把 `edge-tts` 并发从 4 降到 1（最多 2），加指数退避重试 + 结果磁盘/KV 缓存**。免费持久缓存可用 **Vercel KV / Upstash Redis Free** 或直接把常读内容（圣经整卷、20 本书）**预生成 MP3 托管到 GitHub/R2 免费额度**，彻底绕开实时 TTS 卡顿——这是解决"切换慢"的根本。
7. **iOS sleep-guard 重写为"真实能助眠"**：既然 volume 是空操作，淡出就改成 **`playbackRate` 微降 + 提前 `pause()`**，或老实承认"iPhone 上只能到点静音"，别演淡出。
8. **免提唤醒对 iOS 明确降级**：检测到 iOS 就**隐藏/禁用"免提常开"并提示改用点按麦克风或 iPhone 快捷指令/Siri**；唤醒词删掉裸 `电台`/`助手`/`radio`，只留"小英"这类低碰撞词 + 必须前缀。
9. **SW 音频改 Range-aware**：离线音频命中缓存时，若请求带 `Range`，自行切片返回 **206 + Content-Range**，否则 iOS 拖动必坏。
10. **单词试听不抢主会话**：iOS 上查词发音改为**暂存、等主播放暂停时再放**，或用短促的 Web Speech `speechSynthesis`（系统 TTS，不占 `<audio>`）。

### P2 · 长期架构演进
11. **拆 `app.js`（~3800 行）**：按 player / subtitle-sync / voice / vocab / bible / novels 分模块，否则后续每改一处都在赌回归。
12. **字幕同步统一走真实时间戳**：TTS 用 boundary、真人音频用一次性预对齐并持久化（存 KV），彻底淘汰 `estimateSpeechWeight` 比例估算这个漂移源。
13. **重内容改静态托管 + CDN**：圣经/名著是公有领域且基本不变，预渲染音频与对齐 JSON 到免费对象存储，Serverless 只做轻 API，稳定性和速度都质变。

---

需要的话，我可以直接动手把 **P0-1（objectURL 泄漏）+ P0-2（watchdog 误判）+ P0-5（SentenceBoundary）** 这三处改好——这三个是你"半夜卡死/跳章"体验最立竿见影的修复，且都在零费用约束内。要我开工就说一声。

（说明：本次为纯代码审计问答、未产出本地文件，按你的全局备份规则无需上传 Drive。）

---
## Reviewer 2: OPENAI CODEX

# My English Radio — 严格工程审计报告

**结论先行：目前这个版本适合有人盯着屏幕使用，还不适合托付给一个已经闭上眼睛、准备睡觉的人。**

最大的问题是，代码在没有建立可靠播放机制的情况下，已经对用户承诺了「无缝切换」「永不卡死」「毫秒精准同步」「免提常开」「智能入睡检测」。

这些承诺中，有些受限于浏览器平台，有些直接被自己的代码逻辑破坏。

尤其严重的是，**目前部分防卡死代码本身就有能力制造新的卡死、跳页、重复播放，甚至在用户要求停止后重新播放。**

本次仅依据你提供的六份源码进行静态审计，没有运行任何 Shell 命令，没有读取其他项目文件，也没有修改代码。涉及 Safari、Vercel 和依赖版本的判断，另外核对了公开技术文档。以下会区分源码能够确定的缺陷与需要真机复现的风险。

---

# 1. 严格评分（满分 10 分，拒绝客套）

| 评估项目 | 评分 | 核心理由 |
|---|---:|---|
| 总体可用性与工程成熟度 | **4.5/10** | 功能覆盖面很广，但最核心的播放、恢复、切换、停止还存在结构性缺陷 |
| iPhone Safari 音频播放与防卡死可靠性 | **3.0/10** | 依赖 JS 定时器、异步换源、内存 Blob 和多套互相竞争的恢复机制 |
| Vercel Serverless + 免费 TTS/外部源架构合理性 | **4.0/10** | 个人项目选型可以接受，但无状态设计、超时预算、请求放大和缓存治理不合格 |
| 免提语音唤醒 / AI 对话 / 入睡检测真实可用度 | **2.5/10** | 前台演示可以，厨房噪音、蓝牙开麦、连续指令、后台和睡前场景缺乏可靠保障 |
| 代码可维护性、安全性与前端架构 | **3.5/10** | 超大单文件、全局可变状态、资源释放不完整、后端缺少访问控制 |
| **综合评分** | **3.8/10** | 可以作为个人实验性工具继续使用，距离可靠的日常音频产品还有明显差距 |

评分主要按照你的真实使用场景加权。新闻、单词簿、口语练习做得再丰富，也无法抵消半夜听书突然中断的体验损失。

### 四个实际故障的初步归因

| 你实际遇到的问题 | 优先排查对象 | 判断把握 |
|---|---|---|
| 切换章节很慢 | 多层串行请求、提前停止旧音频、整页 TTS 等待、反复重绘 | 很高 |
| 圣经、Gatsby 随机停播 | 播放竞态、自动翻页、恢复逻辑、后台执行限制、外站 MP3 | 很高，但具体某次停播需要日志 |
| 字幕卡住或漂移 | 比例估算、译本不匹配、错误时间轴缓存、字幕状态覆盖 | 很高 |
| 免提漏掉下一句话 | 7 秒窗口实现错误、识别器重启缺口、麦克风竞争 | 很高 |

先纠正一个非常重要的误诊。

**你的所有播放中断，都不能笼统归咎于微软 TTS 或 Vercel。**

当前实际上有三条完全不同的播放路径。

| 播放模式 | 实际音频来源 | 主要故障点 |
|---|---|---|
| 真人圣经、LibriVox | 浏览器直接访问第三方 MP3 | 上游服务器、网络、Range、Safari 播放状态 |
| Gatsby 精准同步读、AI 圣经 | `/api/tts/timed` → Base64 → Blob URL | 合成等待、分页切换、Blob 生命周期、播放状态 |
| 离线收听 | Cache Storage → Service Worker | 缓存完整性、Range、存储回收 |

如果 Gatsby 已经读到某个本地 Blob 页面的中间，这个页面的 MP3 实际上已经全部下载完成。此时微软服务器突然断网，无法直接掐断这段已经生成的音频。

如果恰好在翻页时停止，才应该重点调查下一页 TTS。

这个区别决定了后续排查是否有效。

---

# 2. 最危险的 8 个幻想点（Eliminate Illusion）

## 幻想一：预取两页就能实现零等待、无缝连播

`static/app.js` 中的注释：

```js
// upcoming pages 100% ready for instant zero-gap page flips!
```

这个承诺没有工程依据。

当前每次翻页都需要经过：

```text
上一页 ended
    ↓
JavaScript 收到事件
    ↓
playNextInQueue()
    ↓
playCurrentTrack()
    ↓
pause → remove src → load
    ↓
获取下一页音频
    ↓
重新设置 src
    ↓
重新启动解码和播放
```

即使下一页已经在 RAM 里，上面的媒体换源过程仍然存在。

另外，`prefetchNextQueueTrack()`：

- 只预取当前队列后面两条。
- 不预取下一章。
- 跳过已经有 `audioUrl` 的真人 MP3。
- 预取失败后直接吞掉异常。
- 后台执行受到浏览器调度限制。

**预取可以降低等待概率，无法保证无缝播放。**

对于睡前长时间收听，最可靠的方向是提前准备一段较长、连续的音频文件，尽量减少播放过程中必须执行的 JavaScript 操作。

---

## 幻想二：每 250ms 检查一次，就能消灭 iPhone 锁屏卡死

涉及：

```js
startSyncHeartbeat()
recoverStalledAudio()
requestWakeLock()
```

浏览器在前台，每隔 250ms 检查播放时间是否变化，是一种合理的辅助监测方式。

但 iOS 可以暂停后台网页的 JavaScript 执行。Screen Wake Lock 也只能在符合条件的活动页面中保持屏幕唤醒，页面失去活动状态后可能被释放。

参考 [WebKit 关于后台网页执行的说明](https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/) 和 [Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)。

因此完全可能发生：

- 已经开始的 MP3 仍然继续播放。
- JavaScript heartbeat 被延迟或暂停。
- 当前 MP3 播放完毕。
- 下一页切换流程未能及时运行。
- 用户听到一片安静。

Wake Lock、Media Session 和 `playsinline` 都无法赋予网页原生 iOS 后台音频应用的全部能力。

**锁屏连续播放必须作为独立的真机验收项目。**

---

## 幻想三：多发几个微软 TTS 请求，就可以保证合成成功

`app.py`：

```python
_hedged_tts_call()
```

实际的最大发送计划为：

| 时间 | 动作 |
|---|---|
| 0s | Worker 1 |
| 2.2s | Worker 2 |
| 4.8s | Worker 3 |
| 7.5s | Worker 4 |

每个 Worker 最多等待 9 秒。

前端 `fetchTtsTimed()` 还会进行两轮尝试。

**一次翻页最多可能产生 8 次后端 Worker 尝试。**

如果上游只是偶发网络延迟，这种 hedged request 可能有帮助。如果上游正在限流、拒绝云服务器 IP、协议变化或者整体服务异常，重复请求可能进一步放大故障。

`edge-tts` 使用微软 Edge 在线语音服务，没有为这个个人 App 提供可依赖的服务等级承诺。[edge-tts 项目说明](https://pypi.org/project/edge-tts/)

尤其荒唐的是，在免费服务上通过增加请求数量来追求商业级稳定性。

应该优先减少线上合成次数，提前生成并复用结果。

---

## 幻想四：字幕有三个小数位，就代表毫秒级精准

当前系统实际上存在四种性质截然不同的字幕。

| 字幕来源 | 真实能力 |
|---|---|
| Edge TTS `SentenceBoundary` | 与合成音频对应的句级时间戳，最值得信任 |
| Gemini 真人音频对齐 | AI 推断的时间位置，可能出错 |
| Gemini 原声转录 | Prompt 明确要求近似整数秒 |
| 字符数比例估算 | 根据文本长度猜测朗读进度 |

但 `syncActiveSubtitle()` 最终只区分：

```js
segs[0].timed
  ? "🎯 精准毫秒同步"
  : "📖 比例同步"
```

这在产品语义上是错误的。

Gemini 给出的整数秒时间戳，和 TTS 原生输出的句子边界，被展示成了相同精度。

真实人声还有：

- 停顿、换气和重音。
- 章节介绍。
- 译本不同。
- LibriVox 版权声明和朗读者介绍。
- 节选、删减、序言。

固定补偿两秒无法修正逐渐累积的非线性误差。

建议立即把界面改成四种明确标签：

**原生句级同步 / AI 估算对齐 / 文本比例跟随 / 无同步文字。**

---

## 幻想五：`SpeechRecognition.continuous = true` 就是常驻唤醒助手

`toggleHandsFreeWakeWord()`：

```js
rec.continuous = true;
rec.interimResults = false;
```

`continuous` 表示识别服务能够连续返回多个最终结果。识别服务仍然可以断开并触发 `end`。

参考 [SpeechRecognition.continuous](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/continuous) 和 [SpeechRecognition end event](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/end_event)。

你的应用也没有真正独立运行的本地 Wake Word Engine。

它的工作方式实际上是：

```text
浏览器持续语音识别
    ↓
收到完整识别文字
    ↓
正则表达式搜索“电台”“小英”等关键词
    ↓
执行命令
```

厨房里油烟机、抽水声、家人说话、英文节目本身都可能干扰识别。

而这个正则表达式：

```js
/(?:你好\s*电台|电台|小英|小爱|语音助手|助手|hey\s*radio|ok\s*radio|radio)/i
```

甚至允许在一句话的任意位置匹配 `radio` 和「助手」。

所以首页这句话：

> 和家人说话不误触发

应该立即删除。当前实现完全无法保证。

---

## 幻想六：iPhone 网页可以可靠地控制音量、降低音量、柔和淡出

涉及：

```js
setAppVolume()
triggerSleepGuardPrompt()
fadeOutAndPause()
```

你自己已经发现过 iOS 对 `audioEl.volume` 的限制，并在 `setAppVolume()` 添加了提示。

但是其他地方仍然假定：

```js
audioEl.volume = 0.18;
```

一定能把声音降低。

这属于前后矛盾的工程设计。

Apple 的 Safari 音频文档明确描述过 iOS 对 JavaScript 音量控制的限制。不同系统版本和设备表现仍需真机验证。[Apple iOS Audio Considerations](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/Using_HTML5_Audio_Video/Device-SpecificConsiderations/Device-SpecificConsiderations.html)

蓝牙还有额外风险。设备开麦后可能发生音频路由变化，例如从高质量立体声播放切换到支持麦克风的通话路径，造成音质下降或短暂中断。具体行为取决于设备和系统。[Apple Bluetooth Audio Routing](https://developer.apple.com/documentation/avfaudio/avaudiosession/categoryoptions-swift.struct/allowbluetootha2dp)

因此，睡前模式应该把 **可靠停止** 放在淡出效果之前。

---

## 幻想七：20 分钟没有动静，就检测出了用户睡着

这个功能目前最多只能叫：

**无操作超时提醒 + 环境音量检测。**

`startMicEnergyMonitor()` 计算的是 RMS：

```js
const rms = Math.sqrt(sum / buf.length);
```

它不知道声音来自哪里，也不知道说了什么。

| 情况 | 当前系统可能的判断 |
|---|---|
| 用户醒着，安静认真听书 | 已经睡着 |
| 用户睡着，正在打呼噜 | 仍然清醒 |
| 蓝牙音箱正在播放节目 | 听到了用户回应 |
| 油烟机继续运行 | 用户还有活动 |
| 麦克风权限没有批准 | 无法完成预期检测 |

更严重的是，**这个功能本身可能就是你体验到的部分随机停播原因。**

`startBedtimeRadio(30)` 同时调用：

```js
setSleepTimer(30);
toggleSleepGuard(true);
```

默认连续麦克风监测关闭。

在网页正常运行、20 分钟没有触摸或按键、麦克风及时返回、没有检测到声音的情况下：

```text
20 分钟无操作
+ 20 秒回应倒计时
+ 8 秒淡出
≈ 20 分 28 秒后停止
```

还要考虑最多约 10 秒的轮询间隔。

你明明设置了 30 分钟，程序却完全可能在 20 分钟多一点的时候主动把自己关掉。

这必须优先修改。

---

## 幻想八：出现“已离线缓存”就代表坐飞机一定能听

当前离线机制存在三个基本缺陷：

1. 某些内容只缓存了第一页。
2. 字幕时间戳没有持久化。
3. Service Worker 没有正确处理音频 Range 请求。

此外，浏览器缓存还可能因为存储压力被回收。

用户看到绿色成功提示，并不代表完整章节已经下载、可以定位播放、可以离线恢复。

**目前离线功能缺少最关键的完整性验证。**

---

# 3. 具体代码级 Bug、竞态条件、内存泄漏与安全漏洞

以下问题中，有相当一部分无需 Safari 真机测试，通过源码即可确定。

## 3.1 播放核心存在严重竞态条件

### 🔴 BUG 01：`playRequestId` 发放得太晚

**文件：`static/app.js`**

涉及：

- `playCurrentTrack()`
- `loadBibleChapter()`
- `switchBibleChapterAndMaybePlay()`
- `playPrecisionSyncedNovelChapter()`

当前只有进入 `playCurrentTrack()`，才正式执行：

```js
const reqId = ++state.playRequestId;
```

但是在进入这个函数之前，可能已经经过了多个网络请求。

例如：

```text
00.0s  用户选择 Gatsby 第 2 章
00.2s  用户选择 Gatsby 第 3 章
01.0s  第 3 章请求先返回，开始播放
03.0s  第 2 章请求迟到
03.1s  第 2 章进入 playCurrentTrack
03.2s  获得一个更新的 playRequestId
03.3s  第 3 章被错误打断
```

旧请求反而获得了最新的播放权限。

圣经还有一个更具体的错误：

第一次切章会立即暂停正在播放的圣经。紧接着第二次切章时，代码可能读到：

```js
wasPlayingBible === false
```

于是第二次切章只更新文字，之前的请求仍然可能启动音频。

最终出现：

- 选择框显示第三章。
- 正文显示第三章或者第二章。
- 实际声音播放第二章。

**修复原则：用户发出切换意图的第一时间就创建请求代号，然后贯穿所有异步操作。**

同时保存独立的 `desiredPlaying`，不要通过临时的 `audioEl.paused` 推断用户是否希望继续播放。

---

### 🔴 BUG 02：用户已经要求停止，旧的 TTS 仍然能够重新开播

```js
function stopAudioImmediately() {
  clearInterval(fadeOutAndPause._id);
  audioEl.pause();
  audioEl.removeAttribute("src");
  audioEl.load();
}
```

这个函数没有使正在进行的播放请求失效。

因此：

```text
请求合成 Gatsby
→ TTS 尚未返回
→ 用户说“停止”
→ stopAudioImmediately()
→ 原来的 TTS 返回
→ reqId 仍然有效
→ audioEl.play()
```

半夜突然重新响起来是完全可能的。

`fadeOutAndPause()` 也存在类似情况。淡出期间如果当前页面结束，`ended` 会触发下一页，而下一页的 `stopAudioImmediately()` 又会清掉淡出定时器。

**睡眠停止必须成为一个具有最高优先级的播放状态。**

---

### 🔴 BUG 03：`recoverStalledAudio()` 会和自己打架

这是目前最值得重构的函数之一。

当前有多个恢复入口：

| 触发来源 | 行为 |
|---|---|
| `stalled` | 5.5 秒后尝试恢复 |
| heartbeat | 8 秒无进度尝试恢复 |
| `error` | 立即尝试恢复 |
| `playCurrentTrack()` 的 catch | 可能直接跳下一页 |
| 恢复失败的 catch | 1.5 秒后重新恢复 |

它们没有统一生命周期。

特别是：

```js
catch (err) {
  setTimeout(() => {
    state.isRecoveringStall = false;
    recoverStalledAudio("重新连接");
  }, 1500);
  return;
} finally {
  state.isRecoveringStall = false;
}
```

`finally` 会立即执行。

意味着本来应该等待 1.5 秒再重试的恢复锁，已经提前释放。

这期间其他事件可以再次开始恢复。

还有三个问题：

- 已经安排的重试即使音频恢复正常，也可能再次强制重载。
- `await audioEl.play()` 没有独立的启动截止时间，长时间 pending 时恢复锁可能一直占用。
- 播放时间只要前进超过 0.05 秒就将失败计数清零，反复播放一小段再卡住可能永远达不到三次失败上限。

**目前的 watchdog 自身缺少 watchdog。**

建议一个播放会话只能存在一个恢复任务，统一处理取消、重试、超时以及最终失败。

---

### 🔴 BUG 04：旧的 `loadedmetadata` 监听器可能修改下一章的播放位置

`recoverStalledAudio()`：

```js
audioEl.addEventListener("loadedmetadata", seekOnce);
```

如果原音频在 `loadedmetadata` 到来前就被切走，这个监听器没有被主动清理。

下一章音频触发 `loadedmetadata` 时，它可能继续执行：

```js
audioEl.currentTime = resumeTime;
```

把下一章直接跳到上一章的时间位置。

建议给每次播放创建独立的 `AbortController`，切换时注销该会话的所有临时监听器，并在回调中校验播放代号和音源身份。

单纯添加 `{ once: true }` 仍然不足以解决跨音源问题。

---

### 🔴 BUG 05：所谓的自动续播实际上可能重复、漏读、读错内容

`recoverStalledAudio()` 三次失败后：

```js
await playQueue(fallbackTracks, 0);
```

注意这个 `0`。

它将从第一段开始朗读，同时替换掉原来的整个队列。

而且 `track.text` 可能只是：

- 一段播客简介。
- LibriVox 图书简介。
- Gemini 转录出来的前几分钟文字。
- 与真人音频不同译本的圣经文字。

你正在听第 30 分钟的播客，网络出问题后，它甚至可能开始深情朗读播客介绍。

界面却提示：

> 已自动切换为精准美音续播本章！

这是错误的产品反馈。

只有具备完整正文、匹配音频和可靠文字位置时，才能执行跨音源续播。否则应该保留当前位置，并明确提示原声中断。

---

### 🔴 BUG 06：Safari 拒绝播放时，程序可能直接跳过整页

`playCurrentTrack()`：

```js
if (state.queueIndex + 1 < state.queue.length) {
  state.queueIndex += 1;
  setTimeout(() => {
    if (reqId === state.playRequestId) playCurrentTrack();
  }, 600);
}
```

它没有区分：

- `NotAllowedError`
- 网络故障
- 解码失败
- 音频格式不支持
- TTS 合成失败

Safari 的 `play()` 可能因为用户激活条件而返回 `NotAllowedError`。[HTMLMediaElement.play() 文档](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play)

此时下一页未必能够获得播放权限。

结果可能是连续跳过多页。

更糟糕的是，当最后一页合成失败且还没有有效 `src` 时，播放按钮执行：

```js
audioEl.play().catch(() => {});
```

这不会重新合成音频。

用户按照提示点了播放按钮，可能什么都没有发生。

**明确禁止因播放权限问题自动跳页。**

---

## 3.2 切换章节缓慢的具体原因

### 🟠 BUG 07：打开目录被不必要的网络请求阻塞

`openBookTableOfContents()`：

```js
await Promise.allSettled([
  apiGet("/api/books/toc..."),
  apiGet("/api/audiobooks/search...")
]);
```

之后还继续等待：

```js
await apiGet("/api/audiobooks/tracks...");
```

即使 Gutenberg 目录已经在 300ms 内返回，只要 LibriVox 搜索慢或者 RSS 慢，用户仍然看不到目录。

应该改为：

- Gutenberg 目录先到先显示。
- 真人版搜索在后台继续。
- 真人章节准备完成后再添加对应按钮。
- 任意一个来源失败，其他功能继续可用。

`startBedtimeRadio()` 也有类似问题。新闻请求失败会进入整个函数的 `catch`，即使本机已经有圣经正文，也可能无法启动睡前连播。

---

### 🟠 BUG 08：每次翻页都同步重绘整个书架

调用链：

```text
playCurrentTrack()
→ saveBookProgress()
→ localStorage.setItem()
→ renderCuratedBooksShelf()
```

每翻一页 Gatsby，都可能执行：

- 同步序列化书签。
- 同步写入 localStorage。
- 重建最近阅读列表。
- 重建整套书架 HTML。
- 重新绑定一批事件。

即使用户正在其他页面，仍然执行。

而且 `saveBookProgress()` 在 `playCurrentTrack()` 的 `try` 外部。一旦存储配额耗尽或者写入失败，可以直接中断播放启动流程。

书签还在实际播放成功前保存，可能将根本没有听过的一页记为已经读到。

应在播放成功后节流保存进度，书架只在需要展示时更新。

---

## 3.3 字幕系统的结构性错误

### 🔴 BUG 09：圣经文字和声音可能来自两个译本

`app.py`：

```python
if not audio_links and translation != "BSB":
    bsb_data = await fetch_json(...)
```

当用户选择某个缺少真人声音的译本，程序会借用 BSB 的真人 MP3。

但是前端仍然使用原译本的 `full_text`。

这等于：

```text
屏幕显示 WEB 英文经文
耳朵听到 BSB 英文经文
Gemini 被要求精准对齐两套不同文字
```

即使模型能力非常强，也无法保证逐句一致。

**正确处理方式：**

- 选择真人版时明确标明实际音频译本。
- 优先加载对应译本的文字。
- 如果用户坚持使用另一译本，提供该译本 TTS。
- 禁止静默混用两套译本后宣称精准同步。

---

### 🔴 BUG 10：AI 对齐缓存键设计错误

`ai_align_audio_blocks()`：

```python
req.audio_url + '|' + str(len(req.blocks))
```

缓存只考虑音频 URL 和文字段数。

假设两套不同文字都是 31 段，且共用同一个 BSB MP3，它们可以命中同一份缓存。

返回结果还包含之前请求的正文：

```python
{"start": st, "end": en, "text": text}
```

因此可能连字幕文字一起串用。

缓存键至少需要包含：

```text
audio identity
+ normalized text hash
+ translation
+ alignment algorithm version
```

---

### 🟠 BUG 11：Gatsby 存在能直接破坏精准字幕的按钮

`autoLoadSubtitlesIfNeeded()`：

```js
.classList.toggle("hidden", !track.bookTitle);
```

精准同步 TTS 小说也存在 `bookTitle`，于是「上一章文字」「下一章文字」按钮同样可能出现。

但这些按钮调用：

```js
loadGutenbergChapterForTrack()
```

里面会执行：

```js
track.text = res.text;
track.segments = null;
```

结果：

- 音频仍然是原来那个分页 Blob。
- 正文变成另一整章。
- 原生时间戳被清空。
- 字幕退回比例估算。

而且该逻辑主要使用 `chapterIndex`，精准同步小说使用的却是 `chapterNum`。

这种按钮应该只在允许人工校正章节关系的真人有声书模式出现。

---

### 🟠 BUG 12：`syncActiveSubtitle()` 看起来精细，实际仍依赖大量猜测

```js
intro = 18;
outro = 8;
```

```js
intro = 2.2;
outro = 4.5;
```

还有：

```js
Math.max(s.start, prevEnd) + 0.08
```

这些常量可以让某些样本看起来更舒服，却无法代表所有录音。

另外，`renderSyncedSubtitles()` 将相同的整章 HTML 渲染两次：

```js
document.getElementById("lr-text").innerHTML = html;
document.getElementById("sheet-transcript").innerHTML = html;
```

每个英文单词都包装成一个 `<span>`，每个时间标签分别绑定监听器。

对于数万字符的原版小说，这会生成大量 DOM 节点。

`syncActiveSubtitle()` 还在每次同步时从数组尾端线性扫描，切换句子时查询两个 DOM 容器并计算布局。

建议：

- 时间戳使用二分搜索。
- 缓存字幕 DOM 引用。
- 共用一套字幕视图，或者只渲染当前可见视图。
- 时间标签使用事件委托。
- 长篇文字采用窗口化渲染。
- 在 `seeked`、`playing`、`visibilitychange` 返回前台时强制重新定位。

需要强调，字幕漂移的首要问题仍然是时间轴数据质量。单纯把刷新频率提高到 60 FPS 没有意义。

---

## 3.4 Vercel、TTS 和后端缓存问题

### 🔴 BUG 13：依赖版本没有锁定，部分允许安装的版本根本不兼容

`requirements.txt`：

```txt
aiohttp>=3.9.0
edge-tts>=7.0.0
```

代码却使用：

```python
happy_eyeballs_delay=0.2
```

以及：

```python
max_retries=0
```

核对公开发布记录后可以确定：

- `aiohttp` 的 `happy_eyeballs_delay` 在 3.10 添加。[aiohttp 官方文档](https://docs.aiohttp.org/en/stable/client_reference.html)
- `edge-tts` 的 `max_retries` 在 7.4.1 添加。[7.4.1 发布说明](https://github.com/rany2/edge-tts/releases/tag/7.4.1)
- 7.4.2 又修复了自定义 connector 在多段合成及重试过程中出现 `Session is closed` 的问题。[7.4.2 发布说明](https://github.com/rany2/edge-tts/releases/tag/7.4.2)

你的程序恰好使用了自定义 connector。

这不能证明当前线上版本一定有这个 Bug，因为没有实际部署的依赖清单。但可以确定 **requirements.txt 声明的兼容范围不正确**。

必须锁定经过验证的依赖组合，并建立真实合成冒烟测试。

---

### 🔴 BUG 14：`_MEM_CACHE` 实际上是一个没有容量限制的对象仓库

```python
_MEM_CACHE: dict[str, tuple[float, Any]] = {}
```

读取时：

```python
if entry and entry[0] > time.time():
    return entry[1]
return None
```

过期只意味着不再返回，旧对象仍然留在字典中。

这里面保存的对象包括：

- 整本 Gutenberg 小说。
- TTS MP3 bytes。
- Gemini 转录结果。
- AI 时间轴。
- 新闻和字典。
- 用户搜索生成的任意缓存键。

长时间运行的实例可能持续积累内存。

前端的：

```js
apiCache: new Map()
```

同样缺少容量和过期清理机制。

建议分开管理：

| 缓存类型 | 建议策略 |
|---|---|
| 新闻、目录、词典 | 有上限的 TTL + LRU |
| 整本电子书 | 限制总字节数、限制常驻书籍数量 |
| TTS 音频 | 严格的字节预算，优先存客户端 |
| 对齐结果 | 正文版本哈希 + TTL |
| 临时 MP3 | 定期清理，限制总容量 |

仅仅给缓存加一个过期时间不会释放内存。

---

### 🔴 BUG 15：`/tmp` 在 Serverless 中不能充当持久音频服务器

当前后端提供：

```python
POST /api/tts
GET /api/tts/file/{filename}
```

第一步在实例 A 的临时目录写入 MP3。

第二步可能由实例 B 处理。

实例 B 不一定有那个文件。

Vercel 会复用或创建函数实例，也可能将实例缩减到零。[Vercel Functions 文档](https://vercel.com/docs/functions)

所以这种跨请求依赖实例本地文件的方案存在随机 404 风险。

**这里也要公平指出，你现在的前端主播放流程已经主要使用 `/api/tts/timed` 和 `/api/tts/raw`。**

因此上述临时文件 URL 问题属于后端架构隐患，不能直接拿来解释 Gatsby 当前的大部分停播。

另外，`_generate_tts_file()` 使用固定的：

```python
f"{digest}.tmp.mp3"
```

相同内容并发生成时，多个执行单元若共享该目录，会存在临时文件竞争风险。应增加同键请求合并和唯一临时文件名。

---

### 🟠 BUG 16：Gemini 的超时预算完全没有统一

`_call_gemini()` 的流程：

```text
模型发现，HTTPX timeout 8 秒
    ↓
最多尝试 5 个模型
    ↓
每个模型 HTTPX timeout 18 秒
    ↓
部分成功结果还要继续生成 TTS
```

但前端：

```js
apiPost(... timeoutMs = 26000)
```

Vercel 配置：

```json
"maxDuration": 60
```

仅按各阶段的标称等待时间相加，模型发现加五次尝试就已达到 98 秒。HTTPX 的部分超时还是针对连接或分块读取的等待时间，并非整个操作的绝对截止时间。[HTTPX 超时说明](https://www.python-httpx.org/advanced/timeouts/)

这明显超过前端和函数的预算。

用户可能已经看到 26 秒超时，服务器仍然在尝试其他模型。

而 `fetchWithTimeout()` 也有隐藏问题：

```js
return await fetch(...)
```

拿到响应头后就执行：

```js
clearTimeout(timer);
```

后面真正的：

```js
await resp.json()
await resp.blob()
```

没有被这个超时完整覆盖。

建议采用一个贯穿整个请求的绝对 deadline，模型失败时根据错误类型最多切换一次，语音合成与 AI 文本响应解耦。

---

### 🟠 BUG 17：Base64 对手机内存和 Serverless 响应体积不友好

目前 timed TTS 的路径为：

```text
MP3 bytes
→ Base64 字符串
→ JSON
→ 前端 JavaScript 字符串
→ atob 二进制字符串
→ Uint8Array
→ Blob
→ Object URL
```

Base64 本身就会增加约 33% 的数据体积，转换期间还可能同时持有多份数据。

Vercel 普通非流式函数响应存在 4.5 MB 的限制，流式响应适用不同规则，但仍受函数执行时长约束。[Vercel Functions Limits](https://vercel.com/docs/functions/limitations)

当前普通分页通常未必会触及该限制，但长文本、录音和未来扩展存在风险。

另外，后端自行下载 7.5 MB 或 12 MB 的音频去请求 Gemini，与客户端向 Vercel 上传这么大的请求属于不同路径，不能混为一谈。

---

## 3.5 明确的内存和资源泄漏

### 🔴 BUG 18：大量 `URL.createObjectURL()` 没有对应释放

以下位置都创建了 Object URL。

```js
track.audioUrl = URL.createObjectURL(blob);
```

```js
const quickAudio = new Audio(URL.createObjectURL(blob));
```

```js
a.href = URL.createObjectURL(blob);
```

分别来自：

- `resolveTrackAudioUrl()`
- `speakWordAloud()`
- `exportVocabCsv()`

整份前端代码中没有看到对应的：

```js
URL.revokeObjectURL(...)
```

这意味着长时间听书、反复查词、切换节目时，Blob 资源可能一直保留到文档卸载。[MDN Object URL 释放说明](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static)

而且每个已合成的 track 还持有 `_blob` 和 `_resolvePromise`。

**对于 iPhone 长时间播放，这是实打实的内存压力来源。**

建议只常驻：

```text
上一页 + 当前页 + 未来两页
```

离开窗口的音频释放 Object URL、Blob 引用和相关 Promise。释放前必须确认没有仍在使用该音源的播放器。

过期的异步合成结果同样需要释放。

---

### 🟠 BUG 19：麦克风资源并非所有路径都能关闭

`startSmartVoiceRecorder()` 先执行：

```js
const stream = await navigator.mediaDevices.getUserMedia(...)
```

之后才构造 MediaRecorder、AudioContext 并调用 `rec.start()`。

如果后续初始化失败，录音的 `onstop` 不一定触发，已经获得的麦克风流可能遗留。

另外：

```js
if (blob.size < 400) {
  return;
}
```

会直接绕过 `onAudioReady()`，某些自动停止路径可能因此没有重置录音状态。

`startMicEnergyMonitor()` 也需要统一异常清理。

获取麦克风、初始化失败、正常结束、用户取消、页面隐藏都应该经过同一个幂等的 `dispose()`。

---

## 3.6 免提语音漏指令的真正原因

### 🔴 BUG 20：你以为有七秒连续对话窗口，实际上第一条命令后立刻关闭

`handleHandsFreeTranscript()`：

```js
if (!wakeMatch && !isArmed) {
  return;
}
```

只有单独说唤醒词时才会执行：

```js
state.wakeWordArmedUntil = Date.now() + 7000;
```

一旦收到实际指令，则立即执行：

```js
state.wakeWordArmedUntil = 0;
```

所以以下场景：

| 用户说话 | 当前系统行为 |
|---|---|
| 电台，暂停 | 执行 |
| 两秒后说“继续” | 直接忽略 |
| 电台，声音小点 | 执行 |
| 一秒后说“再小一点” | 直接忽略 |

这就是一个确定的逻辑缺陷。

另外，窗口使用识别结果返回的时间判断。用户可能在第六秒说话，最终识别文字在第八秒返回时仍然会被忽略。

建议在完成一条命令并恢复监听后，重新打开 8～12 秒的跟随指令窗口。

---

### 🔴 BUG 21：免提按钮亮绿色，实际识别器可能已经死亡

```js
rec.onend = () => {
  setTimeout(() => {
    if (
      state.handsFreeOn &&
      !state.isDirectorRecording &&
      !state.isRecording
    ) {
      startRec();
    }
  }, 350);
};
```

如果 350ms 后刚好处于其他录音状态，这次重启被跳过。

同时：

```js
try {
  rec.start();
  state.handsFreeRec = rec;
} catch (e) {}
```

如果启动失败，错误直接吞掉。

界面仍然显示：

> 🟢 免提待命中

此外，`toggleDirectorMic()` 停止免提后，要等完整的 `sendDirectorCommand()` 返回才重新安排监听。

如果这个 AI 请求需要 15 秒，中间就可能有长达十几秒的语音监听空白。

`toggleMicRecording()` 又没有统一暂停免提识别器。

应建立明确的麦克风状态：

```text
OFF
STARTING
LISTENING
RECORDING
PROCESSING
RESTARTING
ERROR
```

只有真正收到识别器启动事件后，才允许显示绿色待命状态。

---

### 🔴 BUG 22：多个语音命令可以并发执行，旧命令可以覆盖新命令

```js
handleHandsFreeTranscript(r[0].transcript);
```

没有串行化，也没有命令取消机制。

可能发生：

```text
用户：电台，播放路加福音第三章
→ 请求 Gemini，尚未返回

用户：电台，停止
→ 本地立即停止

之前的 Gemini 请求返回
→ 开始播放路加福音第三章
```

此外，`sendDirectorCommand()` 内部捕获异常后正常返回，外层仍可能显示「已执行」。

还有一个容易漏掉的问题：

```js
tryInstantLocalControl()
```

会优先匹配包含「分钟」的定时命令。因此免提说「开启30分钟睡前连播」，可能只设置定时器，没有真正启动睡前节目。

需要统一命令调度器，停止和暂停拥有最高优先级，并且每个命令都返回真实执行结果。

---

## 3.7 离线缓存问题

### 🔴 BUG 23：多页 AI 圣经实际可能只缓存第一页

`static/app.js`：

```js
function bibleDataToTrack(data) {
  return bibleDataToTracks(data)[0];
}
```

点击圣经离线缓存按钮时：

```js
cacheTrackOffline(
  bibleDataToTrack(state.currentBibleData)
);
```

这里明确取了 `[0]`。

假设一章圣经被切分成五页，用户点击「离线缓存」，最终只保存第一页。

这是确定的功能 Bug。

---

### 🔴 BUG 24：离线缓存没有保存原生字幕

`cacheTrackOffline()` 保存的 entry：

```js
{
  id,
  title,
  source,
  badge,
  text,
  cachedUrl,
  savedAt
}
```

缺失：

- `segments`
- `type`
- `chapterNum`
- `pageNum`
- `isOriginalAudio`
- `voice`
- 音频与正文版本信息
- 完整章节的页数和顺序

因此即使线上播放拥有原生句级时间戳，离线重新打开后也可能退化成比例估算。

---

### 🔴 BUG 25：`static/sw.js` 没有真正实现离线 Range 支持

当前：

```js
const cached = await cache.match(event.request, {
  ignoreVary: true
});
if (cached) return cached;
```

浏览器请求音频部分字节时，缓存命中后仍可能直接返回完整的 `200` 响应。

没有处理：

```http
Range: bytes=...
206 Partial Content
Content-Range
416 Range Not Satisfiable
```

这会造成部分浏览器上的拖动定位、续播及离线播放兼容性问题。

参考 [Workbox 官方音视频离线缓存指南](https://developer.chrome.com/docs/workbox/serving-cached-audio-and-video)。

对这个个人项目，我建议优先采用更容易维护的方案：

- 短音频从 Cache Storage 读取完整 Blob，再交给 `<audio>` 播放。
- 大型 MP3 使用真正支持 Range 的 Service Worker 实现，避免每次请求都将整本书载入 RAM。

另外，`sw.js` 的 activation 会删除当前 origin 下除指定两个缓存外的其他缓存。应该限制为本应用自己的缓存名前缀。

Shell 的异步 `cache.put()` 也应该使用 `event.waitUntil()` 管理生命周期。

`cacheTrackOffline()` 下载远程音频时创建了 `resp.clone()`，却没有消费原响应。大文件可能产生额外内存缓冲。[Response.clone() 内存行为](https://developer.mozilla.org/en-US/docs/Web/API/Response/clone)

---

## 3.8 安全性审计

### 🔴 高风险一：配置服务器 Gemini Key 后，个人免费额度可能成为公开资源

`_resolve_gemini_key()`：

```python
return os.environ.get("GEMINI_API_KEY", "")
```

同时：

```python
allow_origins=["*"]
allow_methods=["*"]
allow_headers=["*"]
```

当前 AI 接口没有看到用户身份认证、调用配额或有效的访问频率管理。

只要部署公开并配置服务器 Key，未经授权的请求就可能消耗你的个人 Google 配额。

**CORS 限制不能代替身份认证。**

建议：

- 单用户登录或受保护的个人会话。
- API 默认同源。
- AI、TTS 和代理接口设置频率及并发上限。
- 限制录音体积、文本长度和历史记录。
- 未完成访问控制前，不提供公共服务器 Key 兜底。

---

### 🔴 高风险二：API Key 的隐私描述不够准确

界面写着：

> 仅保存在你自己的手机/电脑浏览器里

确实存在 localStorage 中，但：

```js
function apiHeaders(extra = {}) {
  if (state.settings.geminiKey) {
    h["X-Gemini-Key"] = state.settings.geminiKey;
  }
}
```

连获取圣经、新闻、健康检查和普通 TTS 请求，都可能携带 Gemini Key。

后端又通过：

```python
params={"key": key}
```

将 Key 放入 Google 请求 URL 查询参数。

Google 官方明确建议避免这种传递方式，优先使用 `x-goog-api-key` 请求头。[Google API Key 安全实践](https://docs.cloud.google.com/docs/authentication/api-keys-best-practices)

应当：

- 只有确实需要 Gemini 的请求携带 Key。
- 修改为专用请求头。
- 生产环境错误信息脱敏。
- 避免持久化保存不必要的敏感凭据。
- 明确说明语音、正文和上下文会发送给哪些第三方服务。

尤其是用户练习医院、学校、银行客服电话时，可能涉及隐私内容。

---

### 🔴 高风险三：`proxy_audio()` 的安全边界不完整

存在以下防御缺口：

- `get_audiobook_tracks()` 使用域名子串判断。
- 多个后端下载函数允许自动跟随重定向，却没有逐跳验证目标。
- 音频代理信任上游 Content-Type。
- 部分允许域名属于共享 CDN。
- 代理缺少统一文件大小和传输预算限制。

这些地方需要按照 SSRF 防御原则收紧。

建议改为服务端维护可信资源 ID，严格校验每个目标及重定向、限制可连接地址范围、只接受预期音频内容，并设置下载上限。

参考 [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)。

此外，代理还有协议正确性问题：

```python
"Accept-Ranges": "bytes"
```

无论上游是否真的支持 Range，都向下游宣称支持。

`416` 响应中的必要范围信息也没有完整保留。使用 `aiter_bytes()` 解压响应时，还要避免继续沿用不再正确的原始 `Content-Length`。

---

# 4. 真正做得不错、值得保留的设计

下面这些设计有实际价值，重构时不要一起推翻。

| 设计 | 评价 |
|---|---|
| 全局单一 `global-audio` | 很正确。减少多个播放器争夺声音和播放状态的复杂度 |
| Edge TTS `SentenceBoundary` | 当前项目中最有价值的字幕技术路线 |
| TTS 分页 | 合理地降低首次合成等待时间，适合前台精读 |
| `_resolvePromise` 请求去重 | 正确解决了同一 track 预取和正式播放的重复请求问题 |
| `_hedged_tts_call()` 的 finally 清理 | 已经考虑取消失败竞争者和回收异步任务，值得保留 |
| Media Session API | 有助于系统播放控件、锁屏信息和耳机媒体按键 |
| 本地快速语音命令 | 暂停、继续、定时不应依赖 Gemini，这个方向正确 |
| 真人音频优先 | 能明显减少 TTS 调用量和服务器负担 |
| 本地单词簿与个人书签 | 符合免费、私人、轻量级项目的需求 |
| 免费来源组合 | Gutenberg、LibriVox、真人圣经、RSS 的组合具有实际使用价值 |

**我不建议因为目前的问题就全面改用 React、Next.js 或者付费数据库。**

这些技术并不会自动解决 Safari 音频生命周期、异步竞态和后台执行限制。

---

# 5. 按优先级排序的具体改造建议

## P0 — 必须立刻修复

这一阶段暂停增加功能，把核心播放系统修到可信。

### P0-1　建立唯一的播放状态机

这是整个项目最重要的一次重构。

```text
IDLE
  ↓
LOADING
  ↓
READY
  ↓
PLAYING ←→ PAUSED
  ↓
BUFFERING
  ↓
RECOVERING
  ↓
PLAYING / ERROR

任意状态 → STOPPED
```

集中管理：

```js
const player = {
  sessionId: 0,
  status: "IDLE",
  desiredPlaying: false,
  controller: null,
  recoveryTask: null,
  retryTimer: null,
  currentTrack: null,
  lastStablePosition: 0,
  retryCount: 0
};
```

核心规则：

1. 用户发出新点播请求时，立即创建新的 `sessionId`。
2. 旧的网络请求、定时器和临时监听器统一取消。
3. 每次异步操作后校验会话身份。
4. 明确区分用户暂停、系统中断、网络缓冲。
5. 停止后任何旧回调都不得再次播放。
6. AI 回复不能随意覆盖听书队列。

停止流程的核心应类似：

```js
function stopPlayback() {
  player.sessionId++;
  player.desiredPlaying = false;
  player.status = "STOPPED";

  player.controller?.abort();

  clearTimeout(player.retryTimer);
  clearInterval(fadeOutAndPause._id);

  audioEl.pause();
  audioEl.removeAttribute("src");
  audioEl.load();

  stopSyncHeartbeat();
  releaseWakeLock();
}
```

所有异步续播和恢复步骤都必须遵守这个状态。

---

### P0-2　重写防卡死机制

建议采用统一恢复策略。

| 故障 | 正确处理 |
|---|---|
| 正常 `waiting` | 显示缓冲，先等待 |
| 音频长时间无进度 | 检查 `readyState`、`networkState`、`buffered`、`seeking` |
| 真人 MP3 网络失败 | 从最近可靠位置进行一次受控重连 |
| Blob 播放异常 | 先复用已有 Blob，确认损坏后才重新合成 |
| `NotAllowedError` | 保留当前页，显示「点一下继续」 |
| 用户主动暂停 | 禁止自动恢复 |
| 蓝牙或系统中断 | 保留位置，避免盲目自动外放 |
| 多次恢复失败 | 明确报告问题，保留进度和原队列 |

取消默认的自动跳页和整章从头 TTS。

宁愿明显地告诉用户播放中断，也不要悄悄漏掉三页小说。

---

### P0-3　立即提供真正的「稳定睡前模式」

建议将睡前模式默认改为：

```text
🌙 稳定睡前收听

✓ 优先使用已有完整音频
✓ 默认定时 30 分钟
✓ 自动保存位置
✓ 默认关闭常亮
✓ 默认关闭麦克风
✓ 默认关闭免提
✓ 默认关闭环境声音检测
✓ 不自动请求 Gemini 对齐
✓ 网络失败不自动切换其他内容
```

现有「智能入睡检测」改名为「无操作后询问是否继续」，由用户单独开启。

必须保证：

- 睡眠定时到期后立即禁止所有自动续播。
- 正在等待的 TTS 无权重新开播。
- 停止时清理麦克风和所有倒计时。
- 回到前台时检查绝对停止时间。
- iOS 无法可靠淡出时直接暂停。

**现阶段最实用的免费保险措施，是使用 iPhone 自带时钟的停止播放功能。**

路径为：

`时钟 → 计时器 → 计时结束时 → 停止播放`

这是 Apple 自带的睡眠收听用途，可以减少对网页后台 JS 定时器的依赖。[Apple 官方计时器说明](https://support.apple.com/guide/iphone/set-timers-iph8241d6b2a/ios)

使用后记得检查下次普通计时器的铃声设置。

---

### P0-4　修复 Blob、麦克风和缓存生命周期

必须落实：

- `URL.revokeObjectURL()`。
- 播放器音频缓存滚动窗口。
- 清理失效的 `_blob` 和 `_resolvePromise`。
- 后端音频缓存按字节设置上限。
- 过期缓存真正删除。
- 麦克风统一 `dispose()`。
- 防止迟到的 `getUserMedia()` 在用户关闭功能后重新开启麦克风。
- localStorage 写入失败不能影响播放。

---

### P0-5　立即收紧后端访问权限与请求预算

- 配置个人身份认证。
- 移除不必要的全开放跨域。
- 限制 AI、代理和 TTS 调用。
- 移除非 Gemini 请求中的 Key。
- 收紧 URL 和重定向校验。
- 锁定经过验证的 Python 依赖版本。
- 同一份 TTS 内容合并并发请求。
- 默认单 Worker，确有必要再允许一次延迟重试。
- 为完整请求设置绝对超时。

现有 Vercel Hobby 可以继续保留，无需先花钱。

---

### P0-6　加入最基本的故障记录

目前项目大量使用：

```js
catch (e) {}
```

这会直接导致每次故障之后只能猜。

建议在本机维护最近 200～500 条播放事件的环形日志。

记录：

```js
{
  timestamp,
  sessionId,
  trackId,
  sourceType,
  event,
  currentTime,
  duration,
  readyState,
  networkState,
  paused,
  seeking,
  visibilityState,
  bufferedAhead,
  errorCode,
  retryCount
}
```

另加三个性能指标：

- 点击节目到 `playing` 的耗时。
- 上一页 `ended` 到下一页 `playing` 的间隔。
- 每小时真正发生的非用户主动中断次数。

提供一个「导出播放诊断 JSON」按钮。

不要在日志里保存 API Key、录音、私人正文或未经处理的敏感 URL。

这是后续真正消灭随机卡死的必要条件。

---

## P1 — 强烈建议优化

### P1-1　将精读模式和连续收听模式分开

这是我最推荐的产品方向。

| 能力 | 📖 精读学习模式 | 🌙 连续收听模式 |
|---|---|---|
| 使用场景 | 看字幕、点词、跟读 | 做饭、睡觉、散步 |
| 音频 | 较短 TTS 分页 | 较长连续 MP3 |
| 字幕 | 原生句级时间轴 | 可选 |
| 屏幕 | 可保持常亮 | 允许锁屏 |
| 麦克风 | 按需开启 | 默认关闭 |
| AI | 可用 | 默认不调用 |
| 核心目标 | 学习准确性 | 播放稳定性 |

目前你试图用同一套音频机制同时满足所有需求，导致不同功能互相干扰。

---

### P1-2　建立真正的章节预加载

当前：

```js
prefetchNextQueueTrack(2);
```

建议改成按剩余可播放秒数预取。

例如：

- 当前音频剩余约 60～90 秒时准备下一部分。
- 当前章节进入最后两页时准备下一章正文。
- 提前生成下一章第一页。
- 预取任务设置低优先级。
- 用户主动切章立即抢占预取任务。
- 真人版在源站允许时预先检查下一章资源是否可用。

这些阈值属于初始工程建议，后续依据真实播放日志调整。

---

### P1-3　真正实现整章离线包

建议采用：

```text
IndexedDB
├── 书籍信息
├── 章节清单
├── 分页顺序
├── 字幕时间轴
├── 播放进度
└── 下载完成状态

Cache Storage
├── chapter-01-page-01.mp3
├── chapter-01-page-02.mp3
└── chapter-01-page-03.mp3
```

下载状态明确展示：

```text
正在下载第 3 / 8 页
已保存音频 6.2 MB
字幕时间轴已保存
剩余 5 页
```

全部资源验证成功后，才显示「已完整离线」。

启动时检查缓存清单和实际资源是否一致。

---

### P1-4　免提改成前台实验性功能

建议将功能名称改为：

> 🎙️ 前台连续语音控制（实验功能）

并建立以下规则：

- 识别器、AI 录音和睡眠监测互斥使用麦克风。
- 唤醒词尽量限定为句首的专用短语。
- 每次命令结束重新开放跟随窗口。
- 本地处理暂停、播放、上下章、调速、定时。
- Gemini 只处理复杂点播及自然语言问题。
- 监听失败时显示真实错误。
- 连续启动失败后退避，避免无限重启。
- 从后台返回时重新检查权限及识别状态。

对于厨房使用，我会把蓝牙耳机或音箱的实体媒体按键兼容性放在语音常开之前。

---

### P1-5　拆分前端和后端

不需要引入庞大的框架，原生 ES Modules 已经足够。

```text
static/
├── app.js
├── player/
│   ├── player.js
│   ├── queue.js
│   ├── recovery.js
│   ├── prefetch.js
│   └── media-session.js
├── subtitles/
│   ├── timeline.js
│   └── renderer.js
├── voice/
│   ├── recognition.js
│   ├── recorder.js
│   └── commands.js
├── sleep/
│   └── timer.js
├── offline/
│   ├── storage.js
│   └── downloads.js
└── api/
    └── client.js
```

后端同样拆分为 TTS、Gemini、内容源、缓存和代理几个模块。

当前约 15 万字符的 `app.js` 同时承担太多职责。继续往里面打补丁，后续每增加一个功能，都可能无意中破坏另一个功能。

---

## P2 — 长期架构演进，仍然坚持零费用优先

### P2-1　利用已有的 Windows PC 离线预生成音频

**这是最值得投入的长期方案。**

你已经有 Windows 电脑，完全可以把它当作个人的音频制作工作站。

```text
Windows PC
    │
    ├── 提前获取小说、圣经正文
    ├── 批量生成 TTS
    ├── 保存 SentenceBoundary
    ├── 合并连续音频
    ├── 校正合并后的时间轴
    └── 生成离线收听包
               │
               ▼
         iPhone / iPad
    ├── 导入完整音频
    ├── 导入同步时间轴
    ├── 保存阅读进度
    └── 本地持续播放
```

可以在白天准备今晚要听的内容，电脑完成后可以关机。

优点：

- 睡前不需要实时调用微软 TTS。
- 生成失败可以提前发现。
- 不消耗夜间 Vercel 函数执行时间。
- 很大程度减少翻页和网络依赖。
- 可以针对同一章节反复播放。
- 不必购买付费云数据库或 TTS 套餐。

代价是增加提前准备、设备存储以及音频传输步骤。

后续还可以研究在 Windows 上运行本地离线语音模型，进一步减少对微软在线服务的依赖。音质、处理速度和设备性能需要实际比较。

---

### P2-2　让 Vercel 回归轻量后端职责

我建议最终架构调整为：

```text
                 Vercel Hobby
              ┌─────────────────┐
              │ 网页与静态资源    │
              │ 新闻及目录 API   │
              │ 字典与轻量 AI    │
              │ 按需短文本 TTS   │
              └────────┬────────┘
                       │
                 iPhone PWA
              ┌────────┴────────┐
              │ 本地播放引擎     │
              │ 离线音频与字幕   │
              │ 书签与播放队列   │
              │ Media Session   │
              └─────────────────┘
```

避免让免费 Serverless 长期承担大体积 MP3 转发、音频仓库和高频实时合成。

即使未来升级付费 Vercel，也不会自动解决前端播放竞态和 Safari 后台执行问题。

---

### P2-3　如果最终要求接近原生播放器的稳定性

必须接受平台现实。

以下需求同时成立时，PWA 的能力边界会越来越明显：

- 锁屏连续收听几个小时。
- 多章节可靠自动切换。
- 蓝牙中断后的精细恢复。
- 长期稳定后台语音监听。
- 精确控制系统音频会话。
- 可靠的后台定时停止。

长期可以考虑原生 iOS 播放器，利用 `AVPlayer`、`AVQueuePlayer` 和 `AVAudioSession`。

原生实现仍有系统权限和后台运行限制，特别是常驻麦克风监听。同时还需要考虑 Apple 开发、签名和安装维护成本。

因此我不建议现在立刻转向原生开发。先把已有 PWA 的可靠性做到它能够达到的水平。

---

# 最终验收标准

以后不要再用「我增加了自动恢复，所以应该不会卡了」作为完成标准。

建议采用下面的真机验收表。这里列出的是建议目标，尚未进行实际测试。

| 测试场景 | 建议通过标准 |
|---|---|
| 连续快速切换圣经章节 30 次 | 最终音频、标题、正文完全一致，零旧请求抢播 |
| TTS 加载过程中要求停止 | 之后不再自行恢复播放 |
| Gatsby 连续精读 60 分钟 | 无重复页、无漏页、无无故停播 |
| iPhone 锁屏连续播放 60 分钟 | 分别验证单文件及跨页播放，记录所有中断 |
| 蓝牙耳机断开 | 保留进度，不意外大声外放 |
| Wi-Fi 切换蜂窝网络 | 可恢复或明确提示失败，不能假装继续播放 |
| 飞行模式重启 PWA | 已下载整章可完整播放、拖动及显示字幕 |
| 同一页面查词 100 次 | Object URL 数量有明确上限，资源可回收 |
| 连续发出 20 组免提指令 | 分别记录识别成功率、误触发率和执行延迟 |
| 睡前设置 30 分钟 | 不被默认的 20 分钟检查提前终止 |
| Gemini 不可用 | 基础播放、暂停、切换和离线功能正常 |
| 上游 TTS 不可用 | 已下载内容和当前完整 Blob 继续正常使用 |

至少分别测试 Windows 浏览器、iPhone Safari、iPhone 主屏幕 PWA、iPad Safari，以及蓝牙音箱和耳机。

---

# 我的最终工程判断

如果这是我自己的项目，接下来一段时间我会冻结所有新增功能。

只做五件事情：

1. **重构播放状态机，彻底解决旧请求抢播和停止后复活。**
2. **重写防卡死机制，禁止静默跳页、重复朗读和错误续播。**
3. **建立真正完整的本地离线音频与字幕系统。**
4. **把睡前模式简化成稳定播放、可靠停止、默认不开麦。**
5. **让 Windows PC 提前准备长音频，减少夜间实时合成依赖。**

你的零费用目标可以继续坚持。

但必须放弃三个不现实的承诺：

- 免费在线 TTS 永远可用。
- Safari 网页等同于常驻后台的原生语音助手。
- 通过增加几个定时器和重试逻辑就能保证永不卡死。

**一款优秀的睡前英文电台，最重要的能力只有三件事：你让它播的时候能播，你闭上眼睛之后能继续播，你让它停的时候一定停。**

目前这三个基本要求还没有完全做到。应该先把它们做好。