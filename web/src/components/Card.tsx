import { memo, type CSSProperties, type KeyboardEvent } from "react";
import type { Card as CardType } from "@shared/types";
import { cardLabel, rankLabel, suitLabel } from "../lib/format";

function isRed(card: CardType): boolean { return card.suit === "H" || card.suit === "D" || card.rank >= 16 && card.rank === 17; }
function faceClass(card: CardType): string { return card.rank >= 16 ? "playing-card__center--joker" : card.rank >= 11 && card.rank <= 13 ? "playing-card__center--face" : ""; }

export interface CardProps {
  card?: CardType;
  faceDown?: boolean;
  selected?: boolean;
  small?: boolean;
  mini?: boolean;
  dim?: boolean;
  clickable?: boolean;
  invalid?: boolean;
  style?: CSSProperties;
  onClick?: () => void;
  ariaLabel?: string;
  animationDelay?: number;
}

function CardView({ card, faceDown = false, selected = false, small = false, mini = false, dim = false, clickable = false, invalid = false, style, onClick, ariaLabel, animationDelay }: CardProps) {
  const className = ["playing-card", small && "playing-card--sm", mini && "playing-card--mini", clickable && "playing-card--clickable", selected && "playing-card--selected", dim && "playing-card--dim", invalid && "playing-card--invalid", card && isRed(card) ? "playing-card--red" : "playing-card--black", faceDown && "playing-card--back"].filter(Boolean).join(" ");
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!clickable || !onClick) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); }
  };
  if (faceDown || !card) return <div className={className} style={{ ...style, animationDelay: animationDelay ? `${animationDelay}ms` : undefined }} aria-label="牌背" role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined} onClick={onClick} onKeyDown={handleKeyDown}><span className="playing-card__back-seal">斗</span></div>;
  const suit = suitLabel(card.suit);
  return <div className={className} style={{ ...style, animationDelay: animationDelay ? `${animationDelay}ms` : undefined }} role="button" tabIndex={clickable ? 0 : -1} aria-label={ariaLabel ?? cardLabel(card)} aria-pressed={selected} onClick={clickable ? onClick : undefined} onKeyDown={handleKeyDown}>
    <span className="playing-card__corner"><b>{rankLabel(card.rank)}</b><span className="playing-card__suit">{suit}</span></span>
    <span className={`playing-card__center ${faceClass(card)}`}>{card.rank >= 16 ? <><strong>{card.rank === 17 ? "王" : "小王"}</strong><span>{card.rank === 17 ? "★" : "☆"}</span></> : <span>{card.rank >= 11 && card.rank <= 13 ? rankLabel(card.rank) : suit}</span>}</span>
    <span className="playing-card__corner playing-card__corner--bottom"><b>{rankLabel(card.rank)}</b><span className="playing-card__suit">{suit}</span></span>
  </div>;
}

export const Card = memo(CardView);
