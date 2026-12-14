# 《夜班 · 67超市》文档目录说明（致人类开发者与 AI Agent）

本目录包含两类文档：**历代交接与开发计划（`handoffs/`）**，以及**项目资产/验证参考文档**。

---

## 一、历代交接文档（`docs/handoffs/`）— 读取规则（必读）

> **致 AI Agent（ChatGPT / Codex / DeepSeek / Claude / Antigravity）与人类协作者：**
>
> `docs/handoffs/` 中归档了本项目从早期至今的**历来开发规划、代码审计与交接文档**，全部采用 `YYYY-MM-DD_` 日期前缀命名。
>
> - **要执行开发或审核时，请直接按最新日期读取当前生效文档，无需全量执行历史旧档。**
> - **历史旧档仅作背景追溯与防回退参考**（例如 12 月 6–7 日针对旧版“24H 便利店”的方案已被后续“67 超市”架构取代，切勿按旧文档覆盖现有功能）。

### 当前最新生效文档（优先读这两份）

| 状态 | 日期 | 文件 | 说明 |
|---|---|---|---|
| **✅ 最高优先级** | `2026-12-09` | [../AGENTS.md](../AGENTS.md) | 全体协作者与 AI 的**固定交接规则与当前进度卡**（明确只做奇异搞笑动作派对、已砍老恐怖线、100 HP 统一判定）。 |
| **✅ 设计大纲** | `2026-12-09` | [GAME_DESIGN_OUTLINE.md](GAME_DESIGN_OUTLINE.md) | 《夜班 · 67超市》剧情与玩法总大纲 V0.1 草案（另附离线网页版：[夜班67超市_剧情与玩法大纲.html](夜班67超市_剧情与玩法大纲.html)）。 |
| **✅ 分支审查 + 补丁** | `2026-12-09` | [handoffs/2026-12-09_V5_REVIEW_AND_PATCH.md](handoffs/2026-12-09_V5_REVIEW_AND_PATCH.md) | 对 V5 分支的审查结论、7 条体验补丁的落点与实测、以及留给下一刀的老账（Boss 场地坐标、`jarvis_rebel` deadline）。 |

### 历史归档交接文档（按时间倒序，仅作追溯参考）

| 状态 | 日期 | 文件 | 说明 |
|---|---|---|---|
| 历史参考 | `2026-12-08` | [handoffs/2026-12-08_REFACTOR_WORKLIST_V3.md](handoffs/2026-12-08_REFACTOR_WORKLIST_V3.md) | 基于 `main @ cfe7493` 的 WP-00 ~ WP-13 重构清单（v3）；后续按 `AGENTS.md` 与新大纲推进，不再沿用老恐怖项。 |
| 归档（已修） | `2026-12-08` | [handoffs/2026-12-08_FULL_AUDIT_V2.md](handoffs/2026-12-08_FULL_AUDIT_V2.md) | Batch 1A 初版全量静态审计报告；经交叉复核后的有效缺陷已于 `cfe7493` 全部修复并补齐回归测试。 |
| 归档（已修） | `2026-12-08` | [handoffs/2026-12-08_CODE_AUDIT.md](handoffs/2026-12-08_CODE_AUDIT.md) | 针对 `21cf1fb` 的 P0/P1/P2 代码审计与修复交接报告；主要缺陷已在 `8d607a9` 修复，可作后续审核的**防回退基线**。 |
| 历史归档 | `2026-12-07` | [handoffs/2026-12-07_夜班_优化方案_GPT.md](handoffs/2026-12-07_夜班_优化方案_GPT.md) | 早期《夜班 · 24H 便利店》v2.0 改造计划。 |
| 历史参考 | `2026-12-07` | [handoffs/2026-12-07_夜班_材质贴图提示词_SD55.md](handoffs/2026-12-07_夜班_材质贴图提示词_SD55.md) | SD 5.5 / Seedream 5.5 写实 PBR 材质贴图生图提示词库（如需补充贴图素材仍可参考）。 |
| 历史归档 | `2026-12-07` | [handoffs/2026-12-07_upgrade_plan_for_gpt.md](handoffs/2026-12-07_upgrade_plan_for_gpt.md) | 早期 Bug 修复与 P0–P3 执行计划。 |
| 历史归档 | `2026-12-06` | [handoffs/2026-12-06_review_report_fe3da15.md](handoffs/2026-12-06_review_report_fe3da15.md) | 早期 `commit fe3da15` 的代码审阅与返工报告。 |
| 历史归档 | `2026-12-06` | [handoffs/2026-12-06_nightshift_redesign_and_prompts.md](handoffs/2026-12-06_nightshift_redesign_and_prompts.md) | 早期恐怖玩法诊断与 4 套重构提示词包。 |

---

## 二、项目参考与验证文档（`docs/` 根目录）

| 文件 | 用途 |
|---|---|
| [../AGENTS.md](../AGENTS.md) | 全体人类与 AI 协作者的固定交接规则与当前进度卡（新会话优先读这份） |
| [GAME_DESIGN_OUTLINE.md](GAME_DESIGN_OUTLINE.md) | 《夜班 · 67超市》剧情与玩法总大纲（V0.1 草案，待团队讨论定稿） |
| [夜班67超市_剧情与玩法大纲.html](夜班67超市_剧情与玩法大纲.html) | 离线可视化 HTML 版大纲（可直接发给开发者双击阅读或导出 PDF） |
| [VERIFY.md](VERIFY.md) | 自动化与功能验证记录、复现步骤与回归检查说明 |
| [ART_PIPELINE.md](ART_PIPELINE.md) | 模型接入、节点和降级 |
| [ART_MANIFEST.csv](ART_MANIFEST.csv) | 127 个游戏模型及其散列 |
| [ASSET_HOOKS.md](ASSET_HOOKS.md) | 外部美术/贴图/音频挂载接口说明 |
| [ASSET_REQUESTS.md](ASSET_REQUESTS.md) | 美术与素材需求清单 |
| [ROCKET_MAP.md](ROCKET_MAP.md) | 火箭浣熊中立 NPC 地图点位与行为说明 |
| [VOICE_PIPELINE.md](VOICE_PIPELINE.md) | 空间语音引擎与 `tools/voice-import.js` 导入管线说明 |
| [VOICE_REQUESTS.md](VOICE_REQUESTS.md) | 全角色配音台词需求表（12 角色、242 条台词） |
| `shots/` | 历次功能验收与角色姿态截图 |
