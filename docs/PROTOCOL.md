# 协议契约（PROTOCOL）

> 线上 `ddz` Worker 与前端共用的 REST / WebSocket 协议。**保持向后兼容**：字段只增不删、不改名、不改语义。
> 类型定义以 `shared/types.ts` 为准；本文件说明行为与增补约定。

## 1. REST（同源，JSON）

响应统一：成功 `{ ok: true, ... }`；失败 `{ ok: false, error: string }`（HTTP 4xx/5xx）。
所有 `/api/*` 支持 CORS 预检（OPTIONS → 204）。需要登录的接口在请求头带 `Authorization: Bearer <token>`；**前端不得手写该头，统一调用受限模块 `web/src/lib/auth-fetch.ts` 的 `apiFetch()`**。

| Method | Path | Body / Query | 返回 | 说明 |
|---|---|---|---|---|
| GET | `/api/health` | — | `{ ok, time }` | 健康检查 |
| POST | `/api/auth/register` | `{ username, password, nickname?, avatar? }` | `{ ok, token, user }` | 用户名 `^[a-z0-9_]{3,16}$`（服务端转小写），密码 ≥6 位 |
| POST | `/api/auth/login` | `{ username, password }` | `{ ok, token, user }` | |
| POST | `/api/auth/guest` | `{ nickname?, avatar? }` | `{ ok, token, user }` | 每次生成新游客账号 |
| GET | `/api/me` | — | `{ ok, user }` | 需登录 |
| GET | `/api/history` | — | `{ ok, matches: MatchRow[] }` | 需登录；最近 20 条战绩 |
| GET | `/api/rooms` | — | `{ ok, rooms: RoomListItem[] }` | 最近 6 小时活跃房间，最多 40 条 |
| POST | `/api/rooms` | `{ players: 2\|3\|4, baseScore: 5\|10\|20\|50, turnSeconds: 15\|25\|40, botFill?: boolean, allowSpectator?: boolean }` | `{ ok, code, settings }` | 需登录；创建房间并初始化 DO |
| GET | `/api/rooms/:code` | — | `{ ok, room }` | D1 房间信息 |
| GET | `/api/rooms/:code/state` | — | `{ ok, state: RoomInfo }` | DO `/info` 透传 |
| DELETE | `/api/rooms/:code` | — | `{ ok }` | 需登录；**仅房主可删（T4 修复）**，否则 403 |

`user` 形状见 `shared/types.ts` 的 `UserProfile`。`MatchRow` 字段：`round, winner_role, base_score, multiplier, created_at, payload(JSON 字符串)`。

## 2. WebSocket

- 连接：`wss://<host>/ws?room=<CODE>&token=<JWT>&avatar=<avatarId>`。
  **前端不得手写 token/URL 拼装，统一调用受限模块的 `buildWsUrl(room, avatar)`**。
- 连接后服务端立即推送一条 `state`（`seat` 为该连接座位号；观战者 `seat = -1`、`hand = []`）。
- 心跳：客户端每 25s 发 `{ t: "ping" }`，服务端回 `{ t: "pong" }`。
- 断线重连：客户端指数退避（0.5s 起，上限 8s，最多 6 次），重连成功后重新收到 `state`。

### 2.1 客户端 → 服务端（`ClientMessage`）

| 消息 | 说明 |
|---|---|
| `{t:"ready", ready}` | 准备/取消准备（`waiting`/`settled` 阶段） |
| `{t:"start"}` | 房主开始游戏 |
| `{t:"bid", score:0\|1\|2\|3}` | 叫分；`score > 0` 必须高于当前最高叫分 |
| `{t:"play", cards:string[]}` | 出牌（牌 id 列表） |
| `{t:"pass"}` | 不出（首出者不可不出） |
| `{t:"hint"}` | 请求提示，服务端回 `{t:"hint", cards: string[]\|null}` |
| `{t:"chat", text}` | 快捷语/聊天（≤40 字） |
| `{t:"auto", on}` | 开启/取消托管 |
| `{t:"settings", patch}` | 房主改设置（仅非对局阶段） |
| `{t:"addBot"}` | 房主补机器人 |
| `{t:"kick", seat}` | 房主踢人（仅非对局阶段） |
| `{t:"leave"}` | 离开房间 |

### 2.2 服务端 → 客户端（`ServerMessage`）

| 消息 | 说明 |
|---|---|
| `{t:"state", state: GameView, hand: Card[], seat, events: ServerEvent[]}` | 全量状态 + 本人手牌 + 本批事件 |
| `{t:"hint", cards}` | 提示结果（牌 id 数组或 null） |
| `{t:"error", message}` | 操作错误提示（客户端 toast） |
| `{t:"closed", reason}` | 房间关闭/被踢/已离开，客户端停止重连并提示 |
| `{t:"pong"}` | 心跳响应 |

### 2.3 事件（`ServerEvent`，随 `state.events` 下发）

`deal`（发牌）、`bid{seat,score}`、`play{seat,cards,combo,bomb}`、`pass{seat}`、`turn{seat}`（T1/T4 新增：回合切换时下发，用于音效/动效）、`chat{seat,name,text}`、`settle{result}`、`system{text}`、`ready{seat,ready}`、`auto{seat,on}`。

### 2.4 `GameView` 关键字段（详见 `shared/types.ts`）

- `phase`: `waiting | bidding | playing | settled`
- `turn`: 当前行动座位（`bidding`/`playing` 有效）
- `deadline`: 当前回合截止的服务器时间戳（ms，0 表示无计时）；客户端用 `serverTime - Date.now()` 校准时钟偏移
- `bottom` / `bottomRevealed`: 底牌（仅 `bottomRevealed=true` 时非空）
- `history`: **T1 起下发本局完整出牌历史（上限 200 条）**，供记牌器使用
- `result.bombCount`: **T1/T4 起为真实炸弹数**（含王炸/天王炸）
- `players[].auto`: 是否托管；断线重连后应恢复 `false`（T4）
- 观战者：`seat = -1`、`hand = []`；客户端需渲染观战视图（T7）
- `settings.players` 决定 `variant`（见 `VARIANTS`）

## 3. 兼容性红线

1. 不得删除/重命名已有字段；新增字段必须可选或有默认值。
2. 客户端与服务端必须共用 `shared/` 的规则/类型，不得复制实现。
3. 任何新消息类型需同步更新 `shared/types.ts`、`docs/PROTOCOL.md`、`docs/handoff/<T#>.md`。
4. 房间号：`[A-Z0-9]{4,8}`（生成字符集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`）。
