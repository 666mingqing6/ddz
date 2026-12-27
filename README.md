# 斗地主 · ddz

支持 2、3、4 人同桌，提供机器人补位、托管、观战与对局战绩。React 客户端和 Cloudflare Worker 共用 TypeScript 牌型与比牌逻辑。每间房由一个 `GameRoom` Durable Object 处理回合和 WebSocket 消息，D1 保存账户、大厅索引及战绩。

[玩法规则](docs/RULES.md) · [REST 与 WebSocket 协议](docs/PROTOCOL.md) · [设计规范](docs/DESIGN.md) · [安全审查清单](docs/REVIEW.md)

## 本地开发

从项目根目录运行下列命令。推荐使用 Node.js 22.19 或更高的 22.x 版本及随附的 npm。项目已安装依赖时可跳过安装。首次安装使用 npm 官方源。

```powershell
npm install --registry=https://registry.npmjs.org
```

### 只看前端牌桌

运行 `npm run dev`，打开 [三人牌桌预览](http://127.0.0.1:5173/?preview=1)。预览使用模拟数据，可用 [二人局](http://127.0.0.1:5173/?preview=1&state=playing2)、[四人局](http://127.0.0.1:5173/?preview=1&state=playing4) 或 [结算](http://127.0.0.1:5173/?preview=1&state=settled) 检查布局。真实对局需要启动 Worker，并去掉预览参数。

### 本地完整对局

1. 在与 `wrangler.toml` 同级、由 Git 忽略的 `.env.local` 中配置 `JWT_SECRET`，使用独立生成的本地开发值。保持该值仅供 Worker 使用，不加 `VITE_` 前缀，不写入源码或命令行。如果已有 `.dev.vars`，Wrangler 会优先使用它，选择一种配置方式即可。详见 [Wrangler 本地密钥说明](https://developers.cloudflare.com/workers/configuration/secrets/#local-development-with-secrets)。
2. 在第一个终端初始化本地 D1、生成静态资源并启动本地 Worker。首次运行或重建本地数据库时执行初始化。脚本使用 `--local` 和 [建表 SQL](migrations/0001_init.sql)，数据留在本机。

   ```powershell
   npm run db:local:init
   npm run build
   npm run dev:worker
   ```

   `npm run dev:worker` 调用 `wrangler dev`。保持进程运行，访问 [本地健康检查](http://127.0.0.1:8787/api/health)，应返回 `ok` 为 `true` 并带服务器时间。直接访问 [8787 端口](http://127.0.0.1:8787/) 可查看最近一次构建的前端。

3. 要边改前端边预览，在第二个终端运行 `npm run dev` 并打开 [本地大厅](http://127.0.0.1:5173/)。Vite 将 `/api` 和 `/ws` 代理到本机 8787 端口。使用游客进入，建房并开启机器人补位，准备后即可叫分、出牌。结算后可回大厅查看战绩。

健康检查只验证 Worker 能响应。若它正常但游客或建房操作失败，先核对本地数据库是否已初始化、当前本地配置是否生效。不要把配置值、完整连接地址或登录响应贴入日志和问题描述。

## 目录与绑定

| 路径 | 职责 |
|---|---|
| [shared/](shared/) | 协议类型、人数配置、牌堆、判型、比牌、提示和 AI。玩法逻辑由前后端共用 |
| [worker/](worker/) | `index.ts` 负责 HTTP 与 WebSocket 入口，`room.ts` 负责房间状态，`settle.ts` 计算分差，`db.ts` 访问 D1 |
| [web/](web/) | React 页面、组件、会话、预览数据及 Vite 配置 |
| [migrations/](migrations/) | 数据库结构，包含 `users`、`rooms`、`matches` |
| [tests/](tests/) | 共享逻辑、Worker 与前端测试 |
| [scripts/](scripts/) | 本地检查和对局验证工具 |
| [docs/](docs/) | 玩法、协议、设计、审查与交接文档 |

[wrangler.toml](wrangler.toml) 指定 `worker/index.ts` 作为入口。环境绑定由运行时提供。

| 名称 | 类型和用途 |
|---|---|
| `DB` | D1 数据库 `ddz-db`，本地开发使用独立的本地数据 |
| `ROOMS` | Durable Object 命名空间，绑定 SQLite 类 `GameRoom`，按房间号定位 |
| `ASSETS` | 静态资源绑定，指向 Vite 生成的 `dist/` |
| `JWT_SECRET` | Worker 私密配置，用于会话签发和校验。线上由发布负责人维护 |
| `ENVIRONMENT` | Wrangler 配置中的环境标签。本地数据库初始化由命令的 `--local` 选项控制 |
| `EMPTY_GRACE_SECONDS`、`EMPTY_TTL_SECONDS` | 可选正数。无真人座位时默认等待 5 秒，仍有真人座位但全部离线时默认等待 120 秒，再由房间定时任务清理 |

## 验证

| 命令 | 检查内容 |
|---|---|
| `npm run typecheck` | 分别检查 Web、Worker 以及各自包含的共享代码和测试 |
| `npm test` | 运行 [Vitest 配置](vitest.config.ts) 收录的全量单测，含 AI 和洗牌统计 |
| `npx vitest run tests/worker` | 房间、结算和防御性回归测试 |
| `npx vitest run tests/worker/security.test.ts` | 只跑输入、权限和信息隔离相关测试 |
| `npx vitest run tests/shared/rules.test.ts tests/worker/settle.test.ts` | 牌型、比牌、炸弹优先级和各人数结算 |
| `npm run build` | 构建前端到 `dist/`，供 Worker 静态资源绑定使用 |

## 发布流程（仅发布负责人执行）

1. 按 [项目协作规范](AGENTS.md) 和 [受限文件清单](docs/RESTRICTED.md) 完成审查。运行 `npm run typecheck`、`npm test`、`npm run build`，在本地完成开局、观战、结算和战绩验证。
2. 核对目标 Worker、现有 D1 数据库、`ROOMS` 命名空间、`GameRoom` 迁移和线上签名配置。保留现有资源与数据，确认上一可用版本及回退安排。
3. 运行 `npm run deploy:dry`，检查打包结果、绑定和静态资源。该脚本使用 Wrangler 的 `--dry-run`，输出到 `.dryrun/`。只有在发布获准且各项验证通过后，总工才运行 `npm run deploy`（对应 `wrangler deploy`）。参见 [Wrangler 命令说明](https://developers.cloudflare.com/workers/wrangler/commands/workers/)。
4. 发布后验证健康检查、登录、建房、机器人对局、观战和结算记录。若出现回归，由发布负责人按已确认的回退方案处理。
