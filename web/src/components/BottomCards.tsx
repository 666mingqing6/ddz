import type { Card as CardType } from "@shared/types";
import { Card } from "./Card";

export function BottomCards({ cards, total, revealed }: { cards: CardType[]; total: number; revealed: boolean }) {
  const visible = revealed ? cards.slice(0, 3) : [undefined, undefined, undefined];
  return <div className="bottom-cards"><span className="bottom-cards__label">底牌 {revealed ? `${total} 张` : "待揭晓"}</span>{visible.map((card, index) => <Card key={card?.id ?? `bottom-${index}`} card={card} faceDown={!revealed} mini />)}</div>;
}
