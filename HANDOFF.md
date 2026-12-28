# HANDOFF

> 由 GPT 总工维护。每个执行会话的临时交接写 `docs/handoff/<T#>.md`；总工交接写 `docs/handoff/CHIEF.md`。不要覆盖本文件，除非更新总交接基线。
> 严禁在本文件写入真实密钥、Token 或认证请求头实现代码。总工工程标准见 `CHIEF_AGENT.md`，执行会话规范见 `AGENTS.md`。

## 1. 当前总目标与验收标准

项目 T1~T11 已于 2026-12-28 全部交付上线。当前进入「GPT 总工持续维护 / 新需求迭代」阶段：用户直接在 `[CHIEF]` 总工窗口输入任务要求，总工按 `CHIEF_AGENT.md` 拆解、派发 GPT 执行群、复核、验收、无状态交接；外部控制面（WorkBuddy）负责 git 提交/推送、Cloudflare 部署、凭据管理与总工触顶接力。

验收基线（任何新改动后至少复跑相关项）：`npm run typecheck`、`npx vitest run`、`npm run build -- --no-emptyOutDir`、`node tests/e2e/layout.mjs`、`node scripts/simulate.mjs`、`npm run deploy:dry`（CF 令牌由外部控制面提供）。

## 2. 已完成改动清单

- **T1 后端/共享核心**：`shared/{types,cards,rules,hints,ai,ai-bid,ai-count,ai-decompose,ai-endgame}.ts`、`worker/{index,auth,db,room,settle}.ts`、`migrations/0001_init.sql`；`wrangler.toml` 的 `main = "worker/index.ts"`；CSPRNG 公平洗牌、2 副牌规则、单王可单出。
- **T2 前端地基**：`web/` 全量「翠玉金阙」设计系统 + 16 组件 + `GameScreen` + `mockState` + Vite 配置；77 组合（7 状态 × 11 视口）响应式自检通过。
- **T3 强 AI**：叫分/拆牌/农民配合/残局/记牌，400 局对随机合法出牌胜率 91%、决策 3ms。
- **T4 服务端玩法修复**：机器人叫分、计时器不被聊天重置、重连取消托管、观战、bombCount、越权删房、房间重建，附 `scripts/sim-room.mjs`。
- **T5 数据层/Auth/Lobby**：`web/src/lib/{api,socket,storage}.ts`、`web/src/hooks/useGameSession.ts`、`AuthScreen`/`LobbyScreen`，真实 WS 建房出牌往返通过。
- **T6 音频动效**：`web/src/lib/{audio,speech}.ts`、`web/src/components/effects/**`、`web/src/styles/effects.css`。
- **T7 牌局体验**：选牌校验/牌型预览/快捷键/提示循环/记牌器/观战/结算恢复，接入音效与特效。
- **T8 公平性与模拟**：10 万次洗牌卡方、2/3/4 人对局模拟、15/15 真实 WS 连续对局。
- **T9 安全审查与文档**：`docs/RULES.md`、`docs/REVIEW.md`、`README.md`、`tests/worker/security.test.ts`（18 项安全测试）。
- **T10 响应式 E2E**：`tests/e2e/layout.mjs` + `docs/screenshots/`（77/77 组合、0 横向溢出、最小可见牌宽 40.72px、550 按钮全命中、0 console error）。
- **T11 视觉精修**：`web/src/styles/{tokens,base,cards,components,table,responsive,effects}.css` 收口。
- **交付**：最新提交 `9aad5c9`；已强推 `https://github.com/666mingqing6/ddz` 的 `main`（不留旧历史）；Cloudflare 已部署 `ddz.646474.xyz`（Version `9d54543a`）。

## 3. 已运行验证与真实结果

- `npm run typecheck` PASS；`npx vitest run` **246 测试全过**；`npm run build -- --no-emptyOutDir` PASS；`npm run deploy:dry` PASS（85.54 KiB，读取 29 个前端 assets）。
- `node tests/e2e/layout.mjs` 77/77 PASS；T8 `node scripts/simulate.mjs` 与 15/15 真实 WS 对局 PASS。
- 线上冒烟 `https://ddz.646474.xyz`：/api/health、首页、JS 资源（209KB）、/api/rooms、游客登录全 200。
- 线上绑定沿用：Worker `ddz`、D1 `ddz-db`（`540a8da1-7888-443a-ad0b-7b3c781d9493`）、DO `ROOMS`/`GameRoom`、`ASSETS`。

## 4. 未完成事项与下一步第一条指令

当前无遗留开发任务。用户新需求直接输入 `[CHIEF]` 总工窗口。

总工收到新任务后的第一条指令：阅读 `CHIEF_AGENT.md` + `HANDOFF.md` + `docs/handoff/CHIEF.md`（若存在）+ `MONITOR_STATE.md` + `git status --short`，然后按第 5 节工具与安全标准拆解任务、写互斥提示词、用 `node D:/doudizhu/run/chief_spawn.mjs` 派发执行群。

接近 78~80 轮时按 `CHIEF_AGENT.md` 第 6 节写 `docs/handoff/CHIEF.md` 并停下；外部接力层开新总工窗口投递「阅读 CHIEF_AGENT.md、HANDOFF.md、docs/handoff/CHIEF.md、MONITOR_STATE.md 后继续担任总工」。

## 5. 关键约束与已排雷结论

- **总工角色**：GPT-6.3-astra 顶配，GPT 指挥 GPT；外部控制面（WorkBuddy）负责提交/推送/部署/凭据/触顶接力，总工不自行执行这些操作。
- **平台规则**：单会话 15~100 轮、用户 ≥2 轮、累计 ≤100 次调用，fork 无效；sk1 并发 32（建议活跃执行 ≤24 留余量）；「全天不限额」≠不限单会话轮数；白名单客户端，禁裸脚本/中转；禁提交真实密钥；撤回会话扣通过率；429 退避 15~30 分钟不连续重试。
- **合规红线**：受限文件 `worker/auth-http.ts`、`web/src/lib/auth-fetch.ts`、`D:\doudizhu\_live`、`_dl`、`_backup`、`_kit`、`.cf_token`、`D:\sk.txt`、`D:\codex*\config.toml`、`.gemini_key` 禁止读取/打印/修改；严禁认证请求头实现代码，400 拦截后线程不可续。
- **工具排雷**：`.cmd` 提示词必须纯 ASCII（用 `LC_ALL=C grep -n '[^ -~]'` 校验）；杀进程按精确 PID，禁 PowerShell `-like '*[T#]*'`（字符类误杀）；判卡死须同时看磁盘文件 mtime + rollout 大小；npm 用官方源 `--registry=https://registry.npmjs.org`；build 用 `--no-emptyOutDir`；`vitest` 临时文件 `vitest.config.ts.timestamp-*.mjs` 与 `.playwright-*` 不提交。
- **共享真源**：`shared/` 同时被 Worker 与 Web 引用；规则/协议单源；协议字段只增不删；规则约定见 `docs/RULES.md`；Worker/D1/DO/ASSETS 绑定见 `wrangler.toml`。
