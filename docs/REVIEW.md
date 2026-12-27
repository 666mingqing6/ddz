# 安全与代码审查清单

本清单核对 Worker 的请求处理、房间权限、公开数据和本地防御性测试。**已防护**表示表中列出的控制在当前代码中有明确实现。**需关注**表示还有配置、策略或运行环境需要确认。结论仅覆盖所列行为。

范围包括 [Worker 入口](../worker/index.ts)、[账户函数](../worker/auth.ts)、[D1 访问](../worker/db.ts)、[房间](../worker/room.ts)、[表结构](../migrations/0001_init.sql)及[协议](PROTOCOL.md)。受限适配器只按公开接口使用，未读取实现。测试使用内存替身，未访问线上服务、日志或控制台配置。

## 1. 账户和会话

| 检查项 | 结论 | 现有行为与证据 | 后续核对 |
|---|---|---|---|
| 注册、登录、游客创建频率 | 需关注 | 注册有用户名格式和密码最短长度校验。登录失败使用统一提示。[原审计](../AUDIT.md)记录了限频问题，入口未体现这些路由的请求配额。`listRooms` 的五分钟间隔只控制清理任务。 | 发布负责人确认边缘限频覆盖三条路由，分别评估来源和账户维度的限制、正常重试及告警。参考 [OWASP 身份验证指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling)。 |
| 注册输入 | 已防护 | `readJson` 接受对象，用户名去空格、转小写后限 3 至 16 位字母、数字或下划线，密码至少 6 位。昵称按入口规则截取，头像按 `AVATARS` 选择。 | 保留非法输入不访问 D1 的回归测试。另行评估密码策略与注册提示的隐私取舍。 |
| 密码存储 | 已防护 | `hashPassword` 为新密码生成 16 字节随机盐，使用 PBKDF2 和 SHA-256，迭代 100,000 次。`verifyPassword` 用已存盐校验。公开用户对象由 `profile` 选取字段，不含密码派生值或盐。 | 按 [OWASP 密码存储指南](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2)复核工作因子。调整前验证目标运行时支持、延迟预算及旧账户迁移流程。 |
| 会话签名与过期（协议称 JWT） | 已防护 | `session` 为注册和登录签发 30 天会话，游客为 7 天。`verifyToken` 校验 HMAC 签名并要求数值型 `exp`，早于服务器当前时间即拒绝。本项目时间单位为毫秒。 | 保持签发和校验的时间单位一致，按环境管理签名配置。此处只覆盖可见签发和校验函数。 |
| WebSocket 建连 | 已防护 | `/ws` 在选择房间前调用 `verifyToken`，要求有效身份和非空用户 ID。未提供会话时返回 401。房间按连接绑定的座位和身份处理玩家消息。 | 设定长连接会话更新策略。握手查询参数、完整连接地址和消息体应排除在日志之外，核实日志脱敏范围。参见 [OWASP WebSocket 指南](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)。 |

## 2. 房间与数据

| 检查项 | 结论 | 现有行为与证据 | 后续核对 |
|---|---|---|---|
| 房间号字符集 | 已防护 | `roomCode` 用 `randomInt` 从 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` 取 5 位。REST 房间路径接受 4 至 8 位大写字母或数字。WS 入口先转大写、去掉非字母数字字符并检查非空。 | 生成规则与兼容输入范围分别维护。房间号用于定位房间，所有管理动作仍须检查身份。 |
| 房间号唯一性 | 需关注 | 创建时用 `roomExists` 查重，发生占用时最多重选号 6 次。D1 的 `rooms.code` 主键约束最终唯一性。 | 查重和插入分两步，需明确并发冲突或重试耗尽时的可重试响应。现有测试只模拟一次占用。 |
| 解散房间 | 已防护 | REST 先检查登录、房间是否存在及 `host_id`。已存在的房间对象在 `/destroy` 再核对当前房主。仅剩 D1 记录时按房间号和房主条件删除。 | 保持未登录 401、非房主 403、房主变更及正常解散的测试，避免把大厅缓存当作唯一依据。 |
| 房间操作与出牌 | 已防护 | `onStart`、`onSettings`、`onKick`、`onAddBot` 校验房主与阶段。叫分和出牌校验当前座位。手动出牌经 `takeCards`、`detectCombo`、`canBeat` 检查归属、重复 ID、牌型和大小。 | 保留非法动作不消耗手牌、不改变牌权或倍数，以及同一回合可继续合法出牌的断言。 |
| 观战隔离 | 已防护 | 允许观战时，观战连接座位为 −1，手牌为空，可心跳和聊天。叫分期间隐藏底牌，确定地主后公开底牌，结算才在 `result.handCards` 中展示余牌。 | 状态新增字段时同步检查玩家和观战者视图，区分私有手牌、已公开牌和结算余牌。 |
| 聊天与 XSS | 已防护 | `clean` 去除 U+0000 至 U+001F 及左右尖括号，房间名片字段如昵称和头像限 12 个 UTF-16 码元，聊天限 40 个。测试检查玩家聊天广播的实际内容。 | 前端继续按文本渲染，按输出位置进行转义。输入清洗不能独立保证 HTML 渲染安全。参见 [OWASP 输出编码指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)。 |
| D1 参数化查询 | 已防护 | 账户、房间、战绩相关查询采用固定 SQL 和 `prepare().bind()` 传值，战绩匹配模式也通过参数传入。 | 保持值与 SQL 分离。涉及数据归属时另核对查询条件，避免把参数绑定等同于权限判断。参见 [D1 预编译语句](https://developers.cloudflare.com/d1/worker-api/prepared-statements/)。 |

## 3. HTTP 边界与信息披露

| 检查项 | 结论 | 现有行为与证据 | 后续核对 |
|---|---|---|---|
| CORS | 需关注 | `/api/*` 预检返回 204，JSON 响应共用 `CORS_HEADERS`。[原审计](../AUDIT.md)记载过通配来源。受限模块的现值与线上策略未经本次确认。 | 由配置维护者核实实际允许的站点、方法和预检响应，按业务所需收窄。跨域策略与登录、房主校验分别验收。 |
| 静态资源回退 | 已防护 | 在进入 Worker 的请求中，`/ws` 与 `/api/*` 单独处理，未知 API 走 JSON 404，其余路径交给 `ASSETS.fetch`。配置目录为 `dist/`。 | 按 [Cloudflare 静态资源路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)核对优先匹配的静态文件，构建产物只放公开资源。 |
| 公开字段和历史 | 需关注 | 大厅与房间摘要可公开读取。`RoomInfo` 只给手牌数量，但座位信息包含用户 ID。战绩需登录，返回的对局数据含参与座位信息。 | 由产品负责人确认公开字段、参与者标识与保留期限，按 [协议兼容约定](PROTOCOL.md)规划最小化展示。 |
| 错误与日志 | 需关注 | API 异常处理涉及异常消息，配置启用可观测性。单元测试未连接日志系统。 | 对外统一使用简短错误和追踪编号，内部按需记录脱敏上下文。检查日志、监控和导出是否排除会话数据和个人信息。参见 [OWASP REST 指南](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)。 |

## 4. 复核方式

- 运行 `npx vitest run tests/worker/security.test.ts` 检查 REST 路由、房间号、身份与房主判断、观战、选牌和聊天。测试替换 HTTP 身份适配器，未携带真实会话，也未验证该适配器的跨域配置。
- 运行 `npx vitest run tests/worker` 一并检查房主移交、掉线托管、回合计时及结算。再用 `npm run typecheck` 和 `npm test` 检查项目整体。
- 发布前由总工优先核对三项配置和行为，即入口限频、跨域来源、错误与日志脱敏。当前结论不包含线上配置验证、真实 D1 并发或浏览器渲染验证。
