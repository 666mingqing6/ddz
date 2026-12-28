import { useEffect, useRef, useState } from "react";
import { takeCards } from "@shared/cards";
import { findBeats } from "@shared/hints";
import { canBeat, detectCombo } from "@shared/rules";
import type { Card, Combo, GameSession, GameView, Phase } from "@shared/types";
import { comboLabel } from "../lib/format";
import { Icon } from "./Icon";

export function inspectSelection(hand: Card[], ids: string[], previous: Combo | null) {
  const picked = takeCards(hand, ids)?.picked;
  const combo = picked && detectCombo(picked);
  return { label: comboLabel(combo), canPlay: !!combo && canBeat(previous, combo) };
}

interface HintCycle {
  first?: string[];
  choices?: string[][];
  index: number;
  timer?: number;
}

// Compute alternatives only when needed. A large two-deck hand can have many
// legal combinations, so a single successful server hint needs no enumeration.
export function nextHint(cycle: HintCycle, hand: Card[], previous: Combo | null) {
  if (!cycle.choices) {
    const choices = findBeats(hand, previous).map(cards => cards.map(card => card.id));
    const first = cycle.first;
    cycle.choices = first
      ? [first, ...choices.filter(ids => ids.length !== first.length || !ids.every(id => first.includes(id)))]
      : choices;
  }
  if (!cycle.choices.length) return undefined;
  return cycle.choices[cycle.index++ % cycle.choices.length];
}

export function usePlayControls(session: GameSession, state: GameView, notify: (text: string) => void, shortcutsEnabled = true) {
  const { hand, seat, hintCards, connected, send } = session;
  const active = connected && seat >= 0 && state.phase === "playing" && state.turn === seat;
  const previous = state.lastPlay && state.lastPlay.seat !== seat ? state.lastPlay.combo : null;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const hints = useRef<HintCycle>();
  const selection = inspectSelection(hand, selectedIds, previous);
  const canPass = active && previous !== null;
  const canPlay = active && selection.canPlay;

  // A chat, error or reconnect can supply new arrays containing the same cards.
  // Only a real change of hand or turn invalidates this selection.
  const handKey = hand.map(card => card.id).sort().join(",");
  const targetKey = state.lastPlay?.cards.map(card => card.id).join(",");
  useEffect(() => {
    setSelectedIds([]);
    return () => {
      window.clearTimeout(hints.current?.timer);
      hints.current = undefined;
    };
  }, [state.round, state.phase, state.turn, seat, handKey, targetKey]);

  function stopWaiting() {
    if (hints.current) {
      window.clearTimeout(hints.current.timer);
      hints.current.timer = undefined;
    }
  }

  function selectHint(cycle: HintCycle) {
    stopWaiting();
    const ids = nextHint(cycle, hand, previous);
    if (ids) setSelectedIds(ids);
    else notify("没有能压过的牌");
  }

  function hint() {
    if (!active) return;
    if (hints.current) {
      selectHint(hints.current);
      return;
    }
    const cycle: HintCycle = { index: 0 };
    hints.current = cycle;
    send({ t: "hint" });
    if (hintCards && inspectSelection(hand, hintCards, previous).canPlay) {
      cycle.first = hintCards;
      cycle.index = 1;
      setSelectedIds(hintCards);
    } else {
      cycle.timer = window.setTimeout(() => selectHint(cycle), 180);
    }
  }

  useEffect(() => {
    const cycle = hints.current;
    if (cycle?.timer === undefined) return;
    if (!active) {
      stopWaiting();
      hints.current = undefined;
      return;
    }
    if (!hintCards) return;
    if (!inspectSelection(hand, hintCards, previous).canPlay) return;
    stopWaiting();
    cycle.first = hintCards;
    cycle.index = 1;
    setSelectedIds(hintCards);
  }, [hintCards, hand, previous, active]);

  function toggleCard(id: string) {
    if (!active) return;
    stopWaiting();
    setSelectedIds(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);
  }

  function play() {
    if (!canPlay) return;
    stopWaiting();
    // The next authoritative hand/turn acknowledges success. Keep the cards
    // selected if the server rejects this play.
    send({ t: "play", cards: selectedIds });
  }

  function pass() {
    if (!canPass) return;
    stopWaiting();
    send({ t: "pass" });
  }

  useEffect(() => {
    if (!active || !shortcutsEnabled) return;
    function keyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.isContentEditable || target?.closest("input, textarea, select, [role=textbox], dialog, [role=dialog]")) return;
      switch (event.key.toLowerCase()) {
        case " ":
        case "enter":
          if (target?.closest("button, a, [role=button]") || !canPlay) return;
          play();
          break;
        case "p":
          if (!canPass) return;
          pass();
          break;
        case "h":
          // After H, Enter should play the hint, even if focus was on Pass.
          target?.closest<HTMLElement>(".hand [role=button], .action-bar button")?.blur();
          hint();
          break;
        case "escape":
          stopWaiting();
          hints.current = undefined;
          setSelectedIds([]);
          break;
        default: return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  });

  return { selectedIds, toggleCard, play, pass, hint, canPass, canPlay, label: selection.label };
}

export interface ActionBarProps {
  phase: Phase;
  isMyTurn: boolean;
  isHost: boolean;
  myReady: boolean;
  myAuto: boolean;
  selectedCount: number;
  comboLabel?: string;
  canPlay: boolean;
  canPass: boolean;
  maxBid?: number;
  onBid: (score: 0 | 1 | 2 | 3) => void;
  onPlay: () => void;
  onPass: () => void;
  onHint: () => void;
  onToggleAuto: () => void;
  onToggleReady: () => void;
  onStart: () => void;
  disabled?: boolean;
}

export function ActionBar({ phase, isMyTurn, isHost, myReady, myAuto, selectedCount, comboLabel: label,
  canPlay, canPass, maxBid = 0, onBid, onPlay, onPass, onHint, onToggleAuto, onToggleReady, onStart,
  disabled = false }: ActionBarProps) {
  const inactive = disabled || !isMyTurn;
  const preview = !label ? "牌型不合法" : canPlay || inactive ? label : `${label} · 压不过`;
  return <div className="action-bar" aria-label="游戏操作">
    {phase === "bidding" && <div className="action-bar__bid">
      <button className="btn btn--ghost" disabled={inactive} onClick={() => onBid(0)}>不叫</button>
      {([1, 2, 3] as const).map(score => <button key={score} className="btn btn--gold"
        disabled={inactive || score <= maxBid} onClick={() => onBid(score)}>{score} 分</button>)}
    </div>}
    {phase === "playing" && <>
      <div className={`action-bar__hint ${!canPlay ? "is-invalid" : ""}`} role="status" aria-live="polite">
        {selectedCount > 0 && `已选 ${selectedCount} 张 · ${preview}`}
      </div>
      <div className="action-bar__play">
        <button className={`btn ${myAuto ? "btn--gold" : "btn--ghost"}`} aria-pressed={myAuto}
          disabled={disabled} onClick={onToggleAuto}><Icon name="robot" size={17} />{myAuto ? "取消托管" : "托管"}</button>
        <button className="btn btn--ghost" aria-keyshortcuts="H" title="提示 (H)" disabled={inactive}
          onClick={onHint}><Icon name="hint" size={17} />提示</button>
        <button className="btn btn--ghost" aria-keyshortcuts="P" title="不出 (P)" disabled={inactive || !canPass}
          onClick={onPass}><Icon name="pass" size={17} />不出</button>
        <button className="btn btn--primary" aria-keyshortcuts="Space Enter" title="出牌 (空格 / Enter)"
          disabled={inactive || !canPlay} onClick={onPlay}><Icon name="play" size={17} />出牌</button>
      </div>
    </>}
    {(phase === "waiting" || phase === "settled") && <div className="action-bar__waiting">
      <button className={`btn ${myReady ? "btn--gold" : "btn--primary"}`} disabled={disabled}
        onClick={onToggleReady}>{myReady ? "取消准备" : "准备"}</button>
      {isHost && <button className="btn btn--gold" disabled={disabled} onClick={onStart}>
        <Icon name="play" size={17} />开始游戏</button>}
    </div>}
  </div>;
}
