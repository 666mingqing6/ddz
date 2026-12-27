# 设计规范（DESIGN）—「翠玉金阙」新中式高级牌桌

> 目标：彻底替换现有 UI；手机竖/横屏、平板、桌面全适配；所有手牌与按钮必须可见、可点；动效精致但不拖性能。
> 所有样式用 CSS 变量 + 语义类名；禁止散落魔法数字；禁止依赖外部图片/字体网络请求（全部内联 SVG/CSS/系统字体）。

## 1. 主题与设计令牌（`web/src/styles/tokens.css`）

```css
:root {
  /* 桌面 */
  --felt-1: #157a4d;
  --felt-2: #0b4a2e;
  --felt-3: #052618;
  --felt-edge: #031710;
  /* 金 */
  --gold-1: #ffe9a8;
  --gold-2: #f2c66d;
  --gold-3: #c8923a;
  --gold-deep: #7a5520;
  /* 纸牌与墨 */
  --paper-1: #fffef9;
  --paper-2: #f7f1e3;
  --paper-edge: #d9cfb8;
  --ink: #18241c;
  --ink-2: #445248;
  --ink-3: #6d7a70;
  /* 强调 */
  --cinnabar: #d7263d;      /* 红桃/方块/主 CTA */
  --cinnabar-deep: #a5122a;
  --jade: #2fae7a;
  --jade-glow: #58e0a6;
  --danger: #ff5a5f;
  --success: #3ddc97;
  --warning: #ffc857;
  /* 玻璃/遮罩 */
  --glass-1: rgba(4, 26, 16, .72);
  --glass-2: rgba(4, 26, 16, .52);
  --glass-border: rgba(242, 198, 109, .32);
  --overlay: rgba(2, 12, 7, .72);
  /* 圆角/阴影/字体 */
  --radius-xs: 4px; --radius-sm: 8px; --radius-md: 12px; --radius-lg: 18px; --radius-xl: 26px;
  --shadow-card: 0 2px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.65);
  --shadow-panel: 0 18px 48px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.08);
  --font-sans: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif;
  --font-serif: "Noto Serif SC", "Songti SC", "STSong", "SimSun", serif;
  --ease-out: cubic-bezier(.2, .9, .3, 1);
  --ease-spring: cubic-bezier(.2, .9, .3, 1.18);
  /* 动态尺寸（由 JS/媒体查询覆盖） */
  --card-w: 64px; --card-h: 90px;
  --hand-overlap: -26px;
  --safe-b: env(safe-area-inset-bottom, 0px);
  --safe-t: env(safe-area-inset-top, 0px);
  --vh: 100dvh;
}
```

- 桌面背景：`radial-gradient(ellipse at 50% 38%, var(--felt-1), var(--felt-2) 42%, var(--felt-3) 78%, var(--felt-edge))` + 叠加 1px 织物噪点（data-URI SVG `feTurbulence`，opacity ≤ .06）+ 中央暗角 + 金色细线桌沿。
- 牌桌装饰：中央淡金「斗」字徽记（opacity .05~.08）、金线双环（CSS `border` + `box-shadow`），不要喧宾夺主。

## 2. 字体与排版

- 中文正文 `--font-sans`；Logo/标题/牌面数字可用 `--font-serif`；数字用 `font-variant-numeric: tabular-nums`。
- 字号阶梯：11 / 12 / 13 / 14 / 16 / 18 / 22 / 28 / 36（用 `clamp()` 适配小屏）。
- 昵称/房间号/日志一律 `text-overflow: ellipsis` + `min-width: 0`，防止撑破。

## 3. 卡牌（`Card.tsx` + `cards.css`）

- 尺寸：主手牌由 `--card-w/--card-h` 控制（比例 1 : 1.4）；`sm` 出牌区约 0.72×；`mini` 底牌/牌背约 0.48×。
- 牌面（正面）：米白纸面渐变 + 细描边 + 内高光；左上/右下角标（点数 + 花色，右下旋转 180°）；中央花色大符号或点数排布（A~10 用标准点数阵列，J/Q/K 用花体字母 + 装饰框）；红桃/方块/大王用 `--cinnabar`，黑桃/梅花/小王用 `--ink`。
- 牌背：深翠底 + 鎏金回纹/菱形格纹 + 中央圆形「斗」字徽章；纯 CSS/SVG。
- 状态：`is-selected` 上移 18~22px + 金色描边 + 外发光；`is-dim` 降透明；`is-clickable` 悬浮轻抬（桌面 hover）；`is-invalid` 轻抖；`is-new` 入场动画。
- 无障碍：`role="button"`、`aria-label`（如「红桃 A」「大王」）、`aria-pressed`（选中态）、键盘 Enter/Space 可选。

## 4. 布局与响应式（核心！）

### 4.1 牌桌（GameScreen）

使用 CSS Grid 三行结构（避免绝对定位互相压盖）：

```
.table-screen {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;  /* HUD / 牌桌区 / 底部操作+手牌区 */
  height: 100dvh; width: 100%; overflow: hidden;
  padding-top: var(--safe-t); padding-bottom: var(--safe-b);
}
```

- **HUD 行**：返回、房间号（可点复制）、底分、倍数、局数、音乐/记牌器开关、连接状态。空间不足时按优先级隐藏次要项（局数 → 底分 → 倍数标签），但**房间号、倍数、返回永远可见**；按钮 ≥36px（触屏 ≥44px 命中区）。
- **牌桌区**（`minmax(0,1fr)`，`position: relative`）：包含座位（对手）、底牌托盘、出牌区、中央状态条。座位用绝对定位但限制在安全区：`top` 座位 `top: 8px` 居中；`left` 座位 `left: 8px; top: 24%`；`right` 座位 `right: 8px; top: 24%`。窄屏时座位紧凑化（头像 44~54px，隐藏手牌堆叠、只显示「剩 N 张」胶囊）。
- **底部行**：`me` 信息（头像/昵称/身份/金币）→ 手牌行 → 操作栏（叫分/出牌/不出/提示/托管/准备/开始）。操作栏固定在手牌下方且永远在视口内；`min-height: 48px`。
- **手牌布局算法**（`useHandLayout(containerWidth, cardCount, isLandscape)`）：
  - 计算可用宽 `W`、牌宽 `cw`（按视口 clamp：手机竖 42~48、横屏 40~46、平板 54~60、桌面 64~76），牌高 `ch = cw * 1.4`；
  - 目标：`total = cw + (n-1) * step`，`step = min(cw * 0.72, (W - cw) / max(1, n-1))`，`overlap = step - cw`（负值）；
  - 保证最小可见条宽 `step ≥ 14px`（手机）/`≥ 18px`（桌面）；若 `n` 很大（33/37 张）且 `step < 14`，允许**两行手牌**（`rows = 2`，每行 `ceil(n/2)`），或缩小 `cw` 至 36px；最终必须保证每张牌可点、全部可见。
  - 手牌容器 `overflow: visible`，不要裁切选中上移的牌；`touch-action: manipulation`。
- **横屏手机**（`@media (orientation: landscape) and (max-height: 520px)`）：HUD 更薄；牌桌区左中右三列；底部行改为「左侧 me + 手牌，右侧 2×2 操作按钮」；牌宽 40~46；出牌区居中偏上。
- **观战**（`seat < 0`）：隐藏手牌与操作栏，底部显示观战条（「观战中 · 房间号」+ 退出）；其余同牌桌。

### 4.2 必须通过的视口矩阵（T10 E2E 自动断言）

`320×568`、`360×640`、`375×667`、`390×844`、`414×896`、`844×390`（横屏）、`768×1024`、`1024×768`、`1280×720`、`1440×900`、`1920×1080`。

每个视口断言：
1. `document.documentElement.scrollWidth <= innerWidth + 1`（牌桌页无横向滚动）；
2. 手牌每张卡片的 boundingRect 在视口内且可见宽度 ≥ 10px；
3. 当前阶段应显示的按钮全部在视口内、可见、可点击（`elementFromPoint` 命中自身或子元素）；
4. 座位头像/名称/剩余张数不与出牌区、手牌、HUD 重叠（关键矩形不相交）；
5. 底部牌、记牌器（打开时）、结算弹窗完整在视口内。

### 4.3 Auth / Lobby

- Auth：居中卡片（桌面 420px 宽；手机全宽 `min(92vw, 420px)`）；Logo + 三 Tab（登录/注册/游客）+ 表单 + 头像选择；背景为桌面渐变 + 漂浮扑克牌装饰（CSS 动画，reduced-motion 关闭）；错误内联提示 + 按钮 loading。
- Lobby：顶栏 Logo + 音频开关 + 退出；资料卡（头像/昵称/金币/胜/负/胜率）；创建房间面板（人数 2/3/4、底分、每回合秒数、机器人补位、允许观战）；房间号加入输入框；房间列表卡片（房间号、房主、人数/容量、状态、底分、刷新按钮）；「我的战绩」弹窗（调用 `/api/history`）。
- 断点：<900px 单列；≥900px 两列（左资料+创建，右房间列表）。

## 5. 组件清单（T2 负责基础实现）

| 组件 | 说明 |
|---|---|
| `Logo` | SVG 三张扑克牌 + 「斗地主」标题 |
| `Icon` | 统一 24×24 线性 SVG 图标集（back/music/musicOff/volume/volumeOff/logout/chat/chatOff/counter/coin/users/settings/refresh/close/check/copy/eye） |
| `Avatar` | 8 个动物头像（tiger/panda/fox/dog/pig/frog/rabbit/bear）精致 SVG，支持尺寸/金环 |
| `Card` | 牌面/牌背/JOKER/选中/禁用/小尺寸，`React.memo` |
| `Hand` | 手牌行，接入 `useHandLayout`，支持两行、点击选中、入场动画、键盘可达 |
| `Seat` | 对手座位：头像、昵称、身份徽章（地主/农民）、剩余张数、倒计时环、托管/离线标记、不出/叫分气泡、快捷语气泡 |
| `Hud` | 顶栏：返回/房间号/底分/倍数/局数/音乐/记牌器/连接状态 |
| `BottomCards` | 底牌托盘（背面/翻开/多张缩略） |
| `PlayArea` | 出牌区：按座位方位摆放，牌 + 牌型标签（如「顺子 3-7」「炸弹」），炸弹/王炸特效触发 |
| `ActionBar` | 叫分（不叫/1/2/3）、出牌操作（托管/提示/不出/出牌 + 选中牌型预览）、等待态（准备/开始游戏/取消准备） |
| `Counter` | 记牌器抽屉/浮层：15 个点数格（含大小王），显示剩余张数，0 置灰；用完整 `history` 计算 |
| `Chat` | 快捷语按钮 + 最近气泡 + 语音开关 |
| `ResultModal` | 结算弹窗：胜/负/平、地主/农民获胜、倍数、春天、本局得分、全员分数表、再来一局/离开；`phase==="settled" && result` 即显示（刷新恢复） |
| `Toast` | 顶部/中央轻提示，自动消失，`aria-live="polite"` |
| `LoadingScreen` | 同步/连接中（三张牌翻转动画） |

## 6. 动效（T2 基础 + T6 增强；全部 `transform/opacity` 优先）

| 场景 | 动效 |
|---|---|
| 发牌 | 手牌从屏幕中央牌堆飞入并依次展开（stagger 18~22ms，`--ease-spring`），底牌翻面 |
| 选牌 | 上移 + 金边发光 140ms；取消回落 |
| 出牌 | 牌从出牌者方位飞入出牌区（缩放 .7→1 + 旋转），牌型标签盖章弹入（scale 1.25→1） |
| 不出 | 「不出」气泡弹出后淡出 |
| 炸弹/王炸/天王炸 | 全屏白闪 + 冲击波环 + 粒子 + 震屏（300~500ms）+ 大字印章；`prefers-reduced-motion` 时只保留印章 |
| 回合切换 | 当前座位头像金色脉冲环 + 倒计时弧线（SVG `stroke-dashoffset`） |
| 叫分 | 分数徽章弹入，语音/音效 |
| 结算 | 胜：彩带粒子 + 面板弹性入场；负：轻微降饱和 + 面板入场；分数数字滚动 |
| 按钮/卡牌 hover | 桌面 hover 轻抬/高光；触屏 active 缩放 .97 |
| 页面切换 | Auth/Lobby/Game 淡入 + 轻微上移 200ms |

`@media (prefers-reduced-motion: reduce)`：关闭位移/粒子/震屏，保留透明度过渡。

## 7. 预览模式（T2 必须提供，供 T10 截图）

- `web/index.html` 加载后，若 URL 含 `?preview=1`（可加 `&state=bidding|playing3|playing4|settled|spectator|waiting`），直接渲染 `GameScreen` 并使用 `web/src/dev/mockState.ts` 的 mock 会话（不连后端）。`state=playing2` 可选（37 张手牌）。
- mock 数据必须覆盖：2/3/4 人、17/25/33/37 张手牌、长昵称、高倍数 ×1024、观战、结算。

## 8. 素材与版权

- 默认全部原创 SVG/CSS（牌面、牌背、头像、图标、纹样）。
- 如使用外部素材：仅限 CC0 / Public Domain / 明确免费商用授权，并把来源 URL 与许可证写入本文件末尾「素材来源」表。
- 禁止外链图片/字体 CDN（离线/内网也要能正常显示）。
