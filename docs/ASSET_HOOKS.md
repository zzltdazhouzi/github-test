# 67超市 · 外置素材和降级

## 交付边界

V6.0 的环境模型由协作者交付，入口见 [ART_PIPELINE.md](ART_PIPELINE.md)。模型、贴图、音频、角色对白分开登记。Node 读取仓库文件，Windows 版优先使用 EXE 同级 `assets/` 内受支持的同名资源，其余从嵌入包读取。替换后重启或刷新。需要新增清单、逻辑或路径时，修改仓库后重新打包。

环境图形的固定参考为米制、Y 轴向上、+Z 朝向。静物与枢轴都先匹配原点。改模型不应改变工位激活距离、移动碰撞、门扇和区域灯光的语义。随包的 [127 个模型](ART_MANIFEST.csv) 有单独的文件散列。启动地址增加 `?art=proxy` 可验证整套几何回退。库存、动效、价签与玻璃门在 [美术流程](ART_PIPELINE.md) 中说明。

## 七轨配乐

`js/audio.js` 根据 `NS.modes` 的阶段切换 `assets/audio/bgm_<键名>.mp3`。文件解码失败时可使用 Web Audio 合成声部。场景声和收银提示由独立音效路径控制，角色发声时压低配乐。

| 键名 | 使用环境 | 速度与小节 |
|---|---|---|
| shift | 入职、普通营业和黑市间歇 | 88 BPM，24 小节 |
| closing | 库存调查和临近停业 | 74 BPM，20 小节 |
| outage | 分区停电和应急照明 | 60 BPM，16 小节 |
| chase | 脱身和无尽普通波 | 142 BPM，24 小节 |
| armed | 取得牛奶道具，准备对质 | 116 BPM，16 小节 |
| boss | 三阶段店长战 | 136 BPM，24 小节 |
| escape | 出门和骑车离开 | 124 BPM，16 小节 |

七首循环由 [render.py](../tools/score/render.py) 离线生成，代码自带音符、节奏和音色。重生成需要 Python、NumPy、SciPy 与 FFmpeg。保留既有广播 `radio.mp3` 与首遇音乐 `rocket_dance.mp3`，两者的素材来源及授权范围独立于七首新曲。外发参照 [署名记录](../assets/ART_CREDITS.txt) 及项目已有授权。

## 角色对白与空间音效

`js/voice-data.js` 与 `js/rocket-data.js` 定义台词、说话人和触发。`js/voice.js` 查找 `assets/voice/manifest.json`，开发模式另用 `assets/voice_dev/manifest.json`。当前正式对白没有已导入的语音片段。画面保留角色名牌与字幕，走出对话范围会收起。不要把测试音、音乐或空白文件统计成正式对白。

```powershell
node tools/voice-import.js --list --char clown
node tools/voice-import.js --doc docs/VOICE_REQUESTS.md
node tools/voice-import.js --check
```

仅导入已获授权的声音。文件命名、变体和清单格式参阅 [语音流程](VOICE_PIPELINE.md) 和 [台词清单](VOICE_REQUESTS.md)。`node tools/verify_audio.mjs` 验证七轨浏览器解码、声道、接缝、墙体遮挡、静音与混音恢复，不能代替配音听审。

## 替换前检查

- 自制或已获授权的资产放在 `assets/`，记录来源、许可、作者、加工方式和原件位置。
- 接入后跑 `node tools/verify_art.mjs --files`、`node tools/check_map.mjs`。实机检查正常与损坏模型、监控视角、开关门、房主和客机。
- 进入独立版前重新运行 `tools/build_exe.ps1`。在空目录启动并检查烟测日志，确保没有碰巧使用仓库旁的素材。
