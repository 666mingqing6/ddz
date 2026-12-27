import { Card } from "./Card";

export function LoadingScreen({ text = "正在连接牌桌…" }: { text?: string }) { return <main className="loading-screen"><div className="loading-screen__inner"><div className="loading-screen__cards"><Card faceDown /><Card faceDown /><Card faceDown /></div><span className="loading-screen__text">{text}</span></div></main>; }
