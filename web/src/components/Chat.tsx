import { useState } from "react";
import { Icon } from "./Icon";

export interface ChatBubble { id: number; seat: number; text: string; }
export function Chat({ quickPhrases, bubbles, onSend, voiceOn, onToggleVoice }: { quickPhrases: string[]; bubbles: ChatBubble[]; onSend: (text: string) => void; voiceOn: boolean; onToggleVoice: () => void }) {
  const [text, setText] = useState("");
  const send = (value: string) => { const trimmed = value.trim(); if (!trimmed) return; onSend(trimmed); setText(""); };
  return <aside className="chat-drawer" aria-label="聊天"><div className="chat-drawer__head"><span><Icon name="chat" size={17} /> 快捷聊天</span><button className="btn btn--ghost btn--icon" aria-label={voiceOn ? "关闭语音" : "打开语音"} onClick={onToggleVoice}><Icon name={voiceOn ? "volume" : "volumeOff"} size={17} /></button></div><div className="chat-bubbles">{bubbles.length ? bubbles.slice(-6).map((bubble) => <div className="chat-bubble" key={bubble.id}>座位 {bubble.seat + 1} · {bubble.text}</div>) : <span className="text-muted">发送一句话和牌友打个招呼吧</span>}</div><div className="chat-drawer__quick">{quickPhrases.map((phrase) => <button key={phrase} onClick={() => send(phrase)}>{phrase}</button>)}</div><form className="chat-input" onSubmit={(event) => { event.preventDefault(); send(text); }}><input value={text} maxLength={60} onChange={(event) => setText(event.target.value)} aria-label="聊天内容" placeholder="说点什么…" /><button className="btn btn--primary" type="submit" aria-label="发送">发送</button></form></aside>;
}
