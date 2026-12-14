# V6.0 七夜异变 · 验证报告

2026-12-14。基线 `77437a1`，分支 `feat/v6-seven-nights`。Windows x64、Node 24.19.0、Chrome 158.0.8127.109、ANGLE D3D11 和 RTX 4060。桌面版使用 Go 1.27.5 与本机 WebView2。

## 通关实测

先在未改动的 V5 归档中完成五幕流程，用时 88.805 秒，剩余心态 17。[基线审查](handoffs/2026-12-14_V5_BASELINE.md) 记录了连续命中跨阶段、餐厅坐标和寻路问题。

各夜交班时间以游戏秒计，最后一夜计到骑车撤离。通关客户端通过 CDP 读取路网、当前工单、角色姿态和屏幕提示，用移动键、鼠标、E、终端按键及点击完成玩法。没有瞬移、跳幕、改血量、关伤害、改时钟或直接给钥匙。脚本知道路线，也不需要读完每句台词。它不能代表真人首次游玩时长。

| 流程 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 合计 | 结局 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 单人保留凭据，读档两次 | 199 | 176 | 207 | 194 | 162 | 198 | 136 | 21:12 | 早班来接人了 |
| 单人收款，打卡纸和劳保支线 | 196 | 207 | 229 | 204 | 163 | 225 | 147 | 22:51 | 代班店长 |
| 双人分工，独立配置 | 223 | 175 | 213 | 167 | 169 | 200 | 197 | 22:24 | 早班来接人了 |

- 保留凭据的种子为 `962159028`。抱起苹果箱和装好备用模块后各回大厅读档一次，核对工单、货物、钱包及跨夜记录。故意找错零钱，重试成功。第六夜同车两箱，最终带出六份凭据。
- 收款路线种子为 `1599415324`。三处打卡纸、软底鞋、手套、借用警卫卡、底账交还老板、徒手转运。保温截止 124.50 秒，79.02 秒接入冷源。第五夜取得备用工号，离店时剩 66 点心态。此前一次测试并发运行四个浏览器，模拟键盘在离目标 18 厘米处反复走过头。短距离改用蹲行，保留原到达阈值与交互断言，从第一夜重跑通过。
- 双人从取票和推车分工、交货，到客机查录像、调取底账、撬笼、掀翻大碗，房主反击后带队撤离。最终两端 `run` 完全一致，包括七条工时记录和结局。店长 487 点，10 轮攻势，12 次鼠标点击。房主进度没有写入客机的本地档。
- 快速班正常操作 109.66 秒，五次反击窗口，8 次点击。无尽实跑两轮 75 秒普通波及第三波店长，买医务包和陷阱，撤离并核对最高波次，未写入七夜存档。
- 实测大多每晚 2–4 分钟，低于初设的 4–7 分钟。保留探索、临时工单和自由交班。五个结局分支均有离线断言，其中两个结局完成了全流程。四人覆盖开局、晚加入与交货。跨机器、外网延迟、真人首玩和长期高波次尚未验收。

## 专项检查

| 入口 | 实测 |
|---|---|
| `check_map.mjs` | 49 工位、165 路点、217 条边、21 区、127 碰撞体，连通性及站位通过 |
| `verify_v2.mjs` | 离线及 DEFAULT、DIRECTOR、WORK、ENDGAME、IDLE 五个独立浏览器场景均退出 0。覆盖开场保护、黑市、工作、丢失视野、躲藏、暂停、25 次实际点击的三阶段战、骑车、检查点、双向救援和待机 120 秒 |
| `check_nights.mjs` | 512 个种子 × 七班。检查工位、携带、工单与交班，以及事件前置、因果、预算、冷却、关系、时钟与可重复性 |
| `check_delivery.mjs` | 货权、防隔墙、防重复、两人离岗、恢复、保温边界、超温报警与冰袋 |
| `check_boss.mjs` | 近距离后退、红线锁定、同一击合并、反击上限、阶段锁、护罩持续 50 秒、遮挡、单次备用卡、四人缩放和五种结局 |
| `verify_saves.mjs` | 正常工作后构造 16 类恢复或校验样本，覆盖截断、校验不符、旧工单重排和双档损坏。另测拒绝覆盖、配额异常、继续与重复结算 |
| `verify_ui.mjs` | 1440×900、1024×660、800×600。大厅、带班、大小地图、帮助、手机和店灯开关通过。初始 47 个工位可达，围笼和电驴两点解锁前不可达，终局解锁后再验 |
| `verify_art.mjs` | 127 个文件校验、加载和挂载通过，样本 1052 ms，108 批，643258 个合批模板及静物三角形。模拟一个 404 和一个损坏 GLB 后挂载 125 个，其余回退。全部禁用时程序几何能继续开班。以上为资源统计 |
| `verify_audio.mjs` | 七段立体声配乐解码、循环接缝、左右定位、遮挡、预警、静音、配乐压低与恢复通过。正式语音清单 `items` 为空，未进行角色配音听审 |
| `verify_crew.mjs` | Node 房间双人整周、四人短流程。另测超距、过期工单、跳过长按、重复奖励。用同机独立浏览器，未连接四台实体电脑 |
| `tools/exe/server_test.go` | 逐个请求 Go 内嵌的 127 个 GLB，核对 HTTP 状态、MIME、文件头和长度。双人及四人连接 Go 房间交货、签收、结算通过 |

## Windows 单文件

`tools/build_exe.ps1` 编译通过。复制 EXE 到空目录，用独立数据目录运行 `--smoke-test`。HTTP 成功，WebView2 画布 1582×853，`graphBad=[]`，脚本异常为空。难度、藏身、旧猎杀接口启动与结束、检查点、模型、主题音乐、七夜启动、还原和死亡十项均为真。去重后 127 个内嵌 GLB 路径，无磁盘外置素材、无 404，退出 0。

本地文件 30,825,472 字节，SHA-256 为 `38713B4A5A475D3173B8BAFC525585C82BBF8B6A364F121311B7139B63F58E05`。该值仅对应本地交付。Go 工具链与打包时间可能使 CI 文件散列不同。`go test ./...` 与 `go vet -unsafeptr=false ./...` 通过。完整 vet 仍有既有 Win32 指针提示。

## 截图

| 店内 | 调查 | 合作 |
|---|---|---|
| [V5 开局](shots/v6/v5.jpg) · [第一夜](shots/v6/01-store.jpg) | [第二夜录像](shots/v6/02-replay.jpg) · [第三夜盘点](shots/v6/03-missing.jpg) | [客机分工](shots/v6/crew.jpg) |
| [路线](shots/v6/map.jpg) · [联动开关](shots/v6/04-panel.jpg) | [第五夜工号锁](shots/v6/05-roster.jpg) · [第六夜转运](shots/v6/06-delivery.jpg) | [店长广播](shots/v6/07-broadcast.jpg) |

截图来自不同轮次。客机分工图特意使用 `?art=proxy` 核对美术降级下的操作。

## 复现

在仓库根目录运行。建议 Node 22+ 与 Chrome 或 Edge，可用 `NS_VERIFY_BROWSER` 指定浏览器。另开一个终端运行 `node tools/serve.js 8168`。下列各段使用独立 PowerShell 会话，联机测试独占房间。

```powershell
node tools/check_map.mjs
node tools/verify_v2.mjs
node tools/verify_art.mjs --files
node tools/render_outline.mjs --check

$env:NS_VERIFY_ORIGIN='http://127.0.0.1:8168/'
$env:NS_SHOTS='screenshots/v6'
node tools/verify_v2.mjs
foreach ($case in 'DIRECTOR','WORK','ENDGAME','IDLE') {
  Set-Item -LiteralPath "Env:NS_VERIFY_$case" -Value '1'
  try {
    node tools/verify_v2.mjs
    if ($LASTEXITCODE) { throw "scenario failed $case" }
  } finally { [Environment]::SetEnvironmentVariable("NS_VERIFY_$case",$null,'Process') }
}
node tools/verify_art.mjs
node tools/verify_saves.mjs
node tools/verify_audio.mjs
node tools/verify_ui.mjs
node tools/verify_quick.mjs
node tools/verify_endless.mjs
node tools/verify_nights.mjs
```

```powershell
$env:NS_VERIFY_ORIGIN='http://127.0.0.1:8168/'
$env:NS_ROUTE='cash'
$env:NS_SIDETRIP='1'
$env:NS_NO_RELOAD='1'
node tools/verify_nights.mjs
```

```powershell
$env:NS_VERIFY_ORIGIN='http://127.0.0.1:8168/'
$env:NS_CREW_WEEK='1'
node tools/verify_crew.mjs
$env:NS_CREW_WEEK='0'
$env:NS_CREW='4'
node tools/verify_crew.mjs
```

在 Windows 运行 `tools/build_exe.ps1`。切到 `tools/exe` 执行 `go test -count=1 ./...`。要验证内置联机服务，设置 `NS_EXE_CREW=1`，使用 `NS_CREW=2` 或 `4`，执行 `go test -count=1 -timeout 40m -v -run TestEmbedded .`。将生成的 EXE 独立复制到空目录，指定 `NS_SMOKE_LOG` 和 `NS_DATA_DIR` 为新的日志路径和空白配置路径，运行 `夜班.exe --smoke-test`。检查退出码和 `SMOKE_REPORT`。

专项负例、旧功能隔离和异常恢复才使用状态注入。上方通关记录来自独立正常输入客户端。旧版记录保留在下方。

---

# 验证记录（《夜班 · 67超市》大改版）

本文件只记录**实际执行过**的验证命令、覆盖场景与实测输出。

## 2026-12-09 晚 V5.0 体验补丁（7 条）

运行环境：Windows 11、Node.js v22.23.4、`node tools/serve.js 8123`（8000 被系统占用）、Microsoft Edge 无头模式
（`--headless=new --enable-unsafe-swiftshader`，渲染后端 `ANGLE (NVIDIA GeForce RTX 4080 SUPER ... D3D11)`）。

改动本身（细节见 `docs/handoffs/2026-12-09_V5_REVIEW_AND_PATCH.md`）：带班提示条可单条跳过、字幕挂角色名牌并按距离显示、
交互判定放宽 + 交互点浮标 + 收银台交互优先级、手电阴影预热、受伤反馈链、小丑派活站位改到收银区。

| 命令 | 实测结果 |
| --- | --- |
| `node tools/check_map.mjs` | 退出码 `0`；路点 165 / 边 217 / 区域 21 / 碰撞体 126，连通性与站位全过 |
| `node tools/verify_v2.mjs` | 退出码 `0`（静态部分 4 项 OK） |
| `NS_VERIFY_ORIGIN=http://127.0.0.1:8123 node tools/verify_v2.mjs` | 退出码 `0`；15 盏点光源、21 个区域、带班步骤顺序与第一份工作不计时、出生点 101 次 draw call |
| `NS_VERIFY_ORIGIN=... NS_VERIFY_WORK=1` | 退出码 `0`；键盘搬箱、两单汇报、武器反馈、猎杀 9 盏应急灯、黑市 8 件、真实 WebSocket 主客机 |
| `NS_VERIFY_ORIGIN=... NS_VERIFY_ENDGAME=1` | 退出码 `0`；办公桌汇报进第二幕、丢失视线转搜索、躲货架不掉血、撬笼取枪、三阶段 Boss、踹门骑电驴、检查点与双人救援 |
| `NS_VERIFY_ORIGIN=... NS_VERIFY_DIRECTOR=1` | 连跑 4 次，**3 次通过**（七段分别 104s / 106.4s / 104s 演完）；1 次 `jarvis_rebel` 被 deadline 跳过，见下方「未改的问题」 |

### 补丁行为实测（一次性 CDP 脚本，跑完即删）

| 项 | 实测 |
| --- | --- |
| 带班跳过 | 提示条出现「P 跳过」「✕ 全部」两个出口；`press('KeyP')` 后 `state().done.rocket === 1`、`stepId() === null`、提示条 `display:none`；点「✕ 全部」后 `state().all === true` |
| 名牌字幕 | `#sub` 内出现 `.sp`「火箭浣熊」`rgb(255,179,71)` + 台词；60m 外的同一条台词不再出字幕（`opacity 0`） |
| 受伤 | `damagePlayer(35)` 后 `#hurt` 计算样式透明度 0.96 → 1.2s 后归 0，`#hurt-dir` 0.95 且 `rotate(-135.7deg)`，血条 65/100 并带 `hurt` 脉冲 |
| 交互浮标 | 收银台附近 18 个交互点已建浮标，单帧可见 13 个；站在柜台前 2.7m 时提示回到「收银机」（此前被收银台上的监控小屏抢走） |
| 手电 | 预热后 `castShadow` 恒为 `true`，按 T 只让 `shadow.autoUpdate` 变 `true`、亮度 2.6；开关不再触发 shader 重编 |
| 小丑站位 | `M.spots.dispatchStand [-14.6,11.6]` 落在 `cashier` 区域内，`bossStand` 保持促销广场不动 |

### 本轮未改的问题（留给下一刀）

- **`jarvis_rebel` 的 deadline 只有 104s，压线**：四次实测最后一次登场时间 104s / 104s / 106.4s，一次 `iron_tease` 收尾偏晚就整段被跳过（验证脚本会失败）。建议把 `D.cast` 里 `jarvis_rebel.deadline` 放宽到 110 左右，或去掉它对 `iron_tease` 的 `after` 依赖。
- **第四幕 Boss 场地坐标没跟着 V5 地图走**：`M.spots.bossStand [2.4,1.5]` / `M.bossArena {x:0,z:1.5}` / `M.spots.food [0,1.5]` 仍在旧「67餐厅」位置（现在是促销广场，餐厅搬去了 x 9.5–20.8 / z 9.3–15.8）。「67餐厅领域展开」这句文案与实际场地对不上。

## 2026-12-09 玩家体验第五刀（分支 `feat/v5-market-map-experience`）

运行环境：Windows 11、Node.js v24.19.0、`node tools/serve.js 8000`、Google Chrome 无头模式（`--headless=new --enable-unsafe-swiftshader`），渲染后端实测为 `ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`。

本轮把地图重做成一座约 1,344 m²（42 × 32 m）的单体超市：语义数据全部收进 `js/market-data.js`，`js/market-world.js` 删除，区域 / 路点 / 边 / 货架站位 / 任务点位都由这份数据派生。

### 地图独立校验

| 命令 | 实测结果 |
| --- | --- |
| `node tools/check_map.mjs` | 退出码 `0`。`路点 165 个，边 217 条，区域 21 个，碰撞体 126 个`，连通性与站位检查全部通过（路点半径 0.3、边半径 0.3 且门全开、全部路点从 0 号可达、躲藏点出口可站、货架站位可站、出生点可站、分区无缝隙）。 |

### 五个场景全部退出码 0

| 场景 | 命令 | 实测结果 |
| --- | --- | --- |
| 默认 | `node tools/verify_v2.mjs` | 退出码 `0`。JS 语法、三档时钟与序列、定时器、事件、导航与剧情切换；15 盏硬件点光源、停电时 6 盏应急灯、12+2 分配、定时淡入与按相机缓存；失败工作统计 `0/1`、`2/2`、结算排除、污渍清理、宽限期、单次到账与安全渲染；压迫层在开场演出 / 猎杀 / Boss / 拿到 M870 之后静音，只在视线外带遮挡发声；开场节目单顺序、两分钟时限、带班步骤顺序与第一份工作不计时；出生点 15 盏点光源、21 个不重复区域、导航图连通。 |
| 待机 | `NS_VERIFY_IDLE=1` | 退出码 `0`。实测 120.05 个对局秒后仍处第一幕，Boss 未启用。 |
| 开场导演 | `NS_VERIFY_DIRECTOR=1` | 退出码 `0`。七段在 112.4 秒内全部登场并演完，同时最多 2 段对话，没有角色站着发呆超过 3 秒，没有节目单段落被超时跳过。 |
| 干活 + 联机 | `NS_VERIFY_WORK=1` | 退出码 `0`。键盘搬箱到账、两单做完（失败统计 `2/2`）后走正常流程到办公室汇报；武器反馈（按键提示解锁、弹药面板刷新不自杀、镜头后坐回正、换弹与空仓击发）；猎杀期间 9 盏应急灯全亮；黑市 8 件商品、标签按纯文本渲染、买工作鞋实扣 3 包；真实 WebSocket 房主 / 客机汇报与对质，权威端拒绝越界、不在办公室、单数不够、无枪的请求，盘点猎杀被清除。 |
| 终局 | `NS_VERIFY_ENDGAME=1` | 退出码 `0`（连跑两遍均通过）。释放指针锁定与 Esc 都会暂停统一时钟、继续按钮恢复；走到办公桌汇报进入第二幕；猎手丢失视线后转入搜索；F 躲进货架夹层不掉血；长按 E 撬笼、按 E 取 M870 后 28 盏吊顶灯全亮；三阶段 Boss 打完并交钥匙；踹门、骑电驴、颁奖台；颁奖菜单回到干净大厅；死亡、失败演出、从检查点恢复（位置 / 钱包 / 幕数一致）；双人互相倒地并在 2.6 m / 20 s 窗口内用真实救援消息拉起。 |

### 本轮查出并修掉的问题

1. **开场导演的并发对话断言数错了对象**。`js/npc-core.js` 的 `startConvo` 会给一段对话的**双方**都打上 `conv`，所以 2 段对话就是 4 个人；验证脚本按「带 `conv` 的人数」统计，撞上了 `MAX_CONVS = 2` 的上限直接判失败，而游戏自己的闸门（`js/director.js` 的 `activeConvs`）按对话 ID 去重计数。改成按对话 ID 去重后与闸门口径一致。
2. **终局 Boss 验证会随机只看到第一阶段**。脚本把玩家「贴到小丑正面 2.4 米」写成了 `Math.max(0, 2.4 - d)`——只会把玩家往里拉、不会往外推。小丑走回促销广场后玩家就停在收银台 8 米外开随缘枪，弹丸多数打空，Boss 血量卡在 348 不动。改为每次都真的站到 2.4 米，并挑一个站得下、且到小丑之间没有货架挡枪的方位。修完实测三枪打完三个阶段。
3. **无头浏览器会丢指针锁定并自动暂停**，长等待里游戏时间几乎不走（实测 60 秒挂钟只推进了 10.1 对局秒），猎杀脱手、Boss 阶段等等待都会假超时。等待回调里补上 `running()` 之后恢复正常。
4. **桌面自检还在用 V5 之前的 `hideIn` 签名**。地图重做把 `hideIn` 从 `hideIn(kind, idx)` 改成了 `hideIn(躲藏点对象)`，但 `tools/exe/main.go` 的桌面自检仍然传 `'locker'` / `'stall'` 这样的字符串，`h.spot` 是 undefined，`spot.x` 直接抛异常，六项自检只跑完 `diffOk` 就中断（退出码 `6`）。改成遍历 `NS.debug.HIDE_SPOTS` 的全部 13 个躲藏点，顺带补上原来只测 5 个的盲区。

### Windows EXE 打包与桌面烟测（已验证）

| 检查 | 实测结果 |
| --- | --- |
| `powershell -ExecutionPolicy Bypass -File tools/build_exe.ps1`（本机，Go 1.27.5 临时解压在 `%LOCALAPPDATA%\Temp\ns-go`，未写入系统 PATH） | 退出码 `0`。`tools/exe/assets.zip` 打包 77 个文件（比上一版少 1 个，即已删除的 `market-world.js`）、9.72 MB；`夜班.exe` 17.34 MB。 |
| 本机 `夜班.exe --smoke-test`（`NS_SMOKE_LOG` 记日志） | 退出码 `0`。日志依次出现 `HTTP_OK`、`WV2_READY`、`NAV_DONE ok=true errStatus=0`；`SMOKE_REPORT` 中 `caught: []`、`errText: ""`、`graphBad: []`，`tests` 六项（`diffOk` / `hideOk` / `huntStarted` / `huntEnded` / `cpOk` / `dieOk`）全为 true，画布 1582×853。 |

### v5.0 Release 成品复核

推 `v5.0` 标签后，`.github/workflows/release.yml` 在 `windows-latest` 上重新编译并发布，`build-and-release` 全步骤 success。

| 检查 | 实测结果 |
| --- | --- |
| 下载发布成品 | `NightShift-67Market-win64.exe` 16379904 字节（15.62 MB），SHA-256 `43d797c747ba21be9c3753ddeff1832b7f811157d600c3bd6892c432df1a6e70`。 |
| 成品 `--smoke-test` | 退出码 `0`。`SMOKE_REPORT` 与本机构建一致：`caught: []`、`errText: ""`、`graphBad: []`、六项 `tests` 全 true、画布 1582×853。 |

体积比本机构建的 17.34 MB 小约 1.7 MB，差在 Go 工具链（CI 按 `go.mod` 用 Go 1.22，本机临时用的是 1.27.5），内嵌资源包内容相同。

打包产物（`夜班.exe`、`tools/exe/assets.zip`、`tools/exe/*.syso`、`tools/exe/nightshift.ico`）都在 `.gitignore` 里，没有提交。

### 本轮查出但没有改的问题

- **Boss 贴脸三枪就倒**。M870 一次 8 颗弹丸、每颗 24 伤害，2.4 米内全部命中即 192 伤害，而 Boss 只有 420 血；P2 的减伤盾按 0.45 折算也只多撑一枪。「三阶段」在贴脸时基本走个过场。这是数值问题，不属于本轮验收范围，留给下一刀定夺。
- `js/game.js` 里旧恐怖线的死表（`OUT`、`WANDER_SPOTS`、`FIFTH_SPOTS` 以及走不到的 `spawnWander` / `updateFifth` / `onStage` / `updateDread`）仍留着老地图坐标，目前没有任何调用方。

### 第五刀尚未实现的部分

V5 大纲的第二到第五部分本轮没有开工：新手引导的目标 HUD / 小地图目标与可走路线 / 区域横幅 / 大地图 / 逐级提示 / 帮助页回看；NPC 统一身份与态度状态机（替换 `game.js` 里写死的 `MM_HOSTILE` 名单）；带攻击者身份、伤害类型、方向与护甲的完整受击反馈链；每个主要玩家动作的反馈闭环与提示优先级统一。

### 性能

第一人称出生点 `renderer.info.render.calls` 本轮各场景为 `91`–`104`，在 `< 250` 的预算内。

## 2026-12-09 玩家体验第四刀（分支 `feat/player-experience-m4`）

运行环境：Windows 11、Node.js v24.19.0、`node tools/serve.js 8000`、Google Chrome 无头模式（`--headless=new --enable-unsafe-swiftshader`），渲染后端实测为 `ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`。

### 五个场景全部退出码 0

| 场景 | 命令 | 实测结果 |
| --- | --- | --- |
| 默认 | `node tools/verify_v2.mjs` | 退出码 `0`。JS 语法、三档时钟与序列、定时器、事件、导航与剧情切换；12 盏硬件点光源、停电时 6 盏应急灯、9+2 分配、定时淡入与按相机缓存；失败工作统计 `0/1`、`2/2`、结算排除、污渍清理、宽限期、单次到账与安全渲染；压迫层在开场演出 / 猎杀 / Boss / 拿到 M870 之后静音，只在视线外带遮挡发声（60 秒内在真实地图上找到 4 处）；第二幕熄两盏吊顶灯、拿到 M870 立刻全亮；开场节目单顺序、两分钟时限、带班步骤顺序与第一份工作不计时。 |
| 待机 | `NS_VERIFY_IDLE=1` | 退出码 `0`。实测 120.06 个对局秒后仍处第一幕，Boss 未启用。 |
| 开场导演 | `NS_VERIFY_DIRECTOR=1` | 退出码 `0`（连跑两遍均通过）。七段在 104 秒内全部登场并演完，同时最多 2 段对话，没有角色站着发呆超过 3 秒。 |
| 干活 + 联机 | `NS_VERIFY_WORK=1` | 退出码 `0`。键盘搬箱到账、两单做完（失败统计 `2/2`）后走正常流程到办公室汇报；武器反馈（按键提示解锁、弹药面板刷新不自杀、镜头后坐回正、换弹与空仓击发）；猎杀期间 6 盏应急灯全亮；黑市 8 件商品、标签按纯文本渲染、买工作鞋实扣 3 包；真实 WebSocket 房主/客机汇报与对质，权威端拒绝越界、不在办公室、单数不够、无枪的请求，盘点猎杀被清除。 |
| 终局 | `NS_VERIFY_ENDGAME=1` | 退出码 `0`。释放指针锁定与 Esc 都会暂停统一时钟、继续按钮恢复；走到办公桌汇报进入第二幕；脱手后实测 2.5 秒内 HP 82 → 64；猎手丢失视线后转入搜索；F 躲进货架夹层不掉血；长按 E 撬笼、按 E 取 M870 后四盏吊顶灯全亮；三阶段 Boss 用 5 发真实鼠标射击打完（0 次治疗），小丑投降交钥匙；踹门、骑电驴、颁奖台；颁奖菜单回到干净大厅；死亡、失败演出、从检查点恢复（位置 / 钱包 / 幕数一致）；双人互相倒地并在 2.6 m / 20 s 窗口内用真实救援消息拉起。 |

### 本轮新增的自动化检查

| 检查 | 实测结果 |
| --- | --- |
| NPC 受击抽动 | 模型层抽动幅度 `1.15 rad`，0.34 秒内自己收回到 `0.001 rad`；命中计数累加、左右交替，客机同步入口 `NS.npc.flinch` 生效。 |
| 开场不许跳过 | 七段全部要求「开演并演完」（起止间隔 ≥ 1.5 秒），任何一段被超时跳过即判失败。 |
| 倒地救援 | 两个方向都走真实按 `E`：房主倒地由客机拉起、客机倒地由房主拉起，拉起后双方均为 35 HP。 |

### 本轮查出并修掉的问题

开场导演的节目单会被 NPC 之间的闲聊整段饿死：`activeConvs` 按「正在对话的人数」计数，一段对话有两个人就直接顶满 `MAX_CONVS`；同时 `voiceBusy()` 还会被 NPC 对白的 `conv` 声道挡住，而导演自己的台词走的是 `main` 声道。结果是只要 88–104 秒之间有人在聊天，「贾基巴叛逆」这一段就超时被跳过。改为按对话计数、只看 `main` 声道后，连续三遍实测七段全部演完。

### 性能

第一人称出生点 `renderer.info.render.calls` 本轮五次运行为 `209 / 221 / 210 / 226 / 216`。上一轮记录为 `171`–`173`，本轮新增的压迫层、导演带进场的角色与受击抽动带来了约 35–55 次绘制调用的增量，仍在 `< 250` 的预算内。

### 截图

`node tools/shots.mjs` 从正常游戏入口进入，按剧情推进逐段截图，输出到 `docs/shots/`：

- `r2_1_lobby.jpg` 大厅
- `r2_2_opening_director.jpg` 开场导演与带班提示
- `r2_3_act2_dim_lights.jpg` 第二幕熄灯与轮椅讲师
- `r2_4_armed.jpg` 拿到 M870 后的第一人称持枪与弹药面板
- `r2_5_boss.jpg` Boss 战（血条、钢铁侠在场、货架）
- `r2_6_awards.jpg` 颁奖台

### Windows EXE 打包与桌面烟测（已验证）

| 检查 | 实测结果 |
| --- | --- |
| Go 工具链 | 本机原本没有 Go，临时解压 go1.27.5 windows/amd64 到 `%LOCALAPPDATA%\Temp\ns-go`（未写入系统 PATH）。压缩包 SHA-256 `d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847` 与 go.dev 官方清单一致。 |
| `powershell -ExecutionPolicy Bypass -File tools/build_exe.ps1` | 退出码 `0`。`tools/exe/assets.zip` 打包 78 个文件、9.73 MB；`夜班.exe` 17.34 MB。 |
| `夜班.exe --smoke-test`（`NS_SMOKE_LOG` 记日志） | 退出码 `0`。日志依次出现 `HTTP_OK`、`WV2_READY`、`NAV_DONE ok=true errStatus=0`；`SMOKE_REPORT` 中 `caught: []`、`errText: ""`、`graphBad: []`，`tests` 六项（`diffOk` / `hideOk` / `huntStarted` / `huntEnded` / `cpOk` / `dieOk`）全为 true，画布 1582×853。 |

打包产物（`夜班.exe`、`tools/exe/assets.zip`、`tools/exe/*.syso`、`tools/exe/nightshift.ico`）都在 `.gitignore` 里，没有提交。本轮没改 Go 代码，所以没再跑 `go test ./...` 与 `go vet`。

### v4.0 Release 成品复核

推送 `v4.0` 标签后，`.github/workflows/release.yml` 在 `windows-latest` 上重新编译并发布（[运行记录](https://github.com/zzltdazhouzi/github-test/actions/runs/48257284146)，`build-and-release` 全步骤 success）。

| 检查 | 实测结果 |
| --- | --- |
| 下载发布成品 | `NightShift-67Market-win64.exe` 16382976 字节（15.62 MB），SHA-256 `598130abb7c8381856c6d253a38a1ccb3bcc0a9f2c6db7f7b7c7dc5a4f76053d`。 |
| 成品 `--smoke-test` | 退出码 `0`。`SMOKE_REPORT` 与本机构建完全一致：`caught: []`、`errText: ""`、`graphBad: []`、六项 `tests` 全 true、画布 1582×853。 |

体积比本机构建的 17.34 MB 小约 1.7 MB，差在 Go 工具链（CI 按 `go.mod` 用 Go 1.22，本机临时用的是 1.27.5），内嵌资源包内容相同（同样 78 个文件、三条 `assets/voice/**` 404 均为未录制配音的预期降级）。

### 本轮未完成

- `tools/exe/server.go` 本轮没有新增 WebSocket 消息（只在既有 `state` 消息的 `npcs[]` 里加了一个 `hitN` 字段，服务端按原样转发），桌面版联机仍建议在 CI 或有 Go 的机器上复核一次。
- 第三刀剩余项：堆头与价签促销海报、字幕 / 任务 / 提示的视觉层级、音效混音与语音冲突。
- 第四刀（`js/modes.js` 里 `zoneKey` / `pickSpawn` 的硬编码坐标改读地图数据）尚未开工。
- 敌人丢失目标后的搜索打磨、视线盲区布置仍在待办里。

## 2026-12-08 收口修复验收（FIX-01 至 FIX-09）

本轮使用 `main @ 8d607a9` 加工作区原有改动，在 Windows 上运行 Node.js v24.21.0、Microsoft Edge 无头模式和 Go 1.27.0。

| 检查 | 实测结果 |
| --- | --- |
| `node tools/verify_v2.mjs` | 退出码 `0`。派发与超时分别为 `0/1`，完成两单为 `2/2`，工资结算不占工作数。污渍超时后清除，新旧快照恢复均无残留。收发序号互不影响，未建图、缺边和省略边判定函数的路径查询均通过。 |
| 灯光单测 | 硬件点光源为 12。9 盏常规灯关闭时，6 盏应急灯均亮。12 盏常规灯与 4 盏应急灯同时竞争时，实际分到 9 个常规槽、2 个应急槽。16 ms 后淡入约 13.3%，120 ms 后完全点亮。两台相机在 150 ms 内分别复用选灯结果。 |
| 浏览器工作场景（`NS_VERIFY_WORK=1`） | 退出码 `0`。键盘搬箱理货、长按 `E` 清洁分别到账 2 包、1 包辣条。失败统计为 `2/2`，`modes.snapshot().canReport === true`，在办公室按 `E` 进入第二幕。通过调试入口取得 M870 后，把玩家放到原收银区外的 `(-1.0, 3.0)`。启动王警卫猎杀后实测 6 盏应急灯均亮，按 `E` 进入第四幕，Boss 启动且旧猎杀结束。 |
| 浏览器双端联机与黑市（`NS_VERIFY_WORK=1`） | 两个 Edge 页面经本地真实 WebSocket 入房。房主拒绝只做一单、离办公桌太远或人在办公室外的汇报请求，也拒绝无枪、超距的对质请求。客机在合法站位按 `E` 分别推进到第二、第四幕，两端同步进入 Boss 战，房主的盘点猎杀和停电标志均清除。黑市显示 8 件商品和余额，测试名称中的标签显示为纯文本，点击工作鞋实扣 3 包辣条。两端无浏览器运行时异常。 |
| 浏览器待机（`NS_VERIFY_IDLE=1`） | 退出码 `0`。实测 120.05 个对局秒后仍处于第一幕，Boss 未启用。 |
| 浏览器出生点、导航和灯光 | 第一人称出生点 `renderer.info.render.calls` 在工作局连续 5 次为 `173`，待机局连续 5 次为 `171`。`NS.nav.zoneCount()` 为 `17`，全部区域的矩形边界和中心点查询通过，路点图无坏边或不可达路点。两局均统计到 12 盏硬件点光源。 |
| `go test ./...`（`tools/exe`） | 退出码 `0`，两个包均通过编译，Go 报告没有测试文件。 |
| `go vet -unsafeptr=false ./...`（`tools/exe`） | 退出码 `0`，无诊断。默认 `go vet ./...` 退出码 `1`，仍为原有的 9 条 `unsafe.Pointer`，位置为 `main.go:651` 与 `webview2_windows.go:73、140、141、142、153、158、163、539`。 |
| `powershell -ExecutionPolicy Bypass -File tools/build_exe.ps1` | 退出码 `0`。`夜班.exe` 与 `tools/exe/assets.zip` 构建时间均为 2026-12-08 23:21:21（UTC+8）。资源包包含 `js/core/` 和 `js/world/` 的全部 5 个模块，逐个校验 SHA-256 与源码相同。 |
| `Start-Process -FilePath (Resolve-Path -LiteralPath '夜班.exe').Path -ArgumentList '--smoke-test' -PassThru -Wait` | 退出码 `0`。记录为 `HTTP_OK` 与 `WV2_READY`，无错误报告或弹窗。桌面场景通过难度、躲藏、猎杀开始与结束、新旧检查点恢复和失败演出检查。 |

浏览器验证用 `node tools/serve.js 8123` 启动开发服务。两种场景分别运行，在同一个 PowerShell 中复测时按下列顺序切换环境变量。

```powershell
$env:NS_VERIFY_ORIGIN = 'http://127.0.0.1:8123/'; $env:NS_VERIFY_WORK = '1'; node tools/verify_v2.mjs
Remove-Item Env:NS_VERIFY_WORK
$env:NS_VERIFY_IDLE = '1'; node tools/verify_v2.mjs
Remove-Item Env:NS_VERIFY_IDLE,Env:NS_VERIFY_ORIGIN
```

验收后关闭了本轮 HTTP 服务和无头浏览器，清理了浏览器临时配置目录和烟测日志。清理后再次校验打包资源并运行桌面烟测，退出码仍为 `0`。

### 此前底座重构核验（历史记录）

| 检查 | 实测结果 |
| --- | --- |
| JavaScript 语法与模块回归 | `node tools/verify_v2.mjs` 通过。覆盖三档时钟、暂停、定时器取消、快照顺序、事件订阅、空间碰撞、A* 绕障、工作提醒、宽限期与跨检查点的奖励去重。 |
| 浏览器正常操作 | Chromium 从大厅开始剧情，按键搬箱、理货和清洁。两单分别到账 2 包和 1 包辣条，向老板按 `E` 汇报后进入第二幕。另一局原地等待 120 个对局秒，仍在第一幕。 |
| 现有地图图形与导航 | `graphBad()` 返回空数组，路点从起点全部可达，场景有 12 盏硬件点光源。第一人称出生位置一次采样为 182 次绘制调用，距 `< 180` 目标仍有差距。 |
| 开发服务和 Windows EXE | 五个子目录模块的 HTTP 请求均成功。`go test ./...`、资源打包、Windows 编译和 WebView2 启动烟测通过。桌面烟测包含新旧格式检查点的时钟恢复、躲藏和失败演出。 |
| Go 静态分析 | `go vet ./...` 仍报告原有的 9 条 Windows/WebView2 `unsafe.Pointer` 诊断。关闭这一项分析器后，其余检查通过。 |

在 PowerShell 中运行浏览器用例前，先启动 `node tools/serve.js 8123`。分别运行两种场景，关闭上一种场景的环境变量后再切换。

```powershell
$env:NS_VERIFY_ORIGIN = 'http://127.0.0.1:8123/'
$env:NS_VERIFY_WORK = '1'
node tools/verify_v2.mjs
Remove-Item Env:NS_VERIFY_WORK
$env:NS_VERIFY_IDLE = '1'
node tools/verify_v2.mjs
```

本轮实玩覆盖现有地图的工作与汇报流程。1,344 m² 地图、七天流程、完整联机世界同步和四波无尽自然通关仍待实现或核验。

## 一、双端无头 Chrome + 真实 WebSocket 联机全链路自动化测试

- **运行环境**：Windows 11 + `node v24.19.0`（零依赖 `tools/serve.js 8123`）+ Google Chrome (`--headless=new --use-angle=swiftshader --enable-webgl`)，同时打开 Tab A（房主）与 Tab B（客机）经 `/ws` 实时 WebSocket 互联，并通过 CDP `Network.responseReceived`、`Runtime.exceptionThrown`、`Runtime.consoleAPICalled` 监控全程错误。
- **执行脚本**：conversation scratch `verify_overhaul.mjs`（最后一次代码修改后执行通过，退出码 `0`）。

### 实测项目与结果

| 检查项 | 实测结果 | 观察细节 |
| --- | --- | --- |
| 局域网与 Radmin VPN 检测 (`/api/netinfo`) | **通过** | 返回 `{"ok":true,"ips":["26.180.23.146","192.168.0.100","172.19.240.1","198.18.0.1"],"preferred":"26.180.23.146","port":8123}`，Radmin `26.x` 自动第一优先 |
| 双人 WebSocket 开黑建房/加入 | **通过** | Tab A `peerCount() === 1`，Tab B `peerCount() === 1`，3D 蜘蛛侠队友与头顶名牌生成 |
| 喜剧开场 + Story Act 1 + BGM 切轨 | **通过** | 3 句胖小丑开场动画启动并用 `E` 跳过；双端同步进入 Act 1；`audio.getBgm() === 'shift'`；`graphBad() === []`（0 坏边） |
| MJ 热梗轮盘同步 (`B` + `1`) | **通过** | Tab A 触发轮盘 1，Tab B 实时收到气泡与 `"67"` 提示 |
| Act 2 追逐 + 轮椅漂移 | **通过** | `audio.getBgm() === 'chase'`，`modes.lecturerTurbo() === true` |
| Act 3 撬笼 + M870 射击/换弹/冷柜补弹 | **通过** | `cur === 'shotgun'`, `mag: 6 -> 5`, 换弹+牛奶冷柜补满回 `6 / 30` |
| 100 HP 体系 + 皮肤切换 + `slimeFX` 糊屏 + ADS | **通过** | `damagePlayer(30)` + `healPlayer(20)` 准确得到 `hp === 90`；`slimeFX.splashScreen` 触发 `<canvas id="slime-canvas">` 与 `#milkface.on` |
| 联机 20s 倒地求救与拉起 | **通过** | Tab B 触发倒地（`downed: true`, `over: false`），Tab A 收到坐标后执行 `rescueNearest()` 返回 `true`，Tab B `downed` 恢复 `false` |
| 3 阶段胖小丑 Boss + 可轰碎大碗面 + 爆钥匙 | **通过** | 击中 Boss 触发 Phase 2 (`hp: 253.1/420`, `domainOn: true`)；`damageBowl` 击碎巨型拌面破盾，继续轰炸后 Boss 投降爆钥匙切入 Act 5 |
| 第五幕踹门 + 小电驴（含联机拖挂购物车） + 颁奖台 | **通过** | `W.scooter.cart.visible === true`，3D 队友坐入购物车；驶过公路后弹出 `#awards.show`（含粘液大师 / 铁血拉人侠 / 摸鱼侠战绩） |
| 无尽模式 + 火箭黑市 + 武器升级 + 撤离弹窗 | **通过** | 第 1 波结束自动弹出 `#shop`，成功扣辣条购买并切换发射 `super_milk` / `sausage_cannon` / `mop_melee`，切换至 `#extract` 弹窗 |
| URL 直达参数 (`?mode=story&stage=boss`) | **通过** | 页面加载即跳过大厅直接进入 Boss 战并持有 M870 |
| 失败演出 (`failShow`) | **通过** | 正常渲染「你已被配」喷奶红肠结算画面 |
| 运行时异常 / 核心资源 404 | **0 错误** | `Errors A: []`，`Errors B: []`，页面 `#err` 横幅为空（仅可选外置覆盖槽位 `bgm_*.mp3` / `paper_old.jpg` 未放置时由 `fetch` 降级） |

## 二、配音文档自动生成核验

- 执行 `node tools/voice-import.js --doc docs/VOICE_REQUESTS.md`：
  - 输出：`已生成 docs\VOICE_REQUESTS.md（12 个角色，235 条台词，244 个音频）`。

## 三、未在本地运行的构建项（需在有 Go 环境机器/CI 完成）

- 本机未安装 Go 编译器，`tools/exe/server.go` 与 `tools/exe/main.go` 已做代码静态核对（零第三方库纯标准库 RFC6455 WebSocket），未在本地运行 `go build` / `NightShift.exe --smoke-test`（将由仓库 GitHub Actions `release.yml` 在 `windows-latest` Go 1.22 自动编译构建）。
- 外置音频素材（`assets/audio/bgm_*.mp3` 与新增 GPT-SoVITS `.mp3`）与 AI 皮肤贴图（`assets/tex/skins/*.png`）尚未放入仓库，当前均由 WebAudio 合成音、中文字幕与程序化 3D 贴图无缝兜底。
