import type { Phase } from "@shared/types";
import { Icon } from "./Icon";

export interface ActionBarProps {
  phase: Phase;
  isMyTurn: boolean;
  isHost: boolean;
  myReady: boolean;
  myAuto: boolean;
  selectedCount: number;
  comboLabel?: string;
  canPlay?: boolean;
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

export function ActionBar({ phase, isMyTurn, isHost, myReady, myAuto, selectedCount, comboLabel, canPlay = selectedCount > 0, maxBid = 0, onBid, onPlay, onPass, onHint, onToggleAuto, onToggleReady, onStart, disabled = false }: ActionBarProps) {
  const inactive = disabled || !isMyTurn;
  return <div className="action-bar" aria-label="游戏操作">
    {phase === "bidding" && <div className="action-bar__bid"><button className="btn btn--ghost" disabled={inactive} onClick={() => onBid(0)}>不叫</button>{([1, 2, 3] as const).map((score) => <button key={score} className="btn btn--gold" disabled={inactive || score <= maxBid} onClick={() => onBid(score)}>{score} 分</button>)}</div>}
    {phase === "playing" && <div className="action-bar__play"><button className={`btn ${myAuto ? "btn--gold" : "btn--ghost"}`} disabled={disabled} onClick={onToggleAuto}><Icon name="robot" size={17} />{myAuto ? "取消托管" : "托管"}</button><button className="btn btn--ghost" disabled={inactive} onClick={onHint}><Icon name="hint" size={17} />提示</button><button className="btn btn--ghost" disabled={inactive} onClick={onPass}><Icon name="pass" size={17} />不出</button><button className="btn btn--primary" disabled={inactive || !canPlay} onClick={onPlay}><Icon name="play" size={17} />出牌{comboLabel && <small>· {comboLabel}</small>}</button></div>}
    {(phase === "waiting" || phase === "settled") && <div className="action-bar__waiting"><button className={`btn ${myReady ? "btn--gold" : "btn--primary"}`} disabled={disabled} onClick={onToggleReady}>{myReady ? "取消准备" : "准备"}</button>{isHost && <button className="btn btn--gold" disabled={disabled} onClick={onStart}><Icon name="play" size={17} />开始游戏</button>}</div>}
  </div>;
}
