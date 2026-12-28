import { memo, type CSSProperties, type KeyboardEvent } from "react";
import type { Card as CardType } from "@shared/types";
import { cardLabel, rankLabel, suitLabel } from "../lib/format";
import { JokerArt } from "./JokerArt";

function isRed(card: CardType): boolean { return card.rank >= 16 ? card.rank === 17 : card.suit === "H" || card.suit === "D"; }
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
  const joker = !faceDown && !!card && card.rank >= 16;
  const className = ["playing-card", joker && "playing-card--joker", small && "playing-card--sm", mini && "playing-card--mini", clickable && "playing-card--clickable", selected && "playing-card--selected", dim && "playing-card--dim", invalid && "playing-card--invalid", card && isRed(card) ? "playing-card--red" : "playing-card--black", faceDown && "playing-card--back"].filter(Boolean).join(" ");
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!clickable || !onClick) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); }
  };
  if (faceDown || !card) return <div className={className} style={{ ...style, animationDelay: animationDelay ? `${animationDelay}ms` : undefined }} aria-label="牌背" role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined} onClick={onClick} onKeyDown={handleKeyDown}><span className="playing-card__back-seal">斗</span></div>;
  const rank = rankLabel(card.rank);
  const suit = joker ? "" : suitLabel(card.suit);
  const corner = <><b>{rank}</b>{!joker && <span className="playing-card__suit">{suit}</span>}</>;
  return <div className={className} style={{ ...style, animationDelay: animationDelay ? `${animationDelay}ms` : undefined }} role="button" tabIndex={clickable ? 0 : -1} aria-label={ariaLabel ?? cardLabel(card)} aria-pressed={selected} onClick={clickable ? onClick : undefined} onKeyDown={handleKeyDown}>
    <span className="playing-card__corner" aria-hidden={joker || undefined}>{corner}</span>
    <span className={`playing-card__center ${faceClass(card)}`}>
      {joker ? <JokerArt big={card.rank === 17} /> : <span>{card.rank >= 11 && card.rank <= 13 ? rank : suit}</span>}
    </span>
    <span className="playing-card__corner playing-card__corner--bottom" aria-hidden={joker || undefined}>{corner}</span>
  </div>;
}

export const Card = memo(CardView);
