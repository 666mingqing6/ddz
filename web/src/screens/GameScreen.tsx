import { useEffect, useRef, useState } from "react";
import type { GameSession, GameView, ServerEvent, UserProfile } from "@shared/types";
import { ActionBar, usePlayControls } from "../components/ActionBar";
import { Avatar } from "../components/Avatar";
import { BottomCards } from "../components/BottomCards";
import { Chat } from "../components/Chat";
import { Counter } from "../components/Counter";
import { Hand } from "../components/Hand";
import { Hud } from "../components/Hud";
import { Icon } from "../components/Icon";
import { LoadingScreen } from "../components/LoadingScreen";
import { PlayArea } from "../components/PlayArea";
import { ResultModal, resultTone } from "../components/ResultModal";
import { Seat } from "../components/Seat";
import { SpectatorBar } from "../components/SpectatorBar";
import { Toast } from "../components/Toast";
import { BombFlash, Confetti, type BombFlashProps } from "../components/effects";
import { bindVisibility, getAudioSettings, playSfx, setAudioSettings, setBgmMode, stopAll, unlockAudio } from "../lib/audio";
import { comboLabel } from "../lib/format";
import { announceBid, announceChat, announceCombo, announceLandlord, announcePass, announceResult, cancelSpeech, speak } from "../lib/speech";
import { setAudioPrefs, type AudioPrefs } from "../lib/storage";
import "../styles/effects.css";

export interface GameScreenProps { session: GameSession; user: UserProfile; onLeave: () => void; }

function flashKind(event: ServerEvent) {
  if (event.t !== "play") return null;
  const kind = event.combo.type;
  return kind === "bomb" || kind === "rocket" || kind === "kingbomb" ? kind : null;
}

export function playEventAudio(event: ServerEvent, seat: number, phase: GameView["phase"]) {
  switch (event.t) {
    case "deal":
      playSfx("deal");
      speak("发牌");
      break;
    case "bid":
      playSfx("bid", { score: event.score });
      announceBid(event.score);
      if (phase === "playing") announceLandlord();
      break;
    case "turn":
      if (event.seat === seat) playSfx("turn");
      break;
    case "play":
      playSfx(flashKind(event) ?? "play");
      announceCombo(event.combo);
      break;
    case "pass":
      playSfx("pass");
      announcePass();
      break;
    case "chat":
      announceChat(event.text);
      break;
    case "settle": {
      const tone = resultTone(event.result, seat);
      if (tone) {
        setBgmMode(tone);
        playSfx(tone);
        announceResult(tone === "win", event.result.spring);
      }
      break;
    }
  }
}

function useTableMedia({ eventSeq, events, seat }: GameSession, state: GameView) {
  const [preview] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "1");
  const [prefs, setPrefs] = useState(getAudioSettings);
  const [flash, setFlash] = useState<BombFlashProps | null>(null);
  const lastBatch = useRef(-1);
  const tense = state.phase === "playing" && state.players.some(player => player.handCount > 0 && player.handCount <= 2);
  const mode = state.phase === "waiting" ? "lobby" : state.phase === "settled" ? "off" : tense ? "tense" : "game";

  useEffect(() => {
    if (preview) return;
    const unbind = bindVisibility();
    const onVisibility = () => { if (document.hidden) cancelSpeech(); };
    // Retry on later gestures if the browser blocked an earlier resume.
    window.addEventListener("pointerdown", unlockAudio, true);
    window.addEventListener("touchend", unlockAudio, true);
    window.addEventListener("keydown", unlockAudio, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio, true);
      window.removeEventListener("touchend", unlockAudio, true);
      window.removeEventListener("keydown", unlockAudio, true);
      document.removeEventListener("visibilitychange", onVisibility);
      unbind();
      cancelSpeech();
      stopAll();
    };
  }, [preview]);

  useEffect(() => {
    if (!preview) setBgmMode(mode);
  }, [mode, preview]);

  useEffect(() => {
    // Empty state updates keep the last event batch. A play may share its batch
    // with a turn or settlement, and a later chat must not cut a burst short.
    if (lastBatch.current === eventSeq) return;
    lastBatch.current = eventSeq;
    for (const event of events) {
      const kind = flashKind(event);
      if (kind) setFlash({ kind, showKey: eventSeq });
      if (event.t === "deal") setFlash(null);
      if (!preview && !document.hidden) playEventAudio(event, seat, state.phase);
    }
  }, [eventSeq, events, seat, state.phase, preview]);

  function toggle(key: keyof AudioPrefs) {
    const patch = { ...prefs, [key]: !prefs[key] };
    setPrefs(preview ? setAudioPrefs(patch) : setAudioSettings(patch));
    if (!preview && key === "voice" && !patch.voice) cancelSpeech();
  }

  return { prefs, flash, toggle, preview };
}

function useSecondsLeft(deadline: number, offset: number) {
  const seconds = () => Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000));
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds());
    if (!deadline) return;
    const timer = window.setInterval(() => setLeft(seconds()), 200);
    return () => window.clearInterval(timer);
  }, [deadline, offset]);
  return left;
}

export function GameScreen(props: GameScreenProps) {
  const { state, seat } = props.session;
  if (!state || (seat >= 0 && !state.players[seat])) return <LoadingScreen />;
  return <Table key={`${state.roomCode}-${seat}`} {...props} state={state} />;
}

function Table({ state, session, user, onLeave }: GameScreenProps & { state: GameView }) {
  const { seat, send, connected, events } = session;
  const isSpectator = seat < 0;
  const myPlayer = isSpectator ? null : state.players[seat];
  const inRound = state.phase === "playing" || state.phase === "bidding";
  const isMyTurn = !isSpectator && inRound && state.turn === seat;
  const result = state.phase === "settled" ? state.result : null;
  const [drawer, setDrawer] = useState<"counter" | "chat" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const { prefs, flash, toggle, preview } = useTableMedia(session, state);
  const controls = usePlayControls(session, state, setToast, drawer !== "chat");
  const secondsLeft = useSecondsLeft(state.deadline, session.clockOffset);
  const countdownPct = state.turnSeconds ? Math.min(100, secondsLeft / state.turnSeconds * 100) : 0;
  const maxBid = state.players.reduce((max, player) => Math.max(max, player.bid ?? 0), 0);
  const bubbles = events.flatMap((event, id) => event.t === "chat" ? [{ id, seat: event.seat, text: event.text }] : []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => { if (result) setDrawer(null); }, [result]);
  useEffect(() => { setToast(null); }, [state.round, state.phase, state.turn]);

  function lastEventText(index: number) {
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.t === "pass" && event.seat === index) return "不出";
      if (event.t === "bid" && event.seat === index) return event.score ? `${event.score} 分` : "不叫";
      if (event.t === "auto" && event.seat === index && event.on) return "托管中";
    }
  }

  async function copyRoom() {
    try {
      await navigator.clipboard.writeText(state.roomCode);
      setToast(`房间号 ${state.roomCode} 已复制`);
    } catch {
      setToast(`房间号 ${state.roomCode}`);
    }
  }

  const visiblePlayers = state.players.filter(player => player.seat !== seat);
  const positions = visiblePlayers.length === 2 ? ["left", "right"] as const : ["top", "left", "right", "bottom"] as const;
  const lastIndex = visiblePlayers.findIndex(player => player.seat === state.lastPlay?.seat);
  const lastPosition = positions[lastIndex] ?? "me";
  const lastName = visiblePlayers[lastIndex]?.name ?? "我";
  const turnName = state.players[state.turn]?.name ?? "牌友";
  const status = state.phase === "waiting" ? "等待牌友准备" : state.phase === "settled" ? "本局已结束"
    : state.phase === "bidding" ? `轮到 ${isMyTurn ? "你" : turnName} 叫分`
    : isMyTurn ? "轮到你出牌" : `等待 ${turnName}`;

  return <main className={`table-screen ${result ? "is-settled" : ""} ${isSpectator ? "is-spectator" : ""}`}
    onKeyDownCapture={event => {
      // A held Enter can repeatedly activate a focused native button or card.
      if ((event.key === "Enter" || event.key === " ") && (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing)
        && event.target instanceof Element && event.target.closest(".hand [role=button], .action-bar button")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }}
    onClickCapture={event => {
      // Pointer selection should leave Enter/Space available to play. Tab focus
      // still uses the native keyboard behavior of each button and card.
      if (event.detail > 0 && event.target instanceof Element) {
        event.target.closest<HTMLElement>(".hand [role=button], .action-bar button")?.blur();
      }
    }}>
    <Hud roomCode={state.roomCode} baseScore={state.settings.baseScore} multiplier={state.multiplier}
      round={state.round} connected={connected} bgmOn={prefs.bgm} counterOpen={drawer === "counter"}
      onBack={onLeave} onToggleBgm={() => toggle("bgm")} onCopyRoom={copyRoom}
      onToggleCounter={() => setDrawer(drawer === "counter" ? null : "counter")} />
    <section className="table-main" aria-label="牌桌" data-play-position={state.lastPlay ? lastPosition : undefined}>
      <div className="table-main__mark" aria-hidden="true">斗</div>
      {visiblePlayers.map((player, index) => {
        const isTurn = inRound && state.turn === player.seat;
        return <Seat key={player.seat} player={player} rel={index + 1} position={positions[index]} isTurn={isTurn}
          countdownPct={isTurn ? countdownPct : 0} secondsLeft={isTurn ? secondsLeft : 0}
          bubbleText={lastEventText(player.seat)} spectator={isSpectator} />;
      })}
      <BottomCards key={state.phase} cards={state.bottom} total={state.bottom.length} revealed={state.bottomRevealed} />
      <PlayArea lastPlay={state.lastPlay} mySeat={seat} seatCount={state.players.length}
        comboText={state.lastPlay ? `${comboLabel(state.lastPlay.combo)} · ${lastName}` : ""} />
      <div className="table-status">{status}</div>
      {!drawer && <button className="btn btn--ghost btn--icon table-chat-toggle" aria-label="打开聊天"
        onClick={() => setDrawer("chat")}><Icon name="chat" /></button>}
      {!result && drawer === "counter" && <Counter state={state} hand={isSpectator ? [] : session.hand}
        onClose={() => setDrawer(null)} />}
      {!result && drawer === "chat" && <Chat quickPhrases={["打得漂亮", "稳住，我们能赢", "加油", "不好意思"]}
        bubbles={bubbles} disabled={!connected} onSend={text => send({ t: "chat", text })} voiceOn={prefs.voice} sfxOn={prefs.sfx}
        onToggleVoice={() => toggle("voice")} onToggleSfx={() => toggle("sfx")} onClose={() => setDrawer(null)} />}
    </section>
    {isSpectator ? <div className="table-bottom table-bottom--spectator">
      <SpectatorBar roomCode={state.roomCode} onLeave={onLeave} />
    </div> : <section className="table-bottom">
      <div className="me-panel">
        <Avatar id={user.avatar} size={54} ring={isMyTurn} />
        <div className="me-panel__details">
          <div className="me-panel__name truncate">{user.nickname}</div>
          {myPlayer?.role && <span className={`badge badge--${myPlayer.role}`}>{myPlayer.role === "landlord" ? "地主" : "农民"}</span>}
          <span className="me-panel__coins"><Icon name="coin" size={15} />{user.coins.toLocaleString()}</span>
        </div>
      </div>
      <div className="hand-zone">
        <Hand cards={session.hand} selectedIds={controls.selectedIds} dealKey={state.round}
          onToggle={id => { controls.toggleCard(id); if (!preview) playSfx("select"); }}
          interactive={isMyTurn && state.phase === "playing"} disabled={!connected} />
      </div>
      <ActionBar phase={state.phase} isMyTurn={isMyTurn} isHost={state.hostSeat === seat} myReady={!!myPlayer?.ready}
        myAuto={!!myPlayer?.auto} selectedCount={controls.selectedIds.length} comboLabel={controls.label}
        canPlay={controls.canPlay} canPass={controls.canPass} maxBid={maxBid} disabled={!connected}
        onBid={score => send({ t: "bid", score })} onPlay={controls.play} onPass={controls.pass} onHint={controls.hint}
        onToggleAuto={() => send({ t: "auto", on: !myPlayer?.auto })}
        onToggleReady={() => send({ t: "ready", ready: !myPlayer?.ready })} onStart={() => send({ t: "start" })} />
    </section>}
    {flash && <BombFlash {...flash} />}
    <Toast message={session.error ?? toast} />
    {result && <>
      <ResultModal result={result} players={state.players} mySeat={seat} connected={connected} ready={myPlayer?.ready}
        onAgain={() => send({ t: "ready", ready: true })} onLeave={onLeave} />
      <Confetti active={resultTone(result, seat) === "win"} />
    </>}
  </main>;
}
