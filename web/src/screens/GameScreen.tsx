import { useEffect, useRef, useState } from "react";
import type { ClientMessage, GameSession, UserProfile } from "@shared/types";
import { ActionBar } from "../components/ActionBar";
import { Avatar } from "../components/Avatar";
import { BottomCards } from "../components/BottomCards";
import { Chat } from "../components/Chat";
import { Counter } from "../components/Counter";
import { Hand } from "../components/Hand";
import { Hud } from "../components/Hud";
import { Icon } from "../components/Icon";
import { LoadingScreen } from "../components/LoadingScreen";
import { PlayArea } from "../components/PlayArea";
import { ResultModal } from "../components/ResultModal";
import { Seat } from "../components/Seat";
import { SpectatorBar } from "../components/SpectatorBar";
import { Toast } from "../components/Toast";
import { calculateRemaining } from "../lib/counter";
import { comboLabel, formatScore } from "../lib/format";

export interface GameScreenProps { session: GameSession; user: UserProfile; onLeave: () => void; }

export function GameScreen({ session, user, onLeave }: GameScreenProps) {
  const state = session.state;
  const isSpectator = session.seat < 0;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [counterOpen, setCounterOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [bgmOn, setBgmOn] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [localToast, setLocalToast] = useState<string | null>(null);
  const [flashText, setFlashText] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const eventSeqRef = useRef(-1);

  useEffect(() => {
    setSelectedIds([]);
  }, [state?.round, state?.turn, state?.phase]);

  useEffect(() => {
    if (!session.hintCards || state?.phase !== "playing") return;
    setSelectedIds(session.hintCards.filter((id) => session.hand.some((card) => card.id === id)));
  }, [session.hintCards, session.hand, state?.phase]);

  useEffect(() => {
    if (!state?.deadline) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [state?.deadline]);

  useEffect(() => {
    if (session.eventSeq <= eventSeqRef.current) return;
    eventSeqRef.current = session.eventSeq;
    const latest = session.events[session.events.length - 1];
    if (latest?.t !== "play") return;
    if (latest.combo.type !== "bomb" && latest.combo.type !== "rocket" && latest.combo.type !== "kingbomb") return;
    const label = latest.combo.type === "bomb" ? "炸弹" : latest.combo.type === "rocket" ? "王炸" : "天王炸";
    setFlashText(label);
    setShake(true);
    const flashTimer = window.setTimeout(() => setFlashText(null), 1200);
    const shakeTimer = window.setTimeout(() => setShake(false), 600);
    return () => { window.clearTimeout(flashTimer); window.clearTimeout(shakeTimer); };
  }, [session.eventSeq, session.events]);

  useEffect(() => {
    if (!session.error) return undefined;
    setLocalToast(session.error);
    return undefined;
  }, [session.error]);

  const showToast = (message: string) => {
    setLocalToast(message);
    window.setTimeout(() => setLocalToast((current) => current === message ? null : current), 2200);
  };

  if (!state || (!isSpectator && !state.players[session.seat])) return <LoadingScreen />;

  const myPlayer = isSpectator ? null : state.players[session.seat];
  const isMyTurn = !isSpectator && (state.phase === "playing" || state.phase === "bidding") && state.turn === session.seat;
  const secondsLeft = state.deadline ? Math.max(0, Math.ceil((state.deadline - (now + session.clockOffset)) / 1000)) : 0;
  const countdownPct = state.deadline && state.turnSeconds ? Math.max(0, Math.min(100, secondsLeft / state.turnSeconds * 100)) : 0;
  const maxBid = state.players.reduce((max, player) => Math.max(max, player.bid ?? 0), 0);
  const remaining = calculateRemaining(state.history, session.hand, state.bottomRevealed ? state.bottom : [], state.variant.decks);
  const bubbles = session.events.flatMap((event, id) => event.t === "chat" ? [{ id, seat: event.seat, text: event.text }] : []);
  const lastEventText = (seat: number) => {
    for (let index = session.events.length - 1; index >= 0; index -= 1) {
      const event = session.events[index];
      if (event.t === "pass" && event.seat === seat) return "不出";
      if (event.t === "bid" && event.seat === seat) return event.score ? `${event.score} 分` : "不叫";
      if (event.t === "auto" && event.seat === seat && event.on) return "托管中";
    }
    return undefined;
  };
  const send = (message: ClientMessage) => session.send(message);
  const toggleCard = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const copyRoom = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) navigator.clipboard.writeText(state.roomCode).catch(() => undefined);
    showToast(`房间号 ${state.roomCode} 已复制`);
  };
  const positions = ["top", "left", "right"] as const;
  const visiblePlayers = state.players.filter((player) => player.seat !== session.seat);
  const seatPosition = (index: number) => isSpectator ? positions[index % positions.length] : state.players.length === 2 ? "top" : positions[index % positions.length];

  return <main className={`table-screen ${shake ? "is-shaking" : ""} ${state.phase === "settled" ? "is-settled" : ""}`}>
    <Hud roomCode={state.roomCode} baseScore={state.settings.baseScore} multiplier={state.multiplier} round={state.round} connected={session.connected} bgmOn={bgmOn} counterOpen={counterOpen} onBack={onLeave} onToggleBgm={() => setBgmOn((on) => !on)} onToggleCounter={() => setCounterOpen((open) => !open)} onCopyRoom={copyRoom} />
    <section className="table-main" aria-label="牌桌">
      <div className="table-main__mark" aria-hidden="true">斗</div>
      {visiblePlayers.map((player, index) => <Seat key={player.seat} player={player} rel={index + 1} position={seatPosition(index)} isTurn={state.turn === player.seat} countdownPct={state.turn === player.seat ? countdownPct : 0} secondsLeft={state.turn === player.seat ? secondsLeft : 0} bubbleText={lastEventText(player.seat)} spectator={isSpectator} />)}
      <BottomCards cards={state.bottom} total={state.bottom.length} revealed={state.bottomRevealed} />
      <PlayArea lastPlay={state.lastPlay} mySeat={session.seat} seatCount={state.players.length} comboText={state.lastPlay ? comboLabel(state.lastPlay.combo) : ""} />
      <div className="table-status">{state.phase === "waiting" ? "等待牌友准备" : state.phase === "bidding" ? `轮到 ${state.players[state.turn]?.name ?? "牌友"} 叫分` : state.phase === "settled" ? "本局已结束" : isMyTurn ? "轮到你出牌" : `等待 ${state.players[state.turn]?.name ?? "牌友"}`}</div>
      {!isSpectator && <button className="btn btn--ghost btn--icon table-chat-toggle" aria-label={chatOpen ? "关闭聊天" : "打开聊天"} aria-pressed={chatOpen} onClick={() => setChatOpen((open) => !open)}><Icon name={chatOpen ? "chatOff" : "chat"} /></button>}
      {flashText && <div className="flash-stamp" role="status">{flashText}</div>}
    </section>
    {counterOpen && <Counter remaining={remaining} onClose={() => setCounterOpen(false)} />}
    {chatOpen && <Chat quickPhrases={["打得漂亮", "稳住，我们能赢", "加油", "不好意思"]} bubbles={bubbles} onSend={(text) => send({ t: "chat", text })} voiceOn={voiceOn} onToggleVoice={() => setVoiceOn((on) => !on)} />}
    {isSpectator ? <div className="table-bottom table-bottom--spectator"><SpectatorBar roomCode={state.roomCode} onLeave={onLeave} /></div> : <section className="table-bottom">
      <div className="me-panel"><Avatar id={user.avatar} size={54} ring={isMyTurn} /><div className="me-panel__details"><div className="me-panel__name truncate">{user.nickname}</div><div>{myPlayer?.role === "landlord" ? <span className="badge badge--landlord">地主</span> : <span className="badge badge--farmer">农民</span>}</div><span className="me-panel__coins"><Icon name="coin" size={15} />{user.coins.toLocaleString()}</span></div></div>
      <div className="hand-zone"><Hand cards={session.hand} selectedIds={selectedIds} onToggle={toggleCard} interactive={isMyTurn && state.phase === "playing"} dealKey={`${state.round}-${session.eventSeq}`} disabled={!session.connected} /></div>
      <ActionBar phase={state.phase} isMyTurn={isMyTurn} isHost={state.hostSeat === session.seat} myReady={myPlayer?.ready ?? false} myAuto={myPlayer?.auto ?? false} selectedCount={selectedIds.length} maxBid={maxBid} onBid={(score) => send({ t: "bid", score })} onPlay={() => { send({ t: "play", cards: selectedIds }); setSelectedIds([]); }} onPass={() => send({ t: "pass" })} onHint={() => send({ t: "hint" })} onToggleAuto={() => send({ t: "auto", on: !(myPlayer?.auto ?? false) })} onToggleReady={() => send({ t: "ready", ready: !(myPlayer?.ready ?? false) })} onStart={() => send({ t: "start" })} disabled={!session.connected} />
    </section>}
    <Toast message={localToast} />
    {state.phase === "settled" && state.result && <ResultModal result={state.result} players={state.players} mySeat={session.seat} onAgain={() => send({ t: "ready", ready: true })} onLeave={onLeave} />}
  </main>;
}
