import { useMemo } from "react";
import { createDeck } from "@shared/cards";
import type { Card, GameView } from "@shared/types";
import { calculateRemaining, COUNTER_RANKS } from "../lib/counter";
import { rankLabel } from "../lib/format";
import { Icon } from "./Icon";

type CounterState = Pick<GameView, "history" | "bottom" | "bottomRevealed" | "variant">;

export function remainingCards({ history, bottom, bottomRevealed, variant }: CounterState, hand: Card[]) {
  // A revealed card may also be in the landlord's hand or already on the table.
  const seen = new Set<string>();
  function unseen(card: Card) {
    if (seen.has(card.id)) return false;
    seen.add(card.id);
    return true;
  }
  const plays = history.map(item => ({ ...item, cards: item.cards.filter(unseen) }));
  const counts = calculateRemaining(plays, hand.filter(unseen), bottomRevealed ? bottom.filter(unseen) : [], variant.decks);

  // The generic counter gives each joker rank the combined joker count.
  // Subtract the surplus measured against a complete shared deck.
  const surplus = calculateRemaining([], createDeck(variant.decks), [], variant.decks);
  for (const [rank, extra] of surplus) {
    if (extra) counts.set(rank, Math.max(0, (counts.get(rank) ?? 0) - extra));
  }
  return counts;
}

export function Counter({ state, hand, onClose }: { state: CounterState; hand: Card[]; onClose: () => void }) {
  const remaining = useMemo(() => remainingCards(state, hand), [state, hand]);
  return <aside className="counter-drawer" aria-label="记牌器">
    <div className="counter-drawer__head">
      <span><Icon name="counter" size={17} /> 记牌器</span>
      <button className="btn btn--ghost btn--icon" aria-label="关闭记牌器" onClick={onClose}><Icon name="close" size={16} /></button>
    </div>
    <div className="counter-grid">{COUNTER_RANKS.map(rank => {
      const count = remaining.get(rank) ?? 0;
      return <div className={`counter-cell ${count === 0 ? "is-empty" : ""}`} key={rank}>
        <span className="counter-cell__rank">{rankLabel(rank)}</span>
        <span className="counter-cell__count">{count}</span>
      </div>;
    })}</div>
  </aside>;
}
