# Research & Review Log — My English Radio

## 2027-01-01 · 3-Agent Adversarial Code & Architecture Audit (v12.2)

### 参评 Agent 与原始评分（满分 10 分）

| 评估维度 | Claude Code (`claude 2.1.172`) | OpenAI Codex (`codex 0.180.0`) | 共识判断 |
|---|---:|---:|---|
| 总体可用性与工程成熟度 | **5.0 / 10** | **4.5 / 10** (综合 **3.8 / 10**) | 桌面端功能丰富，但距“闭眼托付入睡”的高可靠音频产品有明显差距 |
| iPhone Safari 音频与防卡死可靠性 | **3.0 / 10** | **3.0 / 10** | **最大软肋**：Object URL 泄漏、锁屏/后台恢复误判、无统一状态机 |
| Vercel Serverless + 免费 TTS 架构 | **4.0 / 10** | **4.0 / 10** | `_MEM_CACHE` 无上限、4x 并发锤 `edge-tts` 易触发限流、`/tmp` 跨实例不可靠 |
| 免提唤醒 / AI 对话 / 入睡检测真实度 | **2.0 / 10** | **2.5 / 10** | iPhone 锁屏停摆、`volume` 只读、20 分钟检测会打断 30 分钟定时、跟随窗口首句后清零 |
| 代码可维护性与安全性 | **4.0 / 10** | **3.5 / 10** | 3900 行单文件前端、`CORS *` + 服务端 Key 兜底暴露公开白嫖风险 |

### Antigravity (Gemini) 交叉核实与补充判断
1. **高度认同的 P0 共识项（两位评审独立指出，实锤无误）**：
   - `URL.createObjectURL` 全程未 `revokeObjectURL` → 长时间听书内存泄漏。
   - `playRequestId` 发放过晚 + `stopAudioImmediately()` 未失效旧请求 → 停止后复活 & 切章串音。
   - `recoverStalledAudio()` `finally` 提前释放锁 + 后台亮屏误判 8 秒停顿 + `NotAllowedError` 乱跳页 + 错用简介兜底。
   - `startBedtimeRadio(30)` 捆绑 20 分钟无操作检测，实际在第 20 分钟把 30 分钟睡前连播掐断！
   - `handleHandsFreeTranscript` 第一条指令后立刻 `wakeWordArmedUntil = 0`，直接导致用户连续说第二句被忽略！
   - `CORS *` + 服务端 Key 无认证/限流 + `_MEM_CACHE` 无容量清理 + `sw.js` 缺 Range 206。
2. **一处实测事实核实（修正 Claude 的猜测）**：
   - Claude 怀疑 `edge-tts` `SentenceBoundary` 可能没产出时间戳（静态代码审计未实测）。我们此前在 Vercel 线上实测 `/api/tts/timed` 确认：**`edge-tts 7.4.3` 确实正常返回了真实的 `SentenceBoundary` 句级时间戳**（例如 880 字首页返回了 7 条精确时间戳）。不过 `_single_tts_worker` 里 `boundary="SentenceBoundary" if with_boundaries else "SentenceBoundary"` 确属笔误，且 Codex 指出的「把 AI 估算对齐和原生句级同步混用同一标签」完全正确，必须立刻诚实区分。
3. **保存的完整原始报告**：
   - `reviews/2027-01-01_0318_claude.md`
   - `reviews/2027-01-01_0318_codex.md`
   - `reviews/2027-01-01_0318_council_summary.md`
   - 修订执行计划已写入 `PLAN.md`。
