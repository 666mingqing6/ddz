import type { PlayerView } from "@shared/types";
import { Avatar } from "./Avatar";

export interface SeatProps {
  player: PlayerView;
  rel: number;
  position: "top" | "left" | "right" | "bottom";
  isTurn: boolean;
  countdownPct: number;
  secondsLeft: number;
  bubbleText?: string;
  isMe?: boolean;
  spectator?: boolean;
}

export function Seat({ player, position, isTurn, countdownPct, secondsLeft, bubbleText, isMe = false, spectator = false }: SeatProps) {
  const circumference = 2 * Math.PI * 26;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(100, countdownPct)) / 100);
  const roleLabel = player.role === "landlord" ? "地主" : player.role === "farmer" ? "农民" : null;
  return <div className={`seat seat--${position} ${isTurn ? "seat--turn" : ""} ${isMe ? "seat--me" : ""}`}>
    <div className="seat__avatar-wrap"><Avatar id={player.avatar} size={position === "top" ? 48 : 44} ring={isTurn} />{isTurn && <svg className="seat__ring" viewBox="0 0 60 60" aria-label={`剩余 ${secondsLeft} 秒`}><circle cx="30" cy="30" r="26" strokeDasharray={circumference} strokeDashoffset={dashOffset} /></svg>}</div>
    <div className="seat__body"><div className="seat__name truncate">{player.name}</div><div className="seat__meta"><span>剩 {player.handCount} 张</span>{roleLabel && <span className={`badge ${roleLabel === "地主" ? "badge--landlord" : "badge--farmer"}`}>{roleLabel}</span>}</div></div>
    {!player.online && <span className="seat__status">离线</span>}
    {player.isBot && <span className="seat__status" style={{ right: "auto", left: "-5px", background: "var(--jade)" }}>机</span>}
    {player.auto && <span className="seat__status" style={{ top: "auto", bottom: "-5px", background: "var(--gold-deep)" }}>托管</span>}
    {bubbleText && <span className="seat__bubble">{bubbleText}</span>}
    {spectator && <span className="sr-only">观战座位</span>}
  </div>;
}
