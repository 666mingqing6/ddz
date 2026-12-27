import { useMemo, useState } from "react";
import { GameScreen } from "./screens/GameScreen";
import { createMockSession, mockUser } from "./dev/mockState";
import { Logo } from "./components/Logo";

export default function App() {
  const [preview, setPreview] = useState(() => new URLSearchParams(window.location.search).get("preview") === "1");
  const stateName = useMemo(() => new URLSearchParams(window.location.search).get("state") ?? "playing3", []);
  if (preview) return <GameScreen session={createMockSession(stateName)} user={mockUser} onLeave={() => setPreview(false)} />;
  return <main className="placeholder-screen"><section className="placeholder-screen__panel"><Logo /><h1>好友实时对战</h1><p className="text-muted">登录、创建房间后即可开始一局轻松的斗地主。</p><button className="btn btn--primary" onClick={() => setPreview(true)}>进入预览牌桌</button><small className="text-muted">T5 将接入真实登录、房间和游戏会话</small></section></main>;
}
