import { useRef, useState } from "react";
import type { Card as CardType } from "@shared/types";
import { Card } from "./Card";

export function BottomCards({ cards, total, revealed }: { cards: CardType[]; total: number; revealed: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [showCards, setShowCards] = useState(false);
  const visible = revealed ? cards.slice(0, 3) : [undefined, undefined, undefined];
  const expandable = revealed && cards.length > visible.length;

  function showAll() {
    // The native dialog owns visibility and focus. Only the card grid is lazy.
    dialog.current?.showModal();
    setShowCards(true);
  }

  return <>
    <div className="bottom-cards">
      {expandable
        ? <button type="button" className="bottom-cards__open" aria-label={`查看全部底牌，共 ${total} 张`}
          aria-haspopup="dialog" onClick={showAll}
          onKeyDown={event => {
            // Keep native button activation separate from the table's play shortcuts.
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}>
          <span className="bottom-cards__label">底牌 {total} 张 ▾</span>
        </button>
        : <span className="bottom-cards__label">底牌 {revealed ? `${total} 张` : "待揭晓"}</span>}
      {visible.map((card, index) => <Card key={card?.id ?? `bottom-${index}`} card={card} faceDown={!revealed} mini />)}
    </div>
    {expandable && <dialog ref={dialog} className="bottom-dialog" aria-labelledby="bottom-title"
      onClose={event => {
        // A queued close event can arrive after the next showModal().
        if (!event.currentTarget.open) setShowCards(false);
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
          event.currentTarget.close();
        }
      }}>
      <header>
        <h2 id="bottom-title">全部底牌 · {cards.length} 张</h2>
        <button type="button" className="btn btn--ghost" aria-label="关闭底牌" onClick={() => dialog.current?.close()}>关闭</button>
      </header>
      {showCards && <div className="bottom-dialog__cards">
        {cards.map(card => <Card key={card.id} card={card} />)}
      </div>}
    </dialog>}
  </>;
}
