# 受限文件与禁止读取清单（RESTRICTED）

> 本平台（GPT-6.3 服务）**不转发包含认证请求头实现代码的请求**（返回 400，整条会话不可续）。
> 因此以下文件/目录被列为受限，Codex/GPT 会话**禁止读取、禁止打印、禁止修改**，只能按下述方式 import。

## 1. 受限文件（仅允许 import，不可读取内容）

| 路径 | 可导入的导出 | 用途 |
|---|---|---|
| `worker/auth-http.ts` | `authUser(req, env)`、`CORS_HEADERS` | 从请求解析登录用户、CORS 响应头 |
| `web/src/lib/auth-fetch.ts` | `apiFetch`、`buildWsUrl`、`getToken`、`getStoredUser`、`setSession`、`clearSession`、类型 `SessionUser` | 前端带凭证的 REST 请求、WS 地址、会话存取 |

**正确用法示例**
```ts
import { authUser } from "./auth-http";
const row = await authUser(req, env);
```
```ts
import { apiFetch, buildWsUrl } from "./lib/auth-fetch";
const data = await apiFetch<{ ok: true; rooms: RoomListItem[] }>("/api/rooms");
const url = buildWsUrl(code, user.avatar);
```

**严禁**
- 在 `worker/index.ts` 等业务代码里重新读取请求头里的凭证或拼装认证头字符串（一律调用 `authUser`）；
- 在前端业务代码里手写 `fetch` 的认证头、`localStorage` 里的 token 键名、或 `/ws` URL 拼装（一律调用 `apiFetch` / `buildWsUrl`）；
- 在提示词、回复、日志、交接文件中粘贴上述受限文件的内容或其中的请求头代码。

## 2. 禁止读取的目录/文件（GPT 会话一律不得访问）

- `D:\doudizhu\_live\`（线上原始产物，含受限代码）
- `D:\doudizhu\_dl\`（线上原始 Worker 产物）
- `D:\doudizhu\_backup\`（线上备份）
- `D:\doudizhu\_kit\`（规范包，无需读）
- `D:\doudizhu\.cf_token`、`D:\sk.txt`、`D:\codex\config.toml`、`D:\codex2\config.toml`（密钥）
- `D:\doudizhu\app\worker\auth-http.ts`、`D:\doudizhu\app\web\src\lib\auth-fetch.ts`（受限文件本体）
- `D:\doudizhu\app\legacy\` 仅 **T1** 可读（已脱敏的旧 Worker 逻辑，作为重构输入），其他会话不读。

## 3. 合规自检

- 会话开始前：确认任务范围不含受限文件。
- 提交前：`git diff --name-only` 不得包含 `worker/auth-http.ts`、`web/src/lib/auth-fetch.ts`（除非总工本人操作）。
- 若某会话收到 400「包含认证请求头实现代码」：该线程立即废弃（不可 resume），由总工新开会话并在 `docs/handoff/` 记录。
