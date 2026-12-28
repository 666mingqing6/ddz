import type { Card, Combo, Suit } from "@shared/types";

export const SUIT_SYMBOLS: Record<Suit, string> = { S: "♠", H: "♥", C: "♣", D: "♦", J: "" };
export const RANK_LABELS: Record<number, string> = { 11: "J", 12: "Q", 13: "K", 14: "A", 15: "2", 16: "小王", 17: "大王" };

export function rankLabel(rank: number): string { return RANK_LABELS[rank] ?? String(rank); }
export function suitLabel(suit: Suit): string { return SUIT_SYMBOLS[suit]; }
export function cardLabel(card: Card): string {
  if (card.rank === 16 || card.rank === 17) return rankLabel(card.rank);
  return `${suitName(card.suit)}${rankLabel(card.rank)}`;
}
export function suitName(suit: Suit): string {
  return ({ S: "黑桃", H: "红桃", C: "梅花", D: "方块", J: "王" } as Record<Suit, string>)[suit];
}
export function comboLabel(combo?: Combo | null): string {
  if (!combo) return "";
  const names: Record<Combo["type"], string> = {
    single: "单牌", pair: "对子", trio: "三条", trio1: "三带一", trio2: "三带二", straight: "顺子",
    pairStraight: "连对", plane: "飞机", plane1: "飞机带单", plane2: "飞机带对", four2: "四带二",
    four2pair: "四带两对", bomb: "炸弹", rocket: "王炸", kingbomb: "天王炸"
  };
  return names[combo.type] ?? "出牌";
}
export function sortCardsForDisplay(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit) || a.id.localeCompare(b.id));
}
export function formatScore(score: number): string { return `${score > 0 ? "+" : ""}${score}`; }
