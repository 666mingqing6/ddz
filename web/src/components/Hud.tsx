import { Icon } from "./Icon";

export interface HudProps {
  roomCode: string;
  baseScore: number;
  multiplier: number;
  round: number;
  connected: boolean;
  bgmOn: boolean;
  counterOpen: boolean;
  onBack: () => void;
  onToggleBgm: () => void;
  onToggleCounter: () => void;
  onCopyRoom: () => void;
}

export function Hud({ roomCode, baseScore, multiplier, round, connected, bgmOn, counterOpen, onBack, onToggleBgm, onToggleCounter, onCopyRoom }: HudProps) {
  return <header className="hud">
    <button className="btn btn--ghost btn--icon hud__back" aria-label="返回" onClick={onBack}><Icon name="back" /></button>
    <div className="hud__room">
      <button className="hud-pill" aria-label={`复制房间号 ${roomCode}`} onClick={onCopyRoom}>
        <Icon name="copy" size={16} /><span className="hud__room-code"><span>房间 </span>{roomCode}</span>
      </button>
      <span className="status-pill"><span className={`status-dot ${connected ? "is-online" : ""}`} />{connected ? "在线" : "重连中"}</span>
    </div>
    <div className="hud__stats">
      <span className="hud-pill">底分 <b>{baseScore}</b></span>
      <span className="hud-pill"><span>倍数</span> <b>×{multiplier}</b></span>
      <span className="hud-pill">第 {round} 局</span>
    </div>
    <div className="hud__actions">
      <button className="btn btn--ghost btn--icon" aria-label={bgmOn ? "关闭音乐" : "打开音乐"}
        aria-pressed={bgmOn} onClick={onToggleBgm}><Icon name={bgmOn ? "music" : "musicOff"} /></button>
      <button className={`btn btn--ghost btn--icon ${counterOpen ? "is-active" : ""}`} aria-label="记牌器"
        aria-pressed={counterOpen} onClick={onToggleCounter}><Icon name="counter" /></button>
    </div>
  </header>;
}
