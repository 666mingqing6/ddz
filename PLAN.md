# 斗地主网页版二次开发总计划（PLAN）

> 项目：Cloudflare Workers 版斗地主 `ddz`（线上 `https://ddz.646474.xyz`）
> 角色：我 = 总工 / 监听 AI（写提示词、派单、审查、验证、代提交、部署）；GPT-6.3 = 开发会话（Codex CLI，严格按 `codex-gpt63-migration-kit` 规范）
> 当前状态：**已完成线上源码拉取与体检（见 `AUDIT.md`），尚未调用任何 GPT 会话，等待你审查授权。**

---

## 一、目标与验收标准（对应你的需求）

| 需求 | 验收标准（可量化、可验证） |
|---|---|
| 1. 屏幕适配：手机/平板/PC/横屏都要能正常出牌和看到所有按钮 | 在 **320×568、360×640、375×667、390×844、414×896、844×390（横屏）、768×1024、1024×768、1280×720、1440×900、1920×1080** 共 11 个视口下：无横向滚动、无元素遮挡/溢出；手牌全部可见可点；出牌/不出/提示/托管/叫分/准备/开始/结算按钮全部在视口内且可点击；2/3/4 人模式、17/25/33/37 张手牌均通过。用 Playwright 自动断言 + 截图人工复核。 |
| 2. 精致 UI + 好看动效（可上网找素材） | 全新设计系统「翠玉金阙」（深翠绒面牌桌 + 鎏金描边 + 米白纸牌 + 朱砂红），矢量牌面/牌背、精致头像、玻璃拟态 HUD；动效清单：发牌飞行、选牌抬升、出牌飞入、牌型印章、炸弹/王炸全屏冲击波+粒子+震屏、回合倒计时环、胜利彩带、失败反馈、按钮微交互；尊重 `prefers-reduced-motion`。截图对比验收。素材只用原创 SVG/CSS 或明确 CC0/公有领域素材并记录来源，避免版权风险。 |
| 3. 洗牌完全随机、公平公正 | `shared/cards.ts` 洗牌改用 `crypto.getRandomValues` + 拒绝采样的无偏 Fisher–Yates，先手座位同样 CSPRNG；静态检查洗牌路径无 `Math.random`；10 万次洗牌分布卡方检验通过；可选：每局公开洗牌种子承诺（P2）。 |
| 4. 人机 AI 贴近真人 | 新增叫分 AI（0/1/2/3 分）+ 重写出牌 AI（手牌拆解、领出/跟牌/顶牌/让牌、炸弹时机、农民配合、残局搜索、记牌推断）；用模拟对局验证：对旧 AI 胜率显著提升、对随机 AI 高胜率、无卡死/非法出牌；关键战术场景单测通过。 |
| 5. 自查修复 | 修复 `AUDIT.md` 中全部 P0 与 P1：机器人不叫分、2 副牌王炸/炸弹规则、聊天重置倒计时、前后端规则双份、记牌器截断、观战、断线重连托管、越权删房、bombCount 等。 |
| 6. 不破坏线上 | 保持 Worker 名 `ddz`、D1 `ddz-db`（现有 25 用户/14 战绩）、DO `GameRoom`（SQLite）命名空间、`JWT_SECRET` 不变；本地全量测试 + dry-run 通过后才部署；保留备份可回滚。 |
| 7. 规范用 GPT | 严格按 kit：双密钥 4+2 并发、单会话单任务、文件范围互斥、每会话 2 轮用户对话 + ≥15 轮工具、78~80 轮交接、不压缩上下文、不中途换模型、密钥零外泄、git 写操作与部署由总工代做。 |

---

## 二、现状结论（详见 `AUDIT.md`）

- 线上只有**打包产物**（Worker 65KB JS、前端 55KB JS + 30KB CSS），无原始 TS/React 源码与 `wrangler.toml` → 需要重建标准工程，但保留线上资源与数据。
- 关键 Bug：机器人永远不叫分；`Math.random` 洗牌；2 副牌王炸判定错误；任意 WS 消息重置回合计时；前后端规则重复实现；记牌器用截断的 30 条历史；观战卡加载屏；重连仍托管；任意登录用户可删任意房间；结算 bombCount=0。
- 关键约束：服务端会拦截含「认证请求头实现代码」的请求（400，整线程不可续）。现有产物中 `authUser()` 与前端 `Q()` 属于高危代码，**必须在启动 GPT 前由总工拆到受限文件**，GPT 只 import 不读取。

---

## 三、目标架构与工程布局

```
D:\doudizhu\
├─ PLAN.md / AUDIT.md               本次交付（审查用）
├─ _live\ _dl\ _kit\ _backup\       原始产物/备份/规范包（GPT 禁止读取）
├─ .cf_token                        CF 临时 API 令牌（GPT 禁止读取，结束后清理）
├─ app\                             正式工程（git 仓库，Codex 工作目录）
│  ├─ AGENTS.md HANDOFF.md PLAN.md  规范 + 交接 + 计划
│  ├─ package.json tsconfig*.json wrangler.toml vite.config.ts
│  ├─ worker\
│  │   ├─ index.ts                  fetch 路由 / REST API / /ws 转发
│  │   ├─ room.ts                   GameRoom Durable Object（对局状态机）
│  │   ├─ db.ts                     D1 访问
│  │   ├─ auth.ts                   token 签发/校验、口令哈希（T1 产出）
│  │   └─ auth-http.ts              【受限】authUser / CORS 头，总工预置，GPT 只 import
│  ├─ shared\                       前后端共用唯一真源
│  │   ├─ types.ts cards.ts rules.ts hints.ts
│  │   └─ ai.ts ai-bid.ts ai-decompose.ts ai-endgame.ts
│  ├─ web\                          React 18 + Vite + TS 前端
│  │   ├─ index.html vite.config.ts
│  │   └─ src\
│  │       ├─ main.tsx App.tsx
│  │       ├─ lib\ api.ts socket.ts storage.ts audio.ts speech.ts
│  │       ├─ lib\auth-fetch.ts     【受限】token 头注入/WS URL，总工预置，GPT 只 import
│  │       ├─ hooks\ useGameSession.ts useHandLayout.ts useViewport.ts
│  │       ├─ components\ Card Hand Avatar Seat Hud BottomCards PlayArea ActionBar Counter Chat ResultModal Toast Logo Icon …
│  │       ├─ screens\ AuthScreen LobbyScreen GameScreen
│  │       └─ styles\ tokens base cards table components auth lobby animations responsive
│  ├─ tests\  shared\ worker\ integration\ e2e\
│  ├─ scripts\ verify.mjs simulate.mjs ai-bench.mjs screenshot.mjs
│  ├─ docs\ PROTOCOL.md DESIGN.md RULES.md RESTRICTED.md REVIEW.md screenshots\ handoff\
│  └─ prompts\ T1.md … T11.md       每个 GPT 会话的任务提示词
└─ D:\codex\ (key1, 4 并发)  D:\codex2\ (key2, 2 并发)
```

**技术决策**
1. **重建而非反编译**：T1 把 sanitized Worker 产物重构为 TS 模块（保留原协议/字段）；前端全新重写（React 18 + Vite + TS，手写 CSS 设计系统，不引入重型 UI 库）。
2. **shared 单一真源**：Vite 别名 `@shared -> ../shared`，Worker 直接相对引用；客户端删除本地规则副本。
3. **协议兼容**：REST/WS 消息类型与 `GameView` 字段保持兼容，仅做向后兼容的增补（`history` 全量、`result.bombCount`、`turn` 事件、观战标识）。
4. **本地开发与测试**：`wrangler dev`（本地 Miniflare D1/DO）跑集成；`vitest` 跑单测；Playwright 跑多视口 E2E；`wrangler deploy --dry-run` 校验部署配置。
5. **部署配置**（`wrangler.toml`）：`name="ddz"`、`main="worker/index.ts"`、`compatibility_date="2024-11-01"`、`[assets] directory="./dist" binding="ASSETS"`、D1 `DB`=`ddz-db`/`540a8da1-…`、DO `ROOMS`/`GameRoom` + `[[migrations]] tag="v1" new_sqlite_classes=["GameRoom"]`、`[vars] ENVIRONMENT="production"`、observability 开启；`JWT_SECRET` 沿用线上 secret（不重写、不打印）。
6. **UI 设计方向**：「翠玉金阙」新中式高级牌桌（默认方案，可在授权时更换）：
   - 色彩：深翠绒面 `#0b3d2a→#052117`、鎏金 `#f2c66d`、米白纸牌 `#fffdf7`、朱砂红 `#d7263d`、墨色文字 `#16241b`；
   - 牌面：SVG/CSS 矢量牌（角标 + 点数花色排布 + J/Q/K 装饰 + 大小王），牌背鎏金回纹；桌面织物噪点纹理（data-URI SVG）；
   - 布局：CSS Grid + 动态 CSS 变量（`--card-w`、`--hand-overlap` 由 `useHandLayout` 按容器宽度与牌数计算）；`100dvh` + `env(safe-area-inset-*)`；竖屏手机/横屏手机/平板/桌面/宽屏五套断点 + 横屏专用布局；
   - 组件：HUD、底牌托盘、座位（头像+倒计时环+托管/离线/身份徽章）、出牌区（牌型标签）、操作栏（叫分/出牌/不出/提示/托管/准备/开始）、记牌器抽屉、快捷语面板、结算弹窗、Toast、观战条；
   - 动效清单见第一节；`prefers-reduced-motion` 降级。

---

## 四、GPT 调用方案（严格按规范包）

### 4.1 双密钥与并发
| CODEX_HOME | 密钥来源 | 并发上限 | 用途 |
|---|---|---|---|
| `D:\codex\` | `D:\sk.txt` 第 1 行 | 4 | 主开发会话 |
| `D:\codex2\` | `D:\sk.txt` 第 2 行 | 2 | 测试/审查/音效等会话 |

- `node_modules\@openai\codex`（0.180.0）从本机全局安装复制，避免再走慢镜像下载；`config.toml` 按 kit 模板：`model="gpt-6.3-astra"`、`wire_api="responses"`、`supports_websockets=false`、`responses_websockets_v2=false`、`model_reasoning_effort="persistent"`、`model_reasoning_summary="detailed"`、`model_verbosity="high"`、`service_tier="fast"`、`model_context_window=872000`、`model_auto_compact_token_limit=800000`、`approvals_reviewer="user"`、`writable_roots=["D:\\doudizhu"]`、`[projects."D:\\doudizhu\\app"] trust_level="trusted"`。
- **审批策略（需你授权确认）**：`approval_policy="never"` + `sandbox_mode="danger-full-access"`（kit 允许在用户明确要求免手动审批时开启；否则每条命令都要人工点同意，6 路并发无法自动化）。
- 密钥只写入 `config.toml`，任何提示词/日志/交接/回复不出现密钥值；需要轮换时备份为 `config.toml.old-key-<日期>.bak`。
- 429/限额：立即退避，不反复重试；把该密钥上的新会话转到另一密钥的空闲槽位。

### 4.2 会话协议（每个任务 = 一个独立线程）
1. **启动**：写纯 ASCII 临时 `.cmd` → `wt.exe -d "D:\doudizhu\app" cmd.exe /c D:\codex\launch.cmd "<ASCII_PROMPT>"`；ASCII 提示词只含任务编号与 `Read AGENTS.md, HANDOFF.md, prompts/T#.md ...`，中文细节放 `prompts/T#.md`。
2. **线程发现与监听**：从 `state_5.sqlite` 按创建时间取 thread id；用 `watch_codex.py --codex-home <home> --threads <ids>` 后台监听（每个 home 一个监听器）；进度以 rollout 文件大小为准（不看 mtime）。
3. **每会话至少 2 轮用户对话**：
   - 第 1 轮：实现任务 + 自测，结束时给出变更清单与验证结果；
   - 总工复核 diff + 跑验证后，结束该会话的旧进程（按命令行里的 `[T#]` 标记或线程 ID 精确结束，**不影响其他并发会话**），再 `launch.cmd resume -c … <thread> "<ASCII 第2轮指令>"` 投递复核意见 + 要求补测试/修复并全量复验；
   - 第 2 轮完成即收尾。单会话预计 30~70 轮，接近 78~80 轮时必须写 `docs/handoff/<T#>.md` 并停。
4. **隔离与互斥**：每个任务在 `prompts/T#.md` 写清「允许修改的文件/目录」与「禁止修改」；并发批次内文件范围零交集。
5. **禁止事项（写入 AGENTS.md + 每个提示词）**：
   - 禁止 `git add/commit/push`、禁止 `wrangler deploy`、禁止 `/compact`、禁止换模型、禁止发问候/测试消息；
   - 禁止读取/打印 `_live/`、`_dl/`、`_backup/`、`.cf_token`、`D:\sk.txt`、`app/worker/auth-http.ts`、`app/web/src/lib/auth-fetch.ts`；只能 import 受限文件；
   - 禁止在代码/输出中拼装 `Authorization` 请求头（统一用 `apiFetch`/`buildWsUrl`）；
   - 禁止读取线上 D1 数据或修改线上资源。
6. **总工（我）负责**：写提示词、写受限文件与工程骨架、派单/监听/决策、复核 diff、跑全部验证、`git add/commit`、更新根 `HANDOFF.md`、最终 `wrangler deploy`、线上验收与回滚。

---

## 五、任务拆解（WBS）

> 每个任务都是一个独立 GPT 会话（含 2 轮用户对话）。批次内并行，批次间有依赖。总 11 个开发会话 + 总工预置阶段。

### 阶段 0：总工预置（不调用 GPT）
| 项 | 内容 |
|---|---|
| S0.1 工程骨架 | 建 `app/` + git init；`package.json`（React 18、Vite、TS、vitest、wrangler、@cloudflare/vitest-pool-workers、Playwright）；`wrangler.toml`；`tsconfig`；`AGENTS.md`（kit 规则 + 本项目附加规则）；`HANDOFF.md`；`docs/PROTOCOL.md`（现有 REST/WS 契约与增补）；`docs/DESIGN.md`（设计系统与响应式规范）；`docs/RESTRICTED.md`；`docs/RULES.md` 骨架；`prompts/` 目录。 |
| S0.2 合规隔离 | 拆出受限文件 `app/worker/auth-http.ts`（`authUser` + `CORS_HEADERS`）与 `app/web/src/lib/auth-fetch.ts`（`apiFetch`、`buildWsUrl`、会话存取）；生成 `app/legacy/worker.sanitized.js`（从线上产物移除上述代码并改为 import，作为基线可运行 Worker）。 |
| S0.3 基线与依赖 | 备份线上产物到 `_backup/`；用官方 npm 源安装依赖（华为镜像实测极慢）；`wrangler dev` 本地冒烟；`wrangler deploy --dry-run` 验证绑定/D1/DO/Assets 配置。 |
| S0.4 Codex 环境 | 建 `D:\codex`、`D:\codex2`（config/launch/codex.cmd/watch_codex.py），`codex doctor` 通过；写进程/线程巡检小脚本。 |
| S0.5 派单 | 写 `prompts/T1.md`、`prompts/T2.md` 与启动 `.cmd`，启动 Batch 1。 |

### Batch 1（2 会话，key1 slot1-2）
| 任务 | 会话/范围（允许修改） | 内容与交付 | 验收命令 |
|---|---|---|---|
| **T1 服务端/共享核心重构 + 规则洗牌修复** | `worker/db.ts` `worker/room.ts` `worker/index.ts` `worker/auth.ts` `shared/types.ts` `shared/cards.ts` `shared/rules.ts` `shared/hints.ts` `tests/shared/rules*` `tests/shared/cards*` `tests/worker/**` `docs/handoff/T1.md` | 从 `legacy/worker.sanitized.js` 拆出 TS 模块并保留导出 API；`shuffle` 改 CSPRNG+拒绝采样、先手 CSPRNG；修复 2 副牌王炸/炸弹规则；补全 `enumerateCombos` 漏项；`chooseBid` 接口占位导入（由 `shared/ai.ts` 导出）；单测覆盖牌型/比牌/枚举/洗牌统计 | `npx tsc --noEmit`；`npx vitest run tests/shared tests/worker`；`npx wrangler deploy --dry-run`；`grep -n "Math.random" shared/cards.ts` 无结果 |
| **T2 前端地基 + 设计系统 + 牌桌核心 UI** | `web/index.html` `web/vite.config.ts` `web/src/main.tsx` `web/src/App.tsx` `web/src/styles/{tokens,base,cards,table,components,animations}.css` `web/src/components/**` `web/src/hooks/useHandLayout.ts` `web/src/hooks/useViewport.ts` `web/src/screens/GameScreen.tsx` `web/src/dev/mockState.ts` `docs/handoff/T2.md` | Vite+React+TS 工程；「翠玉金阙」tokens；矢量卡牌（牌面/牌背/JOKER）；手牌自适应重叠；牌桌/座位/底牌/出牌区/HUD/操作栏/记牌器/聊天/结算/Toast 组件；`?preview=1` mock 牌局可独立预览；响应式（竖/横屏/平板/桌面）；基础动效与 reduced-motion | `npm run build`；`npm run typecheck`；mock 预览在 375×667、844×390、1440×900 截图无溢出、按钮可见 |

### Batch 2（4 会话：key1 slot1-3 + key2 slot1；依赖 Batch 1 完成）
| 任务 | 会话/范围 | 内容与交付 | 验收命令 |
|---|---|---|---|
| **T3 强 AI（叫分 + 出牌）** | `shared/ai.ts` `shared/ai-bid.ts` `shared/ai-decompose.ts` `shared/ai-endgame.ts` `scripts/ai-bench.mjs` `tests/shared/ai*.test.ts` `docs/handoff/T3.md` | 叫分评估；手牌拆解与控牌评估；领出/跟牌/顶牌/让牌/炸弹时机；农民配合（队友让牌、喂牌、拦地主）；残局（可走完/报单报双）；记牌推断；随机扰动避免机械；基准脚本输出对旧 AI/随机 AI 胜率与平均手数 | `npx vitest run tests/shared/ai*`；`node scripts/ai-bench.mjs` 报告写入 handoff |
| **T4 服务端玩法修复与增强** | `worker/room.ts` `worker/index.ts` `tests/worker/**` `tests/integration/**` `scripts/sim-room.mjs` `docs/handoff/T4.md` | 机器人叫分接入 `chooseBid`；`schedule()` 不再被任意消息重置（仅回合切换重置）；重连取消托管；观战下发标识；`bombCount` 统计；2 副牌结算；`DELETE /api/rooms/:code` 仅房主；`/api/rooms` 清理节流；房间重建保留设置；`turn` 事件；错误回执 | `npx vitest run tests/worker tests/integration`；`node scripts/sim-room.mjs`（本地 wrangler dev）验证：机器人会叫分、聊天不重置倒计时、重连取消托管、观战可连、删房 403/200 |
| **T5 前端数据层 + Auth/Lobby/战绩** | `web/src/lib/{api,socket,storage}.ts` `web/src/hooks/useGameSession.ts` `web/src/screens/{AuthScreen,LobbyScreen}.tsx` `web/src/App.tsx` `web/src/main.tsx` `web/index.html` `web/vite.config.ts` `web/src/styles/{auth,lobby}.css` `docs/handoff/T5.md` | 接入真实 REST/WS（只用受限 `auth-fetch` 的 `apiFetch/buildWsUrl`）；断线重连与消息队列；Auth 登录/注册/游客重做；Lobby 资料卡/创建房间/房间号加入/房间列表/战绩（`/api/history`）重做；加载/错误/空态；响应式 | `npm run build`；`npm run typecheck`；本地 `wrangler dev` 走通 注册→登录→大厅→创建房间→进入牌桌 |
| **T6 音频与动效增强** | `web/src/lib/audio.ts` `web/src/lib/speech.ts` `web/src/components/effects/**` `web/src/styles/animations.css` `tests/web/audio.test.ts` `docs/handoff/T6.md` | WebAudio 合成音效升级（选牌/出牌/不出/叫分/炸弹/王炸/回合/胜利/失败/发牌/点击）；BGM（本地合成兜底 + 可选远程）；TTS 播报；开关持久化（`ddz.audio`）；发牌/出牌飞行/炸弹冲击波粒子/胜利彩带等动效组件；reduced-motion | `npm run build`；`npx vitest run tests/web/audio.test.ts` |

### Batch 3（3 会话：key1 slot1-2 + key2 slot1；依赖 Batch 2）
| 任务 | 会话/范围 | 内容与交付 | 验收命令 |
|---|---|---|---|
| **T7 前端牌局体验完善** | `web/src/screens/GameScreen.tsx` `web/src/components/{ActionBar,Counter,ResultModal,Chat,Seat,Hud,BottomCards}.tsx` `web/src/styles/table.css` `web/src/hooks/useGameSession.ts`（仅交互相关） `docs/handoff/T7.md` | 观战 UI；记牌器使用完整历史；选牌实时牌型预览与合法态；出牌失败保留选牌；结算弹窗刷新恢复；提示上下手切换；键盘快捷键（空格/P/H/Esc）；触摸优化；托管状态显示；2/3/4 人与 17/25/33/37 张手牌交互 | `npm run build`；`npx vitest run tests/web`；mock 预览走通叫分→出牌→结算 |
| **T8 集成模拟与公平性测试** | `tests/sim/**` `tests/shared/shuffle-fairness.test.ts` `scripts/simulate.mjs` `docs/handoff/T8.md` | 本地 `wrangler dev` 起服务，Node WS 客户端模拟 2/3/4 人完整对局（人+bot）N 局：无卡死/无非法出牌/结算守恒/计时器/重连/观战；洗牌 10 万次卡方检验；AI 胜率统计；输出报告 | `node scripts/simulate.mjs`；`npx vitest run tests/shared/shuffle-fairness.test.ts` |
| **T9 安全审查 + 规则/协议文档** | `docs/RULES.md` `docs/REVIEW.md` `README.md` `worker/index.ts`（仅安全小修） `tests/worker/security.test.ts` `docs/handoff/T9.md` | 安全审查（越权/输入校验/注入/XSS/房间号/频率/信息泄露/令牌过期）；补安全单测；完善规则文档（2/3/4 人、2 副牌炸弹/王炸、春天、倍数、结算公式）；README 开发/部署说明 | `npx vitest run tests/worker`；文档齐全 |

### Batch 4（2 会话：key1 slot1 + key2 slot1；依赖 Batch 3）
| 任务 | 会话/范围 | 内容与交付 | 验收命令 |
|---|---|---|---|
| **T10 响应式与视觉回归 E2E** | `tests/e2e/**` `scripts/screenshot.mjs` `web/src/styles/responsive.css` `docs/screenshots/**` `docs/handoff/T10.md` | Playwright 11 视口 × 主要界面（Auth/Lobby/牌桌各阶段/观战/结算）自动断言：无溢出、按钮可点、手牌可见、无遮挡；输出截图；CSS 层修复布局问题（组件结构问题记录给总工/T11） | `npx playwright test`；截图目录齐全 |
| **T11 视觉精修** | `web/src/styles/**` `web/src/components/**`（仅视觉） `docs/handoff/T11.md` | 基于总工截图复核意见做最后一轮视觉/动效打磨（间距、层级、光影、字体、动画曲线、横屏细节） | `npm run build`；`npx playwright test` 回归通过 |

### 阶段 5：总工收尾（不调用 GPT）
1. 全量验证：`typecheck`、`vitest`、`simulate`、`playwright`、`build`、`wrangler deploy --dry-run`。
2. 本地 `wrangler dev` + 浏览器自动化实测完整流程与多视口截图复核。
3. 本地 git commit（每批已提交，最终汇总）。
4. `wrangler deploy` 上线 → 线上验收（`/api/health`、首页资源、游客登录、建房、人机对局、观战、结算）→ 如有问题按备份回滚。
5. 更新 `HANDOFF.md`、清理临时令牌文件 `.cf_token`、输出最终报告。

---

## 六、验证与部署策略

**验证矩阵**
- 静态：`tsc --noEmit`；ESLint（可选）；`grep` 静态检查（洗牌无 `Math.random`；无受限文件改动）。
- 单测：`vitest`（shared 规则/枚举/AI/洗牌分布；worker 状态机/计时器/鉴权；web 组件逻辑）。
- 集成：`wrangler dev` + `scripts/simulate.mjs` 全流程对局（2/3/4 人、机器人叫分、断线重连、观战、结算）。
- E2E：Playwright 11 视口矩阵 + 关键流程；截图人工复核（我会用浏览器自动化逐张看）。
- 部署预检：`wrangler deploy --dry-run --outdir .dryrun` 确认 bundle、绑定、DO migration、Assets 正确。

**部署与回滚**
- 部署前备份：`_backup/worker.js`（线上 bundle）、`_backup/assets/`（线上 index.html + JS + CSS）、记录当前 etag/version。
- 部署命令：`CLOUDFLARE_API_TOKEN=$(cat ../.cf_token) npx wrangler deploy`（工作目录 `app/`）。
- 回滚：若线上异常，用 `_backup/` 还原 `dist/` 与 `main=_backup/worker.js` 的临时配置重新 deploy；或 `wrangler rollback`（若可用）。
- D1 结构不变（不改表、不删数据）；如需新增索引/表，只允许向后兼容的 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`，由总工手动执行并先备份。

---

## 七、风险与应对

| 风险 | 应对 |
|---|---|
| 平台 400 内容拦截（认证头代码进入会话历史） | S0.2 预先把相关代码拆到受限文件；AGENTS.md + 每个提示词 + 派单检查三重禁止；监控日志出现 400 立即放弃该线程、新开会话、更新黑名单 |
| 规则双端不一致 | `shared/` 单一真源 + 单测；T10/T8 端到端校验 |
| 2 副牌规则歧义（5+ 张炸弹、双王炸对撞） | 在 `docs/RULES.md` 明确写死并双端实现：**3 人（1 副牌）规则不变**（王炸=1 小+1 大）；**4 人（2 副牌）**：双小王/双大王按对子（点数 16/17）；炸弹=4 张及以上同点数，张数多的大、同张数比点数；王炸=恰好 1 小+1 大（2 张）；天王炸=2 小+2 大（4 张）；天王炸 > 王炸 > 普通炸弹；同类型王炸/天王炸不可互压（先出者拿回牌权）。四人玩法沿用现有牌型集合（含三带一/飞机带单），如需完全对齐 JJ 规则可后续调整 |
| 部署破坏 DO/D1/路由 | dry-run + 同 worker 名部署 + 保留 namespace/secret 绑定 + 备份回滚 + 上线后立即冒烟 |
| Codex 并发/配额（429、每日限额） | 严格 4+2 并发上限；429 退避；额度耗尽切另一密钥空槽；不反复重试 |
| 单会话 78~80 轮上限 | 任务切小、每任务独立 handoff 文件、总工复核后续投；不压缩上下文、不 fork |
| 并发会话写冲突 | 文件范围互斥写进提示词；git 写操作只由总工做；根 `HANDOFF.md` 只由总工维护 |
| npm 安装慢（华为镜像） | 统一 `--registry=https://registry.npmjs.org`；依赖在 S0.3 预装进 `app/node_modules`；Playwright 浏览器预装 |
| 素材版权 | 只用原创 SVG/CSS 或明确 CC0/公有领域素材，`docs/DESIGN.md` 记录来源 |
| 线上用户数据 | 不动 D1 表结构与现有 25 用户/14 战绩；上线前备份 D1 schema 与关键行数核对 |

---

## 八、需要你确认/授权的 5 件事

1. **授权启动 GPT 开发**：按本计划 11 个会话、4 个批次执行（先 Batch 1：T1 + T2）。
2. **免审批模式**：是否同意 `approval_policy="never"` + `sandbox_mode="danger-full-access"`（kit 允许在用户明确要求免手动审批时开启；否则每条命令都要人工点同意，无法自动化 6 路并发）。
3. **UI 风格**：默认按「翠玉金阙」（新中式高级牌桌：深翠绒面 + 鎏金 + 米白纸牌 + 朱砂红）执行；如需其他风格请指定。
4. **上线方式**：全部验证通过后由我直接 `wrangler deploy` 到线上 `ddz.646474.xyz`（保留备份可回滚）；还是先只部署到预览/暂存环境给你确认？
5. **本地 git**：是否同意在 `D:\doudizhu\app` 建本地 git 仓库、每批任务后由我提交（不 push 到远端）？
