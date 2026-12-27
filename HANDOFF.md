# HANDOFF

> 由总工/监听 AI 维护；每个 GPT 会话的临时交接写 `docs/handoff/<T#>.md`，不要覆盖本文件。
> 严禁在本文件写入真实密钥、Token 或认证请求头实现代码。

## 1. 当前总目标与验收标准

把 Cloudflare Workers 版斗地主 `ddz`（https://ddz.646474.xyz）全面升级：全屏幕适配（手机/横屏/平板/PC，手牌与所有按钮可见可点）、精致 UI + 动效（「翠玉金阙」新中式牌桌）、CSPRNG 公平洗牌、接近真人的 AI、修复 `AUDIT.md` 中全部 P0/P1 问题；全部测试通过、本地 `wrangler dev` 验证通过、`wrangler deploy --dry-run` 通过后由总工部署上线，D1 现有数据（25 用户/14 战绩）与 DO 命名空间不变。

验收：`npm run typecheck`、`npm test`、`npm run build`、`node scripts/simulate.mjs`（T8）、`npx playwright test`（T10）、`npm run deploy:dry` 全绿；线上冒烟（健康检查/登录/建房/人机对局/观战/结算）通过。

## 2. 已完成改动清单

- 总工预置（Stage 0，2026-12-27）：
  - 线上产物已拉取并备份：`D:\doudizhu\_dl\worker\index.js`、`D:\doudizhu\_live\*`、`D:\doudizhu\_backup\*`（GPT 禁止读取）。
  - 合规隔离：受限文件 `worker/auth-http.ts`（`authUser`、`CORS_HEADERS`）、`web/src/lib/auth-fetch.ts`（`apiFetch`、`buildWsUrl`、会话存取）；脱敏旧 Worker：`legacy/worker.sanitized.js`（无认证头代码，仅 T1 可读）。
  - 工程骨架：`package.json`、`tsconfig.json`、`tsconfig.worker.json`、`vitest.config.ts`、`wrangler.toml`、`.gitignore`、`shared/types.ts`（协议类型契约）。
  - 文档：`docs/PROTOCOL.md`、`docs/DESIGN.md`、`docs/RESTRICTED.md`、`docs/RULES.md`、`AGENTS.md`、`PLAN.md`、`AUDIT.md`。
  - `wrangler.toml` 当前 `main = "legacy/worker.sanitized.js"`（基线）；T1 完成后改为 `worker/index.ts`。

## 3. 已运行验证与真实结果

- `wrangler whoami`（CF API 令牌）→ 登录成功，账号 `666mingqing666@gmail.com's Account`（id `9e80bc9e…`）。
- 线上资源拉取：Worker 脚本（65 KB）、前端 `index.html` + 3 个 assets、D1 schema、DO 命名空间（`ddz_GameRoom`，SQLite）。
- 基线 dry-run：见 `docs/handoff/` 或总工日志（`npm run deploy:dry` 在依赖安装后执行）。

## 4. 未完成事项与下一步第一条指令

**当前批次：Batch 1（2 个并行会话）**
- **T1（key1 slot1）服务端/共享核心重构 + 规则/洗牌修复**：提示词 `prompts/T1.md`；范围 `worker/{db,room,index,auth}.ts`、`shared/{types,cards,rules,hints}.ts`、`tests/shared/{rules,cards}*`、`tests/worker/**`、`wrangler.toml`（仅 main 切换）。
- **T2（key1 slot2）前端地基 + 设计系统 + 牌桌核心 UI**：提示词 `prompts/T2.md`；范围 `web/**`（`web/src/lib/auth-fetch.ts` 除外）、`docs/handoff/T2.md`。

**后续批次（见 `PLAN.md` 第五节）**
1. Batch 2：T3 强 AI、T4 服务端玩法修复、T5 前端数据层+Auth/Lobby/战绩、T6 音频与动效。
2. Batch 3：T7 牌局体验完善、T8 集成模拟与公平性测试、T9 安全审查+规则/协议文档。
3. Batch 4：T10 响应式与视觉回归 E2E、T11 视觉精修。
4. 阶段 5：总工全量验证 → git commit → `wrangler deploy` → 线上验收/回滚预案。

## 5. 关键约束与已排雷结论

- 受限文件/目录见 `docs/RESTRICTED.md`；任何会话不得读取/打印/修改；400 拦截的线程不可 resume，只能新开会话。
- 共享真源：`shared/` 同时被 Worker 与 Web 引用；禁止复制规则。
- 规则约定（`docs/RULES.md`）：3 人经典不变；4 人 2 副牌：双小王/双大王=对子，王炸=1小+1大，天王炸=2小+2大，炸弹=4 张及以上同点数，天王炸>王炸>炸弹。
- 部署：`name="ddz"`、D1 `ddz-db`（`540a8da1-7888-443a-ad0b-7b3c781d9493`）、DO `ROOMS`/`GameRoom` + `new_sqlite_classes`、`ASSETS` 绑定 `./dist`、`JWT_SECRET` 沿用线上 secret；禁止会话自行部署。
- 进程/并发：key1=`D:\codex`（4 并发）、key2=`D:\codex2`（2 并发）；同一线程 resume 前必须先结束其旧进程（按命令行 `[T#]` 标记或线程 ID 精确结束，避免误杀其他并发会话）；`CODEX_START_DIR` 与 `wt -d` 必须一致为 `D:\doudizhu\app`。
- 已排雷：npm 默认华为镜像极慢 → 用 `--registry=https://registry.npmjs.org`；`wrangler init --from-dash` 只会生成模板，真实源码需走 API 下载。
