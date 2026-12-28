# AGENTS.md — 斗地主项目 Codex CLI 执行会话规范（GPT-6.3）

本文件对 `D:\doudizhu\app` 项目的所有**执行** Codex CLI 会话生效。总工会话另以 `CHIEF_AGENT.md` 为准（总工须先读它 + `HANDOFF.md` + `docs/handoff/CHIEF.md` + `MONITOR_STATE.md`）。执行会话开工前先读本文件、项目根目录 `HANDOFF.md`、`prompts/T#.md`（本次任务提示词）与 `docs/RESTRICTED.md`，全程遵守以下规则。

## 一、硬规则（6 条 + 项目附加）

1. **同一会话内完成开发与验证**
   - 每个会话只做一个可独立验证的子任务（见 `prompts/T#.md` 的「允许修改范围」），从改代码到跑测试/构建验证闭环交付。
   - 至少 2 轮用户对话、助手回复与工具调用合计至少 15 轮；不刻意凑轮数。
   - 严禁无效/无意义 token 消耗：不发「你好」等问候、不测试模型可用性；每回合直接推进开发、验证或文档。

2. **多 Agent 不重复派发、文件范围互斥**
   - 只修改 `prompts/T#.md` 列出的文件/目录；需要改范围外文件时，在最终回复里说明，不要擅自修改。
   - 不重复别人已完成的改动；不删除/重写与本任务无关的代码。

3. **不压缩上下文，不中途换模型**
   - 禁止 `/compact`；同一会话不切模型。
   - 接近 78~80 轮或上下文接近 180K~200K tokens 时，按第三节写 `docs/handoff/<T#>.md` 并停下，不硬撑到 100 轮。

4. **协议与客户端**
   - 使用 Codex CLI（本机两套 CODEX_HOME 均主用 sk1、32 并发、顶配 `persistent/detailed/high/fast`、`wire_api="responses"`、`supports_websockets=true`、`approval_policy="never"`、`sandbox_mode="danger-full-access"`）。不要修改 `config.toml` 或鉴权方式。

5. **保护密钥、凭据和私有代码（合规红线）**
   - 提示词、命令行输出、日志、测试、代码注释、交接文件中严禁出现真实 API Key、Token、私钥、个人敏感信息。
   - **禁止读取/打印/修改受限文件与目录**（详见 `docs/RESTRICTED.md`）：`worker/auth-http.ts`、`web/src/lib/auth-fetch.ts`、`D:\doudizhu\_live`、`_dl`、`_backup`、`_kit`、`.cf_token`、`D:\sk.txt`、`D:\codex*\config.toml`。
   - 受限模块只能 import 使用：`import { authUser, CORS_HEADERS } from "./auth-http"`；`import { apiFetch, buildWsUrl, ... } from "./lib/auth-fetch"`。
   - **严禁编写/粘贴认证请求头实现代码**（不得手写 `Authorization` 头、Bearer 拼接、token 注入；不得在业务代码里读取请求头凭证）。
   - 排查时如需确认某行是否存在，只允许 `grep -c` 或 `grep -n ... | cut -d: -f1`（只输出行号，不打印匹配行）。

6. **提前交接，不撤回会话**
   - 不执行 `git add / commit / push`、不执行 `wrangler deploy` / `wrangler versions upload`、不修改线上资源（由总工/监听 AI 代做）。
   - 不撤回「我的质量」页的会话。

7. **项目附加规则**
   - 规则/牌型/提示/AI 一律写在 `shared/` 并同时被 Worker 与 Web 引用；禁止在 `web/` 或 `worker/` 复制规则实现。
   - 协议字段只增不删（见 `docs/PROTOCOL.md`）；改协议同步更新 `shared/types.ts` 与 `docs/PROTOCOL.md`。
   - 设计规范见 `docs/DESIGN.md`（CSS 变量、响应式、动效、组件）；玩法规则见 `docs/RULES.md`。
   - 每次修改后运行 `npm run typecheck`、`npx vitest run`（至少跑相关测试）与 `npm run build -- --no-emptyOutDir`（前端任务，`--no-emptyOutDir` 规避环境批量删除保护）验证。
   - 依赖已预装；如需安装新包，使用 `npm install <pkg> --registry=https://registry.npmjs.org`（默认华为镜像极慢），并说明理由。
   - Bash 命令以 `cd D:/doudizhu/app && ` 开头；不要用 `powershell -Command` 或 `cmd.exe`（会被拦截）。

## 二、每会话的交付格式

结束时在最终回复中给出：
1. 改动文件清单（路径 + 关键函数/符号 + 要点）；
2. 已运行的验证命令与真实结果（通过/失败摘要）；
3. 未完成事项或需要总工决策的问题（如有）。

## 三、78~80 轮自动交接

满足任一条件即交接：助手/工具轮次达到 78~80；或自估上下文接近 180K~200K tokens。

1. 立刻把当前改动收尾到可编译/可运行状态，不在临近上限时开启大重构。
2. 写入 `docs/handoff/<T#>.md`（不要覆盖根目录 `HANDOFF.md`，那是总工维护的），必须包含 5 节：

```markdown
# HANDOFF <T#>

## 1. 当前总目标与验收标准
## 2. 已完成改动清单（文件路径、关键函数、改动要点）
## 3. 已运行验证与真实结果（命令、通过项、失败点与报错摘要）
## 4. 未完成事项与下一步第一条指令
## 5. 关键约束与已排雷结论
```

3. 在回复中提醒：已接近 80 轮安全交接点，完整进度写入 `docs/handoff/<T#>.md`，请总工新开会话并发送「阅读 docs/handoff/<T#>.md 继续执行」。
